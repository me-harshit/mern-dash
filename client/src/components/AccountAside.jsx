import { NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { diffForHumans } from '../lib/user.js';
import { Avatar, StatusPill, ucfirst } from './ui/index.js';

const LINKS = [
  { to: '/account/dashboard', end: true, icon: 'fa-solid fa-grid-2', label: 'Dashboard' },
  { to: '/account/dashboard/edit', icon: 'fa-solid fa-user-pen', label: 'Edit profile' },
  { to: '/account/dashboard/security', icon: 'fa-solid fa-lock-keyhole', label: 'Change password' },
];

/** Left column of the profile pages (edit profile, change password): who you are + the account sub-pages. */
export default function AccountAside() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <aside className="card dm-aside dm-rise">
      <div className="dm-aside-head">
        <span className="dm-aside-avatar">
          <Avatar user={user} size={84} />
        </span>
        <h2 className="dm-aside-name">{user.name}</h2>
        <div className="dm-aside-email">{user.email}</div>
        <div className="dm-aside-pills">
          {user.status && <StatusPill value={user.status} dot>{ucfirst(user.status)}</StatusPill>}
          {user.group && <StatusPill tone="blue">{ucfirst(user.group)}</StatusPill>}
        </div>
      </div>
      <nav className="dm-aside-nav" aria-label="Account">
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} className="dm-aside-link">
            <i className={l.icon} aria-hidden="true" />
            {l.label}
            <i className="fa-solid fa-chevron-right dm-aside-chev" aria-hidden="true" />
          </NavLink>
        ))}
      </nav>
      {user.updatedAt && <div className="dm-aside-foot">Profile updated {diffForHumans(user.updatedAt)}</div>}
    </aside>
  );
}
