/**
 * HÓTIKTOK valós idejű réteg.
 *
 * Elsődleges csatorna a WebSocket (/ws). Ha a hoszting proxy nem engedi át a
 * WebSocket upgrade-et, a réteg automatikusan HTTP polling csatornára vált,
 * és ugyanazokat az eseményeket szállítja: LIVE chat, WebRTC signal,
 * nézői jelenlét, privát üzenet és értesítés.
 */
const listeners = new Set();
const statusListeners = new Set();

let socket = null;
let status = 'idle';
let transport = 'ws';
let reconnectTimer = null;
let heartbeat = null;
let attempts = 0;
let manualClose = false;
let opened = false;

const joinedStreams = new Map(); // streamId -> { since, seq }
let pollTimer = null;
let pollBusy = false;
let polling = false;
let inboxSince = new Date().toISOString();

function setStatus(next) {
  status = next;
  for (const listener of statusListeners) listener(next);
}

function emit(data) {
  for (const listener of listeners) listener(data);
}

function wsUrl() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

async function postJson(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || 'A művelet nem sikerült.');
    error.status = res.status;
    error.code = data.code;
    throw error;
  }
  return data;
}

/* ---------------- HTTP polling csatorna ---------------- */

async function pollingJoin(streamId) {
  try {
    const data = await postJson(`/api/live/${encodeURIComponent(streamId)}/join`);
    const chat = data.chat || [];
    const last = chat.length ? chat[chat.length - 1].createdAt : new Date().toISOString();
    joinedStreams.set(streamId, { since: last, seq: 0 });
    emit({ type: 'stream:joined', streamId, role: data.role, viewers: data.viewers, chat });
    if (data.stream?.status === 'ended' && data.role !== 'host') {
      emit({ type: 'stream:ended', streamId });
    }
  } catch (error) {
    if (error.status === 410) {
      emit({ type: 'stream:ended', streamId });
      emit({ type: 'error', code: 'stream_ended', message: error.message });
      return;
    }
    emit({ type: 'error', code: 'join_failed', message: error.message });
  }
}

async function pollingLeave(streamId) {
  const id = streamId || [...joinedStreams.keys()][0];
  if (!id) return;
  joinedStreams.delete(id);
  try {
    await postJson(`/api/live/${encodeURIComponent(id)}/leave`);
  } catch {
    /* a jelenlét lejár magától is */
  }
}

async function pollingChat({ streamId, body }) {
  try {
    const data = await postJson(`/api/live/${encodeURIComponent(streamId)}/chat`, { body });
    emit({ type: 'chat', streamId, message: data.message });
  } catch (error) {
    emit({ type: 'error', code: 'chat_failed', message: error.message });
  }
}

async function pollingSignal({ streamId, to, payload }) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await postJson(`/api/live/${encodeURIComponent(streamId)}/signal`, { to, payload });
      return;
    } catch (error) {
      if (error.status === 409 && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        continue;
      }
      return;
    }
  }
}

async function pollingDm({ toId, body }) {
  try {
    await postJson('/api/messages', { toId, body });
  } catch (error) {
    emit({ type: 'error', code: 'dm_failed', message: error.message });
  }
}

async function pollOnce() {
  if (!polling || pollBusy) return;
  pollBusy = true;
  try {
    for (const [streamId, state] of joinedStreams) {
      const params = new URLSearchParams({ since: state.since, seq: String(state.seq) });
      const res = await fetch(`/api/live/${encodeURIComponent(streamId)}/poll?${params}`, {
        credentials: 'include',
      });
      if (res.status === 404 || res.status === 410) {
        joinedStreams.delete(streamId);
        emit({ type: 'stream:ended', streamId });
        continue;
      }
      if (!res.ok) continue;
      const data = await res.json();
      if (typeof data.seq === 'number') state.seq = data.seq;
      for (const message of data.chat || []) {
        if (message.createdAt) state.since = message.createdAt;
        emit({ type: 'chat', streamId, message });
      }
      for (const event of data.events || []) emit(event);
      emit({ type: 'stream:viewers', streamId, viewers: data.viewers });
      if (data.status === 'ended') {
        joinedStreams.delete(streamId);
        emit({ type: 'stream:ended', streamId });
      }
    }

    const inbox = await fetch(`/api/realtime/inbox?since=${encodeURIComponent(inboxSince)}`, {
      credentials: 'include',
    });
    if (inbox.ok) {
      const data = await inbox.json();
      if (data.cursor) inboxSince = data.cursor;
      for (const notification of data.notifications || []) emit({ type: 'notification', notification });
      for (const message of data.messages || []) emit({ type: 'dm', message });
    }
  } catch {
    /* átmeneti hálózati hiba: a következő kör újrapróbálja */
  } finally {
    pollBusy = false;
  }
}

function startPolling() {
  if (polling) return;
  polling = true;
  transport = 'polling';
  clearTimeout(reconnectTimer);
  clearInterval(heartbeat);
  setStatus('open');
  clearInterval(pollTimer);
  pollTimer = setInterval(pollOnce, 1500);
  pollOnce();
}

function stopPolling() {
  polling = false;
  clearInterval(pollTimer);
  pollTimer = null;
  joinedStreams.clear();
}

/* ---------------- WebSocket csatorna ---------------- */

export function connectSocket() {
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
    return socket;
  }
  if (polling) return null;
  manualClose = false;
  opened = false;
  setStatus('connecting');
  const ws = new WebSocket(wsUrl());
  socket = ws;

  ws.onopen = () => {
    attempts = 0;
    opened = true;
    transport = 'ws';
    setStatus('open');
    clearInterval(heartbeat);
    heartbeat = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
    }, 25000);
  };

  ws.onmessage = (event) => {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }
    emit(data);
  };

  ws.onclose = () => {
    clearInterval(heartbeat);
    socket = null;
    if (manualClose) {
      setStatus('closed');
      return;
    }
    // Ha a kézfogás egyáltalán nem sikerült (proxy), HTTP polling csatornára váltunk.
    if (!opened) {
      startPolling();
      return;
    }
    setStatus('closed');
    attempts += 1;
    const delay = Math.min(15000, 800 * 2 ** Math.min(attempts, 4));
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      if (!manualClose) connectSocket();
    }, delay);
  };

  ws.onerror = () => {
    if (!opened) setStatus('error');
  };

  return ws;
}

export function disconnectSocket() {
  manualClose = true;
  clearTimeout(reconnectTimer);
  clearInterval(heartbeat);
  stopPolling();
  if (socket) {
    socket.close();
    socket = null;
  }
  setStatus('idle');
}

export function sendSocket(payload) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
    return true;
  }
  if (!polling) return false;
  switch (payload?.type) {
    case 'stream:join':
      void pollingJoin(payload.streamId);
      return true;
    case 'stream:leave':
      void pollingLeave(payload.streamId);
      return true;
    case 'stream:chat':
      void pollingChat(payload);
      return true;
    case 'signal':
      void pollingSignal(payload);
      return true;
    case 'dm':
      void pollingDm(payload);
      return true;
    default:
      return true;
  }
}

export function onSocket(handler) {
  listeners.add(handler);
  return () => listeners.delete(handler);
}

export function onSocketStatus(handler) {
  statusListeners.add(handler);
  handler(status);
  return () => statusListeners.delete(handler);
}

export function currentTransport() {
  return transport;
}
