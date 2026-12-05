import { useSyncExternalStore } from 'react';

/**
 * Light / dark mode for the whole web app.
 * Preference: 'light' | 'dark' | 'system' (default) — the same three values the mobile app will use.
 * Stored in localStorage `dash.theme`; the resolved theme is put on <html data-theme="light|dark">.
 * index.html runs the same logic inline before first paint, so there is no flash of the wrong theme.
 */
export const THEME_KEY = 'dash.theme';
export const THEMES = ['light', 'dark', 'system'];

const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
const listeners = new Set();

export function getPreference() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return THEMES.includes(v) ? v : 'system';
  } catch {
    return 'system';
  }
}

export function resolveTheme(pref = getPreference()) {
  return pref === 'system' ? (media?.matches ? 'dark' : 'light') : pref;
}

function apply() {
  const theme = resolveTheme();
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0f171b' : '#215d7b');
  listeners.forEach((l) => l());
}

export function setPreference(pref) {
  try {
    if (pref === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, pref);
  } catch {
    /* private mode: still switch for this page view */
  }
  apply();
}

if (typeof window !== 'undefined') {
  media?.addEventListener('change', () => getPreference() === 'system' && apply());
  // another tab changed the preference
  window.addEventListener('storage', (e) => e.key === THEME_KEY && apply());
  apply();
}

const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** { preference, theme, setPreference, toggle } — toggle flips light <-> dark (an explicit choice). */
export function useTheme() {
  const preference = useSyncExternalStore(subscribe, getPreference);
  const theme = useSyncExternalStore(subscribe, () => resolveTheme(preference));
  return { preference, theme, setPreference, toggle: () => setPreference(theme === 'dark' ? 'light' : 'dark') };
}
