import crypto from 'node:crypto';

export function uid() {
  return crypto.randomUUID();
}

export function nowIso() {
  return new Date().toISOString();
}

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    bio: row.bio || '',
    avatarUrl: row.avatar_url || null,
    role: row.role,
    banned: Number(row.banned) === 1,
    createdAt: row.created_at,
    totpEnabled: Number(row.totp_enabled) === 1,
  };
}

export function safeText(value, max = 500) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
}

export function asInt(value, fallback = 0) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

export function bool(value) {
  return Number(value) === 1 || value === true;
}

const buckets = new Map();

export function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const entry = buckets.get(key);
  if (!entry || entry.reset < now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  entry.count += 1;
  if (entry.count > max) return false;
  return true;
}

export function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

export function isEmail(value) {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(value) && value.length <= 190;
}

export function isUsername(value) {
  return typeof value === 'string' && /^[a-z0-9._]{3,20}$/.test(value);
}

export function extractTags(text) {
  const tags = [];
  const re = /#([\p{L}\p{N}_]{2,30})/gu;
  let match;
  while ((match = re.exec(text || ''))) tags.push(match[1].toLowerCase());
  return tags;
}
