import { useAuth } from '../context/AuthContext.jsx';
import './dashboard.css';

export default function Dashboard() {
  const { user, logout } = useAuth();

  return (
    <div className="dash">
      <header className="dash__topbar">
        <div className="dash__logo">
          Dash<span>.gts.ai</span>
        </div>
        <div className="dash__user">
          <div className="dash__avatar">{user?.name?.[0]?.toUpperCase() || 'U'}</div>
          <span className="dash__name">{user?.name}</span>
          <button className="btn btn-ghost" onClick={logout}>
            Logout
          </button>
        </div>
      </header>

      <main className="dash__main">
        <h1>Welcome back, {user?.name?.split(' ')[0]} 👋</h1>
        <p className="dash__lead">You're signed in to the new MERN Dash. Here's your account:</p>

        <div className="dash__grid">
          <Card label="Email" value={user?.email} />
          <Card label="Role" value={(user?.roles || []).join(', ')} />
          <Card label="Status" value={user?.status} />
          <Card label="Company" value={user?.company || '—'} />
          <Card label="Member since" value={user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—'} />
          <Card label="Balance" value={`${user?.currency || 'USD'} ${user?.balance ?? 0}`} />
        </div>
      </main>
    </div>
  );
}

function Card({ label, value }) {
  return (
    <div className="dash__card">
      <div className="dash__card-label">{label}</div>
      <div className="dash__card-value">{value}</div>
    </div>
  );
}
