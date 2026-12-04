import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import AuthShell, { AuthFooterText } from './AuthShell.jsx';
import { PasswordStrength, useToast } from '../components/ui/index.js';

/** Port of legacy auth/password/reset-password.blade.php (route password.reset). */
export default function ResetPassword() {
  const { token } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: params.get('email') || '', password: '', passwordConfirmation: '' });
  const [errors, setErrors] = useState({});
  const toast = useToast();
  const [submitting, setSubmitting] = useState(false);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setErrors({});
    try {
      const { data } = await api.post('/auth/reset-password', { token, ...form });
      navigate('/login', { replace: true, state: { success: data.message } });
    } catch (err) {
      const errs = err.response?.data?.errors || {};
      setErrors(errs);
      toast.error(err.response?.data?.error || 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  };

  const err = (k) => errors[k]?.[0];

  return (
    <AuthShell>
      <span className="auth-icon" aria-hidden="true">
        <i className="fa-solid fa-lock" />
      </span>
      <h3>
        Welcome Back to <span>GTS Dash</span>
      </h3>
      <form onSubmit={onSubmit}>
        <div className="line">
          <span>Provide a New Password</span>
        </div>
        <div className="logform">
          <div className="input-box">
            <label htmlFor="email">Email Address</label>
            <input id="email" type="email" value={form.email} onChange={set('email')} autoComplete="off" placeholder="Email Address" required />
            {err('email') && <span className="field-error">{err('email')}</span>}
          </div>
          <div className="input-box">
            <label htmlFor="password">Password</label>
            <input id="password" type="password" value={form.password} onChange={set('password')} autoComplete="off" placeholder="Password" required />
            {err('password') && <span className="field-error">{err('password')}</span>}
            <PasswordStrength value={form.password} />
          </div>
          <div className="input-box">
            <label htmlFor="password-confirm">Confirm Password</label>
            <input
              id="password-confirm"
              type="password"
              value={form.passwordConfirmation}
              onChange={set('passwordConfirmation')}
              autoComplete="off"
              placeholder="Confirm Password"
              required
            />
            {err('passwordConfirmation') && <span className="field-error">{err('passwordConfirmation')}</span>}
          </div>
          <div className="forgot_password">
            <button type="submit" className="btn bluebg" disabled={submitting}>
              Reset Password
            </button>
          </div>
          <AuthFooterText />
        </div>
      </form>
    </AuthShell>
  );
}
