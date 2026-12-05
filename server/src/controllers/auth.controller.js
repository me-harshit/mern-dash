import crypto from 'node:crypto';
import { User, blockedMessage } from '../models/User.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { PasswordReset } from '../models/PasswordReset.js';
import { UserActivity } from '../models/UserActivity.js';
import { ApiError, asyncHandler, fieldError } from '../utils/ApiError.js';
import { signAccessToken, signRefreshToken, verifyRefreshToken, verifyEmailVerifyToken } from '../utils/jwt.js';
import { sendVerificationEmail, sendPasswordResetEmail } from '../services/authMail.js';
import { verifyRecaptcha } from '../services/recaptcha.js';
import { env } from '../config/env.js';

const REFRESH_COOKIE = 'refreshToken';

function refreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProd,
    sameSite: env.isProd ? 'none' : 'lax',
    path: '/api/auth',
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30d
  };
}

// Issues an access token + a rotating refresh token (persisted for revocation).
export async function issueTokens(user, res) {
  const accessToken = signAccessToken(user);
  const { token: refreshToken, jti, expiresAt } = signRefreshToken(user);

  await RefreshToken.create({ jti, user: user._id, expiresAt });
  res.cookie(REFRESH_COOKIE, refreshToken, refreshCookieOptions());

  return accessToken;
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// POST /api/auth/register — legacy RegisteredUserController::store + createNewUser.
// Does NOT log the user in: like legacy, it sends the verification email and the
// client redirects to /login with the success message.
export const register = asyncHandler(async (req, res) => {
  const { name, email, password, country, referralCode, recaptcha } = req.body;

  if (env.recaptcha.enabled && !(await verifyRecaptcha(recaptcha, req.ip))) {
    throw new ApiError(422, 'Google reCaptcha Validation has Failed');
  }

  if (await User.exists({ email: email.toLowerCase() })) {
    throw fieldError('email', 'The email has already been taken.');
  }

  // legacy: referral cookie (?ref=CODE) → referred_by
  const referrer = referralCode ? await User.findOne({ referralId: referralCode }).select('_id') : null;

  const user = await User.create({
    name,
    email,
    password,
    country,
    jobRole: 'Happy Person',
    roles: ['user'],
    group: 'user',
    status: env.emailVerification ? 'pending' : 'active',
    ...(referrer ? { referredBy: referrer._id } : {}),
  });

  if (env.emailVerification) {
    await sendVerificationEmail(user).catch((err) => console.error('[mail] verify email failed:', err.message));
  }

  res.status(201).json({
    message: env.emailVerification
      ? 'Final step! Email verification link has been sent to you'
      : 'Congratulation! You can now proceed to login with your email',
  });
});

// POST /api/auth/login  { email, password, portal?: 'user' | 'admin' }
// legacy: /login refuses admins, /admin-login refuses non-admins; every login is logged in userActivities.
export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const portal = req.body.portal === 'admin' ? 'admin' : 'user';

  const user = await User.findOne({ email }).select('+password');
  if (!user || !(await user.comparePassword(password))) {
    throw fieldError('email', 'These credentials do not match our records.', 401);
  }
  if (blockedMessage(user.status)) throw new ApiError(403, blockedMessage(user.status));

  const isAdmin = (user.roles || []).includes('admin');
  if (portal === 'user' && isAdmin) throw new ApiError(403, 'Admin accounts must sign in from the admin login page.');
  if (portal === 'admin' && !isAdmin) throw new ApiError(403, 'This account does not have admin access.');

  await UserActivity.create({ userId: user._id, ipAddress: req.ip, userAgent: req.get('user-agent') });

  user.lastSeen = new Date();
  await user.save({ timestamps: false });

  const accessToken = await issueTokens(user, res);
  res.json({ user, accessToken });
});

// POST /api/auth/refresh  — rotates the refresh token
const ROTATION_GRACE_MS = 10_000;

