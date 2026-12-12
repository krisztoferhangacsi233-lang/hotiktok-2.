import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import PostCard from '../components/PostCard.jsx';
import Avatar from '../components/Avatar.jsx';

export default function Search() {
  const [params, setParams] = useSearchParams();
  const initial = params.get('q') || '';
  const [term, setTerm] = useState(initial);
  const [data, setData] = useState({ users: [], posts: [], tags: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setTerm(params.get('q') || '');
  }, [params]);

  useEffect(() => {
    const query = (params.get('q') || '').trim();
    if (!query) {
      setData({ users: [], posts: [], tags: [] });
      return undefined;
    }
    let active = true;
    setLoading(true);
    const timer = setTimeout(() => {
      api
        .get(`/search?q=${encodeURIComponent(query)}`)
        .then((result) => {
          if (active) setData(result);
        })
        .catch((err) => active && setError(err.message))
        .finally(() => active && setLoading(false));
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [params]);

  function submit(event) {
    event.preventDefault();
    const query = term.trim();
    if (query) setParams({ q: query });
    else setParams({});
  }

  const query = params.get('q') || '';

  return (
    <div className="page">
      <section className="page-head">
        <div>
          <p className="eyebrow">Keresés</p>
          <h1>Találd meg a havas pillanatot</h1>
        </div>
      </section>

      <form className="search-form card" onSubmit={submit} role="search">
        <input
          className="input"
          type="search"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder="Felhasználónév, leírás vagy #címke"
          aria-label="Keresőkifejezés"
          autoFocus
        />
        <button type="submit" className="btn btn-primary">
          Keresés
        </button>
      </form>

      {error && <p className="alert alert-error">{error}</p>}
      {loading && <p className="muted">Keresés a hóban…</p>}

      {!loading && query && !data.users.length && !data.posts.length && (
        <div className="empty card">
          <span className="empty-icon">🔍</span>
          <h2>Nincs találat</h2>
          <p className="muted">Próbálj másik nevet vagy rövidebb kifejezést: „{query}”.</p>
        </div>
      )}

      {data.users.length > 0 && (
        <section>
          <h2 className="section-title">Felhasználók</h2>
          <div className="user-list">
            {data.users.map((user) => (
              <article key={user.id} className="user-row card">
                <Avatar user={user} size={48} />
                <div className="user-row-text">
                  <strong>{user.displayName}</strong>
                  <span className="muted">
                    @{user.username} · {user.followers} követő
                  </span>
                  {user.bio && <p className="user-bio">{user.bio}</p>}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {data.tags.length > 0 && (
        <section>
          <h2 className="section-title">Címkék</h2>
          <div className="tag-row">
            {data.tags.map((tag) => (
              <button
                key={tag}
                type="button"
                className="tag-chip"
                onClick={() => setParams({ q: `#${tag}` })}
              >
                #{tag}
              </button>
            ))}
          </div>
        </section>
      )}

      {data.posts.length > 0 && (
        <section>
          <h2 className="section-title">Bejegyzések</h2>
          <div className="masonry">
            {data.posts.map((post) => (
              <PostCard key={post.id} post={post} onChange={() => {}} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
