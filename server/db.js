import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rawDatabaseUrl = process.env.DB_PATH ? '' : (process.env.DATABASE_URL || '').trim();
// Supabase Session Pooler (:5432) caps at 15 total clients across Vercel lambdas + local.
// Auto-route pooler URLs to Transaction Mode (:6543) so serverless & local never hit EMAXCONNSESSION.
const databaseUrl = rawDatabaseUrl.includes('.pooler.supabase.com:5432/')
  ? rawDatabaseUrl.replace('.pooler.supabase.com:5432/', '.pooler.supabase.com:6543/')
  : rawDatabaseUrl;
export const isPostgres = Boolean(databaseUrl);

let pool = null;
let sqliteDb = null;
let cachedSettings = null;

export function invalidateSettingsCache() {
  cachedSettings = null;
}

function toPgSql(sql) {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

function createSqliteExecutor(dbConn) {
  return {
    async queryAll(sql, params = []) {
      return dbConn.prepare(sql).all(...params);
    },
    async queryOne(sql, params = []) {
      return dbConn.prepare(sql).get(...params) || null;
    },
    async execute(sql, params = []) {
      const info = dbConn.prepare(sql).run(...params);
      return { changes: Number(info.changes || 0), lastInsertId: Number(info.lastInsertRowid || 0) };
    },
    async insert(sql, params = []) {
      const info = dbConn.prepare(sql).run(...params);
      return Number(info.lastInsertRowid);
    },
  };
}

function createPgExecutor(client, retryOnPoolExhausted = false) {
  const runQuery = async (sql, params = []) => {
    const pgSql = toPgSql(sql);
    let lastErr;
    const maxAttempts = retryOnPoolExhausted ? 3 : 1;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        return await client.query(pgSql, params);
      } catch (err) {
        lastErr = err;
        const transient =
          err?.code === 'XX000' ||
          err?.code === 'ECONNRESET' ||
          /max clients reached|ECONNRESET/i.test(err?.message || '');
        if (!transient || attempt === maxAttempts - 1) throw err;
        await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
      }
    }
    throw lastErr;
  };
  return {
    async queryAll(sql, params = []) {
      const res = await runQuery(sql, params);
      return res.rows;
    },
    async queryOne(sql, params = []) {
      const res = await runQuery(sql, params);
      return res.rows[0] || null;
    },
    async execute(sql, params = []) {
      const res = await runQuery(sql, params);
      return { changes: Number(res.rowCount || 0), lastInsertId: 0 };
    },
    async insert(sql, params = []) {
      const withReturning = /\bRETURNING\b/i.test(sql) ? sql : `${sql.trim().replace(/;$/, '')} RETURNING id`;
      const res = await runQuery(withReturning, params);
      return Number(res.rows[0]?.id);
    },
  };
}

let rootExecutor = null;

