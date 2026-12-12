import { WebSocketServer } from 'ws';
import { all, get, run } from './db.js';
import { userFromToken } from './auth.js';
import { nowIso, publicUser, safeText, uid } from './util.js';

const streamRooms = new Map();
const userSockets = new Map();

function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

function send(ws, payload) {
  if (ws.readyState === 1) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      /* ignore */
    }
  }
}

function roomMembers(streamId) {
  return streamRooms.get(streamId) || new Set();
}

function broadcast(streamId, payload, except = null) {
  for (const member of roomMembers(streamId)) {
    if (member !== except) send(member, payload);
  }
}

export function viewerCount(streamId) {
  let count = 0;
  for (const member of roomMembers(streamId)) {
    if (member.state.role !== 'host') count += 1;
  }
  return count;
}

export function notifyUser(userId, payload) {
  const sockets = userSockets.get(userId);
  if (!sockets) return;
  for (const ws of sockets) send(ws, payload);
}

export function broadcastStreamEvent(streamId, payload) {
  broadcast(streamId, payload);
}

export function broadcastStreamEnded(streamId) {
  broadcast(streamId, { type: 'stream:ended', streamId });
  for (const member of roomMembers(streamId)) {
    member.state.streamId = null;
  }
  streamRooms.delete(streamId);
}

export async function pushNotification({ userId, type, actorId, entityId, text }) {
  if (!userId || userId === actorId) return null;
  const notification = {
    id: uid(),
    userId,
    type,
    actorId: actorId || null,
    entityId: entityId || null,
    text,
    createdAt: nowIso(),
    readAt: null,
  };
  await run(
    'INSERT INTO notifications (id, user_id, type, actor_id, entity_id, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [notification.id, userId, type, actorId, entityId, text, notification.createdAt]
  );
  notifyUser(userId, { type: 'notification', notification });
  return notification;
}

async function handleJoin(ws, streamId) {
  const stream = await get('SELECT * FROM live_streams WHERE id = ?', [streamId]);
  if (!stream) {
    send(ws, { type: 'error', code: 'stream_missing', message: 'Az élő közvetítés nem található.' });
    return;
  }
  const isHost = stream.user_id === ws.state.user.id;
  if (!isHost && stream.status !== 'live') {
    send(ws, { type: 'error', code: 'stream_ended', message: 'Ez a közvetítés már véget ért.' });
    return;
  }

  if (ws.state.streamId && ws.state.streamId !== streamId) {
    streamRooms.get(ws.state.streamId)?.delete(ws);
  }

  ws.state.streamId = streamId;
  ws.state.role = isHost ? 'host' : 'viewer';
  if (!streamRooms.has(streamId)) streamRooms.set(streamId, new Set());
  streamRooms.get(streamId).add(ws);

  const count = viewerCount(streamId);
  if (count > Number(stream.viewer_peak || 0)) {
    await run('UPDATE live_streams SET viewer_peak = ? WHERE id = ?', [count, streamId]);
  }

  const history = await all(
    `SELECT m.id, m.body, m.created_at, u.id AS user_id, u.username, u.display_name, u.avatar_url
     FROM live_messages m JOIN users u ON u.id = m.user_id
     WHERE m.stream_id = ? ORDER BY m.created_at ASC LIMIT 80`,
    [streamId]
  );

  send(ws, {
    type: 'stream:joined',
    streamId,
    role: ws.state.role,
    viewers: count,
    chat: history.map((row) => ({
      id: row.id,
      body: row.body,
      createdAt: row.created_at,
      user: {
        id: row.user_id,
        username: row.username,
        displayName: row.display_name,
        avatarUrl: row.avatar_url,
      },
    })),
  });

  if (!isHost) {
    const hostSocket = [...roomMembers(streamId)].find((member) => member.state.role === 'host');
    if (hostSocket) send(hostSocket, { type: 'stream:viewer-joined', streamId, viewerId: ws.state.user.id });
  }
  broadcast(streamId, { type: 'stream:viewers', streamId, viewers: count });
}

