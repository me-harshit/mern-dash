import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { buildMenu } from './sidebarMenu.js';

/** Port of legacy layouts/nav-aside.blade.php — menu items come from sidebarMenu.js. */
export default function Sidebar({ user, nav }) {
  const location = useLocation();
  const menu = buildMenu(user, nav);
  // only one submenu open at a time (legacy sidemenu.js); the one holding the current page starts open
  const [open, setOpen] = useState(
    () => menu.find((m) => m.children?.some((c) => c.to === location.pathname))?.key || null
  );

  return (
    <aside
      className="app-sidebar"
      onMouseEnter={() => document.body.classList.contains('sidenav-toggled') && document.body.classList.add('sidenav-toggled1')}
      onMouseLeave={() => document.body.classList.remove('sidenav-toggled1')}
    >
      <div className="app-sidebar__logo">
        <Link className="header-brand" to="/">
          <img src="/img/brand/logo.png" className="header-brand-img desktop-lgo" alt="Dash GTS" />
          <img src="/img/brand/logo.png" className="header-brand-img mobile-logo" alt="Dash GTS" />
        </Link>
      </div>
      <ul className="side-menu app-sidebar3">
        {menu.map((item) => {
          if (item.category) {
            return (
              <li key={item.key} className={`side-item side-item-category ${item.className || ''}`}>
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
                onToggle={() => setOpen((o) => (o === item.key ? null : item.key))}
              />
            );
          }
          return <MenuLink key={item.key} item={item} />;
        })}
      </ul>
    </aside>
  );
}

function MenuLink({ item }) {
  return (
    <li className="slide" id={item.id}>
      <NavLink to={item.to} end className={({ isActive }) => `side-menu__item${isActive ? ' active' : ''}`}>
        <span className={`side-menu__icon lead-3 ${item.icon}`} />
        <span className="side-menu__label">{item.label}</span>
        {item.badge ? <span className="badge badge-warning">{item.badge}</span> : null}
      </NavLink>
    </li>
  );
}

function SubMenu({ item, open, onToggle }) {
  const location = useLocation();
  const active = item.children.some((c) => location.pathname === c.to);
  return (
    <li className={`slide${open ? ' is-expanded' : ''}${active ? ' active' : ''}`} id={item.id}>
      <a
        className={`side-menu__item${active ? ' active' : ''}`}
        href="#"
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault();
          onToggle();
        }}
      >
        <span className={`side-menu__icon lead-3 ${item.icon}`} />
        <span className="side-menu__label">{item.label}</span>
        <i className="angle fa fa-angle-right" />
      </a>
      <ul className="slide-menu">
        {item.children.map((c) => (
          <li key={c.to}>
            <NavLink to={c.to} className={({ isActive }) => `slide-item${isActive ? ' active' : ''}`}>
              {c.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </li>
  );
}

