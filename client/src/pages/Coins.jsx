import { Link } from 'react-router-dom';
import { DevBadge } from '../components/Toasts.jsx';

const FEATURES = [
  { icon: '💠', title: 'HÓCOIN egyenleg', text: 'Nézd meg, mennyi hócoint gyűjtöttél a közösségben.' },
  { icon: '🎁', title: 'Napi jutalom', text: 'Napi bejelentkezési jutalom és havas sorozatok.' },
  { icon: '📡', title: 'Adás támogatása', text: 'Havazó ajándékok küldése élő adás közben.' },
  { icon: '🏆', title: 'Ranglista', text: 'A legaktívabb hópehely-alkotók listája.' },
];

export default function Coins() {
  return (
    <div className="page coins-page">
      <section className="coins-hero glass">
        <div>
          <DevBadge />
          <h1>HÓCOIN</h1>
          <p className="muted">
            A HÓTIKTOK hópénze: egyensúly, jutalmak és támogatások. A gazdasági rendszer most készül – addig minden
            funkció fejlesztés alatt áll.
          </p>
        </div>
        <div className="coin-orb" aria-hidden="true">
          <span>❄</span>
          <strong>0</strong>
          <small>HÓCOIN</small>
        </div>
      </section>

      <div className="feature-grid">
        {FEATURES.map((feature) => (
          <article key={feature.title} className="feature-card card">
            <span className="feature-icon">{feature.icon}</span>
            <div>
              <h2>{feature.title}</h2>
              <p className="muted small">{feature.text}</p>
            </div>
            <div className="feature-foot">
              <DevBadge small />
              <button type="button" className="btn btn-ghost btn-sm" disabled>
                Hamarosan
              </button>
            </div>
          </article>
        ))}
      </div>

      <section className="card dev-note">
        <h2>Miért nem működik még?</h2>
        <p className="muted">
          Nem készítünk hamis funkciókat: amíg a HÓCOIN egyenleg, a tranzakciók és a jutalmak nincsenek biztonságosan
          implementálva, minden kapcsolódó gomb letiltott és FEJLESZTÉS ALATT jelölést visel.
        </p>
        <Link to="/hobolt" className="btn btn-primary">
          HÓBOLT megtekintése
        </Link>
      </section>
    </div>
  );
}
