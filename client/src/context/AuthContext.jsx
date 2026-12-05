import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { api, refreshAccessToken, setAccessToken, setImpersonating, setOnAuthFailure } from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [config, setConfig] = useState(null); // public auth config (email verification on/off, countries, …)
  const [loading, setLoading] = useState(true); // bootstrapping session
  // "Login as user": { admin: { name, email }, target: { name, email }, returnTo, expired? } — memory only, ends on reload
  const [impersonation, setImpersonation] = useState(null);
  const impersonationRef = useRef(null);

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

  /** Admin → sign in as `userId` (legacy loginAsUser). The admin's refresh cookie stays as it is. */
  const impersonate = useCallback(
    async (userId, returnTo) => {
      const { data } = await api.post(`/admin/users/${userId}/impersonate`);
      const state = { admin: { name: user?.name, email: user?.email }, target: { name: data.user.name, email: data.user.email }, returnTo };
      impersonationRef.current = state;
      setImpersonation(state);
      setImpersonating(true, (reason) => setImpersonation((s) => (s ? { ...s, expired: reason === 'expired' } : s)));
      setAccessToken(data.accessToken);
      setUser(data.user);
      return data.user;
    },
    [user]
  );

  /** Back to the admin's own session (from the refresh cookie). Returns where to go. */
  const stopImpersonating = useCallback(async () => {
    const returnTo = impersonationRef.current?.returnTo || '/admin/accounts/list';
    setImpersonating(false);
    setAccessToken(null);
    impersonationRef.current = null;
    try {
      await refreshAccessToken();
      const me = await api.get('/auth/me');
      setUser(me.data.user);
    } catch {
      setUser(null);
    } finally {
      setImpersonation(null);
    }
    return returnTo;
  }, []);

  const logout = useCallback(async () => {
    if (impersonationRef.current) {
      await stopImpersonating();
      return;
    }
    try {
      await api.post('/auth/logout');
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }, [stopImpersonating]);

  return (
    <AuthContext.Provider
      value={{ user, setUser, config, loading, login, register, refreshUser, logout, impersonation, impersonate, stopImpersonating }}
    >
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
