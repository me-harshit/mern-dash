import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import { diffForHumans, ucfirst } from '../lib/user.js';
import { Avatar, Dropdown, Skeleton, useToast } from '../components/ui/index.js';
import { buildMenu, hasRole } from './sidebarMenu.js';
import ThemeToggle, { ThemeChoice } from '../components/ThemeToggle.jsx';

/**
 * Top bar (2026 redesign of legacy nav-top.blade.php): phone menu toggle, "jump to page" search,
 * notifications menu and the profile menu.
 */
export default function TopNav({ user, nav, reloadNav, onOpenSidebar }) {
  return (
    <header className="dm-top">
      <button type="button" className="dm-icon-btn dm-menu-toggle" aria-label="Open menu" onClick={onOpenSidebar}>
        <i className="fa-solid fa-bars" aria-hidden="true" />
      </button>
      <JumpTo user={user} nav={nav} />
      <div className="dm-top-spacer" />
      <ThemeToggle />
      <NotificationsMenu unread={nav?.unreadNotifications || 0} reloadNav={reloadNav} />
      <ProfileMenu user={user} />
    </header>
  );
}

/** Pages reachable from the search box: the sidebar menu plus a few pages that only live in menus/buttons. */
function usePages(user, nav) {
  return useMemo(() => {
    const out = [];
    buildMenu(user, nav).forEach((m) => {
      if (m.children) m.children.forEach((c) => out.push({ label: c.label, to: c.to, icon: m.icon, group: m.label }));
      else if (m.to) out.push({ label: m.label, to: m.to, icon: m.icon });
    });
    out.push(
      { label: 'Edit Profile', to: '/account/dashboard/edit', icon: 'fa-solid fa-id-badge' },
      { label: 'Change Password', to: '/account/dashboard/security', icon: 'fa-solid fa-lock' },
      { label: 'New Support Request', to: '/account/support/create', icon: 'fa-solid fa-plus', group: 'Support' }
    );
    if (hasRole(user, 'user')) {
      out.push(
        { label: 'Invite Friends', to: '/account/referral/invite', icon: 'fa-solid fa-paper-plane', group: 'Referral' },
        { label: 'Payouts', to: '/account/referral/payouts', icon: 'fa-solid fa-money-bill-transfer', group: 'Referral' },
        { label: 'Payment Gateway', to: '/account/referral/gateway', icon: 'fa-solid fa-building-columns', group: 'Referral' }
      );
    }
    return out;
  }, [user, nav]);
}

