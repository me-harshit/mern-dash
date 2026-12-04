import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useLegacyTheme } from '../lib/legacyTheme.js';
import { api } from '../lib/api.js';
import { PageLoader } from '../components/ui/index.js';

/**
 * /verify-email — port of legacy auth/verify-email.blade.php (route verification.notice):
 * "Thanks for signing up!" card with a resend button and logout link.
 */
export function VerifyEmailNotice() {
  const ready = useLegacyTheme();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user?.emailVerifiedAt) return <Navigate to="/account/dashboard" replace />;
  if (!ready) return <PageLoader />;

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
    <div className="container-fluid justify-content-center">
      <div className="row h-100vh align-items-center background-white">
        <div
          className="d-flex justify-content-center align-items-center vh-100 flex-column"
          style={{ background: 'linear-gradient(120deg, #f6f9fc, #eef1f5)' }}
        >
          <div className="col-md-8">
            <div className="card" style={{ border: '1px solid #e2e8f0', boxShadow: '0 4px 6px rgba(0,0,0,0.1)', borderRadius: 10 }}>
              <div className="card-body" style={{ padding: 40 }}>
                <h3 className="text-center font-weight-bold mb-5" style={{ fontSize: 24 }}>
                  Welcome to <span className="text-info">Dash GTS</span>
                </h3>
                <form onSubmit={resend} id="verify-email">
                  {sent && (
                    <div className="alert alert-login alert-success mb-5">
                      A new verification link has been sent to the email address.
                    </div>
                  )}
                  {error && <div className="alert alert-login alert-danger mb-5">{error}</div>}
                  <div className="mb-4 fs-14" style={{ lineHeight: 1.5 }}>
                    Thanks for signing up! Before getting started, could you verify your email address by clicking on the
                    link we just emailed to you? If you did not receive the email, we will gladly send you another.
                  </div>
                  <div className="form-group mb-3 text-center">
                    <button
                      type="submit"
                      className="btn btn-primary mr-2"
                      disabled={busy}
                      style={{ transition: 'all 0.3s', padding: '10px 20px', borderRadius: 5 }}
                    >
                      Resend Verification Email
                    </button>
                  </div>
                </form>
                <div className="text-center">
                  <p className="fs-10 text-muted mt-2">
                    or{' '}
                    <a className="text-info" href="#" onClick={onLogout}>
                      Logout
                    </a>
                  </p>
                </div>
              </div>
            </div>
          </div>
          <footer className="footer mt-5 text-center" id="login-footer">
            Copyright © {new Date().getFullYear()}{' '}
            <Link to="/" style={{ textDecoration: 'none', color: 'inherit' }}>
              Dash GTS
            </Link>
            . All rights reserved
          </footer>
        </div>
      </div>
    </div>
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
