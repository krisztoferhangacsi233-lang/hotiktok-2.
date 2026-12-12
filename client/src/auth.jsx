import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { connectSocket, disconnectSocket } from './socket.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const data = await api.get('/auth/me');
    setUser(data.user || null);
    return data.user || null;
  }, []);

  useEffect(() => {
    refresh()
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, [refresh]);

  useEffect(() => {
    if (user) connectSocket();
    else disconnectSocket();
  }, [user?.id]);

  const login = useCallback(async (email, password, code) => {
    const data = await api.post('/auth/login', { email, password, code });
    setUser(data.user);
    return data;
  }, []);

  const register = useCallback(async (payload) => {
    const data = await api.post('/auth/register', payload);
    setUser(data.user);
    return data;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setUser(null);
      disconnectSocket();
    }
  }, []);

  const patchUser = useCallback((patch) => {
    setUser((current) => (current ? { ...current, ...patch } : current));
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, register, logout, refresh, patchUser, isStaff: ['owner', 'admin', 'moderator'].includes(user?.role), isAdmin: ['owner', 'admin'].includes(user?.role) }),
    [user, loading, login, register, logout, refresh, patchUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth csak AuthProvider-en belül használható.');
  return context;
}
