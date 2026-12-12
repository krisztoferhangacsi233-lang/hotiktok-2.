import { useEffect, useState } from 'react';

export function DevBadge({ text = 'FEJLESZTÉS ALATT', small = false }) {
  return <span className={`dev-badge ${small ? 'dev-badge-sm' : ''}`}>{text}</span>;
}

export default function Toasts() {
  const [items, setItems] = useState([]);

  useEffect(() => {
    const handler = (event) => {
      const item = event.detail;
      setItems((current) => [...current.slice(-3), item]);
      setTimeout(() => {
        setItems((current) => current.filter((entry) => entry.id !== item.id));
      }, 4200);
    };
    window.addEventListener('ht:toast', handler);
    return () => window.removeEventListener('ht:toast', handler);
  }, []);

  if (!items.length) return null;

  return (
    <div className="toast-wrap" role="status" aria-live="polite">
      {items.map((item) => (
        <div key={item.id} className={`toast toast-${item.tone || 'info'}`}>
          <span className="toast-icon" aria-hidden="true">
            {item.tone === 'error' ? '⚠' : item.tone === 'success' ? '❄' : 'ℹ'}
          </span>
          <span>{item.message}</span>
        </div>
      ))}
    </div>
  );
}
