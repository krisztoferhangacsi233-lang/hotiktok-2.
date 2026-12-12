import { Router } from 'express';
import { all, get, run } from '../db.js';
import { logSecurity, requireAuth } from '../auth.js';
import { nowIso, safeText, uid } from '../util.js';
import { broadcastStreamEnded, broadcastStreamEvent, pollBroadcast, pollEvents, pollJoin, pollLeave, pollSignal, pollViewers, pushNotification, viewerCount } from '../realtime.js';

const router = Router();

const STREAM_SELECT = `SELECT s.id, s.title, s.status, s.started_at, s.ended_at, s.viewer_peak, s.likes,
  u.id AS user_id, u.username, u.display_name, u.avatar_url
  FROM live_streams s JOIN users u ON u.id = s.user_id`;

function mapStream(row) {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    viewerPeak: Number(row.viewer_peak || 0),
    likes: Number(row.likes || 0),
    viewers: viewerCount(row.id),
    host: {
      id: row.user_id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
    },
  };
}

function mapChatMessage(row) {
  return {
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
    user: {
      id: row.user_id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
    },
  };
}

const CHAT_SELECT = `SELECT m.id, m.body, m.created_at, u.id AS user_id, u.username, u.display_name, u.avatar_url
  FROM live_messages m JOIN users u ON u.id = m.user_id`;

router.get('/live', async (_req, res) => {
  const rows = await all(`${STREAM_SELECT} WHERE s.status = 'live' ORDER BY s.started_at DESC LIMIT 30`);
  res.json({ streams: rows.map(mapStream) });
});

router.get('/live/mine', requireAuth, async (req, res) => {
  const rows = await all(`${STREAM_SELECT} WHERE s.user_id = ? ORDER BY s.started_at DESC LIMIT 10`, [
    req.user.id,
  ]);
  res.json({ streams: rows.map(mapStream) });
});

router.get('/live/:id', async (req, res) => {
  const row = await get(`${STREAM_SELECT} WHERE s.id = ?`, [req.params.id]);
  if (!row) {
    res.status(404).json({ error: 'A közvetítés nem található.' });
    return;
  }
  const history = await all(
    `SELECT m.id, m.body, m.created_at, u.id AS user_id, u.username, u.display_name, u.avatar_url
     FROM live_messages m JOIN users u ON u.id = m.user_id
     WHERE m.stream_id = ? ORDER BY m.created_at ASC LIMIT 80`,
    [row.id]
  );
  const isOwner = req.user?.id === row.user_id;
  const isStaff = ['owner', 'admin', 'moderator'].includes(req.user?.role);
  res.json({
    stream: mapStream(row),
    isOwner,
    canModerate: Boolean(isStaff),
    chat: history.map((message) => ({
      id: message.id,
      body: message.body,
      createdAt: message.created_at,
      user: {
        id: message.user_id,
        username: message.username,
        displayName: message.display_name,
        avatarUrl: message.avatar_url,
      },
    })),
  });
});

router.post('/live/start', requireAuth, async (req, res) => {
  const title = safeText(req.body?.title, 90) || 'Élő hóesés';
  const existing = await get("SELECT id FROM live_streams WHERE user_id = ? AND status = 'live'", [
    req.user.id,
  ]);
  if (existing) {
    await run("UPDATE live_streams SET status = 'ended', ended_at = ? WHERE id = ?", [
      nowIso(),
      existing.id,
    ]);
    broadcastStreamEnded(existing.id);
  }
  const id = uid();
  await run(
    'INSERT INTO live_streams (id, user_id, title, status, viewer_peak, likes, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, req.user.id, title, 'live', 0, 0, nowIso()]
  );
  const row = await get(`${STREAM_SELECT} WHERE s.id = ?`, [id]);
  const followers = await all('SELECT follower_id FROM follows WHERE following_id = ?', [req.user.id]);
  for (const follower of followers) {
    await pushNotification({
      userId: follower.follower_id,
      type: 'live',
      actorId: req.user.id,
      entityId: id,
      text: `${req.user.displayName} élő adásba kezdett: ${title}`,
    });
  }
  await logSecurity({ userId: req.user.id, action: 'live_started', req, meta: { streamId: id } });
  res.status(201).json({ stream: mapStream(row) });
});

router.post('/live/:id/end', requireAuth, async (req, res) => {
  const row = await get('SELECT id, user_id FROM live_streams WHERE id = ?', [req.params.id]);
  if (!row) {
    res.status(404).json({ error: 'A közvetítés nem található.' });
    return;
  }
  const isStaff = ['owner', 'admin', 'moderator'].includes(req.user.role);
  if (row.user_id !== req.user.id && !isStaff) {
    res.status(403).json({ error: 'Csak a közvetítő állíthatja le az adást.' });
    return;
  }
  await run("UPDATE live_streams SET status = 'ended', ended_at = ? WHERE id = ?", [nowIso(), row.id]);
  broadcastStreamEnded(row.id);
  pollBroadcast(row.id, { type: 'stream:ended', streamId: row.id });
  await logSecurity({ userId: req.user.id, action: 'live_ended', req, meta: { streamId: row.id } });
  res.json({ ok: true });
});

