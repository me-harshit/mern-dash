import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { getReferralCode } from '../lib/referral.js';
import { getRecaptchaToken } from '../lib/recaptcha.js';
import { PasswordStrength, apiErrorMessages, useToast } from '../components/ui/index.js';
import './gts-auth.css';

const IMG = '/front/images';

/**
 * Port of legacy resources/views/auth/register.blade.php (route register) — the real signup form:
 * Full Name, Email, Country, Password + Confirm, agreement switch, social buttons.
 * Like legacy, a successful signup does not log in: it goes to /login with
 * "Final step! Email verification link has been sent to you".
 */
export default function Register() {
  const { register, config } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({ name: '', email: '', country: '', password: '', passwordConfirmation: '' });
  const [agreement, setAgreement] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [showPw2, setShowPw2] = useState(false);
  const [errors, setErrors] = useState({});
  const toast = useToast();
  const [submitting, setSubmitting] = useState(false);

  const countries = config?.countries || [];
  // legacy preselects settings.default_country
  const country = form.country || config?.defaultCountry || '';

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const err = (k) => errors[k]?.[0];

  const onSubmit = async (e) => {
    e.preventDefault();
    setErrors({});
    setSubmitting(true);
    try {
      const recaptcha = config?.recaptchaSiteKey ? await getRecaptchaToken(config.recaptchaSiteKey, 'register') : undefined;
      const message = await register({ ...form, country, agreement, referralCode: getReferralCode() || undefined, recaptcha });
      navigate('/login', { replace: true, state: { success: message } });
    } catch (ex) {
      setErrors(ex.response?.data?.errors || {});
      // legacy shows every validation error as a toastr.error
      apiErrorMessages(ex, 'Registration failed. Please try again.').forEach((m) => toast.error(m));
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
              <p>Need more information about the work within Dash GTS? <br />Take a look in our FAQ</p>
              <p>Need Help? Contact Support</p>
              <p>Copyright © {new Date().getFullYear()} Dash GTS All Rights Reserved. <br />Privacy Statement</p>
            </div>
          </div>

          <div className="logtext">
            <div className="bg-white">
              <h3>Create your <span className="blueclolor">account</span></h3>

              <form onSubmit={onSubmit} noValidate>
                <div className="logform">
                  <div>
                    <label htmlFor="name">Full Name</label>
                    <input id="name" type="text" className="inputtext" value={form.name} onChange={set('name')}
                      autoComplete="off" autoFocus placeholder="First and Last Names" />
                    {err('name') && <span className="field-error">{err('name')}</span>}
                  </div>
                  <div>
                    <label htmlFor="email">Email Address</label>
                    <input id="email" type="email" className="inputtext" value={form.email} onChange={set('email')}
                      autoComplete="off" placeholder="Email Address" required />
                    {err('email') && <span className="field-error">{err('email')}</span>}
                  </div>
                  <div>
                    <label htmlFor="user-country">Country</label>
                    <select id="user-country" className="inputtext dropdd" value={country} onChange={set('country')} required>
                      {countries.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    {err('country') && <span className="field-error">{err('country')}</span>}
                  </div>
                  <div>
                    <label htmlFor="password">Password</label>
                    <div className="password-container">
                      <input id="password" type={showPw ? 'text' : 'password'} className="inputtext" value={form.password}
                        onChange={set('password')} required autoComplete="off" placeholder="Password" />
                      <button type="button" className="toggle-password" onClick={() => setShowPw((v) => !v)}
                        aria-label="Toggle password visibility">
                        <i className={showPw ? 'fa fa-eye' : 'fa fa-eye-slash'} />
                      </button>
                    </div>
                    {err('password') && <span className="field-error">{err('password')}</span>}
                    <PasswordStrength value={form.password} />
                  </div>
                  <div>
                    <label htmlFor="password-confirm">Confirm Password</label>
                    <div className="password-container">
                      <input id="password-confirm" type={showPw2 ? 'text' : 'password'} value={form.passwordConfirmation}
                        onChange={set('passwordConfirmation')} required autoComplete="off" placeholder="Confirm Password" />
                      <button type="button" className="toggle-password" onClick={() => setShowPw2((v) => !v)}
                        aria-label="Toggle password visibility">
                        <i className={showPw2 ? 'fa fa-eye' : 'fa fa-eye-slash'} />
                      </button>
                    </div>
                    {err('passwordConfirmation') && <span className="field-error">{err('passwordConfirmation')}</span>}
                  </div>
                  <div>
                    <label className="switch-label">
                      <input type="checkbox" id="agreement" checked={agreement} onChange={(e) => setAgreement(e.target.checked)} required />
                      <span>
                        By continuing, I agree with your <a href="#" className="text-info">Terms and Conditions</a> and{' '}
                        <a href="#" className="text-info">Privacy Policies</a>
                      </span>
                    </label>
                    {err('agreement') && <span className="field-error">{err('agreement')}</span>}
                  </div>
                  <div>
                    <button type="submit" className="btn bluebg" disabled={submitting}>
                      {submitting ? 'Creating account…' : 'Create Account'}
                    </button>
                  </div>

                  <div className="line"><span>REGISTER WITH SOCIAL MEDIA</span></div>
                  <div className="social">
                    <a href="#" title="Login with Twitter"><i className="fab fa-twitter" /></a>
                    <a href="#" title="Login with Facebook"><i className="fab fa-facebook-f" /></a>
                    <a href="#" title="Login with Google"><i className="fab fa-google" /></a>
                    <a href="#" title="Login with Linkedin"><i className="fab fa-linkedin-in" /></a>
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
