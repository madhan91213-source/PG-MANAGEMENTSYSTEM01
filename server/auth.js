import crypto from 'node:crypto';
import { getSetting, queryOne } from './db.js';

export function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(pin), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPin(pin, storedHash) {
  const [salt, originalHex] = String(storedHash || '').split(':');
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(String(pin), salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

let cachedAuthSecret = null;

async function getAuthSecret() {
  if (cachedAuthSecret) return cachedAuthSecret;
  cachedAuthSecret = await getSetting('auth_secret');
  return cachedAuthSecret;
}

export async function signToken(payload) {
  const secret = await getAuthSecret();
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({
      ...payload,
      iat: Date.now(),
      exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
    })
  ).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

export async function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const secret = await getAuthSecret();
  const expectedSig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    role: user.role,
    status: user.status,
    device_info: user.device_info,
    created_at: user.created_at,
    reviewed_at: user.reviewed_at,
  };
}

async function authenticateRequest(req, res) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const payload = await verifyToken(token);
  if (!payload || !payload.userId) {
    res.status(401).json({ error: 'Authentication required' });
    return null;
  }
  const user = await queryOne('SELECT * FROM users WHERE id = ?', [payload.userId]);
  if (!user) {
    res.status(401).json({ error: 'Account not found' });
    return null;
  }
  if (user.status === 'revoked') {
    res.status(401).json({
      error: 'Your access was revoked by the Admin.',
      accountStatus: 'revoked',
      revoked: true,
    });
    return null;
  }
  req.user = user;
  return user;
}

export async function requireAuth(req, res, next) {
  try {
    const user = await authenticateRequest(req, res);
    if (user) next();
  } catch (err) {
    next(err);
  }
}

export function isAdminRole(user) {
  return Boolean(user && (user.role === 'super_admin' || user.role === 'admin'));
}

export async function requireApprovedAdmin(req, res, next) {
  try {
    const user = await authenticateRequest(req, res);
    if (!user) return;
    if (user.status !== 'approved') {
      return res.status(403).json({
        error: 'Account approval pending or denied',
        accountStatus: user.status,
      });
    }
    next();
  } catch (err) {
    next(err);
  }
}

export async function requireAdminPrivilege(req, res, next) {
  try {
    const user = await authenticateRequest(req, res);
    if (!user) return;
    if (user.status !== 'approved') {
      return res.status(403).json({
        error: 'Account approval pending or denied',
        accountStatus: user.status,
      });
    }
    if (!isAdminRole(user)) {
      return res.status(403).json({
        error: 'View-only account: Only Admins can add, edit, or delete records.',
      });
    }
    next();
  } catch (err) {
    next(err);
  }
}

export async function requirePrimaryOwner(req, res, next) {
  try {
    const user = await authenticateRequest(req, res);
    if (!user) return;
    if (user.status !== 'approved') {
      return res.status(403).json({
        error: 'Account approval pending or denied',
        accountStatus: user.status,
      });
    }
    if (user.role !== 'super_admin') {
      return res.status(403).json({
        error: 'Only the Primary Admin can manage Admin roles.',
      });
    }
    next();
  } catch (err) {
    next(err);
  }
}