function JumpTo({ user, nav }) {
  const navigate = useNavigate();
  const pages = usePages(user, nav);
  const inputRef = useRef(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const term = q.trim().toLowerCase();
  const results = (term ? pages.filter((p) => `${p.label} ${p.group || ''}`.toLowerCase().includes(term)) : pages).slice(0, 8);

  // Ctrl/Cmd+K or "/" focuses the box from anywhere (not while typing in another field)
  useEffect(() => {
    const onKey = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (p) => {
    if (!p) return;
    setQ('');
    setOpen(false);
    inputRef.current?.blur();
    navigate(p.to);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(results[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  return (
    <div className="dm-jump" role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-owns="dm-jump-list">
      <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
      <input
        ref={inputRef}
        type="text"
        value={q}
        placeholder="Jump to a page…"
        aria-label="Jump to a page"
        aria-controls="dm-jump-list"
        aria-activedescendant={open && results[active] ? `dm-jump-${active}` : undefined}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKeyDown}
      />
      <span className="dm-kbd" aria-hidden="true">
        Ctrl K
      </span>
      {open && (
        <ul className="dm-jump-list" id="dm-jump-list" role="listbox">
          {results.length === 0 && <li className="dm-jump-empty">No page matches “{q}”</li>}
          {results.map((p, i) => (
            <li key={p.to} role="option" id={`dm-jump-${i}`} aria-selected={i === active}>
              <button
                type="button"
                className={i === active ? 'active' : ''}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(p)}
              >
                <i className={p.icon} aria-hidden="true" />
                {p.label}
                {p.group && <small>{p.group}</small>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NotificationsMenu({ unread, reloadNav }) {
  const [list, setList] = useState(null); // loaded when the menu opens
  const toast = useToast();

  const load = () => {
    setList(null);
    api.get('/account/notifications/unread?limit=8').then((r) => setList(r.data.items)).catch(() => setList([]));
  };

  const markAll = async (close) => {
    await api.post('/account/notifications/mark-read');
    setList([]);
    reloadNav();
    close();
    toast.success('All notifications have been marked as read.');
  };

  return (
    <Dropdown
      menuClassName="dm-menu dm-notify"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          className="dm-icon-btn"
          aria-expanded={open}
          aria-label={`Notifications${unread ? ` (${unread} new)` : ''}`}
          onClick={() => {
            if (!open) load();
            toggle();
          }}
        >
          <i className="fa-regular fa-bell" aria-hidden="true" />
          {unread > 0 && <span className="dm-dot" />}
        </button>
      )}
    >
      {({ close }) => (
        <>
          <div className="dm-menu-head d-flex align-items-center">
            <div style={{ flex: 1 }}>
              <strong>Notifications</strong>
              <span>{unread ? `${unread} unread` : 'You are all caught up'}</span>
            </div>
            {unread > 0 && (
              <button type="button" className="btn btn-sm btn-light" onClick={() => markAll(close)}>
                Mark all read
              </button>
            )}
          </div>
          <div className="dm-notify-list">
            {unread > 0 && list === null &&
              [0, 1, 2].map((i) => (
                <div key={i} className="dm-menu-item">
                  <Skeleton circle height={36} />
                  <div style={{ flex: 1 }}>
                    <Skeleton height={10} width="80%" />
                    <Skeleton height={8} width="40%" style={{ marginTop: 6 }} />
                  </div>
                </div>
              ))}
            {list?.map((n) => (
              <Link key={n.id} to={`/account/notification/${n.id}`} className="dm-menu-item dm-notify-item ui-fade" onClick={close}>
                <span className="dm-tile">
                  <i className="fa-regular fa-bell" aria-hidden="true" />
                </span>
                <span style={{ minWidth: 0 }}>
                  <span className="d-block font-weight-semibold" style={{ fontWeight: 600 }}>
                    New {n.type} notification
                  </span>
                  <span className="d-block" style={{ fontSize: 12, color: 'var(--dm-muted)' }}>
                    {diffForHumans(n.createdAt)}
                  </span>
                </span>
              </Link>
            ))}
            {!unread && (
              <div className="dm-empty" style={{ padding: '22px 16px' }}>
                <span className="dm-empty-icon">
                  <i className="fa-regular fa-bell-slash" aria-hidden="true" />
                </span>
                <strong>No new notifications</strong>
              </div>
            )}
          </div>
          <Link to="/account/notification" className="dm-notify-foot" onClick={close}>
            View all notifications
          </Link>
        </>
      )}
    </Dropdown>
  );
}

function ProfileMenu({ user }) {
  const { logout, impersonation, stopImpersonating } = useAuth();
  const navigate = useNavigate();
  const onLogout = async (e) => {
    e.preventDefault();
    if (impersonation) {
      // "Logout" while signed in as a user = back to the admin's own session
      navigate(await stopImpersonating(), { replace: true });
      return;
    }
    await logout();
    navigate('/login', { replace: true });
  };
  const role = hasRole(user, 'admin') ? 'Admin' : ucfirst(user.group) || 'Member';

  return (
    <Dropdown
      menuClassName="dm-menu"
      trigger={({ open, toggle }) => (
        <button type="button" className="dm-profile-btn" aria-expanded={open} aria-label="Account menu" onClick={toggle}>
          <Avatar user={user} size={36} />
          <span className="dm-profile-meta">
            <span className="dm-profile-name d-block">{user.name}</span>
            <span className="dm-profile-role d-block">{role}</span>
          </span>
          <i className="fa-solid fa-chevron-down dm-chevron" aria-hidden="true" />
        </button>
      )}
    >
      {({ close }) => (
        <>
          <div className="dm-menu-head">
            <strong>{user.name}</strong>
            <span>{user.email}</span>
          </div>
          <Link className="dm-menu-item" to="/account/dashboard" onClick={close}>
            <i className="fa-solid fa-gauge" aria-hidden="true" />
            My Dashboard
          </Link>
          <Link className="dm-menu-item" to="/account/dashboard/edit" onClick={close}>
            <i className="fa-solid fa-id-badge" aria-hidden="true" />
            Edit Profile
          </Link>
          <Link className="dm-menu-item" to="/account/dashboard/security" onClick={close}>
            <i className="fa-solid fa-lock" aria-hidden="true" />
            Change Password
          </Link>
          <div className="dm-menu-sub">Appearance</div>
          <ThemeChoice />
          <a className="dm-menu-item danger" href="#" onClick={onLogout}>
            <i className="fa-solid fa-right-from-bracket" aria-hidden="true" />
            {impersonation ? 'Return to admin' : 'Logout'}
          </a>
        </>
      )}
    </Dropdown>
  );
}
