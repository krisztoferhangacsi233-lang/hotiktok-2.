import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { api } from '../api.js';
import { useSocketEvent, toast } from '../hooks.js';
import Logo from './Logo.jsx';
import Avatar from './Avatar.jsx';
import Composer from './Composer.jsx';

const NAV = [
  { to: '/', label: 'Kezdőlap', icon: '❄', end: true },
  { to: '/felfedezo', label: 'Felfedező', icon: '🧭' },
  { to: '/live', label: 'LIVE', icon: '🔴' },
  { to: '/uzenetek', label: 'Üzenetek', icon: '✉' },
  { to: '/profil', label: 'Profil', icon: '👤', profile: true },
];

export default function Layout({ children }) {
  const { user, logout, isAdmin } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [unread, setUnread] = useState(user?.unreadNotifications || 0);
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  const menuRef = useRef(null);
  // A saját profil mindig a bejelentkezett felhasználó /u/:username útvonalára visz.
  const profilePath = user?.username ? `/u/${user.username}` : '/belepes';

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onClick = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    api
      .get('/notifications')
      .then((data) => {
        if (active) setUnread(data.unread || 0);
      })
      .catch(() => {});
    const handler = () => {
      api
        .get('/notifications')
        .then((data) => active && setUnread(data.unread || 0))
        .catch(() => {});
    };
    window.addEventListener('ht:notifications-changed', handler);
    return () => {
      active = false;
      window.removeEventListener('ht:notifications-changed', handler);
    };
  }, [user?.id]);

  useSocketEvent('notification', (data) => {
    setUnread((count) => count + 1);
    if (data.notification?.text) toast(data.notification.text, 'info');
  });

  useSocketEvent('dm', () => {
    if (!location.pathname.startsWith('/uzenetek')) {
      toast('Új privát üzeneted érkezett.', 'info');
    }
  });

  function submitSearch(event) {
    event.preventDefault();
    const term = query.trim();
    if (term) navigate(`/kereses?q=${encodeURIComponent(term)}`);
  }

  async function handleLogout() {
    await logout();
    navigate('/letoltes');
  }

  return (
    <div className="app-shell">
      <header className="topbar glass-bar">
        <div className="topbar-inner">
          <Logo />
          <form className="topbar-search" onSubmit={submitSearch} role="search">
            <span aria-hidden="true">🔍</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Keresés: ember, videó, #címke"
              aria-label="Keresés a HÓTIKTOK-on"
            />
          </form>
          <nav className="topbar-links" aria-label="Fő navigáció">
            <NavLink to="/live" className="nav-link">
              LIVE
            </NavLink>
            <NavLink to="/hocoin" className="nav-link">
              HÓCOIN
            </NavLink>
            <NavLink to="/hobolt" className="nav-link">
              HÓBOLT
            </NavLink>
            <NavLink to="/letoltes" className="nav-link">
              Letöltés
            </NavLink>
          </nav>
          <div className="topbar-actions">
            <Link to="/ertesitesek" className="bell" aria-label={`Értesítések${unread ? `, ${unread} olvasatlan` : ''}`}>
              🔔
              {unread > 0 && <span className="bell-dot">{unread > 9 ? '9+' : unread}</span>}
            </Link>
            <div className="user-menu" ref={menuRef}>
              <button
                type="button"
                className="user-menu-btn"
                onClick={() => setMenuOpen((open) => !open)}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
              >
                <Avatar user={user} size={38} link={false} />
              </button>
              {menuOpen && (
                <div className="dropdown card" role="menu">
                  <div className="dropdown-user">
                    <strong>{user?.displayName}</strong>
                    <span className="muted">@{user?.username}</span>
                  </div>
                  <Link to={`/u/${user?.username}`} role="menuitem">
                    Profilom
                  </Link>
                  <Link to="/beallitasok" role="menuitem">
                    Beállítások
                  </Link>
                  <Link to="/hocoin" role="menuitem">
                    HÓCOIN
                  </Link>
                  <Link to="/hobolt" role="menuitem">
                    HÓBOLT
                  </Link>
                  {isAdmin && (
                    <Link to="/admin" role="menuitem">
                      Tulajdonosi központ
                    </Link>
                  )}
                  <button type="button" role="menuitem" onClick={handleLogout}>
                    Kijelentkezés
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="app-main">{children}</main>

      <nav className="bottom-nav glass-bar" aria-label="Mobil navigáció">
        {NAV.map((item) => {
          const target = item.profile ? profilePath : item.to;
          return (
            <NavLink
              key={item.to}
              to={target}
              end={item.end}
              className={({ isActive }) => `bottom-link ${isActive ? 'active' : ''}`}
            >
              <span className="bottom-icon" aria-hidden="true">
                {item.icon}
              </span>
              <span className="bottom-label">{item.label}</span>
              {item.to === '/ertesitesek' && unread > 0 && <span className="bell-dot">{unread}</span>}
            </NavLink>
          );
        })}
        <button
          type="button"
          className="bottom-link bottom-create"
          onClick={() => setComposerOpen(true)}
          aria-label="Új bejegyzés"
        >
          <span className="bottom-icon" aria-hidden="true">
            ＋
          </span>
          <span className="bottom-label">Új</span>
        </button>
      </nav>

      <button type="button" className="fab" onClick={() => setComposerOpen(true)} aria-label="Új bejegyzés készítése">
        ＋
      </button>

      <Composer
        open={composerOpen}
        onClose={() => setComposerOpen(false)}
        onCreated={() => {
          window.dispatchEvent(new CustomEvent('ht:feed-refresh'));
        }}
      />
    </div>
  );
}