export const refresh = asyncHandler(async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE];
  if (!token) throw new ApiError(401, 'No refresh token');

  let payload;
  try {
    payload = verifyRefreshToken(token);
  } catch {
    throw new ApiError(401, 'Invalid or expired refresh token');
  }

  const stored = await RefreshToken.findOne({ jti: payload.jti });
  // Two refreshes with the same cookie a moment apart (two tabs, parallel requests) are not an attack:
  // within the grace window the late one gets a fresh pair instead of killing every session.
  const inGrace = stored?.rotatedAt && Date.now() - stored.rotatedAt.getTime() < ROTATION_GRACE_MS;
  if (!stored || (stored.revokedAt && !inGrace)) {
    // Reuse of a revoked/unknown token — treat as compromise, revoke all sessions.
    await RefreshToken.updateMany({ user: payload.sub, revokedAt: null }, { revokedAt: new Date() });
    throw new ApiError(401, 'Refresh token no longer valid');
  }

  // Rotate: revoke the old token, issue a new pair.
  if (!stored.revokedAt) {
    stored.revokedAt = new Date();
    stored.rotatedAt = stored.revokedAt;
    await stored.save();
  }

  const user = await User.findById(payload.sub);
  if (!user) throw new ApiError(401, 'User no longer exists');
  if (blockedMessage(user.status)) throw new ApiError(403, blockedMessage(user.status));

  const accessToken = await issueTokens(user, res);
  res.json({ accessToken });
});

// POST /api/auth/logout
export const logout = asyncHandler(async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE];
  if (token) {
    try {
      const payload = verifyRefreshToken(token);
      await RefreshToken.updateOne({ jti: payload.jti }, { revokedAt: new Date() });
    } catch {
      /* token already invalid — nothing to revoke */
    }
  }
  res.clearCookie(REFRESH_COOKIE, { ...refreshCookieOptions(), maxAge: undefined });
  res.json({ message: 'Logged out' });
});

// GET /api/auth/me
export const me = asyncHandler(async (req, res) => {
  res.json({ user: req.user });
});

// POST /api/auth/verify-email { token } — legacy VerifyEmailController (marks verified + status active)
export const verifyEmail = asyncHandler(async (req, res) => {
  let payload;
  try {
    payload = verifyEmailVerifyToken(req.body.token);
  } catch {
    throw new ApiError(403, 'Invalid signature.');
  }
  const user = await User.findById(payload.sub);
  if (!user || user.email !== payload.email) throw new ApiError(403, 'Invalid signature.');

  if (user.emailVerifiedAt) return res.json({ message: 'Your email is already verified', alreadyVerified: true });

  user.emailVerifiedAt = new Date();
  if (user.status === 'pending') user.status = 'active';
  await user.save();
  res.json({ message: 'Congratulations! Your account is fully active now' });
});

// POST /api/auth/email/verification-notification — resend (auth required, throttled)
export const resendVerification = asyncHandler(async (req, res) => {
  if (req.user.emailVerifiedAt) return res.json({ message: 'Your email is already verified', alreadyVerified: true });
  await sendVerificationEmail(req.user);
  res.json({ status: 'verification-link-sent', message: 'A new verification link has been sent to the email address.' });
});

// POST /api/auth/forgot-password { email } — legacy PasswordResetLinkController (Laravel Password broker)
export const forgotPassword = asyncHandler(async (req, res) => {
  const email = req.body.email.toLowerCase();
  const user = await User.findOne({ email }).select('_id');
  if (!user) throw fieldError('email', "We can't find a user with that email address.");

  // Laravel throttles a new link to one per 60 seconds.
  const recent = await PasswordReset.findOne({ email, createdAt: { $gt: new Date(Date.now() - 60 * 1000) } });
  if (recent) throw fieldError('email', 'Please wait before retrying.', 429);

  const token = crypto.randomBytes(32).toString('hex');
  await PasswordReset.deleteMany({ email });
  await PasswordReset.create({ email, tokenHash: sha256(token) });
  await sendPasswordResetEmail(email, token);

  res.json({ message: 'Password reset link has been sent to your email address' });
});

// POST /api/auth/reset-password { token, email, password, passwordConfirmation } — legacy NewPasswordController
export const resetPassword = asyncHandler(async (req, res) => {
  const email = req.body.email.toLowerCase();
  const record = await PasswordReset.findOne({ email, tokenHash: sha256(req.body.token) });
  if (!record || record.createdAt < new Date(Date.now() - 60 * 60 * 1000)) {
    throw fieldError('email', 'This password reset token is invalid.');
  }
  const user = await User.findOne({ email });
  if (!user) throw fieldError('email', "We can't find a user with that email address.");

  user.password = req.body.password;
  await user.save();
  await PasswordReset.deleteMany({ email });
  // A reset logs out every existing session.
  await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date() });

  res.json({ message: 'Password has been reset successfully' });
});
