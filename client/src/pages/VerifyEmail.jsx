import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import AuthShell from './AuthShell.jsx';
import { api } from '../lib/api.js';

/**
 * /verify-email — port of legacy auth/verify-email.blade.php (route verification.notice):
 * "Thanks for signing up!" card with a resend button and logout link.
 */
export function VerifyEmailNotice() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user?.emailVerifiedAt) return <Navigate to="/account/dashboard" replace />;

  const resend = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/auth/email/verification-notification');
      setSent(true);
    } catch (err) {
      setError(err.response?.data?.error || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const onLogout = async (e) => {
    e.preventDefault();
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <AuthShell>
      <span className="auth-icon" aria-hidden="true">
        <i className="fa-solid fa-envelope-open-text" />
      </span>
      <h3>
        Welcome to <span>Dash GTS</span>
      </h3>
      <form onSubmit={resend} id="verify-email" className="logform">
        <p className="auth-lead">
          Thanks for signing up! Before getting started, could you verify your email address by clicking on the link we just
          emailed to you? If you did not receive the email, we will gladly send you another.
        </p>
        {sent && <div className="auth-success">A new verification link has been sent to the email address.</div>}
        {error && <div className="auth-error">{error}</div>}
        <div>
          <button type="submit" className="btn bluebg" disabled={busy}>
            {busy ? 'Sending…' : 'Resend Verification Email'}
          </button>
        </div>
      </form>
      <div className="text">
        or{' '}
        <a href="#" onClick={onLogout}>
          Logout
        </a>
      </div>
      <div className="text">
        Copyright © {new Date().getFullYear()} <Link to="/">Dash GTS</Link>. All rights reserved
      </div>
    </AuthShell>
  );
}

/**
 * /verify-email/:token — the link from the email (legacy verification.verify).
 * Marks the email verified, then goes to the dashboard (logged in) or login.
 */
export function VerifyEmailConfirm() {
  const { token } = useParams();
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const done = useRef(false);

  useEffect(() => {
    if (done.current) return;
    done.current = true;
    (async () => {
      try {
        const { data } = await api.post('/auth/verify-email', { token });
        if (user) {
          await refreshUser();
          navigate('/account/dashboard', { replace: true, state: { flash: { type: 'success', message: data.message } } });
        } else {
          navigate('/login', { replace: true, state: { success: data.message } });
        }
      } catch (err) {
        const message = err.response?.data?.error || 'This verification link is invalid or has expired.';
        navigate(user ? '/verify-email' : '/login', { replace: true, state: { error: message } });
      }
    })();
  }, [token, user, refreshUser, navigate]);

  return null;
}
