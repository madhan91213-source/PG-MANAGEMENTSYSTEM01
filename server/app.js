import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  execute,
  getAllSettings,
  getSetting,
  initDatabase,
  insert,
  invalidateSettingsCache,
  isPostgres,
  normalizePhone,
  queryAll,
  queryOne,
  setSetting,
  transaction,
} from './db.js';
import {
  hashPin,
  isAdminRole,
  requireAdminPrivilege,
  requireApprovedAdmin,
  requireAuth,
  requirePrimaryOwner,
  sanitizeUser,
  signToken,
  verifyPin,
  verifyToken,
} from './auth.js';
import { addOneMonthISO, enrichTenantWithRentStatus, getLocalTodayISO, parseISODate } from './rentUtils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const app = express();

let initPromise = null;
export async function ensureInitialized() {
  if (!initPromise) {
    initPromise = (async () => {
      await initDatabase();
      await syncAllRoommates();
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

const sessionStreams = new Map(); // userId -> Set<ServerResponse>

function notifyUserRevoked(userId, reason = 'Your access was revoked by the Admin.') {
  const clients = sessionStreams.get(Number(userId));
  if (!clients) return;
  const payload = JSON.stringify({ reason });
  for (const clientRes of clients) {
    try {
      clientRes.write(`event: revoked\ndata: ${payload}\n\n`);
      clientRes.end();
    } catch {
      // ignore closed socket
    }
  }
  sessionStreams.delete(Number(userId));
}

app.use(express.json({ limit: '1mb' }));

app.use('/api', async (_req, res, next) => {
  try {
    await ensureInitialized();
    next();
  } catch (err) {
    console.error('Database initialization error:', err);
    res.status(500).json({ error: err.message || 'Database initialization failed' });
  }
});

// Health & bootstrap status
app.get('/api/health', async (_req, res) => {
  const userCountRow = await queryOne('SELECT COUNT(*) AS count FROM users');
  res.json({
    ok: true,
    database: isPostgres ? 'postgresql' : 'sqlite',
    hasUsers: Number(userCountRow?.count || 0) > 0,
    pgName: (await getSetting('pg_name')) || 'RENTMATE',
    today: getLocalTodayISO(),
  });
});

// ==================== AUTH & ADMIN APPROVAL ====================

app.post('/api/auth/register', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const phone = normalizePhone(req.body?.phone);
  const pin = String(req.body?.pin || '').trim();
  const deviceInfo = String(req.body?.deviceInfo || req.headers['user-agent'] || '').slice(0, 180);

  if (name.length < 2) {
    return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
  }
  if (phone.length < 10 || phone.length > 15) {
    return res.status(400).json({ error: 'Please enter a valid 10-digit phone number.' });
  }
  if (pin.length < 4 || pin.length > 16) {
    return res.status(400).json({ error: 'PIN / Password must be 4 to 16 characters.' });
  }

  const result = await transaction(async (tx) => {
    const existing = await tx.queryOne('SELECT id FROM users WHERE phone = ?', [phone]);
    if (existing) {
      return { error: 'This phone number is already registered. Please sign in instead.', statusCode: 409 };
    }

    const countRow = await tx.queryOne('SELECT COUNT(*) AS count FROM users');
    const totalUsers = Number(countRow?.count || 0);
    const isFirstOwner = totalUsers === 0;
    const role = isFirstOwner ? 'super_admin' : 'member';
    const status = isFirstOwner ? 'approved' : 'pending';
    const now = new Date().toISOString();
    const hashed = hashPin(pin);

    if (isFirstOwner) {
      await tx.execute(
        "INSERT INTO settings (key, value) VALUES ('access_pin_hash', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        [hashed]
      );
    } else {
      const accessPinRow = await tx.queryOne("SELECT value FROM settings WHERE key = 'access_pin_hash'");
      let expectedHash = accessPinRow?.value || '';
      if (!expectedHash) {
        const ownerRow = await tx.queryOne(
          "SELECT pin_hash FROM users WHERE role = 'super_admin' ORDER BY id ASC LIMIT 1"
        );
        expectedHash = ownerRow?.pin_hash || '';
      }
      if (!expectedHash || !verifyPin(pin, expectedHash)) {
        return { error: 'Wrong password. Enter the correct password set by Admin.', statusCode: 401 };
      }
    }

    const userId = await tx.insert(
      `INSERT INTO users (name, phone, pin_hash, role, status, device_info, created_at, reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, phone, hashed, role, status, deviceInfo, now, isFirstOwner ? now : null]
    );

    const user = await tx.queryOne('SELECT * FROM users WHERE id = ?', [userId]);
    return { user, isFirstOwner };
  });

  if (result.error) {
    return res.status(result.statusCode).json({ error: result.error });
  }

  const token = await signToken({ userId: result.user.id });
  return res.status(201).json({
    token,
    user: sanitizeUser(result.user),
    isFirstOwner: result.isFirstOwner,
    settings: result.user.status === 'approved' ? await getAllSettings() : undefined,
  });
});

app.post('/api/auth/login', async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  const pin = String(req.body?.pin || '').trim();
  const deviceInfo = String(req.body?.deviceInfo || req.headers['user-agent'] || '').slice(0, 180);

  if (phone.length < 10 || !pin) {
    return res.status(400).json({ error: 'Enter your phone number and PIN/password.' });
  }

  const user = await queryOne('SELECT * FROM users WHERE phone = ?', [phone]);
  const accessPinRow = await queryOne("SELECT value FROM settings WHERE key = 'access_pin_hash'");
  const matchesUserPin = user ? verifyPin(pin, user.pin_hash) : false;
  const matchesSharedPin = user && accessPinRow?.value ? verifyPin(pin, accessPinRow.value) : false;
  const pinValid =
    user &&
    (user.role === 'super_admin' ? matchesUserPin : accessPinRow?.value ? matchesSharedPin : matchesUserPin);

  if (!user || !pinValid) {
    return res.status(401).json({ error: 'Invalid phone number or PIN.' });
  }

  if (user.status === 'revoked') {
    const now = new Date().toISOString();
    await execute("UPDATE users SET status = 'approved', device_info = ?, reviewed_at = ? WHERE id = ?", [
      deviceInfo || user.device_info,
      now,
      user.id,
    ]);
    user.status = 'approved';
    user.reviewed_at = now;
    if (deviceInfo) user.device_info = deviceInfo;
  } else if (deviceInfo) {
    await execute('UPDATE users SET device_info = ? WHERE id = ?', [deviceInfo, user.id]);
    user.device_info = deviceInfo;
  }

  const token = await signToken({ userId: user.id });
  return res.json({
    token,
    user: sanitizeUser(user),
    settings: user.status === 'approved' ? await getAllSettings() : undefined,
  });
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  res.json({
    user: sanitizeUser(req.user),
    settings: req.user.status === 'approved' ? await getAllSettings() : undefined,
  });
});

app.get('/api/auth/events', async (req, res) => {
  const token = String(req.query?.token || '').trim();
  const payload = await verifyToken(token);
  if (!payload || !payload.userId) {
    return res.status(401).end();
  }
  const user = await queryOne('SELECT id, status FROM users WHERE id = ?', [payload.userId]);
  if (!user) {
    return res.status(401).end();
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  if (user.status === 'revoked') {
    res.write(`event: revoked\ndata: ${JSON.stringify({ reason: 'Your access was revoked by the Admin.' })}\n\n`);
    return res.end();
  }

  if (process.env.VERCEL) {
    res.write('retry: 4000\n: ok\n\n');
    return res.end();
  }

  const uid = Number(user.id);
  if (!sessionStreams.has(uid)) {
    sessionStreams.set(uid, new Set());
  }
  sessionStreams.get(uid).add(res);
  res.write(': connected\n\n');

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    const set = sessionStreams.get(uid);
    if (set) {
      set.delete(res);
      if (set.size === 0) sessionStreams.delete(uid);
    }
  });
});

app.post('/api/auth/change-pin', requireAdminPrivilege, async (req, res) => {
  const currentPin = String(req.body?.currentPin || '').trim();
  const newPin = String(req.body?.newPin || '').trim();

  if (!currentPin || !newPin) {
    return res.status(400).json({ error: 'Enter both your current password and new password.' });
  }
  if (!verifyPin(currentPin, req.user.pin_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  if (newPin.length < 4 || newPin.length > 16) {
    return res.status(400).json({ error: 'New password must be 4 to 16 characters.' });
  }

  const nextHash = hashPin(newPin);
  await transaction(async (tx) => {
    await tx.execute('UPDATE users SET pin_hash = ?', [nextHash]);
    await tx.execute(
      "INSERT INTO settings (key, value) VALUES ('access_pin_hash', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      [nextHash]
    );
  });
  invalidateSettingsCache();
  res.json({ ok: true });
});

// ==================== ADMIN ACCESS REQUESTS & SETTINGS ====================

app.get('/api/admin/users', requireAdminPrivilege, async (_req, res) => {
  const users = await queryAll(
    `SELECT id, name, phone, role, status, device_info, created_at, reviewed_at
     FROM users
     ORDER BY
       CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 WHEN 'rejected' THEN 2 ELSE 3 END,
       created_at DESC`
  );
  res.json({ users });
});

app.post('/api/admin/users/:id/decision', requireAdminPrivilege, async (req, res) => {
  const targetId = Number(req.params.id);
  const action = String(req.body?.action || '').trim();
  if (!['approve', 'reject', 'revoke'].includes(action)) {
    return res.status(400).json({ error: 'Action must be approve, reject, or revoke.' });
  }

  const target = await queryOne('SELECT * FROM users WHERE id = ?', [targetId]);
  if (!target) {
    return res.status(404).json({ error: 'User not found.' });
  }
  if (target.role === 'super_admin') {
    return res.status(403).json({ error: 'Primary owner account cannot be modified.' });
  }
  if (target.role === 'admin' && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Only the Primary Owner can modify another Admin account.' });
  }
  if (target.id === req.user.id && action !== 'approve') {
    return res.status(400).json({ error: 'You cannot revoke your own active session.' });
  }

  const nextStatus = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'revoked';
  const now = new Date().toISOString();
  await execute('UPDATE users SET status = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?', [
    nextStatus,
    now,
    req.user.id,
    targetId,
  ]);

  if (nextStatus === 'revoked') {
    notifyUserRevoked(targetId, 'Your access was revoked by the Admin.');
  }

  const updated = await queryOne(
    'SELECT id, name, phone, role, status, device_info, created_at, reviewed_at FROM users WHERE id = ?',
    [targetId]
  );

  res.json({ user: updated });
});

app.delete('/api/admin/users/:id', requireAdminPrivilege, async (req, res) => {
  const targetId = Number(req.params.id);
  const target = await queryOne('SELECT * FROM users WHERE id = ?', [targetId]);
  if (!target) {
    return res.status(404).json({ error: 'User not found.' });
  }
  if (target.role === 'super_admin') {
    return res.status(403).json({ error: 'Primary owner account cannot be deleted.' });
  }
  if (target.id === req.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own active account.' });
  }
  if (target.role === 'admin' && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Only the Primary Owner can delete another Admin account.' });
  }

  notifyUserRevoked(targetId, 'Your account was removed by the Admin.');
  await execute('DELETE FROM users WHERE id = ?', [targetId]);
  res.json({ deleted: true, id: targetId });
});

app.post('/api/admin/users/:id/role', requirePrimaryOwner, async (req, res) => {
  const targetId = Number(req.params.id);
  const role = String(req.body?.role || '').trim();
  if (!['admin', 'member'].includes(role)) {
    return res.status(400).json({ error: 'Role must be admin or member.' });
  }

  const target = await queryOne('SELECT * FROM users WHERE id = ?', [targetId]);
  if (!target) {
    return res.status(404).json({ error: 'User not found.' });
  }
  if (target.role === 'super_admin') {
    return res.status(403).json({ error: 'Primary Owner role cannot be changed.' });
  }
  if (target.id === req.user.id) {
    return res.status(400).json({ error: 'You cannot change your own role.' });
  }
  if (role === 'admin' && target.status !== 'approved') {
    return res.status(400).json({ error: 'Approve this user first before making them Admin.' });
  }

  await execute('UPDATE users SET role = ? WHERE id = ?', [role, targetId]);
  const updated = await queryOne(
    'SELECT id, name, phone, role, status, device_info, created_at, reviewed_at FROM users WHERE id = ?',
    [targetId]
  );
  res.json({ user: updated });
});

app.get('/api/settings', requireApprovedAdmin, async (_req, res) => {
  res.json({ settings: await getAllSettings() });
});

app.put('/api/settings', requireAdminPrivilege, async (req, res) => {
  const { pg_name, due_alert_days, whatsapp_template, whatsapp_mode, whatsapp_group_link } = req.body || {};
  if (pg_name !== undefined) {
    const clean = String(pg_name).trim();
    if (clean.length < 2) return res.status(400).json({ error: 'PG name must be at least 2 characters.' });
    await setSetting('pg_name', clean);
  }
  if (due_alert_days !== undefined) {
    const days = Number(due_alert_days);
    if (!Number.isInteger(days) || days < 1 || days > 30) {
      return res.status(400).json({ error: 'Due alert days must be between 1 and 30.' });
    }
    await setSetting('due_alert_days', String(days));
  }
  if (whatsapp_mode !== undefined) {
    const mode = String(whatsapp_mode).trim();
    if (!['auto', 'web', 'app'].includes(mode)) {
      return res.status(400).json({ error: 'Invalid WhatsApp open mode.' });
    }
    await setSetting('whatsapp_mode', mode);
  }
  if (whatsapp_group_link !== undefined) {
    const cleanLink = String(whatsapp_group_link).trim();
    if (cleanLink && !/^https?:\/\/(chat\.whatsapp\.com|wa\.me)\//i.test(cleanLink)) {
      return res.status(400).json({
        error: 'Enter a valid WhatsApp Group link (e.g. https://chat.whatsapp.com/...).',
      });
    }
    await setSetting('whatsapp_group_link', cleanLink);
  }
  if (whatsapp_template !== undefined) {
    const tpl = String(whatsapp_template).trim();
    if (tpl.length < 10) return res.status(400).json({ error: 'Template cannot be empty.' });
    await setSetting('whatsapp_template', tpl);
  }
  res.json({ settings: await getAllSettings() });
});

// ==================== WORKSPACE BOOTSTRAP (SINGLE FAST CALL) ====================

app.get('/api/workspace', requireApprovedAdmin, async (req, res) => {
  const alertDays = Number(await getSetting('due_alert_days')) || 7;
  const today = getLocalTodayISO();
  const userIsAdmin = isAdminRole(req.user);

  const [rooms, tenantsRaw, adminUsers, settings] = await Promise.all([
    queryAll('SELECT * FROM rooms ORDER BY room_number ASC'),
    queryAll(
      `SELECT t.*, r.room_number, r.floor,
              COALESCE(ps.total_paid_all_time, 0) AS total_paid_all_time,
              COALESCE(ps.payment_count, 0) AS payment_count
       FROM tenants t
       JOIN rooms r ON r.id = t.room_id
       LEFT JOIN (
         SELECT tenant_id, SUM(amount) AS total_paid_all_time, COUNT(*) AS payment_count
         FROM payments
         GROUP BY tenant_id
       ) ps ON ps.tenant_id = t.id
       ORDER BY CASE WHEN t.status = 'active' THEN 0 ELSE 1 END, t.cycle_end_date ASC, t.name ASC`
    ),
    userIsAdmin
      ? queryAll(
          `SELECT id, name, phone, role, status, device_info, created_at, reviewed_at
           FROM users
           ORDER BY
             CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 WHEN 'rejected' THEN 2 ELSE 3 END,
             created_at DESC`
        )
      : Promise.resolve([]),
    getAllSettings(),
  ]);

  const tenants = tenantsRaw.map((t) => enrichTenantWithRentStatus(t, alertDays, today));
  const activeTenants = tenants.filter((t) => t.status === 'active');
  const dueAlerts = activeTenants.filter((t) => t.is_due_alert).sort((a, b) => a.days_left - b.days_left);

  const pendingRequests = userIsAdmin ? adminUsers.filter((u) => u.status === 'pending') : [];

  const totalCapacity = rooms.reduce((sum, r) => sum + Number(r.capacity), 0);
  const totalOccupied = activeTenants.length;
  const totalExpectedRent = activeTenants.reduce((sum, t) => sum + t.rent_amount, 0);
  const collectedThisCycle = activeTenants.reduce((sum, t) => sum + t.paid_amount, 0);
  const totalPendingBalance = activeTenants.reduce((sum, t) => sum + t.balance_amount, 0);
  const dueSoonCount = dueAlerts.filter((t) => t.due_urgency === 'due_soon').length;
  const overdueCount = dueAlerts.filter((t) => t.due_urgency === 'overdue').length;
  const dueAlertTotalBalance = dueAlerts.reduce((sum, t) => sum + t.balance_amount, 0);

  const tenantsByRoom = new Map();
  for (const t of activeTenants) {
    if (!tenantsByRoom.has(t.room_id)) tenantsByRoom.set(t.room_id, []);
    tenantsByRoom.get(t.room_id).push(t);
  }
  const enrichedRooms = rooms.map((r) => {
    const residents = tenantsByRoom.get(r.id) || [];
    return {
      ...r,
      capacity: Number(r.capacity),
      default_rent: Number(r.default_rent) || 0,
      occupied_count: residents.length,
      available_beds: Math.max(0, Number(r.capacity) - residents.length),
      is_full: residents.length >= Number(r.capacity),
      residents,
    };
  });

  res.json({
    user: sanitizeUser(req.user),
    pgName: settings.pg_name || 'RENTMATE',
    settings,
    dashboard: {
      today,
      alertDays,
      stats: {
        totalRooms: rooms.length,
        totalCapacity,
        totalOccupied,
        availableBeds: Math.max(0, totalCapacity - totalOccupied),
        activeTenants: totalOccupied,
        dueSoonCount,
        overdueCount,
        dueAlertTotalBalance,
        totalExpectedRent,
        collectedThisCycle,
        totalPendingBalance,
        pendingRequestsCount: pendingRequests.length,
      },
      dueAlerts,
      pendingRequests,
    },
    rooms: enrichedRooms,
    tenants,
    adminUsers,
  });
});

// ==================== DASHBOARD ====================

app.get('/api/dashboard', requireApprovedAdmin, async (req, res) => {
  const alertDays = Number(await getSetting('due_alert_days')) || 7;
  const today = getLocalTodayISO();

  const rooms = await queryAll('SELECT * FROM rooms ORDER BY room_number ASC');
  const activeTenantsRaw = await queryAll(
    `SELECT t.*, r.room_number, r.floor
     FROM tenants t
     JOIN rooms r ON r.id = t.room_id
     WHERE t.status = 'active'
     ORDER BY t.cycle_end_date ASC, t.name ASC`
  );

  const activeTenants = activeTenantsRaw.map((t) => enrichTenantWithRentStatus(t, alertDays, today));

  const dueAlerts = activeTenants.filter((t) => t.is_due_alert).sort((a, b) => a.days_left - b.days_left);

  const pendingRequests = isAdminRole(req.user)
    ? await queryAll(
        `SELECT id, name, phone, device_info, created_at
         FROM users
         WHERE status = 'pending'
         ORDER BY created_at DESC`
      )
    : [];

  const totalCapacity = rooms.reduce((sum, r) => sum + Number(r.capacity), 0);
  const totalOccupied = activeTenants.length;
  const totalExpectedRent = activeTenants.reduce((sum, t) => sum + t.rent_amount, 0);
  const collectedThisCycle = activeTenants.reduce((sum, t) => sum + t.paid_amount, 0);
  const totalPendingBalance = activeTenants.reduce((sum, t) => sum + t.balance_amount, 0);
  const dueSoonCount = dueAlerts.filter((t) => t.due_urgency === 'due_soon').length;
  const overdueCount = dueAlerts.filter((t) => t.due_urgency === 'overdue').length;
  const dueAlertTotalBalance = dueAlerts.reduce((sum, t) => sum + t.balance_amount, 0);

  res.json({
    today,
    alertDays,
    stats: {
      totalRooms: rooms.length,
      totalCapacity,
      totalOccupied,
      availableBeds: Math.max(0, totalCapacity - totalOccupied),
      activeTenants: totalOccupied,
      dueSoonCount,
      overdueCount,
      dueAlertTotalBalance,
      totalExpectedRent,
      collectedThisCycle,
      totalPendingBalance,
      pendingRequestsCount: pendingRequests.length,
    },
    dueAlerts,
    pendingRequests,
  });
});

// ==================== ROOMS ====================

app.get('/api/rooms', requireApprovedAdmin, async (_req, res) => {
  const alertDays = Number(await getSetting('due_alert_days')) || 7;
  const today = getLocalTodayISO();
  const rooms = await queryAll('SELECT * FROM rooms ORDER BY room_number ASC');
  const activeTenants = (
    await queryAll(
      `SELECT t.*, r.room_number
       FROM tenants t
       JOIN rooms r ON r.id = t.room_id
       WHERE t.status = 'active'
       ORDER BY t.name ASC`
    )
  ).map((t) => enrichTenantWithRentStatus(t, alertDays, today));

  const tenantsByRoom = new Map();
  for (const t of activeTenants) {
    if (!tenantsByRoom.has(t.room_id)) tenantsByRoom.set(t.room_id, []);
    tenantsByRoom.get(t.room_id).push(t);
  }

  const enrichedRooms = rooms.map((r) => {
    const residents = tenantsByRoom.get(r.id) || [];
    return {
      ...r,
      capacity: Number(r.capacity),
      default_rent: Number(r.default_rent) || 0,
      occupied_count: residents.length,
      available_beds: Math.max(0, Number(r.capacity) - residents.length),
      is_full: residents.length >= Number(r.capacity),
      residents,
    };
  });

  res.json({ rooms: enrichedRooms });
});

app.post('/api/rooms', requireAdminPrivilege, async (req, res) => {
  const roomNumber = String(req.body?.room_number || '').trim();
  const floor = String(req.body?.floor || '').trim();
  const capacity = Number(req.body?.capacity);
  const defaultRent = Number(req.body?.default_rent || 0);
  const notes = String(req.body?.notes || '').trim();

  if (!roomNumber) {
    return res.status(400).json({ error: 'Room number / name is required.' });
  }
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 30) {
    return res.status(400).json({ error: 'Room limit (capacity) must be a whole number between 1 and 30.' });
  }
  if (Number.isNaN(defaultRent) || defaultRent < 0) {
    return res.status(400).json({ error: 'Default rent cannot be negative.' });
  }

  const existing = await queryOne('SELECT id FROM rooms WHERE LOWER(room_number) = LOWER(?)', [roomNumber]);
  if (existing) {
    return res.status(409).json({ error: `Room "${roomNumber}" already exists.` });
  }

  const now = new Date().toISOString();
  const roomId = await insert(
    `INSERT INTO rooms (room_number, floor, capacity, default_rent, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [roomNumber, floor, capacity, defaultRent, notes, now]
  );

  const room = await queryOne('SELECT * FROM rooms WHERE id = ?', [roomId]);
  res.status(201).json({ room });
});

app.put('/api/rooms/:id', requireAdminPrivilege, async (req, res) => {
  const roomId = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM rooms WHERE id = ?', [roomId]);
  if (!existing) return res.status(404).json({ error: 'Room not found.' });

  const roomNumber = String(req.body?.room_number ?? existing.room_number).trim();
  const floor = String(req.body?.floor ?? existing.floor).trim();
  const capacity = Number(req.body?.capacity ?? existing.capacity);
  const defaultRent = Number(req.body?.default_rent ?? existing.default_rent);
  const notes = String(req.body?.notes ?? existing.notes).trim();

  if (!roomNumber) return res.status(400).json({ error: 'Room number is required.' });
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 30) {
    return res.status(400).json({ error: 'Room limit must be a whole number between 1 and 30.' });
  }
  if (Number.isNaN(defaultRent) || defaultRent < 0) {
    return res.status(400).json({ error: 'Default rent cannot be negative.' });
  }

  const duplicate = await queryOne('SELECT id FROM rooms WHERE LOWER(room_number) = LOWER(?) AND id != ?', [
    roomNumber,
    roomId,
  ]);
  if (duplicate) {
    return res.status(409).json({ error: `Room "${roomNumber}" already exists.` });
  }

  const occupiedRow = await queryOne("SELECT COUNT(*) AS count FROM tenants WHERE room_id = ? AND status = 'active'", [
    roomId,
  ]);
  const occupiedCount = Number(occupiedRow?.count || 0);
  if (capacity < occupiedCount) {
    return res.status(409).json({
      error: `Cannot reduce room limit to ${capacity} because ${occupiedCount} active person(s) are currently in this room.`,
    });
  }

  await execute('UPDATE rooms SET room_number = ?, floor = ?, capacity = ?, default_rent = ?, notes = ? WHERE id = ?', [
    roomNumber,
    floor,
    capacity,
    defaultRent,
    notes,
    roomId,
  ]);
  await syncRoommatesForRoom({ queryOne, queryAll, execute }, roomId);

  const updated = await queryOne('SELECT * FROM rooms WHERE id = ?', [roomId]);
  res.json({ room: updated });
});

app.delete('/api/rooms/:id', requireAdminPrivilege, async (req, res) => {
  const roomId = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM rooms WHERE id = ?', [roomId]);
  if (!existing) return res.status(404).json({ error: 'Room not found.' });

  const activeRow = await queryOne("SELECT COUNT(*) AS count FROM tenants WHERE room_id = ? AND status = 'active'", [
    roomId,
  ]);
  if (Number(activeRow?.count || 0) > 0) {
    return res.status(409).json({
      error: 'Cannot delete a room that has active residents. Move or vacate residents first.',
    });
  }

  const pastRow = await queryOne('SELECT COUNT(*) AS count FROM tenants WHERE room_id = ?', [roomId]);
  if (Number(pastRow?.count || 0) > 0) {
    return res.status(409).json({
      error: 'This room has vacated tenant history records. Delete vacated tenant records first if you want to remove the room.',
    });
  }

  await execute('DELETE FROM rooms WHERE id = ?', [roomId]);
  res.json({ deleted: true });
});

// ==================== TENANTS / PERSONS ====================

async function syncRoommatesForRoom(exec, roomId) {
  if (!roomId) return;
  const room = await exec.queryOne('SELECT room_number FROM rooms WHERE id = ?', [roomId]);
  if (!room) return;
  const active = await exec.queryAll(
    "SELECT id, name FROM tenants WHERE room_id = ? AND status = 'active' ORDER BY id ASC",
    [roomId]
  );
  for (const person of active) {
    const others = active.filter((p) => p.id !== person.id).map((p) => p.name);
    await exec.execute('UPDATE tenants SET room_number = ?, roommates = ? WHERE id = ?', [
      room.room_number,
      others.join(', '),
      person.id,
    ]);
  }
}

async function syncAllRoommates() {
  const needsSync = await queryOne(
    "SELECT 1 FROM tenants WHERE status = 'active' AND (room_number IS NULL OR room_number = '') LIMIT 1"
  );
  if (!needsSync) return;
  const rooms = await queryAll('SELECT id, room_number FROM rooms');
  for (const r of rooms) {
    await execute("UPDATE tenants SET room_number = ? WHERE room_id = ? AND (room_number IS NULL OR room_number = '')", [
      r.room_number,
      r.id,
    ]);
    await syncRoommatesForRoom({ queryOne, queryAll, execute }, r.id);
  }
}

app.get('/api/tenants', requireApprovedAdmin, async (req, res) => {
  const status = String(req.query.status || 'active');
  const roomId = req.query.roomId ? Number(req.query.roomId) : null;
  const alertDays = Number(await getSetting('due_alert_days')) || 7;
  const today = getLocalTodayISO();

  let sql = `
    SELECT t.*, r.room_number, r.floor,
           COALESCE(ps.total_paid_all_time, 0) AS total_paid_all_time,
           COALESCE(ps.payment_count, 0) AS payment_count
    FROM tenants t
    JOIN rooms r ON r.id = t.room_id
    LEFT JOIN (
      SELECT tenant_id, SUM(amount) AS total_paid_all_time, COUNT(*) AS payment_count
      FROM payments
      GROUP BY tenant_id
    ) ps ON ps.tenant_id = t.id
    WHERE 1=1
  `;
  const params = [];

  if (status === 'active' || status === 'vacated') {
    sql += ' AND t.status = ?';
    params.push(status);
  }
  if (roomId) {
    sql += ' AND t.room_id = ?';
    params.push(roomId);
  }

  sql += " ORDER BY CASE WHEN t.status = 'active' THEN 0 ELSE 1 END, t.cycle_end_date ASC, t.name ASC";
  const rows = await queryAll(sql, params);
  const tenants = rows.map((t) => enrichTenantWithRentStatus(t, alertDays, today));

  res.json({ tenants });
});

app.get('/api/tenants/:id', requireApprovedAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const alertDays = Number(await getSetting('due_alert_days')) || 7;
  const row = await queryOne(
    `SELECT t.*, r.room_number, r.floor
     FROM tenants t
     JOIN rooms r ON r.id = t.room_id
     WHERE t.id = ?`,
    [id]
  );

  if (!row) return res.status(404).json({ error: 'Person not found.' });

  const payments = await queryAll(
    `SELECT p.*, u.name AS recorded_by_name
     FROM payments p
     LEFT JOIN users u ON u.id = p.recorded_by
     WHERE p.tenant_id = ?
     ORDER BY p.payment_date DESC, p.id DESC`,
    [id]
  );

  res.json({
    tenant: enrichTenantWithRentStatus(row, alertDays),
    payments,
  });
});

app.post('/api/tenants', requireAdminPrivilege, async (req, res) => {
  const roomId = Number(req.body?.room_id);
  const name = String(req.body?.name || '').trim();
  const phone = normalizePhone(req.body?.phone);
  const emergencyContact = String(req.body?.emergency_contact || '').trim();
  const idProof = String(req.body?.id_proof || '').trim();
  const joiningDate = String(req.body?.joining_date || getLocalTodayISO()).trim();
  const cycleStartDate = String(req.body?.cycle_start_date || joiningDate).trim();
  const cycleEndDate = String(req.body?.cycle_end_date || addOneMonthISO(cycleStartDate)).trim();
  const rentAmount = Number(req.body?.rent_amount);
  const paidAmount = Number(req.body?.paid_amount || 0);
  const advanceAmount = Number(req.body?.advance_amount || 0);
  const notes = String(req.body?.notes || '').trim();
  const paymentMode = String(req.body?.payment_mode || 'UPI').trim();

  if (!roomId) return res.status(400).json({ error: 'Please select a room.' });
  if (name.length < 2) return res.status(400).json({ error: 'Person name is required.' });
  if (phone.length < 10) return res.status(400).json({ error: 'Valid 10-digit phone number is required.' });
  if (!parseISODate(joiningDate) || !parseISODate(cycleStartDate) || !parseISODate(cycleEndDate)) {
    return res.status(400).json({ error: 'Invalid date format. Expected YYYY-MM-DD.' });
  }
  if (cycleEndDate < cycleStartDate) {
    return res.status(400).json({ error: 'Rent end date cannot be earlier than start date.' });
  }
  if (Number.isNaN(rentAmount) || rentAmount < 0) {
    return res.status(400).json({ error: 'Rent amount must be 0 or more.' });
  }
  if (Number.isNaN(paidAmount) || paidAmount < 0) {
    return res.status(400).json({ error: 'Paid amount cannot be negative.' });
  }
  if (Number.isNaN(advanceAmount) || advanceAmount < 0) {
    return res.status(400).json({ error: 'Advance amount cannot be negative.' });
  }

  const result = await transaction(async (tx) => {
    const room = await tx.queryOne('SELECT * FROM rooms WHERE id = ?', [roomId]);
    if (!room) {
      return { error: 'Selected room does not exist.', statusCode: 404 };
    }
    const occRow = await tx.queryOne("SELECT COUNT(*) AS count FROM tenants WHERE room_id = ? AND status = 'active'", [
      roomId,
    ]);
    const occupied = Number(occRow?.count || 0);
    if (occupied >= Number(room.capacity)) {
      return {
        error: `Room ${room.room_number} is already full (${occupied}/${room.capacity} limit reached). Choose another room or increase room capacity.`,
        statusCode: 409,
      };
    }

    const now = new Date().toISOString();
    // If this person was previously vacated and is now being placed into a room again,
    // reactivate their record so room changes never appear as "Vacated".
    const existingVacated = await tx.queryOne(
      "SELECT * FROM tenants WHERE phone = ? AND status = 'vacated' ORDER BY id DESC LIMIT 1",
      [phone]
    );

    let tenantId;
    if (existingVacated) {
      tenantId = existingVacated.id;
      await tx.execute(
        `UPDATE tenants SET
          room_id = ?, room_number = ?, name = ?, emergency_contact = ?, id_proof = ?,
          joining_date = ?, rent_amount = ?, paid_amount = ?, cycle_start_date = ?, cycle_end_date = ?,
          advance_amount = ?, status = 'active', vacated_date = NULL, notes = ?, last_reminded_at = NULL, updated_at = ?
         WHERE id = ?`,
        [
          roomId,
          room.room_number,
          name,
          emergencyContact,
          idProof,
          joiningDate,
          rentAmount,
          paidAmount,
          cycleStartDate,
          cycleEndDate,
          advanceAmount,
          notes,
          now,
          tenantId,
        ]
      );
    } else {
      tenantId = await tx.insert(
        `INSERT INTO tenants (
          room_id, room_number, roommates, name, phone, emergency_contact, id_proof,
          joining_date, rent_amount, paid_amount, cycle_start_date, cycle_end_date,
          advance_amount, status, notes, created_at, updated_at
        ) VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
        [
          roomId,
          room.room_number,
          name,
          phone,
          emergencyContact,
          idProof,
          joiningDate,
          rentAmount,
          paidAmount,
          cycleStartDate,
          cycleEndDate,
          advanceAmount,
          notes,
          now,
          now,
        ]
      );
    }

    if (paidAmount > 0) {
      const pType = paidAmount >= rentAmount ? 'full' : 'partial';
      await tx.insert(
        `INSERT INTO payments (
          tenant_id, amount, payment_date, cycle_start_date, cycle_end_date,
          payment_type, mode, note, recorded_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tenantId,
          paidAmount,
          getLocalTodayISO(),
          cycleStartDate,
          cycleEndDate,
          pType,
          paymentMode,
          'Initial rent payment',
          req.user.id,
          now,
        ]
      );
    }

    await syncRoommatesForRoom(tx, roomId);

    const created = await tx.queryOne(
      'SELECT t.*, r.room_number, r.floor FROM tenants t JOIN rooms r ON r.id = t.room_id WHERE t.id = ?',
      [tenantId]
    );
    return { tenant: created };
  });

  if (result.error) {
    return res.status(result.statusCode).json({ error: result.error });
  }

  const alertDays = Number(await getSetting('due_alert_days')) || 7;
  res.status(201).json({ tenant: enrichTenantWithRentStatus(result.tenant, alertDays) });
});

app.put('/api/tenants/:id', requireAdminPrivilege, async (req, res) => {
  const tenantId = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM tenants WHERE id = ?', [tenantId]);
  if (!existing) return res.status(404).json({ error: 'Person not found.' });

  const roomId = Number(req.body?.room_id ?? existing.room_id);
  const name = String(req.body?.name ?? existing.name).trim();
  const phone = normalizePhone(req.body?.phone ?? existing.phone);
  const emergencyContact = String(req.body?.emergency_contact ?? existing.emergency_contact).trim();
  const idProof = String(req.body?.id_proof ?? existing.id_proof).trim();
  const joiningDate = String(req.body?.joining_date ?? existing.joining_date).trim();
  const cycleStartDate = String(req.body?.cycle_start_date ?? existing.cycle_start_date).trim();
  const cycleEndDate = String(req.body?.cycle_end_date ?? existing.cycle_end_date).trim();
  const rentAmount = Number(req.body?.rent_amount ?? existing.rent_amount);
  const paidAmount = Number(req.body?.paid_amount ?? existing.paid_amount);
  const advanceAmount = Number(req.body?.advance_amount ?? existing.advance_amount);
  const notes = String(req.body?.notes ?? existing.notes).trim();

  if (name.length < 2) return res.status(400).json({ error: 'Person name is required.' });
  if (phone.length < 10) return res.status(400).json({ error: 'Valid 10-digit phone number is required.' });
  if (!parseISODate(joiningDate) || !parseISODate(cycleStartDate) || !parseISODate(cycleEndDate)) {
    return res.status(400).json({ error: 'Invalid date format. Expected YYYY-MM-DD.' });
  }
  if (cycleEndDate < cycleStartDate) {
    return res.status(400).json({ error: 'Rent end date cannot be earlier than start date.' });
  }
  if (
    Number.isNaN(rentAmount) ||
    rentAmount < 0 ||
    Number.isNaN(paidAmount) ||
    paidAmount < 0 ||
    Number.isNaN(advanceAmount) ||
    advanceAmount < 0
  ) {
    return res.status(400).json({ error: 'Rent, paid, and advance amounts cannot be negative.' });
  }

  const result = await transaction(async (tx) => {
    const room = await tx.queryOne('SELECT * FROM rooms WHERE id = ?', [roomId]);
    if (!room) return { error: 'Selected room does not exist.', statusCode: 404 };

    if (existing.status === 'active' && roomId !== existing.room_id) {
      const occRow = await tx.queryOne("SELECT COUNT(*) AS count FROM tenants WHERE room_id = ? AND status = 'active'", [
        roomId,
      ]);
      const occupied = Number(occRow?.count || 0);
      if (occupied >= Number(room.capacity)) {
        return {
          error: `Room ${room.room_number} is already full (${occupied}/${room.capacity} limit reached).`,
          statusCode: 409,
        };
      }
    }

    const now = new Date().toISOString();
    await tx.execute(
      `UPDATE tenants SET
        room_id = ?, room_number = ?, name = ?, phone = ?, emergency_contact = ?, id_proof = ?,
        joining_date = ?, rent_amount = ?, paid_amount = ?, cycle_start_date = ?, cycle_end_date = ?,
        advance_amount = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      [
        roomId,
        room.room_number,
        name,
        phone,
        emergencyContact,
        idProof,
        joiningDate,
        rentAmount,
        paidAmount,
        cycleStartDate,
        cycleEndDate,
        advanceAmount,
        notes,
        now,
        tenantId,
      ]
    );

    if (existing.room_id !== roomId) {
      await syncRoommatesForRoom(tx, existing.room_id);
    }
    await syncRoommatesForRoom(tx, roomId);

    const updated = await tx.queryOne(
      'SELECT t.*, r.room_number, r.floor FROM tenants t JOIN rooms r ON r.id = t.room_id WHERE t.id = ?',
      [tenantId]
    );
    return { tenant: updated };
  });

  if (result.error) return res.status(result.statusCode).json({ error: result.error });

  const alertDays = Number(await getSetting('due_alert_days')) || 7;
  res.json({ tenant: enrichTenantWithRentStatus(result.tenant, alertDays) });
});

app.post('/api/tenants/:id/move', requireAdminPrivilege, async (req, res) => {
  const tenantId = Number(req.params.id);
  const targetRoomId = Number(req.body?.room_id);
  if (!targetRoomId) return res.status(400).json({ error: 'Select a target room.' });

  const result = await transaction(async (tx) => {
    const existing = await tx.queryOne('SELECT * FROM tenants WHERE id = ?', [tenantId]);
    if (!existing) return { error: 'Person not found.', statusCode: 404 };
    if (existing.room_id === targetRoomId) {
      return { error: 'Person is already in this room.', statusCode: 400 };
    }

    const targetRoom = await tx.queryOne('SELECT * FROM rooms WHERE id = ?', [targetRoomId]);
    if (!targetRoom) return { error: 'Target room not found.', statusCode: 404 };

    const occRow = await tx.queryOne("SELECT COUNT(*) AS count FROM tenants WHERE room_id = ? AND status = 'active'", [
      targetRoomId,
    ]);
    const occupied = Number(occRow?.count || 0);
    if (occupied >= Number(targetRoom.capacity)) {
      return {
        error: `Room ${targetRoom.room_number} is already full (${occupied}/${targetRoom.capacity}).`,
        statusCode: 409,
      };
    }

    const oldRoomId = existing.room_id;
    const now = new Date().toISOString();
    await tx.execute(
      "UPDATE tenants SET room_id = ?, room_number = ?, status = 'active', vacated_date = NULL, updated_at = ? WHERE id = ?",
      [targetRoomId, targetRoom.room_number, now, tenantId]
    );

    await syncRoommatesForRoom(tx, oldRoomId);
    await syncRoommatesForRoom(tx, targetRoomId);

    const updated = await tx.queryOne(
      'SELECT t.*, r.room_number, r.floor FROM tenants t JOIN rooms r ON r.id = t.room_id WHERE t.id = ?',
      [tenantId]
    );
    return { tenant: updated };
  });

  if (result.error) return res.status(result.statusCode).json({ error: result.error });
  const alertDays = Number(await getSetting('due_alert_days')) || 7;
  res.json({ tenant: enrichTenantWithRentStatus(result.tenant, alertDays) });
});

app.delete('/api/tenants/vacated', requireAdminPrivilege, async (_req, res) => {
  const info = await execute("DELETE FROM tenants WHERE status = 'vacated'");
  res.json({ deletedCount: info.changes || 0 });
});

app.post('/api/tenants/:id/vacate', requireAdminPrivilege, async (req, res) => {
  const tenantId = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM tenants WHERE id = ?', [tenantId]);
  if (!existing) return res.status(404).json({ error: 'Person not found.' });

  const vacatedDate = String(req.body?.vacated_date || getLocalTodayISO()).trim();
  if (!parseISODate(vacatedDate)) return res.status(400).json({ error: 'Invalid vacated date.' });

  const now = new Date().toISOString();
  await execute("UPDATE tenants SET status = 'vacated', vacated_date = ?, updated_at = ? WHERE id = ?", [
    vacatedDate,
    now,
    tenantId,
  ]);
  await syncRoommatesForRoom({ queryOne, queryAll, execute }, existing.room_id);

  const updated = await queryOne(
    'SELECT t.*, r.room_number, r.floor FROM tenants t JOIN rooms r ON r.id = t.room_id WHERE t.id = ?',
    [tenantId]
  );
  const alertDays = Number(await getSetting('due_alert_days')) || 7;
  res.json({ tenant: enrichTenantWithRentStatus(updated, alertDays) });
});

app.post('/api/tenants/:id/reactivate', requireAdminPrivilege, async (req, res) => {
  const tenantId = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM tenants WHERE id = ?', [tenantId]);
  if (!existing) return res.status(404).json({ error: 'Person not found.' });

  const roomId = Number(req.body?.room_id ?? existing.room_id);
  const result = await transaction(async (tx) => {
    const room = await tx.queryOne('SELECT * FROM rooms WHERE id = ?', [roomId]);
    if (!room) return { error: 'Selected room does not exist.', statusCode: 404 };

    const occRow = await tx.queryOne("SELECT COUNT(*) AS count FROM tenants WHERE room_id = ? AND status = 'active'", [
      roomId,
    ]);
    const occupied = Number(occRow?.count || 0);
    if (occupied >= Number(room.capacity)) {
      return { error: `Room ${room.room_number} is full (${occupied}/${room.capacity}).`, statusCode: 409 };
    }

    const now = new Date().toISOString();
    await tx.execute(
      "UPDATE tenants SET room_id = ?, room_number = ?, status = 'active', vacated_date = NULL, updated_at = ? WHERE id = ?",
      [roomId, room.room_number, now, tenantId]
    );
    await syncRoommatesForRoom(tx, roomId);
    const updated = await tx.queryOne(
      'SELECT t.*, r.room_number, r.floor FROM tenants t JOIN rooms r ON r.id = t.room_id WHERE t.id = ?',
      [tenantId]
    );
    return { tenant: updated };
  });

  if (result.error) return res.status(result.statusCode).json({ error: result.error });
  const alertDays = Number(await getSetting('due_alert_days')) || 7;
  res.json({ tenant: enrichTenantWithRentStatus(result.tenant, alertDays) });
});

app.delete('/api/tenants/:id', requireAdminPrivilege, async (req, res) => {
  const tenantId = Number(req.params.id);
  const existing = await queryOne('SELECT room_id FROM tenants WHERE id = ?', [tenantId]);
  if (!existing) return res.status(404).json({ error: 'Person not found.' });
  await execute('DELETE FROM tenants WHERE id = ?', [tenantId]);
  await syncRoommatesForRoom({ queryOne, queryAll, execute }, existing.room_id);
  res.json({ deleted: true });
});

// ==================== PAYMENTS & RENT PERIODS ====================

app.post('/api/tenants/:id/payments', requireAdminPrivilege, async (req, res) => {
  const tenantId = Number(req.params.id);
  const amount = Number(req.body?.amount);
  const paymentDate = String(req.body?.payment_date || getLocalTodayISO()).trim();
  const mode = String(req.body?.mode || 'UPI').trim();
  const note = String(req.body?.note || '').trim();

  if (Number.isNaN(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Payment amount must be greater than 0.' });
  }
  if (!parseISODate(paymentDate)) {
    return res.status(400).json({ error: 'Invalid payment date.' });
  }

  const result = await transaction(async (tx) => {
    const tenant = await tx.queryOne('SELECT * FROM tenants WHERE id = ?', [tenantId]);
    if (!tenant) return { error: 'Person not found.', statusCode: 404 };

    const newPaid = Math.round((Number(tenant.paid_amount) + amount) * 100) / 100;
    const paymentType = newPaid >= Number(tenant.rent_amount) ? 'full' : 'partial';
    const now = new Date().toISOString();

    await tx.execute('UPDATE tenants SET paid_amount = ?, updated_at = ? WHERE id = ?', [newPaid, now, tenantId]);
    await tx.insert(
      `INSERT INTO payments (
        tenant_id, amount, payment_date, cycle_start_date, cycle_end_date,
        payment_type, mode, note, recorded_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tenantId,
        amount,
        paymentDate,
        tenant.cycle_start_date,
        tenant.cycle_end_date,
        paymentType,
        mode,
        note,
        req.user.id,
        now,
      ]
    );

    const updated = await tx.queryOne(
      'SELECT t.*, r.room_number, r.floor FROM tenants t JOIN rooms r ON r.id = t.room_id WHERE t.id = ?',
      [tenantId]
    );
    const payments = await tx.queryAll(
      `SELECT p.*, u.name AS recorded_by_name
       FROM payments p LEFT JOIN users u ON u.id = p.recorded_by
       WHERE p.tenant_id = ? ORDER BY p.payment_date DESC, p.id DESC`,
      [tenantId]
    );

    return { tenant: updated, payments };
  });

  if (result.error) return res.status(result.statusCode).json({ error: result.error });
  const alertDays = Number(await getSetting('due_alert_days')) || 7;
  res.status(201).json({
    tenant: enrichTenantWithRentStatus(result.tenant, alertDays),
    payments: result.payments,
  });
});

app.put('/api/tenants/:id/paid-amount', requireAdminPrivilege, async (req, res) => {
  const tenantId = Number(req.params.id);
  const newPaid = Number(req.body?.paid_amount);
  const newRent = req.body?.rent_amount !== undefined ? Number(req.body.rent_amount) : undefined;
  const mode = String(req.body?.mode || 'UPI').trim();
  const note = String(req.body?.note || '').trim();

  if (Number.isNaN(newPaid) || newPaid < 0) {
    return res.status(400).json({ error: 'Paid amount must be 0 or more.' });
  }
  if (newRent !== undefined && (Number.isNaN(newRent) || newRent < 0)) {
    return res.status(400).json({ error: 'Rent amount must be 0 or more.' });
  }

  const result = await transaction(async (tx) => {
    const tenant = await tx.queryOne('SELECT * FROM tenants WHERE id = ?', [tenantId]);
    if (!tenant) return { error: 'Person not found.', statusCode: 404 };

    const effectiveRent = newRent !== undefined ? newRent : Number(tenant.rent_amount);
    const delta = Math.round((newPaid - Number(tenant.paid_amount)) * 100) / 100;
    const now = new Date().toISOString();

    await tx.execute('UPDATE tenants SET paid_amount = ?, rent_amount = ?, updated_at = ? WHERE id = ?', [
      newPaid,
      effectiveRent,
      now,
      tenantId,
    ]);

    if (delta !== 0) {
      const pType = newPaid >= effectiveRent ? 'full' : newPaid === 0 ? 'adjustment' : 'partial';
      await tx.insert(
        `INSERT INTO payments (
          tenant_id, amount, payment_date, cycle_start_date, cycle_end_date,
          payment_type, mode, note, recorded_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tenantId,
          delta,
          getLocalTodayISO(),
          tenant.cycle_start_date,
          tenant.cycle_end_date,
          pType,
          mode,
          note || (delta > 0 ? 'Updated paid amount' : 'Edited / reduced paid amount'),
          req.user.id,
          now,
        ]
      );
    }

    const updated = await tx.queryOne(
      'SELECT t.*, r.room_number, r.floor FROM tenants t JOIN rooms r ON r.id = t.room_id WHERE t.id = ?',
      [tenantId]
    );
    const payments = await tx.queryAll(
      `SELECT p.*, u.name AS recorded_by_name
       FROM payments p LEFT JOIN users u ON u.id = p.recorded_by
       WHERE p.tenant_id = ? ORDER BY p.payment_date DESC, p.id DESC`,
      [tenantId]
    );

    return { tenant: updated, payments };
  });

  if (result.error) return res.status(result.statusCode).json({ error: result.error });
  const alertDays = Number(await getSetting('due_alert_days')) || 7;
  res.json({
    tenant: enrichTenantWithRentStatus(result.tenant, alertDays),
    payments: result.payments,
  });
});

app.post('/api/tenants/:id/next-cycle', requireAdminPrivilege, async (req, res) => {
  const tenantId = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM tenants WHERE id = ?', [tenantId]);
  if (!existing) return res.status(404).json({ error: 'Person not found.' });

  const nextStart = String(req.body?.cycle_start_date || existing.cycle_end_date).trim();
  const nextEnd = String(req.body?.cycle_end_date || addOneMonthISO(nextStart)).trim();
  const rentAmount =
    req.body?.rent_amount !== undefined ? Number(req.body.rent_amount) : Number(existing.rent_amount);

  if (!parseISODate(nextStart) || !parseISODate(nextEnd) || nextEnd < nextStart) {
    return res.status(400).json({ error: 'Valid next month start and end dates are required.' });
  }
  if (Number.isNaN(rentAmount) || rentAmount < 0) {
    return res.status(400).json({ error: 'Rent amount cannot be negative.' });
  }

  const now = new Date().toISOString();
  await execute(
    `UPDATE tenants
     SET cycle_start_date = ?, cycle_end_date = ?, rent_amount = ?, paid_amount = 0, last_reminded_at = NULL, updated_at = ?
     WHERE id = ?`,
    [nextStart, nextEnd, rentAmount, now, tenantId]
  );

  const updated = await queryOne(
    'SELECT t.*, r.room_number, r.floor FROM tenants t JOIN rooms r ON r.id = t.room_id WHERE t.id = ?',
    [tenantId]
  );
  const alertDays = Number(await getSetting('due_alert_days')) || 7;
  res.json({ tenant: enrichTenantWithRentStatus(updated, alertDays) });
});

app.post('/api/tenants/:id/reminded', requireAdminPrivilege, async (req, res) => {
  const tenantId = Number(req.params.id);
  const now = new Date().toISOString();
  const info = await execute('UPDATE tenants SET last_reminded_at = ?, updated_at = ? WHERE id = ?', [
    now,
    now,
    tenantId,
  ]);
  if (info.changes === 0) return res.status(404).json({ error: 'Person not found.' });
  res.json({ last_reminded_at: now });
});

// ==================== STATIC FRONTEND ====================

app.get('/favicon.ico', (_req, res) => res.status(204).end());

const distDir = path.join(__dirname, '..', 'dist');
if (!process.env.VERCEL && fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use((err, _req, res, _next) => {
  console.error('Unhandled server error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

export default app;
