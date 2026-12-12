const listeners = new Set();
const statusListeners = new Set();

let socket = null;
let status = 'idle';
let reconnectTimer = null;
let heartbeat = null;
let attempts = 0;
let manualClose = false;

function setStatus(next) {
  status = next;
  for (const listener of statusListeners) listener(next);
}

function wsUrl() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

export function connectSocket() {
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
    return socket;
  }
  manualClose = false;
  setStatus('connecting');
  const ws = new WebSocket(wsUrl());
  socket = ws;

  ws.onopen = () => {
    attempts = 0;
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
    for (const listener of listeners) listener(data);
  };

  ws.onclose = () => {
    clearInterval(heartbeat);
    setStatus('closed');
    socket = null;
    if (manualClose) return;
    attempts += 1;
    const delay = Math.min(15000, 800 * 2 ** Math.min(attempts, 4));
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      if (!manualClose) connectSocket();
    }, delay);
  };

  ws.onerror = () => {
    setStatus('error');
  };

  return ws;
}

export function disconnectSocket() {
  manualClose = true;
  clearTimeout(reconnectTimer);
  clearInterval(heartbeat);
  if (socket) {
    socket.close();
    socket = null;
  }
  setStatus('idle');
}

export function sendSocket(payload) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(payload));
  return true;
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
