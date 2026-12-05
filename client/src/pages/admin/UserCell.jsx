import { Link } from 'react-router-dom';
import { Avatar } from '../../components/ui/index.js';

/** Avatar + name + email, linking to the admin user profile (used by every admin list). */
export default function UserCell({ user, fallback = 'Deleted user' }) {
  if (!user) return <span className="text-muted">{fallback}</span>;
  const body = (
    <>
      <Avatar user={user} size={34} />
      <span>
        <strong>{user.name || '—'}</strong>
        <small>{user.email}</small>
      </span>
    </>
  );
  return user.id ? (
    <Link to={`/admin/accounts/${user.id}/show`} className="dm-user-cell">
      {body}
    </Link>
  ) : (
    <span className="dm-user-cell">{body}</span>
  );
}
