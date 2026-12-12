import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Logo, { Snowflake } from '../components/Logo.jsx';
import Snowfall from '../components/Snowfall.jsx';

function detectPlatform() {
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  return 'desktop';
}

export default function Download() {
  const [platform, setPlatform] = useState('desktop');
  const [prompt, setPrompt] = useState(null);
  const [installed, setInstalled] = useState(false);
  const [showIosHelp, setShowIosHelp] = useState(false);

  useEffect(() => {
    setPlatform(detectPlatform());
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    setInstalled(standalone);

    function onPrompt(event) {
      event.preventDefault();
      setPrompt(event);
    }
    function onInstalled() {
      setInstalled(true);
      setPrompt(null);
    }
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  async function install() {
    if (platform === 'ios') {
      setShowIosHelp(true);
      return;
    }
    if (!prompt) {
      setShowIosHelp(true);
      return;
    }
    prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === 'accepted') setInstalled(true);
    setPrompt(null);
  }

  return (
    <div className="download-shell">
      <Snowfall />
      <header className="download-nav">
        <Link to="/letoltes" className="download-brand">
          <Logo size="sm" />
        </Link>
        <nav>
          <Link to="/" className="btn btn-ghost btn-sm">
            Alkalmazás megnyitása
          </Link>
          <Link to="/belepes" className="btn btn-primary btn-sm">
            Belépés
          </Link>
        </nav>
      </header>

      <main className="download-main">
        <section className="download-hero">
          <div className="download-icon-wrap">
            <div className="app-icon" aria-hidden="true">
              <Snowflake spin />
            </div>
            <span className="download-icon-glow" aria-hidden="true" />
          </div>
          <p className="eyebrow">HÓTIKTOK · TELEPÍTHETŐ ALKALMAZÁS</p>
          <h1>
            Vidd magaddal a <span className="ice-text">hóvihart</span>
          </h1>
          <p className="download-lead">
            A HÓTIKTOK telefonra és asztali gépre is telepíthető. Élő adások, havas közösség, privát üzenetek – egy
            koppintással, offline ikonnal a kezdőképernyőn.
          </p>

          <div className="download-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={install}>
              {installed ? '✓ Már telepítve' : '⬇ Telepítés most'}
            </button>
            <Link to="/" className="btn btn-ghost btn-lg">
              Böngészőben folytatom
            </Link>
          </div>

          <p className="hint center">
            {platform === 'ios'
              ? 'iPhone/iPad: a Safariban nyisd meg, majd Oszd meg → Főképernyőhöz adás.'
              : platform === 'android'
                ? 'Android: Chrome → menü → „Alkalmazás telepítése”.'
                : 'Asztali gép: Chrome/Edge címsorában a telepítés ikon, vagy a fenti gomb.'}
          </p>

          {showIosHelp && (
            <div className="card install-help">
              <h2>Telepítés lépésről lépésre</h2>
              <ol>
                <li>Nyisd meg a HÓTIKTOK-ot Safari böngészőben (iPhone vagy iPad).</li>
                <li>Koppints az <strong>Oszd meg</strong> ikonra az alsó sávban.</li>
                <li>Válaszd a <strong>Főképernyőhöz adás</strong> lehetőséget.</li>
                <li>Koppints a <strong>Hozzáadás</strong> gombra – kész a havas ikon!</li>
              </ol>
              <p className="muted small">
                Androidon és asztali gépen a böngésző menüjében találod az „Alkalmazás telepítése” pontot.
              </p>
            </div>
          )}
        </section>

        <section className="download-features">
          <article className="glass download-feature">
            <span>📡</span>
            <h2>Élő adások</h2>
            <p>Indíts adást kamerával és mikrofonnal, a nézők chaten szólnak hozzád.</p>
          </article>
          <article className="glass download-feature">
            <span>❄</span>
            <h2>Havas feed</h2>
            <p>Videók, képek, kedvelések és követés – minden egy helyen.</p>
          </article>
          <article className="glass download-feature">
            <span>💬</span>
            <h2>Privát üzenetek</h2>
            <p>Beszélgess közvetlenül, valós időben, értesítésekkel.</p>
          </article>
          <article className="glass download-feature">
            <span>🛡</span>
            <h2>Biztonságos fiók</h2>
            <p>Scrypt jelszóvédelem, httpOnly munkamenet, kétlépcsős admin.</p>
          </article>
        </section>

        <section className="download-devices glass">
          <h2>Minden eszközön otthon érzed magad</h2>
          <div className="device-grid">
            <div>
              <strong>📱 Telefon</strong>
              <p className="muted small">Telepíthető PWA, teljes képernyős élmény, érintésre optimalizált gombok.</p>
            </div>
            <div>
              <strong>💻 Asztali gép</strong>
              <p className="muted small">Széles elrendezés, oldalsáv, gyorsbillentyűk a kereséshez.</p>
            </div>
            <div>
              <strong>☁️ Felhő</strong>
              <p className="muted small">A szerver felhőben fut, nem kell a saját géped bekapcsolva tartani.</p>
            </div>
          </div>
        </section>
      </main>

      <footer className="download-foot">
        <Logo size="sm" />
        <p className="muted small">HÓTIKTOK – havas közösségi platform. Készült magyarul, magyaroknak. ❄</p>
        <div className="download-foot-links">
          <Link to="/">Főoldal</Link>
          <Link to="/felfedezes">Felfedező</Link>
          <Link to="/hocoin">HÓCOIN</Link>
        </div>
      </footer>
    </div>
  );
}
