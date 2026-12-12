import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { DATA_DIR, get, run } from './db.js';
import { clientIp, nowIso, publicUser, uid } from './util.js';

export const COOKIE_NAME = 'ht_session';
const ELEVATION_MS = 2 * 60 * 60 * 1000;

let cachedSecret = null;

function secret() {
  if (cachedSecret) return cachedSecret;
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    cachedSecret = process.env.SESSION_SECRET.trim();
    return cachedSecret;
  }
  const file = path.join(DATA_DIR, '.session-secret');
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(file)) {
      const stored = fs.readFileSync(file, 'utf8').trim();
      if (stored.length >= 32) {
        cachedSecret = stored;
        return cachedSecret;
      }
    }
    cachedSecret = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(file, cachedSecret, { mode: 0o600 });
  } catch {
    cachedSecret = crypto.randomBytes(48).toString('hex');
  }
  return cachedSecret;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('hex')}$${key.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  try {
    const parts = String(stored || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const [, N, r, p, saltHex, keyHex] = parts;
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(keyHex, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length, {
      N: Number(N),
      r: Number(r),
      p: Number(p),
    });
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function signSession(user, elevated = false) {
  const payload = {
    sub: user.id,
    role: user.role,
    elev: Boolean(elevated),
    elevAt: elevated ? Date.now() : null,
  };
  return jwt.sign(payload, secret(), { expiresIn: '30d' });
}

export function setSessionCookie(req, res, token) {
  const secure =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' ||
    process.env.COOKIE_SECURE === '1';
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(req, res) {
  const secure =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  res.clearCookie(COOKIE_NAME, { path: '/', httpOnly: true, sameSite: 'lax', secure });
}

export function readToken(req) {
  const cookies = req.cookies || {};
  if (cookies[COOKIE_NAME]) return cookies[COOKIE_NAME];
  const header = req.headers?.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) return header.slice(7);
  return null;
}

export function decodeToken(token) {
  if (!token) return null;
  try {
    return jwt.verify(token, secret());
  } catch {
    return null;
  }
}

export async function userFromToken(token) {
  const payload = decodeToken(token);
  if (!payload?.sub) return null;
  const row = await get('SELECT * FROM users WHERE id = ?', [payload.sub]);
  if (!row) return null;
  if (Number(row.banned) === 1) return null;
  const user = publicUser(row);
  user.elevated =
    Boolean(payload.elev) &&
    payload.elevAt &&
    Date.now() - Number(payload.elevAt) < ELEVATION_MS;
  return user;
}

export async function attachUser(req, _res, next) {
  try {
    req.token = readToken(req);
    req.user = await userFromToken(req.token);
    next();
  } catch (error) {
    next(error);
  }
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    res.status(401).json({ error: 'Bejelentkezés szükséges.', code: 'auth_required' });
    return;
  }
  next();
}

export function isStaff(user) {
  return Boolean(user && ['owner', 'admin', 'moderator'].includes(user.role));
}

export function requireStaff(req, res, next) {
  if (!req.user) {
    res.status(401).json({ error: 'Bejelentkezés szükséges.', code: 'auth_required' });
    return;
  }
  if (!isStaff(req.user)) {
    res.status(403).json({ error: 'Nincs jogosultságod ehhez.', code: 'forbidden' });
    return;
  }
  next();
}

export function requireElevatedAdmin(req, res, next) {
  if (!req.user) {
    res.status(401).json({ error: 'Bejelentkezés szükséges.', code: 'auth_required' });
    return;
  }
  if (!['owner', 'admin'].includes(req.user.role)) {
    res.status(403).json({ error: 'Csak tulajdonosi/admin jogosultsággal érhető el.', code: 'forbidden' });
    return;
  }
  if (!req.user.totpEnabled) {
    res.status(403).json({
      error: 'Először állítsd be a kétlépcsős azonosítást.',
      code: '2fa_setup_required',
    });
    return;
  }
  if (!req.user.elevated) {
    res.status(403).json({
      error: 'Kétlépcsős megerősítés szükséges.',
      code: '2fa_required',
    });
    return;
  }
  next();
}

export async function logSecurity({ userId = null, action, req = null, meta = null }) {
  try {
    await run(
      'INSERT INTO security_logs (id, user_id, action, ip, user_agent, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        uid(),
        userId,
        action,
        req ? clientIp(req) : null,
        req ? String(req.headers['user-agent'] || '').slice(0, 300) : null,
        meta ? JSON.stringify(meta).slice(0, 1000) : null,
        nowIso(),
      ]
    );
  } catch {
    /* logging must never break a request */
  }
}
