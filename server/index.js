import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, UPLOAD_DIR, getDialect, getSetting, initDb, saveNow } from './db.js';
import { attachUser } from './auth.js';
import { attachRealtime } from './realtime.js';
import { storageBackend } from './storage.js';
import authRoutes from './routes/auth.js';
import socialRoutes from './routes/social.js';
import liveRoutes from './routes/live.js';
import messageRoutes from './routes/messages.js';
import adminRoutes from './routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.dirname(__dirname);
const distDir = path.join(rootDir, 'dist');
const PORT = Number(process.env.PORT || 3000);

await initDb();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "img-src 'self' data: blob: https:",
      "media-src 'self' blob: https:",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:",
      "connect-src 'self' ws: wss: https:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ')
  );
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '30d', fallthrough: true, index: false }));
app.use(attachUser);

app.get('/api/status', async (_req, res) => {
  const maintenance = (await getSetting('maintenance', '0')) === '1';
  res.json({
    name: 'HÓTIKTOK',
    maintenance,
    message: await getSetting(
      'maintenance_message',
      'A HÓTIKTOK karbantartás alatt áll. Hamarosan visszatérünk.'
    ),
    database: getDialect() === 'pg' ? 'postgres' : 'local',
    storage: storageBackend(),
  });
});

const MAINTENANCE_WHITELIST = new Set([
  '/api/status',
  '/api/auth/login',
  '/api/auth/me',
  '/api/auth/logout',
  '/api/auth/2fa/verify',
]);

app.use(async (req, res, next) => {
  if (!req.path.startsWith('/api')) {
    next();
    return;
  }
  if (MAINTENANCE_WHITELIST.has(req.path)) {
    next();
    return;
  }
  try {
    const enabled = (await getSetting('maintenance', '0')) === '1';
    if (!enabled) {
      next();
      return;
    }
    if (req.user && ['owner', 'admin'].includes(req.user.role)) {
      next();
      return;
    }
    const message = await getSetting(
      'maintenance_message',
      'A HÓTIKTOK karbantartás alatt áll. Hamarosan visszatérünk.'
    );
    res.status(503).json({ error: message, code: 'maintenance', maintenance: true, message });
  } catch (error) {
    next(error);
  }
});

app.use('/api/auth', authRoutes);
app.use('/api', socialRoutes);
app.use('/api', liveRoutes);
app.use('/api', messageRoutes);
app.use('/api/admin', adminRoutes);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Ismeretlen API végpont.' });
});

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
      next();
      return;
    }
    res.sendFile(path.join(distDir, 'index.html'), (error) => {
      if (error) next(error);
    });
  });
} else {
  app.use((_req, res) => {
    res
      .status(503)
      .type('text/plain')
      .send('A HÓTIKTOK kliens még nem lett buildelve. Futtasd: npm run build');
  });
}

app.use((error, req, res, _next) => {
  console.error('[HÓTIKTOK]', error?.message || error);
  if (res.headersSent) return;
  if (req.path.startsWith('/api')) {
    res.status(500).json({ error: 'Szerverhiba történt. Próbáld újra.' });
    return;
  }
  res.status(500).type('text/plain').send('Szerverhiba');
});

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`❄️  HÓTIKTOK fut: http://0.0.0.0:${PORT} (${getDialect()}, ${storageBackend()})`);
});

attachRealtime(server);

function shutdown() {
  try {
    saveNow();
  } catch {
    /* ignore */
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 4000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('unhandledRejection', (reason) => {
  console.error('[HÓTIKTOK] unhandledRejection', reason);
});
