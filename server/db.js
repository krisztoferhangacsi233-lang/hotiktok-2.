import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DATA_DIR = process.env.DATA_DIR || path.join(path.dirname(__dirname), 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

let dialect = 'sqlite';
let pool = null;
let sqlite = null;
let saveTimer = null;
let sqlJsDir = '';

export function getDialect() {
  return dialect;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    bio TEXT NOT NULL DEFAULT '',
    avatar_url TEXT,
    role TEXT NOT NULL DEFAULT 'user',
    banned INTEGER NOT NULL DEFAULT 0,
    totp_secret TEXT,
    totp_enabled INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_login_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS follows (
    follower_id TEXT NOT NULL,
    following_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (follower_id, following_id)
  )`,
  `CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'video',
    media_url TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    views INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS likes (
    user_id TEXT NOT NULL,
    post_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, post_id)
  )`,
  `CREATE TABLE IF NOT EXISTS live_streams (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'live',
    viewer_peak INTEGER NOT NULL DEFAULT 0,
    likes INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL,
    ended_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS live_messages (
    id TEXT PRIMARY KEY,
    stream_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    from_id TEXT NOT NULL,
    to_id TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL,
    read_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    actor_id TEXT,
    entity_id TEXT,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL,
    read_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY,
    reporter_id TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL,
    handled_by TEXT,
    handled_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS security_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    action TEXT NOT NULL,
    ip TEXT,
    user_agent TEXT,
    meta TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS uploads (
    id TEXT PRIMARY KEY,
    owner_id TEXT,
    url TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    backend TEXT NOT NULL DEFAULT 'local',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_posts_created ON posts (created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_posts_user ON posts (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_likes_post ON likes (post_id)`,
  `CREATE INDEX IF NOT EXISTS idx_messages_from ON messages (from_id)`,
  `CREATE INDEX IF NOT EXISTS idx_messages_to ON messages (to_id)`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_follows_following ON follows (following_id)`,
  `CREATE INDEX IF NOT EXISTS idx_live_status ON live_streams (status)`,
];

function locateSqlJsDir() {
  try {
    return path.dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
  } catch {
    return path.join(process.cwd(), 'node_modules', 'sql.js', 'dist');
  }
}

function toPg(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

function normalize(params) {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

export async function initDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });

  const url = (process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || '').trim();
  if (url) {
    const { default: pg } = await import('pg');
    const local = /localhost|127\.0\.0\.1/.test(url);
    // Kötött időkorlátok: elérhetetlen adatbázis esetén az indulás nem akadhat el,
    // mert akkor a szerver soha nem kezd el figyelni a PORT-on.
    pool = new pg.Pool({
      connectionString: url,
      max: 8,
      ssl: local ? false : { rejectUnauthorized: false },
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      statement_timeout: 15000,
      query_timeout: 15000,
      application_name: 'hotiktok',
    });
    pool.on('error', (error) => {
      console.error('[HOTIKTOK] PostgreSQL kapcsolathiba:', error?.message || error);
    });
    let host = 'ismeretlen hoszt';
    try {
      host = new URL(url).host;
    } catch {
      /* a hoszt csak a naplózáshoz kell */
    }
    try {
      await pool.query('SELECT 1');
    } catch (error) {
      console.error(
        `[HOTIKTOK] A PostgreSQL nem elérhető (${host}): ${error?.message || error}. ` +
          'Ellenőrizd a DATABASE_URL-t és a Supabase-projekt állapotát.',
      );
      throw error;
    }
    dialect = 'pg';
    for (const stmt of SCHEMA) await pool.query(stmt);
    console.log(`[HOTIKTOK] PostgreSQL kapcsolat rendben (${host}).`);
    return dialect;
  }

  const { default: initSqlJs } = await import('sql.js');
  sqlJsDir = locateSqlJsDir();
  const SQL = await initSqlJs({ locateFile: (file) => path.join(sqlJsDir, file) });
  const file = path.join(DATA_DIR, 'hotiktok.sqlite');
  sqlite = fs.existsSync(file) ? new SQL.Database(fs.readFileSync(file)) : new SQL.Database();
  dialect = 'sqlite';
  for (const stmt of SCHEMA) sqlite.run(stmt);
  saveNow();
  return dialect;
}

function scheduleSave() {
  if (saveTimer || dialect !== 'sqlite') return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveNow();
  }, 25);
}

export function saveNow() {
  if (!sqlite) return;
  const file = path.join(DATA_DIR, 'hotiktok.sqlite');
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, Buffer.from(sqlite.export()));
  fs.renameSync(tmp, file);
}

export async function all(sql, params = []) {
  const values = normalize(params);
  if (dialect === 'pg') {
    const result = await pool.query(toPg(sql), values);
    return result.rows;
  }
  const stmt = sqlite.prepare(sql);
  stmt.bind(values);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

export async function get(sql, params = []) {
  const rows = await all(sql, params);
  return rows[0] || null;
}

export async function run(sql, params = []) {
  const values = normalize(params);
  if (dialect === 'pg') {
    const result = await pool.query(toPg(sql), values);
    return { changes: result.rowCount || 0 };
  }
  sqlite.run(sql, values);
  const changes = sqlite.getRowsModified();
  scheduleSave();
  return { changes };
}

export async function getSetting(key, fallback = null) {
  const row = await get('SELECT value FROM settings WHERE key = ?', [key]);
  return row ? row.value : fallback;
}

export async function setSetting(key, value) {
  const existing = await get('SELECT key FROM settings WHERE key = ?', [key]);
  if (existing) {
    await run('UPDATE settings SET value = ? WHERE key = ?', [String(value), key]);
  } else {
    await run('INSERT INTO settings (key, value) VALUES (?, ?)', [key, String(value)]);
  }
}

process.on('exit', () => {
  try {
    saveNow();
  } catch {
    /* ignore */
  }
});
