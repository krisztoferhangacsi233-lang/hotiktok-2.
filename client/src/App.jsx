import React, { useEffect, useState } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth.jsx';
import { api } from './api.js';
import Snowfall from './components/Snowfall.jsx';
import Layout from './components/Layout.jsx';
import Toasts from './components/Toasts.jsx';
import Logo from './components/Logo.jsx';
import Home from './pages/Home.jsx';
import Explore from './pages/Explore.jsx';
import Search from './pages/Search.jsx';
import LiveList from './pages/LiveList.jsx';
import LiveRoom from './pages/LiveRoom.jsx';
import Profile from './pages/Profile.jsx';
import Messages from './pages/Messages.jsx';
import Notifications from './pages/Notifications.jsx';
import Settings from './pages/Settings.jsx';
import { Login, Register } from './pages/Auth.jsx';
import Admin from './pages/Admin.jsx';
import Coins from './pages/Coins.jsx';
import Shop from './pages/Shop.jsx';
import Download from './pages/Download.jsx';
import PostDetail from './pages/PostDetail.jsx';

function Maintenance({ message }) {
  return (
    <div className="auth-shell">
      <Snowfall />
      <div className="auth-card glass center">
        <Logo size="lg" />
        <h1>Havazik a szerver ❄</h1>
        <p className="muted">{message}</p>
        <Link to="/belepes" className="btn btn-ghost">
          Admin belépés
        </Link>
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="page">
      <div className="empty card">
        <span className="empty-icon">🌨</span>
        <h1>Eltévedtél a hóviharban</h1>
        <p className="muted">Ez az oldal nem található.</p>
        <Link to="/" className="btn btn-primary">
          Vissza a kezdőlapra
        </Link>
      </div>
    </div>
  );
}

function Shell() {
  const { isAdmin } = useAuth();
  const [status, setStatus] = useState({ maintenance: false, message: '' });

  useEffect(() => {
    api
      .get('/status')
      .then((data) => setStatus({ maintenance: Boolean(data.maintenance), message: data.message || '' }))
      .catch(() => setStatus({ maintenance: false, message: '' }));
  }, []);

  if (status.maintenance && !isAdmin) {
    return <Maintenance message={status.message} />;
  }

  return (
    <>
      <Routes>
        <Route path="/letoltes" element={<Download />} />
        <Route path="/belepes" element={<Login />} />
        <Route path="/regisztracio" element={<Register />} />
        <Route
          path="/"
          element={
            <Layout>
              <Home />
            </Layout>
          }
        />
        <Route
          path="/felfedezes"
          element={
            <Layout>
              <Explore />
            </Layout>
          }
        />
        <Route
          path="/felfedezo"
          element={
            <Layout>
              <Explore />
            </Layout>
          }
        />
        <Route
          path="/kereses"
          element={
            <Layout>
              <Search />
            </Layout>
          }
        />
        <Route
          path="/live"
          element={
            <Layout>
              <LiveList />
            </Layout>
          }
        />
        <Route path="/live/:id" element={<LiveRoom />} />
        <Route
          path="/u/:username"
          element={
            <Layout>
              <Profile />
            </Layout>
          }
        />
        <Route
          path="/profil"
          element={
            <Layout>
              <Profile />
            </Layout>
          }
        />
        <Route
          path="/profil/:username"
          element={
            <Layout>
              <Profile />
            </Layout>
          }
        />
        <Route
          path="/poszt/:id"
          element={
            <Layout>
              <PostDetail />
            </Layout>
          }
        />
        <Route
          path="/uzenetek"
          element={
            <Layout>
              <Messages />
            </Layout>
          }
        />
        <Route
          path="/uzenetek/:userId"
          element={
            <Layout>
              <Messages />
            </Layout>
          }
        />
        <Route
          path="/ertesitesek"
          element={
            <Layout>
              <Notifications />
            </Layout>
          }
        />
        <Route
          path="/beallitasok"
          element={
            <Layout>
              <Settings />
            </Layout>
          }
        />
        <Route
          path="/hocoin"
          element={
            <Layout>
              <Coins />
            </Layout>
          }
        />
        <Route
          path="/hobolt"
          element={
            <Layout>
              <Shop />
            </Layout>
          }
        />
        <Route
          path="/admin"
          element={
            <Layout>
              <Admin />
            </Layout>
          }
        />
        <Route path="*" element={<Layout><NotFound /></Layout>} />
      </Routes>
      <Toasts />
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
