import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import AuthShell, { AuthFooterText } from './AuthShell.jsx';
import { useToast } from '../components/ui/index.js';

/** Port of legacy auth/password/forgot-password.blade.php (route password.request). */
export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const toast = useToast();
  const [fieldError, setFieldError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setFieldError('');
    try {
      const { data } = await api.post('/auth/forgot-password', { email });
      toast.success(data.message);
    } catch (err) {
      const msg = err.response?.data?.errors?.email?.[0] || err.response?.data?.error || 'Something went wrong';
      setFieldError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell>
      <span className="auth-icon" aria-hidden="true">
        <i className="fa-solid fa-key" />
      </span>
      <h3>
        Welcome Back to <span>GTS Dash</span>
      </h3>
      <p className="auth-lead">
        Forgot your password? No problem. Just let us know your email address and we will email you a password reset link
        that will allow you to choose a new one.
      </p>
      <form onSubmit={onSubmit}>
        <div className="logform">
          <div className="input-box mb-6">
            <label htmlFor="email">Email Address</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="off"
              placeholder="Email Address"
              required
            />
            {fieldError && <span className="field-error">{fieldError}</span>}
          </div>
          <div style={{ textAlign: 'center' }}>
            <button type="submit" className="btn bluebg" disabled={submitting}>
              {submitting ? 'Sending…' : 'Email Password Reset Link'}
            </button>
            <div className="text">
              or <Link to="/login">Login</Link>
            </div>
          </div>
          <AuthFooterText />
        </div>
      </form>
    </AuthShell>
  );
}
