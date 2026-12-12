import { Router } from 'express';
import QRCode from 'qrcode';
import { get, run } from '../db.js';
import {
  clearSessionCookie,
  hashPassword,
  logSecurity,
  requireAuth,
  setSessionCookie,
  signSession,
  verifyPassword,
} from '../auth.js';
import { generateTotpSecret, otpauthUrl, verifyTotp } from '../totp.js';
import {
  clientIp,
  isEmail,
  isUsername,
  nowIso,
  publicUser,
  rateLimit,
  safeText,
  uid,
} from '../util.js';

const router = Router();

const STAFF_ROLES = ['owner', 'admin'];

router.post('/register', async (req, res) => {
  if (!rateLimit(`register:${clientIp(req)}`, 12, 60 * 60 * 1000)) {
    res.status(429).json({ error: 'Túl sok regisztrációs kísérlet. Próbáld később.' });
    return;
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const displayName = safeText(req.body?.displayName, 40) || username;

  if (!isEmail(email)) {
    res.status(400).json({ error: 'Érvényes e-mail címet adj meg.' });
    return;
  }
  if (!isUsername(username)) {
    res.status(400).json({ error: 'A felhasználónév 3-20 karakter, csak kisbetű, szám, pont és aláhúzás.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'A jelszó legalább 8 karakter legyen.' });
    return;
  }
  if (await get('SELECT id FROM users WHERE email = ?', [email])) {
    res.status(409).json({ error: 'Ezzel az e-mail címmel már létezik fiók.', code: 'email_taken' });
    return;
  }
  if (await get('SELECT id FROM users WHERE username = ?', [username])) {
    res.status(409).json({ error: 'Ez a felhasználónév már foglalt.', code: 'username_taken' });
    return;
  }

  const countRow = await get('SELECT COUNT(*) AS total FROM users');
  const role = Number(countRow?.total || 0) === 0 ? 'owner' : 'user';
  const id = uid();
  await run(
    'INSERT INTO users (id, email, username, display_name, password_hash, bio, avatar_url, role, banned, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [id, email, username, displayName, hashPassword(password), '', null, role, 0, nowIso()]
  );

  const row = await get('SELECT * FROM users WHERE id = ?', [id]);
  setSessionCookie(req, res, signSession(row, false));
  await logSecurity({ userId: id, action: 'register', req, meta: { role } });
  res.status(201).json({ user: publicUser(row), owner: role === 'owner' });
});

router.post('/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const code = String(req.body?.code || '').trim();
  const limitKey = `login:${clientIp(req)}:${email}`;

  if (!rateLimit(limitKey, 12, 15 * 60 * 1000)) {
    await logSecurity({ action: 'login_rate_limited', req, meta: { email } });
    res.status(429).json({ error: 'Túl sok bejelentkezési kísérlet. Várj 15 percet.' });
    return;
  }

  const row = await get('SELECT * FROM users WHERE email = ?', [email]);
  if (!row || !verifyPassword(password, row.password_hash)) {
    await logSecurity({ userId: row?.id || null, action: 'login_failed', req, meta: { email } });
    res.status(401).json({ error: 'Hibás e-mail cím vagy jelszó.' });
    return;
  }
  if (Number(row.banned) === 1) {
    await logSecurity({ userId: row.id, action: 'login_banned', req });
    res.status(403).json({ error: 'Ez a fiók fel van függesztve.' });
    return;
  }

  let elevated = false;
  if (STAFF_ROLES.includes(row.role) && Number(row.totp_enabled) === 1) {
    if (!code) {
      res.status(401).json({
        error: 'Add meg a kétlépcsős azonosító kódot.',
        code: '2fa_required',
      });
      return;
    }
    if (!verifyTotp(row.totp_secret, code)) {
      await logSecurity({ userId: row.id, action: 'login_2fa_failed', req });
      res.status(401).json({ error: 'Hibás kétlépcsős kód.', code: '2fa_invalid' });
      return;
    }
    elevated = true;
  }

  await run('UPDATE users SET last_login_at = ? WHERE id = ?', [nowIso(), row.id]);
  setSessionCookie(req, res, signSession(row, elevated));
  await logSecurity({ userId: row.id, action: 'login', req, meta: { elevated } });
  res.json({ user: publicUser(row), elevated });
});

router.post('/logout', async (req, res) => {
  if (req.user) await logSecurity({ userId: req.user.id, action: 'logout', req });
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

router.get('/me', async (req, res) => {
  if (!req.user) {
    res.json({ user: null });
    return;
  }
  const followers = await get('SELECT COUNT(*) AS total FROM follows WHERE following_id = ?', [req.user.id]);
  const following = await get('SELECT COUNT(*) AS total FROM follows WHERE follower_id = ?', [req.user.id]);
  const posts = await get('SELECT COUNT(*) AS total FROM posts WHERE user_id = ?', [req.user.id]);
  const unread = await get(
    'SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL',
    [req.user.id]
  );
  res.json({
    user: {
      ...req.user,
      stats: {
        followers: Number(followers?.total || 0),
        following: Number(following?.total || 0),
        posts: Number(posts?.total || 0),
      },
      unreadNotifications: Number(unread?.total || 0),
    },
  });
});

router.post('/2fa/setup', requireAuth, async (req, res) => {
  if (!STAFF_ROLES.includes(req.user.role)) {
    res.status(403).json({ error: 'Csak tulajdonos/admin állíthat be kétlépcsős azonosítást.' });
    return;
  }
  if (req.user.totpEnabled && !req.user.elevated) {
    res.status(403).json({ error: 'Kétlépcsős megerősítés szükséges.', code: '2fa_required' });
    return;
  }
  const secret = generateTotpSecret();
  await run('UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?', [secret, req.user.id]);
  const url = otpauthUrl(secret, req.user.username);
  const qr = await QRCode.toDataURL(url, {
    margin: 1,
    width: 280,
    color: { dark: '#0b2545', light: '#ffffff' },
  });
  await logSecurity({ userId: req.user.id, action: '2fa_setup_started', req });
  res.json({ secret, otpauth: url, qr });
});

router.post('/2fa/enable', requireAuth, async (req, res) => {
  if (!STAFF_ROLES.includes(req.user.role)) {
    res.status(403).json({ error: 'Nincs jogosultságod.' });
    return;
  }
  const row = await get('SELECT totp_secret FROM users WHERE id = ?', [req.user.id]);
  if (!row?.totp_secret) {
    res.status(400).json({ error: 'Először indítsd el a kétlépcsős beállítást.', code: '2fa_setup_required' });
    return;
  }
  if (!verifyTotp(row.totp_secret, req.body?.code)) {
    res.status(400).json({ error: 'A kód nem megfelelő. Ellenőrizd az időt a telefonon.' });
    return;
  }
  await run('UPDATE users SET totp_enabled = 1 WHERE id = ?', [req.user.id]);
  const fresh = await get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  setSessionCookie(req, res, signSession(fresh, true));
  await logSecurity({ userId: req.user.id, action: '2fa_enabled', req });
  res.json({ ok: true, user: publicUser(fresh) });
});

router.post('/2fa/verify', requireAuth, async (req, res) => {
  if (!STAFF_ROLES.includes(req.user.role)) {
    res.status(403).json({ error: 'Nincs jogosultságod.' });
    return;
  }
  const row = await get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!row || Number(row.totp_enabled) !== 1) {
    res.status(400).json({ error: 'Nincs bekapcsolt kétlépcsős azonosítás.', code: '2fa_setup_required' });
    return;
  }
  if (!verifyTotp(row.totp_secret, req.body?.code)) {
    await logSecurity({ userId: row.id, action: 'admin_2fa_failed', req });
    res.status(401).json({ error: 'Hibás kétlépcsős kód.' });
    return;
  }
  setSessionCookie(req, res, signSession(row, true));
  await logSecurity({ userId: row.id, action: 'admin_2fa_ok', req });
  res.json({ ok: true, user: publicUser(row) });
});

export default router;