export async function initDatabase() {
  if (rootExecutor) return;

  if (isPostgres) {
    pool = new pg.Pool({
      connectionString: databaseUrl,
      ssl: { rejectUnauthorized: false },
      max: process.env.VERCEL ? 2 : 5,
      idleTimeoutMillis: 2000,
      connectionTimeoutMillis: 10000,
      allowExitOnIdle: true,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    });
    pool.on('error', (err) => {
      console.error('PostgreSQL idle client error (handled):', err.message);
    });
    const client = await pool.connect();
    try {
      const checkRes = await client.query(
        "SELECT to_regclass('public.tenants') AS tbl, EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name = 'tenants' AND column_name = 'roommates') AS has_cols"
      );
      const schemaReady = Boolean(checkRes.rows[0]?.tbl && checkRes.rows[0]?.has_cols);
      if (!schemaReady) {
        await client.query(`
        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS users (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          phone TEXT NOT NULL UNIQUE,
          pin_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'admin',
          status TEXT NOT NULL DEFAULT 'pending',
          device_info TEXT DEFAULT '',
          created_at TEXT NOT NULL,
          reviewed_at TEXT,
          reviewed_by INTEGER
        );

        CREATE TABLE IF NOT EXISTS rooms (
          id SERIAL PRIMARY KEY,
          room_number TEXT NOT NULL UNIQUE,
          floor TEXT DEFAULT '',
          capacity INTEGER NOT NULL CHECK(capacity >= 1),
          default_rent DOUBLE PRECISION NOT NULL DEFAULT 0,
          notes TEXT DEFAULT '',
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tenants (
          id SERIAL PRIMARY KEY,
          room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
          room_number TEXT DEFAULT '',
          roommates TEXT DEFAULT '',
          name TEXT NOT NULL,
          phone TEXT NOT NULL,
          emergency_contact TEXT DEFAULT '',
          id_proof TEXT DEFAULT '',
          joining_date TEXT NOT NULL,
          rent_amount DOUBLE PRECISION NOT NULL CHECK(rent_amount >= 0),
          paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK(paid_amount >= 0),
          cycle_start_date TEXT NOT NULL,
          cycle_end_date TEXT NOT NULL,
          advance_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'active',
          vacated_date TEXT,
          notes TEXT DEFAULT '',
          last_reminded_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS payments (
          id SERIAL PRIMARY KEY,
          tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
          amount DOUBLE PRECISION NOT NULL,
          payment_date TEXT NOT NULL,
          cycle_start_date TEXT NOT NULL,
          cycle_end_date TEXT NOT NULL,
          payment_type TEXT NOT NULL DEFAULT 'partial',
          mode TEXT NOT NULL DEFAULT 'UPI',
          note TEXT DEFAULT '',
          recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL
        );

        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS room_number TEXT DEFAULT '';
        ALTER TABLE tenants ADD COLUMN IF NOT EXISTS roommates TEXT DEFAULT '';

        ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
        ALTER TABLE users ENABLE ROW LEVEL SECURITY;
        ALTER TABLE rooms ENABLE ROW LEVEL SECURITY;
        ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
        ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
      `);
      }
    } finally {
      client.release();
    }
    rootExecutor = createPgExecutor(pool, true);
  } else {
    if (process.env.VERCEL && !process.env.DB_PATH) {
      throw new Error(
        'DATABASE_URL environment variable is not set on Vercel. Add your Supabase DATABASE_URL in Vercel Project Settings -> Environment Variables and redeploy.'
      );
    }
    const { DatabaseSync } = await import('node:sqlite');
    const dataDir = path.join(__dirname, '..', 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const dbPath = process.env.DB_PATH || path.join(dataDir, 'pg-manager.sqlite');
    sqliteDb = new DatabaseSync(dbPath);
    sqliteDb.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        phone TEXT NOT NULL UNIQUE,
        pin_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'admin',
        status TEXT NOT NULL DEFAULT 'pending',
        device_info TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        reviewed_at TEXT,
        reviewed_by INTEGER
      );

      CREATE TABLE IF NOT EXISTS rooms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_number TEXT NOT NULL UNIQUE,
        floor TEXT DEFAULT '',
        capacity INTEGER NOT NULL CHECK(capacity >= 1),
        default_rent REAL NOT NULL DEFAULT 0,
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tenants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
        room_number TEXT DEFAULT '',
        roommates TEXT DEFAULT '',
        name TEXT NOT NULL,
        phone TEXT NOT NULL,
        emergency_contact TEXT DEFAULT '',
        id_proof TEXT DEFAULT '',
        joining_date TEXT NOT NULL,
        rent_amount REAL NOT NULL CHECK(rent_amount >= 0),
        paid_amount REAL NOT NULL DEFAULT 0 CHECK(paid_amount >= 0),
        cycle_start_date TEXT NOT NULL,
        cycle_end_date TEXT NOT NULL,
        advance_amount REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'active',
        vacated_date TEXT,
        notes TEXT DEFAULT '',
        last_reminded_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        amount REAL NOT NULL,
        payment_date TEXT NOT NULL,
        cycle_start_date TEXT NOT NULL,
        cycle_end_date TEXT NOT NULL,
        payment_type TEXT NOT NULL DEFAULT 'partial',
        mode TEXT NOT NULL DEFAULT 'UPI',
        note TEXT DEFAULT '',
        recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL
      );
    `);
    const cols = sqliteDb.prepare('PRAGMA table_info(tenants)').all().map((c) => c.name);
    if (!cols.includes('room_number')) {
      sqliteDb.exec("ALTER TABLE tenants ADD COLUMN room_number TEXT DEFAULT ''");
    }
    if (!cols.includes('roommates')) {
      sqliteDb.exec("ALTER TABLE tenants ADD COLUMN roommates TEXT DEFAULT ''");
    }
    rootExecutor = createSqliteExecutor(sqliteDb);
  }

  const defaultSettings = {
    pg_name: 'RENTMATE',
    due_alert_days: '7',
    whatsapp_mode: 'auto',
    whatsapp_group_link: '',
    whatsapp_template:
      'Hi {{name}}, your PG rent for Room {{room}} ({{start_date}} to {{end_date}}) is due. Total: ₹{{rent}}, Paid: ₹{{paid}}, Balance Due: ₹{{balance}}. Please pay by {{end_date}}. Thank you!',
    auth_secret: crypto.randomBytes(32).toString('hex'),
  };

  const existingRows = await rootExecutor.queryAll('SELECT key, value FROM settings');
  const nextCache = {};
  for (const r of existingRows) {
    nextCache[r.key] = r.value;
  }

  for (const [k, v] of Object.entries(defaultSettings)) {
    if (nextCache[k] === undefined) {
      await rootExecutor.execute(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING',
        [k, v]
      );
      nextCache[k] = String(v);
    }
  }
  cachedSettings = nextCache;
}

export function queryAll(sql, params = []) {
  return rootExecutor.queryAll(sql, params);
}

export function queryOne(sql, params = []) {
  return rootExecutor.queryOne(sql, params);
}

export function execute(sql, params = []) {
  return rootExecutor.execute(sql, params);
}

export function insert(sql, params = []) {
  return rootExecutor.insert(sql, params);
}

export async function transaction(fn) {
  if (isPostgres) {
    const client = await pool.connect();
    const onClientError = (err) => {
      console.error('PostgreSQL transaction client error:', err.message);
    };
    client.on('error', onClientError);
    const txExec = createPgExecutor(client);
    try {
      await client.query('BEGIN');
      const result = await fn(txExec);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    } finally {
      client.off('error', onClientError);
      client.release();
    }
  } else {
    const txExec = createSqliteExecutor(sqliteDb);
    sqliteDb.exec('BEGIN IMMEDIATE');
    try {
      const result = await fn(txExec);
      sqliteDb.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        sqliteDb.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }
}

async function ensureSettingsCache() {
  if (cachedSettings) return cachedSettings;
  const rows = await queryAll('SELECT key, value FROM settings');
  const next = {};
  for (const r of rows) {
    next[r.key] = r.value;
  }
  cachedSettings = next;
  return cachedSettings;
}

export async function getSetting(key) {
  const map = await ensureSettingsCache();
  return map[key] ?? null;
}

export async function setSetting(key, value) {
  const valStr = String(value);
  await execute(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    [key, valStr]
  );
  if (cachedSettings) {
    cachedSettings[key] = valStr;
  }
}

export async function getAllSettings() {
  const map = await ensureSettingsCache();
  const result = {};
  for (const [k, v] of Object.entries(map)) {
    if (k !== 'auth_secret' && k !== 'access_pin_hash') {
      result[k] = v;
    }
  }
  return result;
}

export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}