router.post('/live/:id/like', requireAuth, async (req, res) => {
  const row = await get('SELECT id, user_id FROM live_streams WHERE id = ?', [req.params.id]);
  if (!row) {
    res.status(404).json({ error: 'A közvetítés nem található.' });
    return;
  }
  await run('UPDATE live_streams SET likes = likes + 1 WHERE id = ?', [row.id]);
  const fresh = await get('SELECT likes FROM live_streams WHERE id = ?', [row.id]);
  broadcastStreamEvent(row.id, {
    type: 'stream:like',
    streamId: row.id,
    likes: Number(fresh?.likes || 0),
    from: { id: req.user.id, displayName: req.user.displayName },
  });
  res.json({ likes: Number(fresh?.likes || 0) });
});

/* ---------- HTTP polling csatorna (WebSocket nélküli környezethez) ---------- */

async function loadStream(id) {
  return get(`${STREAM_SELECT} WHERE s.id = ?`, [id]);
}

router.post('/live/:id/join', requireAuth, async (req, res) => {
  const row = await loadStream(req.params.id);
  if (!row) {
    res.status(404).json({ error: 'A közvetítés nem található.' });
    return;
  }
  const isHost = row.user_id === req.user.id;
  if (!isHost && row.status !== 'live') {
    res.status(410).json({ error: 'Ez a közvetítés már véget ért.' });
    return;
  }
  const presence = pollJoin(row.id, req.user, isHost ? 'host' : 'viewer');
  const history = await all(`${CHAT_SELECT} WHERE m.stream_id = ? ORDER BY m.created_at ASC LIMIT 80`, [
    row.id,
  ]);
  res.json({
    stream: mapStream(row),
    role: presence.role,
    viewers: presence.viewers,
    chat: history.map(mapChatMessage),
  });
});

router.post('/live/:id/leave', requireAuth, async (req, res) => {
  const viewers = pollLeave(String(req.params.id), req.user.id);
  res.json({ ok: true, viewers });
});

router.get('/live/:id/poll', requireAuth, async (req, res) => {
  const row = await loadStream(req.params.id);
  if (!row) {
    res.status(404).json({ error: 'A közvetítés nem található.' });
    return;
  }
  const isHost = row.user_id === req.user.id;
  pollJoin(row.id, req.user, isHost ? 'host' : 'viewer');
  const since = String(req.query.since || '');
  const sinceSeq = Number(req.query.seq || 0) || 0;
  const rows = since
    ? await all(
        `${CHAT_SELECT} WHERE m.stream_id = ? AND m.created_at > ? ORDER BY m.created_at ASC LIMIT 60`,
        [row.id, since]
      )
    : [];
  const pending = pollEvents(row.id, req.user.id, sinceSeq);
  res.json({
    status: row.status,
    likes: Number(row.likes || 0),
    viewers: pollViewers(row.id),
    chat: rows.map(mapChatMessage),
    events: pending.events,
    seq: pending.seq,
  });
});

router.post('/live/:id/chat', requireAuth, async (req, res) => {
  const row = await get('SELECT id, user_id, status FROM live_streams WHERE id = ?', [req.params.id]);
  if (!row) {
    res.status(404).json({ error: 'A közvetítés nem található.' });
    return;
  }
  if (row.status !== 'live' && row.user_id !== req.user.id) {
    res.status(410).json({ error: 'Ez a közvetítés már véget ért.' });
    return;
  }
  const body = safeText(req.body?.body, 500);
  if (!body) {
    res.status(400).json({ error: 'Írj be egy üzenetet.' });
    return;
  }
  const id = uid();
  const createdAt = nowIso();
  await run('INSERT INTO live_messages (id, stream_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)', [
    id,
    row.id,
    req.user.id,
    body,
    createdAt,
  ]);
  const message = {
    id,
    body,
    createdAt,
    user: {
      id: req.user.id,
      username: req.user.username,
      displayName: req.user.displayName,
      avatarUrl: req.user.avatarUrl,
    },
  };
  broadcastStreamEvent(row.id, { type: 'chat', streamId: row.id, message });
  res.status(201).json({ message });
});

router.post('/live/:id/signal', requireAuth, async (req, res) => {
  const toId = String(req.body?.to || '');
  if (!toId) {
    res.status(400).json({ error: 'Hiányzó címzett.' });
    return;
  }
  const delivered = pollSignal(String(req.params.id), req.user, toId, req.body?.payload);
  if (!delivered) {
    res.status(409).json({ error: 'A kapcsolat még nem épült fel, próbáld újra.' });
    return;
  }
  res.json({ ok: true });
});

export default router;
