import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, timeAgo } from '../api.js';
import { useSocketEvent, toast } from '../hooks.js';
import Avatar from '../components/Avatar.jsx';

const ICONS = {
  like: '❤',
  follow: '❄',
  message: '💬',
  live: '📡',
  comment: '💬',
  system: '⚙',
  report: '🚩',
  admin: '🛡',
};

export default function Notifications() {
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const data = await api.get('/notifications');
      setItems(data.notifications);
      setUnread(data.unread);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  useSocketEvent('notification', (data) => {
    if (data.notification) {
      setItems((current) => [data.notification, ...current]);
      setUnread((current) => current + 1);
    }
  });

  async function markRead() {
    try {
      await api.post('/notifications/read');
      setUnread(0);
      setItems((current) => current.map((item) => ({ ...item, read: true })));
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function linkFor(item) {
    if (item.type === 'follow' || item.type === 'message') {
      return item.type === 'message' ? `/uzenetek/${item.entityId}` : `/u/${item.actor?.username}`;
    }
    if (item.type === 'live') return `/live/${item.entityId}`;
    if (item.actor?.username) return `/u/${item.actor.username}`;
    return '/';
  }

  return (
    <div className="page">
      <div className="section-head">
        <div>
          <p className="eyebrow">ÉRTESÍTÉSEK</p>
          <h1>Havas hírek ❄</h1>
          <p className="muted">{unread > 0 ? `${unread} olvasatlan értesítés` : 'Minden értesítést elolvastál.'}</p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={markRead} disabled={unread === 0}>
          Összes olvasottnak jelölése
        </button>
      </div>

      {loading && <div className="skeleton" style={{ height: 80 }} />}

      {!loading && items.length === 0 && (
        <div className="empty card">
          <span className="empty-icon">🔔</span>
          <h2>Még nincs értesítésed</h2>
          <p className="muted">Amikor valaki kedveli a bejegyzésedet, követ vagy üzen, itt látszik.</p>
        </div>
      )}

      <div className="notification-list">
        {items.map((item) => (
          <Link key={item.id} to={linkFor(item)} className={`notification card ${item.read ? '' : 'unread'}`}>
            <span className="notification-icon" aria-hidden="true">
              {ICONS[item.type] || '❄'}
            </span>
            {item.actor ? <Avatar user={item.actor} size={36} link={false} /> : null}
            <div className="notification-text">
              <strong>{item.actor?.displayName || 'HÓTIKTOK'}</strong>
              <span>{item.text}</span>
              <time className="muted small">{timeAgo(item.createdAt)}</time>
            </div>
            {!item.read && <span className="dot" aria-label="olvasatlan" />}
          </Link>
        ))}
      </div>
    </div>
  );
}
