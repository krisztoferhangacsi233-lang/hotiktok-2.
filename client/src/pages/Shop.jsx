import { Link } from 'react-router-dom';
import { DevBadge } from '../components/Toasts.jsx';

const ITEMS = [
  { name: 'Hópelyhes keret', price: 250, icon: '❄', desc: 'Animált hópehely keret a profilképed köré.' },
  { name: 'Jeges névtábla', price: 400, icon: '🧊', desc: 'Csillogó jeges szín a neved mögött.' },
  { name: 'Havazó hatás', price: 600, icon: '🌨', desc: 'Saját hóesés a bejegyzéseiden.' },
  { name: 'Élő adás kiemelés', price: 900, icon: '📡', desc: 'Az adásod a felfedező tetejére kerül.' },
  { name: 'Ezüst hópehely jelvény', price: 1200, icon: '🏅', desc: 'Exkluzív jelvény a profilodon.' },
  { name: 'Aurora téma', price: 1800, icon: '🌌', desc: 'Sarki fény ihlette profilháttér.' },
];

export default function Shop() {
  return (
    <div className="page shop-page">
      <header className="shop-head">
        <div>
          <DevBadge />
          <h1>HÓBOLT</h1>
          <p className="muted">Havas kiegészítők HÓCOINért. A vásárlás még nem elérhető.</p>
        </div>
        <Link to="/hocoin" className="btn btn-ghost">
          HÓCOIN egyenleg
        </Link>
      </header>

      <div className="shop-grid">
        {ITEMS.map((item) => (
          <article key={item.name} className="shop-card glass">
            <span className="shop-icon">{item.icon}</span>
            <h2>{item.name}</h2>
            <p className="muted small">{item.desc}</p>
            <div className="shop-price">
              <strong>{item.price}</strong> HÓCOIN
            </div>
            <div className="shop-actions">
              <button type="button" className="btn btn-primary btn-block" disabled>
                Vásárlás
              </button>
              <DevBadge small />
            </div>
          </article>
        ))}
      </div>

      <p className="hint center">
        A bolt tételei és árai előkészítés alatt állnak. Amint a HÓCOIN gazdaság elkészül, itt valódi vásárlás lesz.
      </p>
    </div>
  );
}
