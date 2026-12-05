import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { buildMenu, hasRole } from './sidebarMenu.js';

/**
 * Left navigation (2026 redesign of legacy nav-aside.blade.php). Menu items come from sidebarMenu.js.
 * Desktop: collapses to an icon rail (`collapsed`). Phones: off-canvas, closed by the overlay or a link.
 */
export default function Sidebar({ user, nav, collapsed, onToggleCollapsed, onNavigate }) {
  const location = useLocation();
  const menu = buildMenu(user, nav);
  // only one submenu open at a time; the one holding the current page starts open
  const [open, setOpen] = useState(
    () => menu.find((m) => m.children?.some((c) => location.pathname.startsWith(c.to) || c.match?.test(location.pathname)))?.key || null
  );

  return (
    <aside className="dm-side" aria-label="Main navigation">
      <div className="dm-brand-row">
        <Link className="dm-brand" to={location.pathname.startsWith('/admin') ? '/admin/dashboard' : '/account/dashboard'} onClick={onNavigate} aria-label="Dash GTS home">
          <img className="dm-brand-logo" src="/brand/logo.svg" alt="GTS Dash" />
          <img className="dm-brand-icon" src="/brand/favicon-192.png" alt="" aria-hidden="true" />
        </Link>
      </div>

      <ul className="dm-nav">
        {menu.map((item) => {
          if (item.category) {
            return (
              <li key={item.key} className="dm-cat">
                {item.category}
              </li>
            );
          }
          if (item.children) {
            return (
              <SubMenu
                key={item.key}
                item={item}
                open={open === item.key}
                collapsed={collapsed}
                onToggle={() => {
                  // the icon rail has no room for a submenu: expand first, then open it
                  if (collapsed) {
                    onToggleCollapsed();
                    setOpen(item.key);
                  } else setOpen((o) => (o === item.key ? null : item.key));
                }}
                onNavigate={onNavigate}
              />
            );
          }
          return (
            <li key={item.key} id={item.id}>
              <NavLink
                to={item.to}
                end={item.to === '/account/referral'}
                className={({ isActive }) => `dm-nav-item${isActive || item.match?.test(location.pathname) ? ' active' : ''}`}
                title={collapsed ? item.label : undefined}
                onClick={onNavigate}
              >
                {({ isActive }) => (
                  <>
                    <NavIcon icon={item.icon} active={isActive || Boolean(item.match?.test(location.pathname))} />
                    <span className="dm-label">{item.label}</span>
                    {item.badge ? <span className="dm-badge">{item.badge > 99 ? '99+' : item.badge}</span> : null}
                  </>
                )}
              </NavLink>
            </li>
          );
        })}
      </ul>
      <div className="dm-side-spacer" />

      {hasRole(user, 'user') && (
        <div className="dm-promo">
          <div className="dm-promo-title">Invite and earn</div>
          <p>Share your referral link and earn commission on every payment your friends make.</p>
          <Link to="/account/referral" className="btn btn-primary pinkbtn btn-sm align-self-start" onClick={onNavigate}>
            Invite friends
          </Link>
        </div>
      )}

      <button
        type="button"
        className="dm-collapse"
        onClick={onToggleCollapsed}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        <i className="fa-solid fa-angles-left" aria-hidden="true" />
        <span>Collapse</span>
      </button>
    </aside>
  );
}

function SubMenu({ item, open, collapsed, onToggle, onNavigate }) {
  const location = useLocation();
  const active = item.children.some((c) => location.pathname.startsWith(c.to) || c.match?.test(location.pathname));
  return (
    <li className={open ? 'dm-open' : ''} id={item.id}>
      <button
        type="button"
        className={`dm-nav-item${active ? ' active' : ''}`}
        aria-expanded={open}
        title={collapsed ? item.label : undefined}
        onClick={onToggle}
      >
        <NavIcon icon={item.icon} active={active} />
        <span className="dm-label">{item.label}</span>
        <i className="dm-chevron fa-solid fa-chevron-right" aria-hidden="true" />
      </button>
      <div className="dm-sub">
        <ul>
          {item.children.map((c) => (
            <li key={c.to}>
              <NavLink to={c.to} end className={({ isActive }) => `dm-sub-item${isActive || c.match?.test(location.pathname) ? ' active' : ''}`} onClick={onNavigate} tabIndex={open ? 0 : -1}>
                {c.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
}

/** Outline icon in a soft tile; filled (fa-solid) when the item is the current page. */
function NavIcon({ icon, active }) {
  return (
    <span className="dm-nav-icon" aria-hidden="true">
      <i className={active ? icon.replace('fa-regular', 'fa-solid') : icon} />
    </span>
  );
}
