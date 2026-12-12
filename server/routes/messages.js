import { Router } from 'express';
import { all, get, run } from '../db.js';
import { requireAuth } from '../auth.js';
import { nowIso, safeText, uid } from '../util.js';
import { notifyUser, pushNotification } from '../realtime.js';

const router = Router();

router.get('/messages/conversations', requireAuth, async (req, res) => {
  const rows = await all(
    `SELECT m.id, m.from_id, m.to_id, m.body, m.created_at, m.read_at,
      sf.username AS from_username, sf.display_name AS from_display_name, sf.avatar_url AS from_avatar,
      st.username AS to_username, st.display_name AS to_display_name, st.avatar_url AS to_avatar
     FROM messages m
     JOIN users sf ON sf.id = m.from_id
     JOIN users st ON st.id = m.to_id
     WHERE m.from_id = ? OR m.to_id = ?
     ORDER BY m.created_at DESC LIMIT 300`,
    [req.user.id, req.user.id]
  );

  const conversations = new Map();
  for (const row of rows) {
    const peerIsSender = row.from_id === req.user.id;
    const peerId = peerIsSender ? row.to_id : row.from_id;
    if (!conversations.has(peerId)) {
      conversations.set(peerId, {
        peer: {
          id: peerId,
          username: peerIsSender ? row.to_username : row.from_username,
          displayName: peerIsSender ? row.to_display_name : row.from_display_name,
          avatarUrl: peerIsSender ? row.to_avatar : row.from_avatar,
        },
        lastMessage: {
          id: row.id,
          body: row.body,
          createdAt: row.created_at,
          fromMe: peerIsSender,
        },
        unread: 0,
      });
    }
    if (!peerIsSender && !row.read_at) {
      conversations.get(peerId).unread += 1;
    }
  }

  res.json({ conversations: [...conversations.values()] });
});

router.get('/messages/:userId', requireAuth, async (req, res) => {
  const peerId = String(req.params.userId || '');
  const peer = await get('SELECT id, username, display_name, avatar_url, bio FROM users WHERE id = ?', [
    peerId,
  ]);
  if (!peer) {
    res.status(404).json({ error: 'A felhasználó nem található.' });
    return;
  }
  const rows = await all(
    `SELECT id, from_id, to_id, body, created_at, read_at FROM messages
     WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)
     ORDER BY created_at ASC LIMIT 300`,
    [req.user.id, peerId, peerId, req.user.id]
  );
  await run('UPDATE messages SET read_at = ? WHERE to_id = ? AND from_id = ? AND read_at IS NULL', [
    nowIso(),
    req.user.id,
    peerId,
  ]);
  res.json({
    peer: {
      id: peer.id,
      username: peer.username,
      displayName: peer.display_name,
      avatarUrl: peer.avatar_url,
      bio: peer.bio || '',
    },
    messages: rows.map((row) => ({
      id: row.id,
      body: row.body,
      createdAt: row.created_at,
      fromMe: row.from_id === req.user.id,
    })),
  });
});

router.post('/messages', requireAuth, async (req, res) => {
  const toId = String(req.body?.toId || '');
  const body = safeText(req.body?.body, 1000);
  if (!toId || !body) {
    res.status(400).json({ error: 'Válassz címzettet és írj üzenetet.' });
    return;
  }
  if (toId === req.user.id) {
    res.status(400).json({ error: 'Saját magadnak nem küldhetsz üzenetet.' });
    return;
  }
  const peer = await get('SELECT id FROM users WHERE id = ? AND banned = 0', [toId]);
  if (!peer) {
    res.status(404).json({ error: 'A címzett nem található.' });
    return;
  }
  const id = uid();
  const createdAt = nowIso();
  await run('INSERT INTO messages (id, from_id, to_id, body, created_at) VALUES (?, ?, ?, ?, ?)', [
    id,
    req.user.id,
    toId,
    body,
    createdAt,
  ]);
  const message = {
    id,
    body,
    createdAt,
    fromMe: true,
    from: {
      id: req.user.id,
      username: req.user.username,
      displayName: req.user.displayName,
      avatarUrl: req.user.avatarUrl,
    },
    toId,
  };
  notifyUser(toId, { type: 'dm', message: { ...message, fromMe: false } });
  await pushNotification({
    userId: toId,
    type: 'message',
    actorId: req.user.id,
    entityId: req.user.id,
    text: `${req.user.displayName} privát üzenetet küldött.`,
  });
  res.status(201).json({ message });
});

router.get('/realtime/inbox', requireAuth, async (req, res) => {
  const since = String(req.query.since || '') || new Date(Date.now() - 10_000).toISOString();
  const notifications = await all(
    `SELECT n.id, n.type, n.entity_id, n.text, n.created_at, n.read_at,
      u.id AS actor_id, u.username, u.display_name, u.avatar_url
     FROM notifications n LEFT JOIN users u ON u.id = n.actor_id
     WHERE n.user_id = ? AND n.created_at > ?
     ORDER BY n.created_at ASC LIMIT 40`,
    [req.user.id, since]
  );
  const messages = await all(
    `SELECT m.id, m.body, m.created_at, m.from_id, u.username, u.display_name, u.avatar_url
     FROM messages m JOIN users u ON u.id = m.from_id
     WHERE m.to_id = ? AND m.created_at > ?
     ORDER BY m.created_at ASC LIMIT 40`,
    [req.user.id, since]
  );
  res.json({
    cursor: new Date().toISOString(),
    notifications: notifications.map((row) => ({
      id: row.id,
      type: row.type,
      entityId: row.entity_id,
      text: row.text,
      createdAt: row.created_at,
      readAt: row.read_at,
      actor: row.actor_id
        ? {
            id: row.actor_id,
            username: row.username,
            displayName: row.display_name,
            avatarUrl: row.avatar_url,
          }
        : null,
    })),
    messages: messages.map((row) => ({
      id: row.id,
      body: row.body,
      createdAt: row.created_at,
      fromMe: false,
      from: {
        id: row.from_id,
        username: row.username,
        displayName: row.display_name,
        avatarUrl: row.avatar_url,
      },
    })),
  });
});

router.get('/notifications', requireAuth, async (req, res) => {
  const rows = await all(
    `SELECT n.id, n.type, n.entity_id, n.text, n.created_at, n.read_at,
      u.id AS actor_id, u.username, u.display_name, u.avatar_url
     FROM notifications n LEFT JOIN users u ON u.id = n.actor_id
     WHERE n.user_id = ? ORDER BY n.created_at DESC LIMIT 100`,
    [req.user.id]
  );
  const unread = rows.filter((row) => !row.read_at).length;
  res.json({
    unread,
    notifications: rows.map((row) => ({
      id: row.id,
      type: row.type,
      entityId: row.entity_id,
      text: row.text,
      createdAt: row.created_at,
      read: Boolean(row.read_at),
      actor: row.actor_id
        ? {
            id: row.actor_id,
            username: row.username,
            displayName: row.display_name,
            avatarUrl: row.avatar_url,
          }
        : null,
    })),
  });
});

router.post('/notifications/read', requireAuth, async (req, res) => {
  await run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', [
    nowIso(),
    req.user.id,
  ]);
  res.json({ ok: true });
});

export default router;
