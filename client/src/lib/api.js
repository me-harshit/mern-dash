import axios from 'axios';

// Access token lives in memory only (not localStorage) — safer against XSS.
// The refresh token is an httpOnly cookie the browser sends automatically.
let accessToken = null;
export const setAccessToken = (t) => {
  accessToken = t;
};
export const getAccessToken = () => accessToken;

// "Login as user" (admin): the access token belongs to another user and there is no refresh cookie for it.
// When it expires (401) we must NOT refresh — that would silently swap in the admin's own session.
let impersonating = false;
let onImpersonationEnd = () => {};
export const setImpersonating = (on, onEnd) => {
  impersonating = on;
  if (onEnd) onImpersonationEnd = onEnd;
};

// Called when refresh ultimately fails, so the app can drop to logged-out state.
let onAuthFailure = () => {};
export const setOnAuthFailure = (fn) => {
  onAuthFailure = fn;
};

export const api = axios.create({
  baseURL: '/api',
  withCredentials: true, // send/receive the refresh cookie
});

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

// --- Silent refresh on 401, with a shared in-flight promise so concurrent
//     requests trigger only one /auth/refresh call. ---
let refreshing = null;

export async function refreshAccessToken() {
  if (!refreshing) {
    refreshing = api
      .post('/auth/refresh')
      .then((res) => {
        setAccessToken(res.data.accessToken);
        return res.data.accessToken;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    const status = error.response?.status;
    const isAuthRoute = original?.url?.includes('/auth/refresh') || original?.url?.includes('/auth/login');

    if (status === 401 && impersonating && !isAuthRoute) {
      impersonating = false;
      onImpersonationEnd('expired');
      return Promise.reject(error);
    }
    if (status === 401 && !original._retry && !isAuthRoute) {
      original._retry = true;
      try {
        const token = await refreshAccessToken();
        original.headers.Authorization = `Bearer ${token}`;
        return api(original);
      } catch (err) {
        setAccessToken(null);
        onAuthFailure();
        return Promise.reject(err);
      }
    }
    return Promise.reject(error);
  }
);
