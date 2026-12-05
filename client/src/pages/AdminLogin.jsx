import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import './gts-auth.css';
import { AuthLogo } from './AuthShell.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';

const IMG = '/front/images';

// Admin login. Legacy used a separate Bootstrap "Welcome Back Admin" screen;
// rebuilt on the new Dash theme for brand consistency. Uses the same auth
// endpoint with portal=admin — the server rejects non-admin accounts.
export default function AdminLogin() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      // portal 'admin': the server refuses non-admin accounts (legacy adminStore)
      await login(email, password, 'admin');
      // Admin panel isn't ported yet; admins also have the user dashboard in legacy.
      navigate('/account/dashboard', { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || 'Login failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="gts-auth">
      <section className="logmain">
        <div className="logbg">
          <div className="logimg">
            <AuthLogo />
            <img src={`${IMG}/loginimg.jpg`} alt="GTS Dash" />
            <div className="imgtext">
              <p><span>ADMINISTRATOR ACCESS</span></p>
              <h2>Welcome Back, Admin</h2>
              <p>Sign in to manage projects, users, and payments across the GTS Dash platform.</p>
            </div>
          </div>

          <div className="logtext">

            <ThemeToggle className="auth-theme" />
            <div className="bg-white">
              <AuthLogo variant="blue" />
              <h3>Welcome Back <span>Admin</span></h3>

              <div className="line"><span>ADMIN LOGIN</span></div>

              {error && <div className="auth-error">{error}</div>}

              <form onSubmit={onSubmit}>
                <div className="logform">
                  <div>
                    <label htmlFor="email">Email Address</label>
                    <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email Address" autoComplete="email" required />
                  </div>
                  <div>
                    <label htmlFor="password">Password</label>
                    <div className="password-container">
                      <input id="password" type={showPw ? 'text' : 'password'} value={password}
                        onChange={(e) => setPassword(e.target.value)} placeholder="Password"
                        autoComplete="current-password" required />
                      <button type="button" className="toggle-password" onClick={() => setShowPw((v) => !v)}
                        aria-label="Toggle password visibility">
                        <i className={showPw ? 'fa fa-eye' : 'fa fa-eye-slash'} />
                      </button>
                    </div>
                  </div>
                  <div>
                    <button type="submit" className="btn bluebg" disabled={submitting}>
                      {submitting ? 'Logging in…' : 'Login'}
                    </button>
                    <div className="text">
                      Not an admin? <Link to="/login">User login</Link>
                    </div>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