async function handleChat(ws, streamId, body) {
  const text = safeText(body, 400);
  if (!text) return;
  if (ws.state.streamId !== streamId) return;
  const stream = await get('SELECT id, status FROM live_streams WHERE id = ?', [streamId]);
  if (!stream || stream.status !== 'live') {
    send(ws, { type: 'error', code: 'stream_ended', message: 'A közvetítés véget ért.' });
    return;
  }
  const id = uid();
  const createdAt = nowIso();
  await run('INSERT INTO live_messages (id, stream_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)', [
    id,
    streamId,
    ws.state.user.id,
    text,
    createdAt,
  ]);
  broadcast(streamId, {
    type: 'chat',
    streamId,
    message: {
      id,
      body: text,
      createdAt,
      user: {
        id: ws.state.user.id,
        username: ws.state.user.username,
        displayName: ws.state.user.displayName,
        avatarUrl: ws.state.user.avatarUrl,
      },
    },
  });
}

async function handleSignal(ws, streamId, to, payload) {
  if (!payload || typeof payload !== 'object') return;
  if (ws.state.streamId !== streamId) return;
  const members = [...roomMembers(streamId)];
  const target = members.find((member) => member.state.user.id === to);
  if (!target) return;

  // Only the broadcaster may create an offer (i.e. publish media). Viewers can
  // never start publishing: the server rejects any offer coming from a viewer.
  if (payload.kind === 'offer' && ws.state.role !== 'host') {
    send(ws, { type: 'error', code: 'publish_denied', message: 'Nézőként nem közvetíthetsz.' });
    return;
  }
  if (payload.kind === 'offer' && target.state.role !== 'viewer') return;

  send(target, {
    type: 'signal',
    streamId,
    from: ws.state.user.id,
    role: ws.state.role,
    payload,
  });
}

async function handleDirectMessage(ws, toId, body) {
  const text = safeText(body, 1000);
  if (!text) return;
  const target = await get('SELECT id, banned FROM users WHERE id = ?', [toId]);
  if (!target || Number(target.banned) === 1) {
    send(ws, { type: 'error', code: 'user_missing', message: 'A címzett nem található.' });
    return;
  }
  const id = uid();
  const createdAt = nowIso();
  await run('INSERT INTO messages (id, from_id, to_id, body, created_at) VALUES (?, ?, ?, ?, ?)', [
    id,
    ws.state.user.id,
    toId,
    text,
    createdAt,
  ]);
  const message = {
    id,
    body: text,
    createdAt,
    readAt: null,
    from: {
      id: ws.state.user.id,
      username: ws.state.user.username,
      displayName: ws.state.user.displayName,
      avatarUrl: ws.state.user.avatarUrl,
    },
    toId,
  };
  send(ws, { type: 'dm:sent', message });
  notifyUser(toId, { type: 'dm', message: { ...message, fromId: ws.state.user.id } });
  await pushNotification({
    userId: toId,
    type: 'message',
    actorId: ws.state.user.id,
    entityId: ws.state.user.id,
    text: `${ws.state.user.displayName} privát üzenetet küldött.`,
  });
}

export function attachRealtime(server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', async (req, socket, head) => {
    let pathname = '/';
    try {
      pathname = new URL(req.url, 'http://localhost').pathname;
    } catch {
      /* ignore */
    }
    if (pathname !== '/ws') {
      socket.destroy();
      return;
    }
    const cookies = parseCookies(req.headers.cookie);
    const user = await userFromToken(cookies.ht_session).catch(() => null);
    if (!user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.state = { user, streamId: null, role: null };
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    const userId = ws.state.user.id;
    if (!userSockets.has(userId)) userSockets.set(userId, new Set());
    userSockets.get(userId).add(ws);
    send(ws, { type: 'ready', user: publicUser(ws.state.user) });

    ws.on('message', async (raw) => {
      let data;
      try {
        data = JSON.parse(raw.toString());
      } catch {
        return;
      }
      try {
        switch (data.type) {
          case 'ping':
            send(ws, { type: 'pong' });
            break;
          case 'stream:join':
            await handleJoin(ws, String(data.streamId || ''));
            break;
          case 'stream:leave': {
            const streamId = ws.state.streamId;
            if (streamId) {
              roomMembers(streamId).delete(ws);
              broadcast(streamId, {
                type: 'stream:viewers',
                streamId,
                viewers: viewerCount(streamId),
              });
              ws.state.streamId = null;
              ws.state.role = null;
            }
            break;
          }
          case 'stream:chat':
            await handleChat(ws, String(data.streamId || ''), data.body);
            break;
          case 'signal':
            await handleSignal(ws, String(data.streamId || ''), String(data.to || ''), data.payload);
            break;
          case 'dm':
            await handleDirectMessage(ws, String(data.toId || ''), data.body);
            break;
          default:
            break;
        }
      } catch (error) {
        send(ws, { type: 'error', code: 'server_error', message: 'Váratlan hiba történt.' });
      }
    });

    ws.on('close', () => {
      const streamId = ws.state?.streamId;
      if (streamId) {
        roomMembers(streamId).delete(ws);
        broadcast(streamId, { type: 'stream:viewers', streamId, viewers: viewerCount(streamId) });
      }
      const sockets = userSockets.get(userId);
      if (sockets) {
        sockets.delete(ws);
        if (!sockets.size) userSockets.delete(userId);
      }
    });
  });

  return wss;
}

