import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { UPLOAD_DIR } from './db.js';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const BUCKET = process.env.SUPABASE_BUCKET || 'hotiktok-media';

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'];

export function mediaKind(mime) {
  if (IMAGE_TYPES.includes(mime)) return 'image';
  if (VIDEO_TYPES.includes(mime)) return 'video';
  return null;
}

export function storageBackend() {
  return SUPABASE_URL && SERVICE_KEY ? 'supabase' : 'local';
}

let bucketReady = null;

async function ensureBucket() {
  if (!SUPABASE_URL || !SERVICE_KEY) return false;
  if (bucketReady !== null) return bucketReady;
  try {
    const check = await fetch(`${SUPABASE_URL}/storage/v1/bucket/${BUCKET}`, {
      headers: { Authorization: `Bearer ${SERVICE_KEY}`, apikey: SERVICE_KEY },
    });
    if (check.ok) {
      bucketReady = true;
      return true;
    }
    const created = await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SERVICE_KEY}`,
        apikey: SERVICE_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ id: BUCKET, name: BUCKET, public: true, file_size_limit: 104857600 }),
    });
    bucketReady = created.ok;
    return bucketReady;
  } catch {
    bucketReady = false;
    return false;
  }
}

function extensionFor(mime) {
  const map = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'video/x-m4v': 'm4v',
  };
  return map[mime] || 'bin';
}

/**
 * Stores an uploaded buffer either in Supabase Storage (when configured)
 * or on the local disk. Returns a public URL path.
 */
export async function storeMedia({ buffer, mime, ownerId = null, prefix = 'media' }) {
  const safePrefix = prefix.replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'media';
  const name = `${safePrefix}/${crypto.randomBytes(16).toString('hex')}.${extensionFor(mime)}`;

  if (await ensureBucket()) {
    const response = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${name}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SERVICE_KEY}`,
        apikey: SERVICE_KEY,
        'Content-Type': mime,
        'x-upsert': 'true',
      },
      body: buffer,
    });
    if (response.ok) {
      return {
        url: `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${name}`,
        backend: 'supabase',
      };
    }
  }

  const flatName = name.replace('/', '-');
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.writeFileSync(path.join(UPLOAD_DIR, flatName), buffer);
  return { url: `/uploads/${flatName}`, backend: 'local' };
}
