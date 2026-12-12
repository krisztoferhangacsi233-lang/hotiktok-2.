import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, compact } from '../api.js';
import { useAuth } from '../auth.jsx';
import Avatar from '../components/Avatar.jsx';
import PostCard from '../components/PostCard.jsx';
import { toast } from '../hooks.js';

function FollowButton({ target, onDone }) {
  const { user } = useAuth();
  const [following, setFollowing] = useState(target.isFollowing);
  const [busy, setBusy] = useState(false);

  if (!user || user.id === target.id) return null;

  async function toggle() {
    setBusy(true);
    try {
      if (following) {
        await api.del(`/users/${target.id}/follow`);
        setFollowing(false);
      } else {
        await api.post(`/users/${target.id}/follow`);
        setFollowing(true);
      }
      onDone?.();
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <button type="button" className={`btn btn-sm ${following ? 'btn-ghost' : 'btn-primary'}`} onClick={toggle} disabled={busy}>
      {following ? 'Követve' : 'Követés'}
    </button>
  );
}

export default function Explore() {
  const [data, setData] = useState({ trending: [], creators: [], tags: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const [params] = useSearchParams();

  async function load() {
    try {
      const result = await api.get('/explore');
      setData(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="page">
      <section className="page-head">
        <div>
          <p className="eyebrow">Felfedező</p>
          <h1>Havasi trending ❄</h1>
          <p className="muted">A legkedveltebb bejegyzések, alkotók és címkék az elmúlt 30 napból.</p>
        </div>
        <Link to="/kereses" className="btn btn-ghost">
          Keresés
        </Link>
      </section>

      {error && <p className="alert alert-error">{error}</p>}
      {loading && <div className="skeleton skeleton-media" />}

      {!loading && data.tags.length > 0 && (
        <section>
          <h2 className="section-title">Népszerű címkék</h2>
          <div className="tag-row">
            {data.tags.map((item) => (
              <button
                key={item.tag}
                type="button"
                className="tag-chip"
                onClick={() => navigate(`/kereses?q=${encodeURIComponent(`#${item.tag}`)}`)}
              >
                #{item.tag} <span className="muted">{item.count}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {!loading && data.creators.length > 0 && (
        <section>
          <h2 className="section-title">Kiemelt alkotók</h2>
          <div className="creator-row">
            {data.creators.map((creator) => (
              <article key={creator.id} className="creator-card card">
                <Avatar user={creator} size={64} ring />
                <strong>{creator.displayName}</strong>
                <span className="muted">@{creator.username}</span>
                <span className="creator-stats">
                  {compact(creator.followers)} követő · {compact(creator.posts)} bejegyzés
                </span>
                <div className="creator-actions">
                  <Link to={`/u/${creator.username}`} className="btn btn-sm btn-ghost">
                    Profil
                  </Link>
                  <FollowButton target={creator} onDone={load} />
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {!loading && data.trending.length > 0 && (
        <section>
          <h2 className="section-title">Trending bejegyzések</h2>
          <div className="masonry">
            {data.trending.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                onChange={() => {}}
                onDeleted={() => setData((current) => ({ ...current, trending: current.trending.filter((p) => p.id !== post.id) }))}
              />
            ))}
          </div>
        </section>
      )}

      {!loading && !data.trending.length && (
        <div className="empty card">
          <span className="empty-icon">🧭</span>
          <h2>Még üres a hómező</h2>
          <p className="muted">Amint feltöltenek bejegyzéseket, itt jelennek meg.</p>
        </div>
      )}

      {params.get('q') && <p className="muted">Keresés: {params.get('q')}</p>}
    </div>
  );
}
