import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, timeAgo } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../hooks.js';
import Avatar from '../components/Avatar.jsx';
import Logo from '../components/Logo.jsx';

const TABS = [
  { id: 'overview', label: 'Áttekintés' },
  { id: 'users', label: 'Felhasználók' },
  { id: 'reports', label: 'Jelentések' },
  { id: 'streams', label: 'Élő adások' },
  { id: 'logs', label: 'Biztonsági naplók' },
  { id: 'maintenance', label: 'Karbantartás' },
];

const ROLE_LABELS = {
  owner: 'Tulajdonos',
  admin: 'Admin',
  moderator: 'Moderátor',
  user: 'Felhasználó',
};

function StatCard({ label, value, hint }) {
  return (
    <div className="stat-card glass">
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

export default function Admin() {
  const { user, isAdmin, refresh } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState('overview');
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [reports, setReports] = useState([]);
  const [streams, setStreams] = useState([]);
  const [logs, setLogs] = useState([]);
  const [query, setQuery] = useState('');
  const [maintenance, setMaintenance] = useState({ enabled: false, message: '' });
  const [needs2fa, setNeeds2fa] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  async function loadOverview() {
    try {
      const data = await api.get('/admin/overview');
      setOverview(data);
      setMaintenance({ enabled: data.maintenance, message: '' });
      setNeeds2fa(false);
      setError('');
    } catch (err) {
      if (err.code === '2fa_required' || err.status === 403) {
        setNeeds2fa(true);
        setError(err.message);
      } else {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    loadOverview();
  }, [user?.id]);

  async function loadUsers(search = query) {
    try {
      const data = await api.get(`/admin/users?q=${encodeURIComponent(search)}`);
      setUsers(data.users);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function loadReports() {
    try {
      const data = await api.get('/admin/reports');
      setReports(data.reports);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function loadStreams() {
    try {
      const data = await api.get('/admin/streams');
      setStreams(data.streams);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function loadLogs() {
    try {
      const data = await api.get('/admin/logs');
      setLogs(data.logs);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  useEffect(() => {
    if (needs2fa || !user) return;
    if (tab === 'users') loadUsers();
    if (tab === 'reports') loadReports();
    if (tab === 'streams') loadStreams();
    if (tab === 'logs') loadLogs();
    if (tab === 'maintenance') {
      api
        .get('/admin/maintenance')
        .then((data) => setMaintenance(data))
        .catch((err) => toast(err.message, 'error'));
    }
  }, [tab, needs2fa, user?.id]);

  async function updateUser(target, patch) {
    try {
      const data = await api.patch(`/admin/users/${target.id}`, patch);
      setUsers((current) =>
        current.map((item) =>
          item.id === target.id ? { ...item, role: data.user.role, banned: data.user.banned } : item
        )
      );
      toast(`${target.username} frissítve.`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function setReportStatus(report, status) {
    try {
      await api.patch(`/admin/reports/${report.id}`, { status });
      setReports((current) => current.map((item) => (item.id === report.id ? { ...item, status } : item)));
      toast('Jelentés állapota frissítve.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function saveMaintenance(next) {
    try {
      const data = await api.post('/admin/maintenance', next);
      setMaintenance((current) => ({ ...current, enabled: data.enabled, message: data.message }));
      toast(data.enabled ? 'Karbantartási mód bekapcsolva.' : 'Karbantartási mód kikapcsolva.', 'success');
      await refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function endStream(stream) {
    try {
      await api.post(`/live/${stream.id}/end`);
      toast('Adás lezárva.', 'success');
      await loadStreams();
      await loadOverview();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  if (!user) {
    return (
      <div className="page admin-page">
        <div className="empty card">
          <h2>Tulajdonosi központ</h2>
          <p className="muted">Az admin felület eléréséhez be kell jelentkezned.</p>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/belepes')}>
            Belépés
          </button>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="page admin-page">
        <div className="empty card">
          <span className="empty-icon">🛡</span>
          <h2>Nincs jogosultságod</h2>
          <p className="muted">Ez a terület csak tulajdonos és admin számára érhető el.</p>
          <Link to="/" className="btn btn-ghost">
            Vissza a főoldalra
          </Link>
        </div>
      </div>
    );
  }

  if (needs2fa) {
    return (
      <div className="page admin-page">
        <div className="admin-lock card">
          <Logo size="lg" />
          <h1>Kétlépcsős azonosítás szükséges</h1>
          <p className="muted">{error}</p>
          <p className="muted">
            A tulajdonosi központ csak megerősített munkamenettel nyitható meg. Add meg a hitelesítő alkalmazás
            6 jegyű kódját a beállításokban.
          </p>
          <Link to="/beallitasok" className="btn btn-primary">
            Ugrás a beállításokhoz
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page admin-page">
      <header className="admin-head">
        <div>
          <p className="eyebrow">TULAJDONOSI KÖZPONT</p>
          <h1>HÓTIKTOK vezérlőterem</h1>
          <p className="muted small">
            Bejelentkezve: {user.displayName} ({ROLE_LABELS[user.role]})
          </p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={loadOverview}>
          ⟳ Frissítés
        </button>
      </header>

      <nav className="admin-tabs">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={tab === item.id ? 'active' : ''}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {loading && <div className="skeleton" style={{ height: 160 }} />}

      {!loading && tab === 'overview' && overview && (
        <>
          <div className="stat-grid">
            <StatCard label="Felhasználók" value={overview.totals.users} hint={`${overview.totals.bannedUsers} felfüggesztve`} />
            <StatCard label="Bejegyzések" value={overview.totals.posts} hint={`${overview.totals.likes} kedvelés`} />
            <StatCard label="Élő adások" value={overview.totals.liveNow} hint={`${overview.totals.liveTotal} összesen`} />
            <StatCard label="Nyitott jelentések" value={overview.totals.openReports} hint="moderálásra vár" />
            <StatCard label="Üzenetek" value={overview.totals.messages} hint="privát beszélgetések" />
            <StatCard label="Naplóbejegyzések" value={overview.totals.logEntries} hint="biztonsági események" />
          </div>

          <div className="admin-columns">
            <section className="card">
              <h2>Regisztrációk (utolsó napok)</h2>
              {overview.signups.length === 0 && <p className="muted">Nincs még regisztráció.</p>}
              <ul className="bar-list">
                {overview.signups.map((row) => (
                  <li key={row.day}>
                    <span>{row.day}</span>
                    <span className="bar" style={{ width: `${Math.min(100, row.total * 12)}%` }} />
                    <strong>{row.total}</strong>
                  </li>
                ))}
              </ul>
            </section>

            <section className="card">
              <h2>Rendszer állapot</h2>
              <dl className="settings-list">
                <div>
                  <dt>Adatbázis</dt>
                  <dd>{overview.system.database}</dd>
                </div>
                <div>
                  <dt>Tárhely</dt>
                  <dd>{overview.system.storage}</dd>
                </div>
                <div>
                  <dt>Node</dt>
                  <dd>{overview.system.node}</dd>
                </div>
                <div>
                  <dt>Üzemidő</dt>
                  <dd>{Math.floor(overview.system.uptimeSeconds / 60)} perc</dd>
                </div>
                <div>
                  <dt>Karbantartás</dt>
                  <dd>{overview.maintenance ? 'BE' : 'KI'}</dd>
                </div>
              </dl>
            </section>
          </div>

          <div className="admin-columns">
            <section className="card">
              <h2>Legkedveltebb bejegyzések</h2>
              {overview.topPosts.length === 0 && <p className="muted">Nincs adat.</p>}
              <ul className="plain-list">
                {overview.topPosts.map((post) => (
                  <li key={post.id}>
                    <strong>{post.likeCount} ❤</strong>
                    <span>{post.caption || '(kép nélküli szöveg)'}</span>
                    <span className="muted small">@{post.author.username}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="card">
              <h2>Aktív adások</h2>
              {overview.liveStreams.length === 0 && <p className="muted">Jelenleg nincs élő adás.</p>}
              <ul className="plain-list">
                {overview.liveStreams.map((stream) => (
                  <li key={stream.id}>
                    <strong>🔴 {stream.viewers} néző</strong>
                    <span>{stream.title}</span>
                    <Link to={`/live/${stream.id}`} className="small">
                      Megnyitás
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <section className="card">
            <h2>Legutóbbi biztonsági események</h2>
            <ul className="plain-list">
              {overview.recentLogs.map((entry) => (
                <li key={entry.id}>
                  <code>{entry.action}</code>
                  <span>{entry.username || 'névtelen'}</span>
                  <span className="muted small">
                    {entry.ip || '–'} · {timeAgo(entry.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      {!loading && tab === 'users' && (
        <section className="card">
          <div className="admin-toolbar">
            <h2>Felhasználók és jogosultságok</h2>
            <form
              className="search-inline"
              onSubmit={(event) => {
                event.preventDefault();
                loadUsers();
              }}
            >
              <input
                className="input"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Keresés név, e-mail…"
              />
              <button type="submit" className="btn btn-ghost btn-sm">
                Keresés
              </button>
            </form>
          </div>
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Felhasználó</th>
                  <th>E-mail</th>
                  <th>Jogosultság</th>
                  <th>Állapot</th>
                  <th>Műveletek</th>
                </tr>
              </thead>
              <tbody>
                {users.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <div className="table-user">
                        <Avatar user={row} size={32} />
                        <div>
                          <Link to={`/u/${row.username}`}>{row.displayName}</Link>
                          <span className="muted small">@{row.username}</span>
                        </div>
                      </div>
                    </td>
                    <td className="small">{row.email}</td>
                    <td>
                      <select
                        className="input select"
                        value={row.role}
                        onChange={(event) => updateUser(row, { role: event.target.value })}
                        disabled={row.isMe}
                      >
                        <option value="user">Felhasználó</option>
                        <option value="moderator">Moderátor</option>
                        <option value="admin">Admin</option>
                        <option value="owner">Tulajdonos</option>
                      </select>
                    </td>
                    <td>
                      {row.banned ? (
                        <span className="pill pill-danger">Felfüggesztve</span>
                      ) : (
                        <span className="pill pill-ok">Aktív</span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={row.isMe}
                        onClick={() => updateUser(row, { banned: !row.banned })}
                      >
                        {row.banned ? 'Feloldás' : 'Felfüggesztés'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!loading && tab === 'reports' && (
        <section className="card">
          <h2>Bejelentések és moderálás</h2>
          {reports.length === 0 && <p className="muted">Nincs bejelentés.</p>}
          <ul className="report-list">
            {reports.map((report) => (
              <li key={report.id} className="report-row">
                <div>
                  <strong>
                    {report.targetType === 'user' ? '👤 Felhasználó' : '📸 Bejegyzés'} jelentés
                  </strong>
                  <p>{report.reason}</p>
                  <p className="muted small">
                    Jelentő: @{report.reporter.username} · {timeAgo(report.createdAt)} ·{' '}
                    {report.status === 'open' ? 'nyitott' : report.status === 'resolved' ? 'megoldva' : 'elutasítva'}
                  </p>
                  {report.targetType === 'post' && (
                    <Link to={`/poszt/${report.targetId}`} className="small">
                      Bejegyzés megnyitása
                    </Link>
                  )}
                </div>
                <div className="report-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setReportStatus(report, 'resolved')}
                  >
                    Megoldva
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setReportStatus(report, 'dismissed')}
                  >
                    Elutasítás
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!loading && tab === 'streams' && (
        <section className="card">
          <h2>Élő adások</h2>
          {streams.length === 0 && <p className="muted">Még nem indult adás.</p>}
          <ul className="plain-list">
            {streams.map((stream) => (
              <li key={stream.id}>
                <strong>{stream.status === 'live' ? '🔴 ÉLŐ' : '⚪ VÉGET ÉRT'}</strong>
                <span>{stream.title}</span>
                <span className="muted small">
                  @{stream.host.username} · csúcs {stream.viewerPeak} néző
                </span>
                {stream.status === 'live' && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => endStream(stream)}>
                    Lezárás
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {!loading && tab === 'logs' && (
        <section className="card">
          <h2>Biztonsági napló</h2>
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Időpont</th>
                  <th>Művelet</th>
                  <th>Felhasználó</th>
                  <th>IP</th>
                  <th>Részletek</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((entry) => (
                  <tr key={entry.id}>
                    <td className="small">{new Date(entry.createdAt).toLocaleString('hu-HU')}</td>
                    <td>
                      <code>{entry.action}</code>
                    </td>
                    <td className="small">{entry.username || '–'}</td>
                    <td className="small">{entry.ip || '–'}</td>
                    <td className="small muted">{entry.meta || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!loading && tab === 'maintenance' && (
        <section className="card">
          <h2>Karbantartási mód</h2>
          <p className="muted">
            Bekapcsolva a látogatók karbantartási oldalt látnak, és csak a tulajdonos/admin fiókok léphetnek be.
          </p>
          <div className="maintenance-box">
            <span className={`pill ${maintenance.enabled ? 'pill-warn' : 'pill-ok'}`}>
              {maintenance.enabled ? 'KARBANTARTÁS AKTÍV' : 'NORMÁL ÜZEM'}
            </span>
            <label className="field">
              <span>Üzenet a látogatóknak</span>
              <textarea
                className="input textarea"
                rows={3}
                value={maintenance.message}
                onChange={(event) => setMaintenance({ ...maintenance, message: event.target.value })}
                maxLength={200}
                placeholder="A HÓTIKTOK karbantartás alatt áll…"
              />
            </label>
            <div className="settings-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => saveMaintenance({ enabled: !maintenance.enabled, message: maintenance.message })}
              >
                {maintenance.enabled ? 'Kikapcsolás' : 'Bekapcsolás'}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => saveMaintenance({ enabled: maintenance.enabled, message: maintenance.message })}
              >
                Üzenet mentése
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
