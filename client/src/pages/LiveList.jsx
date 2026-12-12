import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, compact, timeAgo } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../hooks.js';
import Avatar from '../components/Avatar.jsx';

export default function LiveList() {
  const { user } = useAuth();
  const [streams, setStreams] = useState([]);
  const [mine, setMine] = useState([]);
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  async function load() {
    try {
      const data = await api.get('/live');
      setStreams(data.streams);
      if (user) {
        const own = await api.get('/live/mine');
        setMine(own.streams);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, [user?.id]);

  async function start() {
    if (!user) {
      navigate('/belepes');
      return;
    }
    setStarting(true);
    try {
      const data = await api.post('/live/start', { title: title.trim() || 'Élő hóesés' });
      navigate(`/live/${data.stream.id}`);
    } catch (err) {
      toast(err.message, 'error');
      setStarting(false);
    }
  }

  return (
    <div className="page">
      <section className="page-head">
        <div>
          <p className="eyebrow">LIVE</p>
          <h1>Élő havas adások ❄</h1>
          <p className="muted">
            A közvetítő kamerával és mikrofonnal jelentkezik be. Nézőként csak nézed az adást – a saját kamerád nem
            kapcsol be.
          </p>
        </div>
      </section>

      {error && <p className="alert alert-error">{error}</p>}

      <section className="card live-start">
        <h2>Indíts élő adást</h2>
        <p className="muted">
          A böngésző engedélyt kér a kamerára és a mikrofonra. Az adás azonnal elindul, amint belépsz a stúdióba.
        </p>
        <div className="live-start-row">
          <input
            className="input"
            value={title}
            maxLength={90}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Az adás címe (pl. Havas séta a városban)"
            aria-label="Az élő adás címe"
          />
          <button type="button" className="btn btn-primary" onClick={start} disabled={starting}>
            {starting ? 'Indítás…' : '🔴 Adás indítása'}
          </button>
        </div>
        <p className="hint">
          A kamerát csak te, a közvetítő kapcsolhatod be. A nézők kizárólag megtekinthetik és chatelhetnek.
        </p>
      </section>

      <section>
        <div className="section-head">
          <h2>Most élőben</h2>
          <span className="live-count">
            <span className="live-dot" aria-hidden="true" /> {streams.length} adás
          </span>
        </div>

        {loading && <div className="skeleton skeleton-media" />}

        {!loading && !streams.length && (
          <div className="empty card">
            <span className="empty-icon">📡</span>
            <h2>Jelenleg nincs élő adás</h2>
            <p className="muted">Legyél te az első közvetítő a HÓTIKTOK-on!</p>
          </div>
        )}

        <div className="live-grid">
          {streams.map((stream) => (
            <Link key={stream.id} to={`/live/${stream.id}`} className="live-card card">
              <div className="live-card-top">
                <span className="live-badge">
                  <span className="live-dot" aria-hidden="true" /> ÉLŐ
                </span>
                <span className="live-viewers">👁 {compact(stream.viewers)}</span>
              </div>
              <div className="live-card-body">
                <Avatar user={stream.host} size={56} ring link={false} />
                <div>
                  <strong className="live-title">{stream.title}</strong>
                  <span className="muted">
                    {stream.host.displayName} · @{stream.host.username}
                  </span>
                  <span className="muted small">
                    Indult: {timeAgo(stream.startedAt)} · ❤ {compact(stream.likes)}
                  </span>
                </div>
              </div>
              <span className="live-card-cta">Belépés az adásba →</span>
            </Link>
          ))}
        </div>
      </section>

      {user && mine.length > 0 && (
        <section>
          <h2 className="section-title">Korábbi adásaim</h2>
          <div className="user-list">
            {mine.map((stream) => (
              <article key={stream.id} className="user-row card">
                <div className="user-row-text">
                  <strong>{stream.title}</strong>
                  <span className="muted">
                    {stream.status === 'live' ? 'ÉLŐ' : 'Véget ért'} · {timeAgo(stream.startedAt)} · csúcsnézők:{' '}
                    {stream.viewerPeak}
                  </span>
                </div>
                <Link to={`/live/${stream.id}`} className="btn btn-sm btn-ghost">
                  Megnyitás
                </Link>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
