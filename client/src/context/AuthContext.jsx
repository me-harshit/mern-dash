import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api, refreshAccessToken, setAccessToken, setOnAuthFailure } from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [config, setConfig] = useState(null); // public auth config (email verification on/off, countries, …)
  const [loading, setLoading] = useState(true); // bootstrapping session

  // On first load the access token is gone (memory-only), but the refresh
  // cookie may still be valid — try to restore the session silently.
  useEffect(() => {
    setOnAuthFailure(() => setUser(null));
    (async () => {
      api.get('/auth/config').then((r) => setConfig(r.data)).catch(() => setConfig({}));
      try {
        // shared single-flight refresh (StrictMode runs this effect twice in dev)
        await refreshAccessToken();
        const me = await api.get('/auth/me');
        setUser(me.data.user);
      } catch {
        setUser(null);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // portal: 'user' (/login) or 'admin' (/admin-login) — the server enforces which roles may use each.
  const login = useCallback(async (email, password, portal = 'user') => {
    const { data } = await api.post('/auth/login', { email, password, portal });
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data.user;
  }, []);

  // Like legacy: registering does not log in — it returns the message to show on /login.
  const register = useCallback(async (payload) => {
    const { data } = await api.post('/auth/register', payload);
    return data.message;
  }, []);

  const refreshUser = useCallback(async () => {
    const me = await api.get('/auth/me');
    setUser(me.data.user);
    return me.data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, setUser, config, loading, login, register, refreshUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
