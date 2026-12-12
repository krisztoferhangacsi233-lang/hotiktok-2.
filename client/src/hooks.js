import { useEffect, useRef } from 'react';
import { onSocket } from './socket.js';

export function useSocketEvent(type, handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    return onSocket((data) => {
      if (!type || data.type === type) ref.current(data);
    });
  }, [type]);
}

export function toast(message, tone = 'info') {
  window.dispatchEvent(new CustomEvent('ht:toast', { detail: { message, tone, id: Date.now() + Math.random() } }));
}

export function notifyNotificationsChanged() {
  window.dispatchEvent(new CustomEvent('ht:notifications-changed'));
}
