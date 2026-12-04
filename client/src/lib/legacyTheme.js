import { useEffect, useState } from 'react';

/**
 * The logged-in area uses the legacy Laravel admin theme as-is (Bootstrap 5 + public/css/app.css +
 * Font Awesome Pro, copied into client/public). Those sheets style `body`, `a`, `.btn`, … globally,
 * so they are attached only while an app page is mounted and removed again on the landing/auth pages.
 * Same order as legacy layouts/header.blade.php.
 */
const SHEETS = [
  '/css/animated.css',
  '/plugins/bootstrap-5.0.2/css/bootstrap.min.css',
  '/css/icons.css',
  '/plugins/datatable/datatables.min.css', // legacy @yield('css') on table pages — before app.css like legacy
  '/css/app.css',
  '/css/dash-modern.css', // 2026 redesign skin — last, so it overrides the legacy sheets
];
const BODY_CLASSES = ['app', 'sidebar-mini']; // legacy <body class="app sidebar-mini">

let users = 0;
let loaded = null; // Promise resolved when all sheets are loaded

function attach() {
  if (loaded) return loaded;
  loaded = Promise.all(
    SHEETS.map(
      (href) =>
        new Promise((resolve) => {
          const link = document.createElement('link');
          link.rel = 'stylesheet';
          link.href = href;
          link.dataset.legacyTheme = '1';
          link.onload = resolve;
          link.onerror = resolve; // don't block the page on a missing sheet
          document.head.appendChild(link);
        })
    )
  );
  document.body.classList.add(...BODY_CLASSES);
  return loaded;
}

function detach() {
  document.querySelectorAll('link[data-legacy-theme]').forEach((l) => l.remove());
  document.body.classList.remove(...BODY_CLASSES, 'dm-collapsed', 'dm-side-open');
  loaded = null;
}

/** Returns true once the legacy CSS is applied (render nothing before, to avoid a flash of unstyled page). */
export function useLegacyTheme() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    users += 1;
    let alive = true;
    attach().then(() => alive && setReady(true));
    return () => {
      alive = false;
      users -= 1;
      // Defer so navigating between two app pages doesn't detach + re-attach.
      setTimeout(() => users === 0 && detach(), 0);
    };
  }, []);
  return ready;
}
