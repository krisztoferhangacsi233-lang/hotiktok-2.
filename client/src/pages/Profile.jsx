import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, compact, uploadFile } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../hooks.js';
import Avatar from '../components/Avatar.jsx';
import PostCard from '../components/PostCard.jsx';

export default function Profile() {
  const params = useParams();
  const { user, refresh } = useAuth();
  // /profil (saját profil) és /profil/:username, valamint /u/:username is ide fut be.
  const username = params.username || user?.username || '';
  const [profile, setProfile] = useState(null);
  const [posts, setPosts] = useState([]);
  const [tab, setTab] = useState('posts');
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ displayName: '', bio: '' });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef(null);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const data = await api.get(`/users/${username}`);
      setProfile(data.user);
      setForm({ displayName: data.user.displayName, bio: data.user.bio || '' });
      const postData = await api.get(`/users/${username}/posts`);
      setPosts(postData.posts);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setTab('posts');
    setPeople([]);
    if (!username) {
      setProfile(null);
      setError('Jelentkezz be a saját profilod megnyitásához.');
      setLoading(false);
      return;
    }
    load();
  }, [username]);

  async function loadPeople(kind) {
    setTab(kind);
    try {
      const data = await api.get(`/users/${username}/${kind}`);
      setPeople(data.users);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function toggleFollow() {
    if (!user) {
      toast('Jelentkezz be a követéshez.', 'error');
      return;
    }
    try {
      if (profile.isFollowing) {
        const data = await api.del(`/users/${profile.id}/follow`);
        setProfile((current) => ({
          ...current,
          isFollowing: false,
          stats: { ...current.stats, followers: data.followers },
        }));
      } else {
        const data = await api.post(`/users/${profile.id}/follow`);
        setProfile((current) => ({
          ...current,
          isFollowing: true,
          stats: { ...current.stats, followers: data.followers },
        }));
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function saveProfile(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const data = await api.patch('/me', { displayName: form.displayName, bio: form.bio });
      setProfile((current) => ({ ...current, displayName: data.user.displayName, bio: data.user.bio }));
      await refresh();
      setEditing(false);
      toast('A profilod frissült. ❄', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function changeAvatar(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadFile(file);
      const data = await api.patch('/me', { avatarUrl: uploaded.url });
      setProfile((current) => ({ ...current, avatarUrl: data.user.avatarUrl }));
      await refresh();
      toast('Profilkép feltöltve.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function reportUser() {
    const reason = window.prompt('Miért jelented ezt a felhasználót? (A moderátorok megvizsgálják.)');
    if (!reason || reason.trim().length < 3) return;
    try {
      const data = await api.post('/reports', {
        targetType: 'user',
        targetId: profile.id,
        reason: reason.trim(),
      });
      toast(data.message, 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  if (loading) {
    return (
      <div className="page">
        <div className="skeleton" style={{ height: 200 }} />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="page">
        <div className="empty card">
          <span className="empty-icon">❄</span>
          <h2>{user ? 'A profil nem található' : 'Jelentkezz be'}</h2>
          <p className="muted">{error}</p>
          {user ? (
            <Link to="/felfedezes" className="btn btn-primary">
              Felfedező
            </Link>
          ) : (
            <Link to="/belepes" className="btn btn-primary">
              Bejelentkezés
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="page profile-page">
      <section className="profile-head card">
        <div className="profile-avatar-wrap">
          <Avatar user={profile} size={112} link={false} ring />
          {profile.isMe && (
            <>
              <button
                type="button"
                className="avatar-upload btn btn-ghost btn-sm"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
              >
                {uploading ? 'Feltöltés…' : '📷 Kép'}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={changeAvatar}
                hidden
              />
            </>
          )}
        </div>

        <div className="profile-info">
          <div className="profile-title-row">
            <h1>{profile.displayName}</h1>
            {profile.banned && <span className="pill pill-danger">Felfüggesztve</span>}
            {profile.role !== 'user' && <span className="pill pill-ice">{profile.role.toUpperCase()}</span>}
          </div>
          <p className="muted">@{profile.username}</p>
          {profile.bio && <p className="profile-bio">{profile.bio}</p>}

          <div className="profile-stats">
            <span>
              <strong>{compact(profile.stats.posts)}</strong> bejegyzés
            </span>
            <button type="button" onClick={() => loadPeople('followers')}>
              <strong>{compact(profile.stats.followers)}</strong> követő
            </button>
            <button type="button" onClick={() => loadPeople('following')}>
              <strong>{compact(profile.stats.following)}</strong> követés
            </button>
            <span>
              <strong>{compact(profile.stats.likes)}</strong> kedvelés
            </span>
          </div>

          <div className="profile-actions">
            {profile.isMe ? (
              <button type="button" className="btn btn-primary" onClick={() => setEditing((value) => !value)}>
                {editing ? 'Mégse' : '✏ Profil szerkesztése'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={`btn ${profile.isFollowing ? 'btn-ghost' : 'btn-primary'}`}
                  onClick={toggleFollow}
                >
                  {profile.isFollowing ? '✓ Követed' : '+ Követés'}
                </button>
                <Link to={`/uzenetek/${profile.id}`} className="btn btn-ghost">
                  💬 Üzenet
                </Link>
                <button type="button" className="btn btn-ghost btn-sm" onClick={reportUser}>
                  🚩 Jelentés
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {editing && (
        <form className="card profile-edit" onSubmit={saveProfile}>
          <h2>Profil szerkesztése</h2>
          <label className="field">
            <span>Megjelenített név</span>
            <input
              className="input"
              value={form.displayName}
              onChange={(event) => setForm({ ...form, displayName: event.target.value })}
              maxLength={40}
              required
            />
          </label>
          <label className="field">
            <span>Bemutatkozás</span>
            <textarea
              className="input textarea"
              value={form.bio}
              onChange={(event) => setForm({ ...form, bio: event.target.value })}
              maxLength={200}
              rows={3}
              placeholder="Mesélj magadról – hóbogyó, havas alkotó, jeges rajongó?"
            />
          </label>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Mentés…' : 'Mentés'}
          </button>
        </form>
      )}

      <div className="tabs">
        <button type="button" className={tab === 'posts' ? 'active' : ''} onClick={() => setTab('posts')}>
          Bejegyzések
        </button>
        <button
          type="button"
          className={tab === 'followers' ? 'active' : ''}
          onClick={() => loadPeople('followers')}
        >
          Követők
        </button>
        <button
          type="button"
          className={tab === 'following' ? 'active' : ''}
          onClick={() => loadPeople('following')}
        >
          Követés
        </button>
      </div>

      {tab === 'posts' && (
        <div className="feed">
          {posts.length === 0 && (
            <div className="empty card">
              <span className="empty-icon">📸</span>
              <h2>Még nincs bejegyzés</h2>
              <p className="muted">
                {profile.isMe ? 'Oszd meg az első havas pillanatodat!' : 'Ez a felhasználó még nem posztolt.'}
              </p>
            </div>
          )}
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              onChange={(updated) => setPosts((current) => current.map((p) => (p.id === updated.id ? updated : p)))}
              onDeleted={(id) => setPosts((current) => current.filter((p) => p.id !== id))}
            />
          ))}
        </div>
      )}

      {tab !== 'posts' && (
        <div className="user-list">
          {people.length === 0 && <p className="muted">Nincs megjeleníthető felhasználó.</p>}
          {people.map((person) => (
            <article key={person.id} className="user-row card">
              <Avatar user={person} size={46} />
              <div className="user-row-text">
                <Link to={`/u/${person.username}`}>
                  <strong>{person.displayName}</strong>
                </Link>
                <span className="muted small">
                  @{person.username} · {compact(person.followers)} követő · {compact(person.posts)} bejegyzés
                </span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