/* ------------------------------------------------------------------
 * HTTP polling csatorna
 * Egyes hoszting környezetek proxyja nem engedi át a WebSocket
 * upgrade-et. Ez a réteg ugyanazokat az eseményeket szállítja
 * rövid HTTP kérésekkel: nézői jelenlét, WebRTC signal, chat, DM.
 * ------------------------------------------------------------------ */
const pollRooms = new Map(); // streamId -> Map<userId, { role, lastSeen, user }>
const signalQueues = new Map(); // `${streamId}|${userId}` -> [{ seq, event }]
let signalSeq = 0;
const POLL_TTL_MS = 45_000;

function queueKey(streamId, userId) {
  return `${streamId}|${userId}`;
}

function enqueueSignal(streamId, userId, event) {
  const key = queueKey(streamId, userId);
  const list = signalQueues.get(key) || [];
  signalSeq += 1;
  list.push({ seq: signalSeq, event });
  if (list.length > 240) list.splice(0, list.length - 240);
  signalQueues.set(key, list);
}

function pruneRoom(streamId) {
  const room = pollRooms.get(streamId);
  if (!room) return null;
  const cutoff = Date.now() - POLL_TTL_MS;
  for (const [userId, member] of room) {
    if (member.lastSeen < cutoff) room.delete(userId);
  }
  return room;
}

export function pollViewers(streamId) {
  const room = pruneRoom(streamId);
  if (!room) return 0;
  let count = 0;
  for (const member of room.values()) {
    if (member.role !== 'host') count += 1;
  }
  return count;
}

export function pollJoin(streamId, user, role) {
  const room = pollRooms.get(streamId) || new Map();
  pollRooms.set(streamId, room);
  const previous = room.get(user.id);
  room.set(user.id, { role, lastSeen: Date.now(), user: publicUser(user) });
  if (role === 'viewer' && (!previous || previous.role !== 'viewer')) {
    for (const [id, member] of room) {
      if (member.role === 'host' && id !== user.id) {
        enqueueSignal(streamId, id, {
          type: 'stream:viewer-joined',
          streamId,
          viewerId: user.id,
          viewer: publicUser(user),
        });
      }
    }
  }
  return { role, viewers: pollViewers(streamId) };
}

export function pollLeave(streamId, userId) {
  const room = pollRooms.get(streamId);
  if (room) room.delete(userId);
  signalQueues.delete(queueKey(streamId, userId));
  const remaining = pollViewers(streamId);
  if (room) {
    for (const [id, member] of room) {
      if (member.role === 'host') {
        enqueueSignal(streamId, id, { type: 'stream:viewer-left', streamId, viewerId: userId });
      }
    }
  }
  return remaining;
}

export function pollSignal(streamId, fromUser, toId, payload) {
  const room = pruneRoom(streamId);
  if (!room || !room.has(toId) || !room.has(fromUser.id)) return false;
  const sender = room.get(fromUser.id);
  enqueueSignal(streamId, toId, {
    type: 'signal',
    streamId,
    from: fromUser.id,
    role: sender?.role || 'viewer',
    payload,
  });
  return true;
}

export function pollEvents(streamId, userId, sinceSeq = 0) {
  const room = pruneRoom(streamId);
  if (room?.has(userId)) room.get(userId).lastSeen = Date.now();
  const key = queueKey(streamId, userId);
  const list = signalQueues.get(key) || [];
  const events = list.filter((entry) => entry.seq > Number(sinceSeq || 0)).map((entry) => entry.event);
  const lastSeq = list.length ? list[list.length - 1].seq : Number(sinceSeq || 0);
  return { events, seq: lastSeq };
}

export function pollBroadcast(streamId, payload) {
  const room = pruneRoom(streamId);
  if (!room) return;
  for (const userId of room.keys()) enqueueSignal(streamId, userId, payload);
}
