import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import './gts-auth.css';

const IMG = '/front/images';

const COUNTRIES = [
  'India', 'United States', 'United Kingdom', 'Canada', 'Australia', 'Germany',
  'France', 'Spain', 'Italy', 'Netherlands', 'Brazil', 'Mexico', 'Nigeria',
  'Kenya', 'South Africa', 'Philippines', 'Pakistan', 'Bangladesh', 'Indonesia',
  'United Arab Emirates', 'Other',
];

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    email: '', password: '', firstName: '', lastName: '', country: '',
  });
  const [agree, setAgree] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!agree) return setError('Please accept the Terms of Service and Privacy Policy.');
    if (form.password.length < 8) return setError('Password must be at least 8 characters.');

    const name = `${form.firstName} ${form.lastName}`.trim();
    setSubmitting(true);
    try {
      const payload = { name, email: form.email, password: form.password };
      if (form.country) payload.country = form.country;
      await register(payload);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || 'Registration failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="gts-auth">
      <section className="logmain">
        <div className="logbg">
          <div className="logimg">
            <img src={`${IMG}/regbg.jpg`} alt="GTS Dash" />
            <div className="imgtext text1">
              <p>Need more information about the work within Dash GTS? <br />Take a look at our FAQ</p>
              <p>Need Help? Contact Support</p>
              <p>Copyright © {new Date().getFullYear()} Dash GTS. All Rights Reserved. <br />Privacy Statement</p>
            </div>
          </div>

          <div className="logtext">
            <div className="bg-white">
              <h3>Create your <span className="blueclolor">account</span></h3>

              {error && <div className="auth-error" style={{ marginTop: 16 }}>{error}</div>}

              <form onSubmit={onSubmit}>
                <div className="logform" style={{ marginTop: 16 }}>
                  <div>
                    <label htmlFor="email">Email Address</label>
                    <input id="email" type="email" value={form.email} onChange={update('email')}
                      placeholder="Email Address" autoComplete="email" required />
                  </div>
                  <div>
                    <label htmlFor="password">Password</label>
                    <div className="password-container">
                      <input id="password" type={showPw ? 'text' : 'password'} value={form.password}
                        onChange={update('password')} placeholder="At least 8 characters"
                        autoComplete="new-password" required />
                      <button type="button" className="toggle-password" onClick={() => setShowPw((v) => !v)}
                        aria-label="Toggle password visibility">
                        <i className={showPw ? 'fa fa-eye' : 'fa fa-eye-slash'} />
                      </button>
                    </div>
                  </div>
                  <div className="d-flex space">
                    <div>
                      <label htmlFor="firstName">First Name</label>
                      <input id="firstName" type="text" value={form.firstName}
                        onChange={update('firstName')} placeholder="First Name" required />
                    </div>
                    <div>
                      <label htmlFor="lastName">Last Name</label>
                      <input id="lastName" type="text" value={form.lastName}
                        onChange={update('lastName')} placeholder="Last Name" />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="country">Country of Residence</label>
                    <select id="country" className="dropdd" value={form.country} onChange={update('country')}>
                      <option value="">Select</option>
                      {COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="forgot">
                    <label>
                      <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                      I agree to Dash GTS's <a href="#">Terms of Service</a> and <a href="#">Privacy Policy</a>
                    </label>
                  </div>
                  <div>
                    <button type="submit" className="btn bluebg" disabled={submitting}>
                      {submitting ? 'Creating account…' : 'Create Account'}
                    </button>
                  </div>
                  <div className="text">
                    Have an account? <Link to="/login">Sign In</Link>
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
