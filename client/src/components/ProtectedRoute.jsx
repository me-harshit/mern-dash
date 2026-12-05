import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { PageLoader } from './ui/index.js';

const PROFILE_EDIT = '/account/dashboard/edit';

/**
 * Guards the logged-in pages like the legacy `account/*` route group:
 *  - auth                    → /login
 *  - verified (email)        → /verify-email   (skip with allowUnverified)
 *  - CheckProfileCompletion  → /account/dashboard/edit with the legacy warning (role `user` only)
 *  - role (optional)         → users without one of these roles go to /account/dashboard (legacy role:admin group)
 */
export default function ProtectedRoute({ children, allowUnverified = false, roles }) {
  const { user, config, loading } = useAuth();
  const location = useLocation();

  if (loading || !config) return <PageLoader />;

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!allowUnverified && config.emailVerification && !user.emailVerifiedAt) {
    return <Navigate to="/verify-email" replace />;
  }

  if (!allowUnverified && !user.profileComplete && location.pathname !== PROFILE_EDIT) {
    return (
      <Navigate
        to={PROFILE_EDIT}
        state={{ flash: { type: 'warning', message: 'Please complete your profile before accessing other pages.' } }}
        replace
      />
    );
  }

  if (roles && !(user.roles || []).some((r) => roles.includes(r))) {
    return <Navigate to="/account/dashboard" replace />;
  }

  return children;
}
