import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import Logo from '../components/Logo.jsx';
import Snowfall from '../components/Snowfall.jsx';

export function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '', code: '' });
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={location.state?.from || '/'} replace />;

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(form.email.trim(), form.password, form.code.trim() || undefined);
      navigate(location.state?.from || '/', { replace: true });
    } catch (err) {
      if (err.code === '2fa_required') {
        setNeedsCode(true);
        setError('Add meg a kétlépcsős azonosítás 6 jegyű kódját.');
      } else if (err.code === 'maintenance') {
        setError(err.message);
      } else {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell">
      <Snowfall />
      <div className="auth-card glass">
        <div className="auth-brand">
          <Logo size="lg" />
        </div>
        <h1>Üdv újra a hóviharban</h1>
        <p className="muted">Lépj be, és folytasd ott, ahol a hóesés abbamaradt.</p>

        <form onSubmit={submit} className="auth-form">
          <label className="field">
            <span>E-mail</span>
            <input
              className="input"
              type="email"
              autoComplete="email"
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
              required
              placeholder="te@example.com"
            />
          </label>
          <label className="field">
            <span>Jelszó</span>
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
              required
              placeholder="••••••••"
            />
          </label>
          {needsCode && (
            <label className="field">
              <span>Kétlépcsős kód</span>
              <input
                className="input code-input"
                inputMode="numeric"
                maxLength={6}
                value={form.code}
                onChange={(event) => setForm({ ...form, code: event.target.value.replace(/\D/g, '') })}
                placeholder="123456"
                required
              />
            </label>
          )}
          {error && <p className="form-error">{error}</p>}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Belépés…' : 'Belépés'}
          </button>
        </form>

        <p className="auth-switch">
          Még nincs fiókod? <Link to="/regisztracio">Regisztrálj ingyen</Link>
        </p>
        <p className="auth-switch small">
          <Link to="/letoltes">Telepítés telefonra</Link> · <Link to="/">Vissza a főoldalra</Link>
        </p>
      </div>
    </div>
  );
}

export function Register() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: '', displayName: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await register({
        username: form.username.trim(),
        displayName: form.displayName.trim() || form.username.trim(),
        email: form.email.trim(),
        password: form.password,
      });
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell">
      <Snowfall />
      <div className="auth-card glass">
        <div className="auth-brand">
          <Logo size="lg" />
        </div>
        <h1>Csatlakozz a hóhoz</h1>
        <p className="muted">Ingyenes fiók, jeges közösség, élő adások.</p>

        <form onSubmit={submit} className="auth-form">
          <label className="field">
            <span>Felhasználónév</span>
            <input
              className="input"
              value={form.username}
              onChange={(event) =>
                setForm({ ...form, username: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })
              }
              required
              minLength={3}
              maxLength={20}
              placeholder="havasember"
            />
          </label>
          <label className="field">
            <span>Megjelenített név</span>
            <input
              className="input"
              value={form.displayName}
              onChange={(event) => setForm({ ...form, displayName: event.target.value })}
              maxLength={40}
              placeholder="Havas Ember"
            />
          </label>
          <label className="field">
            <span>E-mail</span>
            <input
              className="input"
              type="email"
              autoComplete="email"
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
              required
              placeholder="te@example.com"
            />
          </label>
          <label className="field">
            <span>Jelszó</span>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
              required
              minLength={8}
              placeholder="Legalább 8 karakter"
            />
          </label>
          {error && <p className="form-error">{error}</p>}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Fiók létrehozása…' : 'Regisztráció'}
          </button>
        </form>

        <p className="auth-switch">
          Már van fiókod? <Link to="/belepes">Jelentkezz be</Link>
        </p>
        <p className="auth-switch small">
          A regisztrációval elfogadod a közösségi irányelveket: légy kedves, ne terjessz kártékony tartalmat.
        </p>
      </div>
    </div>
  );
}
