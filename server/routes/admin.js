import { Router } from 'express';
import { all, get, getDialect, getSetting, run, setSetting } from '../db.js';
import { logSecurity, requireElevatedAdmin } from '../auth.js';
import { nowIso, safeText } from '../util.js';
import { storageBackend } from '../storage.js';
import { viewerCount } from '../realtime.js';

const router = Router();

router.use(requireElevatedAdmin);

router.get('/overview', async (req, res) => {
  const totals = await get(`SELECT
    (SELECT COUNT(*) FROM users) AS users,
    (SELECT COUNT(*) FROM users WHERE banned = 1) AS banned_users,
    (SELECT COUNT(*) FROM users WHERE role IN ('owner','admin')) AS admins,
    (SELECT COUNT(*) FROM posts) AS posts,
    (SELECT COUNT(*) FROM likes) AS likes,
    (SELECT COUNT(*) FROM messages) AS messages,
    (SELECT COUNT(*) FROM live_streams WHERE status = 'live') AS live_now,
    (SELECT COUNT(*) FROM live_streams) AS live_total,
    (SELECT COUNT(*) FROM reports WHERE status = 'open') AS open_reports,
    (SELECT COUNT(*) FROM security_logs) AS log_entries`);

  const signups = await all(
    `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS total
     FROM users GROUP BY substr(created_at, 1, 10) ORDER BY day DESC LIMIT 7`
  );

  const topPosts = await all(
    `SELECT p.id, p.caption, p.created_at,
      u.username, u.display_name,
      (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count
     FROM posts p JOIN users u ON u.id = p.user_id
     ORDER BY like_count DESC, p.created_at DESC LIMIT 5`
  );

  const recentLogs = await all(
    `SELECT l.id, l.action, l.ip, l.created_at, u.username
     FROM security_logs l LEFT JOIN users u ON u.id = l.user_id
     ORDER BY l.created_at DESC LIMIT 8`
  );

  const liveRows = await all(
    `SELECT s.id, s.title, s.started_at, u.username, u.display_name
     FROM live_streams s JOIN users u ON u.id = s.user_id
     WHERE s.status = 'live' ORDER BY s.started_at DESC`
  );

  const maintenance = (await getSetting('maintenance', '0')) === '1';

  res.json({
    totals: {
      users: Number(totals?.users || 0),
      bannedUsers: Number(totals?.banned_users || 0),
      admins: Number(totals?.admins || 0),
      posts: Number(totals?.posts || 0),
      likes: Number(totals?.likes || 0),
      messages: Number(totals?.messages || 0),
      liveNow: Number(totals?.live_now || 0),
      liveTotal: Number(totals?.live_total || 0),
      openReports: Number(totals?.open_reports || 0),
      logEntries: Number(totals?.log_entries || 0),
    },
    signups: signups.map((row) => ({ day: row.day, total: Number(row.total) })),
    topPosts: topPosts.map((row) => ({
      id: row.id,
      caption: row.caption,
      createdAt: row.created_at,
      likeCount: Number(row.like_count),
      author: { username: row.username, displayName: row.display_name },
    })),
    recentLogs: recentLogs.map((row) => ({
      id: row.id,
      action: row.action,
      ip: row.ip,
      createdAt: row.created_at,
      username: row.username,
    })),
    liveStreams: liveRows.map((row) => ({
      id: row.id,
      title: row.title,
      startedAt: row.started_at,
      viewers: viewerCount(row.id),
      host: { username: row.username, displayName: row.display_name },
    })),
    maintenance,
    system: {
      database: getDialect() === 'pg' ? 'PostgreSQL (Supabase)' : 'Beépített SQLite (fejlesztői)',
      databaseDialect: getDialect(),
      storage: storageBackend() === 'supabase' ? 'Supabase Storage' : 'Helyi tárhely',
      storageBackend: storageBackend(),
      node: process.version,
      uptimeSeconds: Math.round(process.uptime()),
    },
  });
});

router.get('/users', async (req, res) => {
  const q = safeText(req.query.q, 60).toLowerCase();
  const like = `%${q}%`;
  const rows = await all(
    `SELECT u.id, u.username, u.display_name, u.email, u.role, u.banned, u.created_at, u.last_login_at,
      u.avatar_url,
      (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id) AS followers,
      (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS posts
     FROM users u
     WHERE (? = '' OR lower(u.username) LIKE ? OR lower(u.email) LIKE ? OR lower(u.display_name) LIKE ?)
     ORDER BY u.created_at DESC LIMIT 200`,
    [q, like, like, like]
  );
  res.json({
    users: rows.map((row) => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      email: row.email,
      role: row.role,
      banned: Number(row.banned) === 1,
      createdAt: row.created_at,
      lastLoginAt: row.last_login_at,
      avatarUrl: row.avatar_url,
      followers: Number(row.followers),
      posts: Number(row.posts),
      isMe: row.id === req.user.id,
    })),
  });
});

