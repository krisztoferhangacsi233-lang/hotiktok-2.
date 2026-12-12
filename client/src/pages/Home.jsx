import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, compact } from '../api.js';
import { useAuth } from '../auth.jsx';
import Avatar from '../components/Avatar.jsx';
import PostCard from '../components/PostCard.jsx';

export default function Home() {
  const { user } = useAuth();
  const [tab, setTab] = useState('foryou');
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [liveNow, setLiveNow] = useState([]);

  async function load(nextTab = tab, offset = 0) {
    setLoading(true);
    setError('');
    try {
      const data = await api.get(`/feed?tab=${nextTab}&offset=${offset}`);
      setPosts((current) => (offset === 0 ? data.posts : [...current, ...data.posts]));
      setHasMore(data.hasMore);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(tab, 0);
  }, [tab]);

  useEffect(() => {
    const handler = () => load(tab, 0);
    window.addEventListener('ht:feed-refresh', handler);
    return () => window.removeEventListener('ht:feed-refresh', handler);
  }, [tab]);

  useEffect(() => {
    api
      .get('/live')
      .then((data) => setLiveNow(data.streams.slice(0, 4)))
      .catch(() => {});
  }, []);

  return (
    <div className="page page-feed">
      <section className="feed-hero card">
        <div>
          <p className="eyebrow">Üdv újra, {user?.displayName?.split(' ')[0] || 'hóbarát'} ❄</p>
          <h1>Havas pillanatok, valódi emberek.</h1>
          <p className="muted">
            Oszd meg a legjobb téli pillanataidat, nézz élő adásokat, és kövesd a kedvenc alkotóidat.
          </p>
        </div>
        <Link to="/live" className="btn btn-primary">
          Élő adások felfedezése
        </Link>
      </section>

      {liveNow.length > 0 && (
        <section className="live-strip">
          <div className="section-head">
            <h2>Most élőben</h2>
            <Link to="/live" className="link-more">
              Összes
            </Link>
          </div>
          <div className="live-strip-row">
            {liveNow.map((stream) => (
              <Link key={stream.id} to={`/live/${stream.id}`} className="live-mini card">
                <span className="live-dot" aria-hidden="true" />
                <Avatar user={stream.host} size={40} link={false} />
                <div>
                  <strong>{stream.title}</strong>
                  <span className="muted">
                    {stream.host.displayName} · {compact(stream.viewers)} néző
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="tabs" role="tablist" aria-label="Hírfolyam szűrő">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'foryou'}
          className={`tab ${tab === 'foryou' ? 'active' : ''}`}
          onClick={() => setTab('foryou')}
        >
          Neked
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'following'}
          className={`tab ${tab === 'following' ? 'active' : ''}`}
          onClick={() => setTab('following')}
        >
          Követettek
        </button>
      </div>

      {error && <p className="alert alert-error">{error}</p>}

      {loading && !posts.length && (
        <div className="feed-list">
          {[0, 1, 2].map((index) => (
            <div key={index} className="card skeleton-card">
              <div className="skeleton skeleton-line short" />
              <div className="skeleton skeleton-media" />
            </div>
          ))}
        </div>
      )}

      {!loading && !posts.length && (
        <div className="empty card">
          <span className="empty-icon">❄</span>
          <h2>Még nincs itt hópehely</h2>
          <p className="muted">
            {tab === 'following'
              ? 'Kövess alkotókat, vagy töltsd fel az első bejegyzésedet.'
              : 'Legyél te az első, aki bejegyzést tesz közzé a HÓTIKTOK-on.'}
          </p>
          <Link to="/felfedezo" className="btn btn-primary">
            Felfedezés
          </Link>
        </div>
      )}

      <div className="feed-list">
        {posts.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            onChange={(id, liked, count) =>
              setPosts((current) =>
                current.map((item) =>
                  item.id === id ? { ...item, likedByMe: liked, likeCount: count } : item
                )
              )
            }
            onDeleted={(id) => setPosts((current) => current.filter((item) => item.id !== id))}
          />
        ))}
      </div>

      {hasMore && (
        <button type="button" className="btn btn-ghost load-more" onClick={() => load(tab, posts.length)} disabled={loading}>
          {loading ? 'Betöltés…' : 'További bejegyzések'}
        </button>
      )}
    </div>
  );
}
