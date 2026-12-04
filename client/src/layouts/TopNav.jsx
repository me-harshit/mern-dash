import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import { diffForHumans } from '../lib/user.js';
import { Avatar, Dropdown, Skeleton, useToast } from '../components/ui/index.js';

/** Port of legacy layouts/nav-top.blade.php (user branch): toggle, notifications, fullscreen, profile menu. */
export default function TopNav({ user, nav, reloadNav }) {
  return (
    <div className="app-header header">
      <div className="container-fluid">
        <div className="d-flex">
          <Link className="header-brand" to="/">
            <img src="/img/brand/logo.png" className="header-brand-img desktop-lgo" alt="Dash GTS" />
            <img src="/img/brand/logo.png" className="header-brand-img mobile-logo" alt="Dash GTS" />
          </Link>
          <div className="app-sidebar__toggle nav-link icon" data-toggle="sidebar">
            <a
              className="open-toggle"
              href="#"
              aria-label="Toggle sidebar"
              onClick={(e) => {
                e.preventDefault();
                document.body.classList.toggle('sidenav-toggled');
              }}
            >
              <span className="fa fa-align-left header-icon" />
            </a>
          </div>

          <div className="d-flex order-lg-2 ml-auto">
            <NotificationsMenu unread={nav?.unreadNotifications || 0} reloadNav={reloadNav} />
            <FullscreenButton />
            <ProfileMenu user={user} />
          </div>
        </div>
      </div>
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

  const markAll = async (e, close) => {
    e.preventDefault();
    await api.post('/account/notifications/mark-all-read');
    setList([]);
    reloadNav();
    close();
    toast.success('All notifications have been marked as read.');
  };

  return (
    <Dropdown
      className="header-notify"
      trigger={({ open, toggle }) => (
        <a
          className="nav-link icon"
          href="#"
          aria-label={`Notifications${unread ? ` (${unread} new)` : ''}`}
          onClick={(e) => {
            e.preventDefault();
            if (!open) load();
            toggle();
          }}
        >
          <span className="header-icon fa-solid fa-bell pr-3" />
          {unread > 0 && <span className="pulse " />}
        </a>
      )}
    >
      {({ close }) =>
        unread > 0 ? (
          <>
            <div className="dropdown-header">
              <h6 className="mb-0 fs-12 font-weight-bold">
                {unread} <span className="text-primary">New</span> Notification(s)
              </h6>
              <a href="#" className="mb-1 badge badge-primary ml-auto pl-3 pr-3 mark-read" onClick={(e) => markAll(e, close)}>
                Mark All Read
              </a>
            </div>
            <div className="notify-menu">
              <div className="notify-menu-inner">
                {list === null &&
                  [0, 1, 2].map((i) => (
                    <div key={i} className="dropdown-item border-bottom pl-4 pr-4 d-flex align-items-center" style={{ gap: 12 }}>
                      <Skeleton circle height={36} />
                      <div style={{ flex: 1 }}>
                        <Skeleton height={10} width="80%" />
                        <Skeleton height={8} width="40%" style={{ marginTop: 6 }} />
                      </div>
                    </div>
                  ))}
                {list?.map((n) => (
                  <div className="dropdown-item border-bottom pl-4 pr-4 ui-fade" key={n.id}>
                    <Link to={`/account/notification/${n.id}`} className="d-flex" onClick={close}>
                      <div className="notifyimg bg-info-transparent text-info">
                        <i className="fa fa-bell fs-18" />
                      </div>
                      <div>
                        <div className="font-weight-bold fs-12 mt-2">New {n.type} Notification</div>
                        <div className="small text-muted fs-10">{diffForHumans(n.createdAt)}</div>
                      </div>
                    </Link>
                  </div>
                ))}
              </div>
            </div>
            <div className="view-all-button text-center">
              <Link to="/account/notification" className="fs-12 font-weight-bold" onClick={close}>
                View All Notifications
              </Link>
            </div>
          </>
        ) : (
          <div className="view-all-button text-center">
            <h6 className=" fs-12 font-weight-bold mb-1">There are no new notifications</h6>
          </div>
        )
      }
    </Dropdown>
  );
}

function FullscreenButton() {
  const [full, setFull] = useState(Boolean(document.fullscreenElement));
  const toggle = async (e) => {
    e.preventDefault();
    if (document.fullscreenElement) await document.exitFullscreen?.();
    else await document.documentElement.requestFullscreen?.();
    setFull(Boolean(document.fullscreenElement));
  };
  return (
    <div className="dropdown header-expand">
      <a className="nav-link icon" id="fullscreen-button" href="#" onClick={toggle} aria-label="Toggle fullscreen">
        <span className={`header-icon fa-solid ${full ? 'fa-compress' : 'fa-expand'}`} id="fullscreen-icon" />
      </a>
    </div>
  );
}

function ProfileMenu({ user }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const onLogout = async (e) => {
    e.preventDefault();
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <Dropdown
      className="profile-dropdown"
      trigger={({ toggle }) => (
        <a
          href="#"
          className="nav-link"
          aria-label="Account menu"
          onClick={(e) => {
            e.preventDefault();
            toggle();
          }}
        >
          <span className="float-right">
            <Avatar user={user} size={38} className="avatar avatar-md" />
          </span>
        </a>
      )}
    >
      {({ close }) => (
        <>
          <div className="text-center pt-2">
            <span className="text-center user fs-12 pb-0 font-weight-bold">{user.name}</span>
            <br />
            <div className="dropdown-divider mt-3" />
          </div>
          <Link className="dropdown-item d-flex" to="/account/dashboard" onClick={close}>
            <span className="profile-icon fa-solid fa-user-shield" />
            <div className="fs-12">My Dashboard</div>
          </Link>
          <Link className="dropdown-item d-flex" to="/account/dashboard/security" onClick={close}>
            <span className="profile-icon fa-solid fa-lock-hashtag" />
            <div className="fs-12">Change Password</div>
          </Link>
          <a className="dropdown-item d-flex" href="#" onClick={onLogout}>
            <span className="profile-icon fa-solid fa-right-from-bracket" />
            <div className="fs-12">Logout</div>
          </a>
        </>
      )}
    </Dropdown>
  );
}