router.patch('/users/:id', async (req, res) => {
  const target = await get('SELECT * FROM users WHERE id = ?', [req.params.id]);
  if (!target) {
    res.status(404).json({ error: 'A felhasználó nem található.' });
    return;
  }
  if (target.id === req.user.id) {
    res.status(400).json({ error: 'A saját fiókodat nem módosíthatod itt.' });
    return;
  }

  const role = req.body?.role !== undefined ? String(req.body.role) : null;
  const banned = req.body?.banned !== undefined ? Boolean(req.body.banned) : null;

  if (role !== null && !['owner', 'admin', 'moderator', 'user'].includes(role)) {
    res.status(400).json({ error: 'Érvénytelen jogosultság.' });
    return;
  }
  if (role !== null) {
    if (req.user.role !== 'owner' && ['owner', 'admin'].includes(role)) {
      res.status(403).json({ error: 'Admin/owner jogot csak tulajdonos adhat.' });
      return;
    }
    if (target.role === 'owner' && role !== 'owner') {
      const owners = await get("SELECT COUNT(*) AS total FROM users WHERE role = 'owner'");
      if (Number(owners?.total || 0) <= 1) {
        res.status(400).json({ error: 'Az utolsó tulajdonos nem vonható meg.' });
        return;
      }
    }
    await run('UPDATE users SET role = ? WHERE id = ?', [role, target.id]);
  }
  if (banned !== null) {
    if (target.role === 'owner' && banned) {
      res.status(400).json({ error: 'Tulajdonos nem függeszthető fel.' });
      return;
    }
    await run('UPDATE users SET banned = ? WHERE id = ?', [banned ? 1 : 0, target.id]);
  }

  await logSecurity({
    userId: req.user.id,
    action: 'admin_user_update',
    req,
    meta: { targetId: target.id, role, banned },
  });
  const fresh = await get('SELECT id, username, role, banned FROM users WHERE id = ?', [target.id]);
  res.json({ user: { id: fresh.id, username: fresh.username, role: fresh.role, banned: Number(fresh.banned) === 1 } });
});

router.get('/reports', async (req, res) => {
  const status = ['open', 'resolved', 'dismissed'].includes(String(req.query.status))
    ? String(req.query.status)
    : null;
  const rows = await all(
    `SELECT r.id, r.target_type, r.target_id, r.reason, r.status, r.created_at, r.handled_at,
      rp.username AS reporter_username, rp.display_name AS reporter_name,
      hp.username AS handler_username
     FROM reports r
     JOIN users rp ON rp.id = r.reporter_id
     LEFT JOIN users hp ON hp.id = r.handled_by
     ${status ? 'WHERE r.status = ?' : ''}
     ORDER BY r.created_at DESC LIMIT 200`,
    status ? [status] : []
  );
  res.json({
    reports: rows.map((row) => ({
      id: row.id,
      targetType: row.target_type,
      targetId: row.target_id,
      reason: row.reason,
      status: row.status,
      createdAt: row.created_at,
      handledAt: row.handled_at,
      handledBy: row.handler_username,
      reporter: { username: row.reporter_username, displayName: row.reporter_name },
    })),
  });
});

router.patch('/reports/:id', async (req, res) => {
  const status = String(req.body?.status || '');
  if (!['resolved', 'dismissed', 'open'].includes(status)) {
    res.status(400).json({ error: 'Érvénytelen állapot.' });
    return;
  }
  const report = await get('SELECT id FROM reports WHERE id = ?', [req.params.id]);
  if (!report) {
    res.status(404).json({ error: 'A jelentés nem található.' });
    return;
  }
  await run('UPDATE reports SET status = ?, handled_by = ?, handled_at = ? WHERE id = ?', [
    status,
    req.user.id,
    nowIso(),
    report.id,
  ]);
  await logSecurity({ userId: req.user.id, action: 'report_updated', req, meta: { reportId: report.id, status } });
  res.json({ ok: true, status });
});

router.get('/logs', async (req, res) => {
  const rows = await all(
    `SELECT l.id, l.action, l.ip, l.user_agent, l.meta, l.created_at, u.username
     FROM security_logs l LEFT JOIN users u ON u.id = l.user_id
     ORDER BY l.created_at DESC LIMIT 150`
  );
  res.json({
    logs: rows.map((row) => ({
      id: row.id,
      action: row.action,
      ip: row.ip,
      userAgent: row.user_agent,
      meta: row.meta,
      createdAt: row.created_at,
      username: row.username,
    })),
  });
});

router.get('/maintenance', async (_req, res) => {
  res.json({
    enabled: (await getSetting('maintenance', '0')) === '1',
    message: await getSetting('maintenance_message', 'A HÓTIKTOK karbantartás alatt áll. Hamarosan visszatérünk.'),
  });
});

router.post('/maintenance', async (req, res) => {
  const enabled = Boolean(req.body?.enabled);
  const message = safeText(
    req.body?.message,
    200
  ) || 'A HÓTIKTOK karbantartás alatt áll. Hamarosan visszatérünk.';
  await setSetting('maintenance', enabled ? '1' : '0');
  await setSetting('maintenance_message', message);
  await logSecurity({ userId: req.user.id, action: 'maintenance_toggle', req, meta: { enabled } });
  res.json({ enabled, message });
});

router.get('/streams', async (_req, res) => {
  const rows = await all(
    `SELECT s.id, s.title, s.status, s.started_at, s.ended_at, s.viewer_peak, s.likes,
      u.username, u.display_name
     FROM live_streams s JOIN users u ON u.id = s.user_id
     ORDER BY s.started_at DESC LIMIT 50`
  );
  res.json({
    streams: rows.map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      viewerPeak: Number(row.viewer_peak),
      likes: Number(row.likes),
      viewers: viewerCount(row.id),
      host: { username: row.username, displayName: row.display_name },
    })),
  });
});

export default router;
