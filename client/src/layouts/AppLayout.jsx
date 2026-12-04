import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useLegacyTheme } from '../lib/legacyTheme.js';
import { api } from '../lib/api.js';
import { PageLoader } from '../components/ui/index.js';
import Sidebar from './Sidebar.jsx';
import TopNav from './TopNav.jsx';

/**
 * Logged-in shell — port of legacy layouts/app.blade.php:
 * nav-aside (Sidebar) + nav-top (TopNav) + flash + page content + footer.
 */

const FlashContext = createContext(() => {});
/** Show a legacy flash alert (session-flash style, cleared on the next navigation). */
// eslint-disable-next-line react-refresh/only-export-components
export const useFlash = () => useContext(FlashContext);

const NavDataContext = createContext({ nav: null, reloadNav: () => {} });
/** Sidebar/top-bar data (unread count, my projects) + a reload function for pages that change it. */
// eslint-disable-next-line react-refresh/only-export-components
export const useNavData = () => useContext(NavDataContext);

const MOBILE = '(max-width: 767px)';

export default function AppLayout() {
  const ready = useLegacyTheme();
  const { user } = useAuth();
  const location = useLocation();

  // Flash messages live for one page, like Laravel's session flash: reset on every navigation.
  const [flashState, setFlashState] = useState({ key: location.key, flash: location.state?.flash || null });
  if (flashState.key !== location.key) setFlashState({ key: location.key, flash: location.state?.flash || null });
  const setFlash = useCallback((f) => setFlashState({ key: location.key, flash: f }), [location.key]);

  const [nav, setNav] = useState(null);
  const reloadNav = useCallback(() => {
    api.get('/account/nav').then((r) => setNav(r.data)).catch(() => {});
  }, []);
  useEffect(() => {
    if (user) reloadNav();
  }, [user, reloadNav]);

  // New page: back to top, and close the slide-in sidebar on phones.
  useEffect(() => {
    window.scrollTo(0, 0);
    if (window.matchMedia(MOBILE).matches) document.body.classList.remove('sidenav-toggled');
  }, [location.pathname]);

  if (!ready || !user) return <PageLoader />;

  return (
    <FlashContext.Provider value={setFlash}>
      <NavDataContext.Provider value={{ nav, reloadNav }}>
        <div className="page">
          <div className="page-main">
            <Sidebar user={user} nav={nav} />
            {/* phones: tapping outside the open sidebar closes it */}
            <div className="app-sidebar__overlay" onClick={() => document.body.classList.remove('sidenav-toggled')} />
            <div className="app-content main-content">
              <div className="side-app">
                <TopNav user={user} nav={nav} reloadNav={reloadNav} />
                <Flash flash={flashState.flash} onClose={() => setFlash(null)} />
                <div key={location.pathname} className="ui-fade">
                  <Outlet />
                </div>
              </div>
            </div>
            <Footer />
          </div>
        </div>
      </NavDataContext.Provider>
    </FlashContext.Provider>
  );
}

/* Legacy layouts/flash.blade.php (+ a close button) */
function Flash({ flash, onClose }) {
  if (!flash?.message) return null;
  const icon = { success: 'fa-check-circle', error: 'fa-exclamation-triangle', warning: 'fa-exclamation-circle', info: 'fa-info-circle' }[flash.type];
  const cls = { success: 'alert-success', error: 'alert-danger', warning: 'alert-warning', info: 'alert-info' }[flash.type];
  return (
    <div className={`alert ${cls} ui-pop d-flex align-items-center`} role="alert">
      <strong style={{ flex: 1 }}>
        {icon && <i className={`fa ${icon}`} />} {flash.message}
      </strong>
      <button type="button" className="btn-close btn-sm" aria-label="Close" onClick={onClose} />
    </div>
  );
}

/* Legacy layouts/footer.blade.php */
function Footer() {
  return (
    <footer className="footer">
      <div className="container">
        <div className="row align-items-center">
          <div className="col-md-12 col-sm-12 text-center">
            Copyright © {new Date().getFullYear()} <Link to="/">Dash GTS</Link>. All rights reserved
          </div>
        </div>
      </div>
    </footer>
  );
}
