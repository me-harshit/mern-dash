import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/ui/index.js';
import './gts-auth.css';

const IMG = '/front/images';

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from?.pathname || '/account/dashboard';
  // Messages handed over by register / reset-password / verify-email (legacy: toastr on the login page)
  const toast = useToast();
  const shownFor = useRef(null);
  useEffect(() => {
    if (shownFor.current === location.key) return; // StrictMode runs effects twice
    shownFor.current = location.key;
    if (location.state?.success) toast.success(location.state.success);
    else if (location.state?.error) toast.error(location.state.error);
  }, [location.key, location.state, toast]);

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
      await login(email, password, 'user');
      navigate(from, { replace: true });
    } catch (err) {
      const msg = err.response?.data?.error || 'Login failed. Please try again.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="gts-auth">
      <section className="logmain">
        <div className="logbg">
          <div className="logimg">
            <img src={`${IMG}/loginimg.jpg`} alt="GTS Dash" />
            <div className="imgtext">
              <p><span>JOIN GLOBAL COMMUNITY</span></p>
              <h2>Make money. From anywhere, anytime!</h2>
              <p>
                Enhance your happiness by attaining greater financial independence. Join our thriving
                community and effortlessly earn money securely from your desired location.
              </p>
            </div>
          </div>

          <div className="logtext">
            <div className="bg-white">
              <h3>Welcome Back to <span>GTS Dash</span></h3>

              <div className="line"><span>LOGIN WITH SOCIAL MEDIA</span></div>
              <div className="social">
                <a href="#" title="Login with Google"><i className="fab fa-google" /></a>
                <a href="#" title="Login with Facebook"><i className="fab fa-facebook-f" /></a>
                <a href="#" title="Login with Twitter"><i className="fab fa-twitter" /></a>
                <a href="#" title="Login with LinkedIn"><i className="fab fa-linkedin-in" /></a>
              </div>

              <div className="line"><span>LOGIN WITH EMAIL</span></div>

              {error && <div className="auth-error">{error}</div>}

              <form onSubmit={onSubmit}>
                <div className="logform">
                  <div>
                    <label htmlFor="email">Email Address</label>
                    <input
                      id="email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email Address"
                      autoComplete="email"
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="password">Password</label>
                    <div className="password-container">
                      <input
                        id="password"
                        type={showPw ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Password"
                        autoComplete="current-password"
                        required
                      />
                      <button
                        type="button"
                        className="toggle-password"
                        onClick={() => setShowPw((v) => !v)}
                        aria-label="Toggle password visibility"
                      >
                        <i className={showPw ? 'fa fa-eye' : 'fa fa-eye-slash'} />
                      </button>
                    </div>
                  </div>

                  <div className="forgot">
                    <label><input type="checkbox" name="remember" /> Keep me logged in</label>
                    <Link to="/forgot-password">Forgot Your Password?</Link>
                  </div>

                  <div>
                    <button type="submit" className="btn bluebg" disabled={submitting}>
                      {submitting ? 'Logging in…' : 'Login'}
                    </button>
                    <div className="text">
                      Don't have an account? <Link to="/register">Sign Up</Link>
                    </div>
                  </div>

                  <div className="text">
                    By continuing, you agree to our <a href="#">Terms and Conditions</a> and{' '}
                    <a href="#">Privacy Policy</a>. Copyright © {new Date().getFullYear()}{' '}
                    <Link to="/">GTS Dash</Link>. All rights reserved.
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
