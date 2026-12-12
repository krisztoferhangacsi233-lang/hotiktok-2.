import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, uploadFile } from '../api.js';
import { useAuth } from '../auth.jsx';
import { toast } from '../hooks.js';
import Avatar from '../components/Avatar.jsx';
import { DevBadge } from '../components/Toasts.jsx';

export default function Settings() {
  const { user, refresh, logout, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ displayName: '', bio: '' });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [twoFactor, setTwoFactor] = useState({ loading: true, enabled: false, elevated: false });
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    if (user) setForm({ displayName: user.displayName || '', bio: user.bio || '' });
  }, [user?.id]);

  async function loadTwoFactor() {
    try {
      const data = await api.get('/auth/2fa/status');
      setTwoFactor({ loading: false, ...data });
    } catch {
      setTwoFactor({ loading: false, enabled: false, elevated: false });
    }
  }

  useEffect(() => {
    if (isAdmin) loadTwoFactor();
    else setTwoFactor({ loading: false, enabled: false, elevated: false });
  }, [isAdmin]);

  if (!user) {
    return (
      <div className="page">
        <div className="empty card">
          <h2>Bejelentkezés szükséges</h2>
          <Link to="/belepes" className="btn btn-primary">
            Belépés
          </Link>
        </div>
      </div>
    );
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      await api.patch('/me', { displayName: form.displayName, bio: form.bio });
      await refresh();
      toast('Beállítások mentve. ❄', 'success');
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
      await api.patch('/me', { avatarUrl: uploaded.url });
      await refresh();
      toast('Profilkép frissítve.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function startSetup() {
    setBusy(true);
    try {
      const data = await api.post('/auth/2fa/setup');
      setSetup(data);
      toast('Olvasd be a QR-kódot a hitelesítő alkalmazásba.', 'info');
    } catch (err) {
      toast(err.message, 'error');
      if (err.code === '2fa_required') {
        toast('Először add meg a meglévő kétlépcsős kódot a beállítás módosításához.', 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  async function enable(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.post('/auth/2fa/enable', { code: code.trim() });
      setSetup(null);
      setCode('');
      await loadTwoFactor();
      await refresh();
      toast('Kétlépcsős azonosítás bekapcsolva. 🛡', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function elevate(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.post('/auth/2fa/verify', { code: code.trim() });
      setCode('');
      await loadTwoFactor();
      await refresh();
      toast('Admin munkamenet megerősítve.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await logout();
    navigate('/');
  }

  return (
    <div className="page settings-page">
      <p className="eyebrow">BEÁLLÍTÁSOK</p>
      <h1>Fiókod és biztonság</h1>

      <section className="card settings-card">
        <h2>Profil</h2>
        <div className="settings-avatar">
          <Avatar user={user} size={72} link={false} ring />
          <div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
            >
              {uploading ? 'Feltöltés…' : 'Profilkép cseréje'}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={changeAvatar}
              hidden
            />
            <p className="hint">JPG, PNG, WEBP vagy GIF, max. 10 MB.</p>
          </div>
        </div>
        <form className="settings-form" onSubmit={save}>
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
            />
          </label>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Mentés…' : 'Változások mentése'}
          </button>
        </form>
      </section>

      <section className="card settings-card">
        <h2>Fiók adatai</h2>
        <dl className="settings-list">
          <div>
            <dt>Felhasználónév</dt>
            <dd>@{user.username}</dd>
          </div>
          <div>
            <dt>E-mail</dt>
            <dd>{user.email}</dd>
          </div>
          <div>
            <dt>Jogosultság</dt>
            <dd>{user.role}</dd>
          </div>
          <div>
            <dt>Követők</dt>
            <dd>{user.stats?.followers ?? 0}</dd>
          </div>
          <div>
            <dt>Követés</dt>
            <dd>{user.stats?.following ?? 0}</dd>
          </div>
        </dl>
      </section>

      <section className="card settings-card">
        <div className="settings-head">
          <h2>Kétlépcsős azonosítás</h2>
          {isAdmin ? (
            twoFactor.enabled ? (
              <span className="pill pill-ok">Bekapcsolva</span>
            ) : (
              <span className="pill pill-warn">Nincs bekapcsolva</span>
            )
          ) : (
            <span className="pill">Admin funkció</span>
          )}
        </div>
        {isAdmin ? (
          <>
            <p className="muted">
              A tulajdonosi központhoz kétlépcsős azonosítás szükséges. Használj bármilyen TOTP alkalmazást (Google
              Authenticator, Authy, 1Password).
            </p>

            {twoFactor.enabled && !twoFactor.elevated && (
              <form className="twofa-form" onSubmit={elevate}>
                <label className="field">
                  <span>Admin munkamenet megerősítése 6 jegyű kóddal</span>
                  <input
                    className="input code-input"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={code}
                    onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    required
                  />
                </label>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  Megerősítés
                </button>
              </form>
            )}

            {!setup && (
              <button type="button" className="btn btn-ghost" onClick={startSetup} disabled={busy}>
                {twoFactor.enabled ? 'Új hitelesítő eszköz beállítása' : '2FA bekapcsolása'}
              </button>
            )}

            {setup && (
              <div className="twofa-setup">
                <img src={setup.qr} alt="Kétlépcsős azonosítás QR-kód" className="qr" />
                <div>
                  <p className="muted">Ha a QR-kód nem olvasható be, add meg kézzel ezt a kulcsot:</p>
                  <code className="secret">{setup.secret}</code>
                  <form className="twofa-form" onSubmit={enable}>
                    <label className="field">
                      <span>6 jegyű kód a hitelesítő alkalmazásból</span>
                      <input
                        className="input code-input"
                        inputMode="numeric"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        value={code}
                        onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
                        placeholder="123456"
                        required
                      />
                    </label>
                    <button type="submit" className="btn btn-primary" disabled={busy}>
                      Bekapcsolás
                    </button>
                  </form>
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="muted">
            A kétlépcsős azonosítás a tulajdonosi és adminisztrátori fiókokhoz érhető el. Ha emelt jogosultságra van
            szükséged, keresd a tulajdonost.
          </p>
        )}
      </section>

      <section className="card settings-card">
        <h2>Alkalmazás</h2>
        <p className="muted">
          Telepítsd a HÓTIKTOK-ot a telefonodra, és kapj havas élményt egy koppintással.
        </p>
        <div className="settings-actions">
          <Link to="/letoltes" className="btn btn-primary">
            Letöltési oldal
          </Link>
          <button type="button" className="btn btn-ghost" onClick={signOut}>
            Kijelentkezés
          </button>
        </div>
      </section>

      <section className="card settings-card">
        <div className="settings-head">
          <h2>HÓCOIN egyenleg</h2>
          <DevBadge small />
        </div>
        <p className="muted">
          A HÓCOIN gazdaság előkészítés alatt áll. Az egyenleg és a tranzakciók még nem elérhetők.
        </p>
        <Link to="/hocoin" className="btn btn-ghost btn-sm">
          HÓCOIN oldal
        </Link>
      </section>
    </div>
  );
}
