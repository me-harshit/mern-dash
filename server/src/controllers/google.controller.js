import crypto from 'node:crypto';
import { User, blockedMessage } from '../models/User.js';
import { UserActivity } from '../models/UserActivity.js';
import { asyncHandler } from '../utils/ApiError.js';
import { env } from '../config/env.js';
import { issueTokens } from './auth.controller.js';

/**
 * "Continue with Google" (registration + login) — port of legacy SocialAuthController (Socialite, driver google).
 * Plain OAuth 2.0 authorization-code flow, no extra library:
 *   GET /api/auth/google            → redirect to Google (state cookie against CSRF)
 *   GET /api/auth/google/callback   → exchange code, find/create user, set refresh cookie, redirect to the client
 * The client page /auth/google (GoogleDone.jsx) then restores the session from the cookie.
 *
 * Deviations from legacy (security / data fixes):
 *  - legacy set new users' password to Hash(email) — anyone knowing the email could log in. New Google users get
 *    an unusable random password; they can set one with "Forgot password".
 *  - legacy matched only `oauth_id`, so an existing email account failed with a duplicate-email error. We also match
 *    a verified Google email and link it (oauthId / oauthType) to that account.
 *  - country defaults to DEFAULT_COUNTRY (legacy: "Greenland"); the profile step asks for the real one.
 *  - the ?ref= referral code is kept through the round-trip.
 * Google `sub` (stored as `oauthId`) is per Google account, not per Cloud project, so the 5,190 converted Google
 * users still match after moving to a new OAuth client.
 */

const STATE_COOKIE = 'googleOAuth';
const stateCookieOptions = {
  httpOnly: true,
  secure: env.isProd,
  sameSite: 'lax', // sent on Google's top-level redirect back to us
  path: '/api/auth/google',
  maxAge: 10 * 60 * 1000,
};

const done = (res, params) => res.redirect(`${env.appUrl}/auth/google?${new URLSearchParams(params)}`);
const fail = (res, message) => done(res, { error: message });

export const googleConfigured = () => Boolean(env.google.clientId && env.google.clientSecret);

// GET /api/auth/google?ref=CODE
export const googleRedirect = (req, res) => {
  if (!googleConfigured()) return fail(res, 'Google sign-in is not configured yet.');
  const state = crypto.randomBytes(24).toString('base64url');
  const ref = typeof req.query.ref === 'string' ? req.query.ref.slice(0, 32) : '';
  res.cookie(STATE_COOKIE, JSON.stringify({ state, ref }), stateCookieOptions);
  const params = new URLSearchParams({
    client_id: env.google.clientId,
    redirect_uri: env.google.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
};

// The ID token comes straight from Google's token endpoint over TLS, so (per OpenID Connect) its claims can be
// read without re-checking the signature; we still check issuer, audience and expiry.
function readIdToken(idToken) {
  const payload = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8'));
  const issuerOk = ['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss);
  if (!issuerOk || payload.aud !== env.google.clientId || payload.exp * 1000 < Date.now()) {
    throw new Error('invalid id token');
  }
  return payload;
}

// GET /api/auth/google/callback?code&state
export const googleCallback = asyncHandler(async (req, res) => {
  const failed = 'Login with your google account has failed, try again or register';
  let saved = {};
  try {
    saved = JSON.parse(req.cookies?.[STATE_COOKIE] || '{}');
  } catch {
    /* treated as missing */
  }
  res.clearCookie(STATE_COOKIE, { ...stateCookieOptions, maxAge: undefined });

  if (req.query.error) return fail(res, failed); // user cancelled on Google's page
  if (!saved.state || saved.state !== req.query.state || !req.query.code) return fail(res, failed);

  let profile;
  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(req.query.code),
        client_id: env.google.clientId,
        client_secret: env.google.clientSecret,
        redirect_uri: env.google.redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    const tokens = await tokenRes.json();
    if (!tokenRes.ok || !tokens.id_token) throw new Error(tokens.error_description || tokens.error || 'token exchange failed');
    profile = readIdToken(tokens.id_token);
  } catch (err) {
    console.error('[google] callback failed:', err.message);
    return fail(res, failed);
  }

  if (!profile.email || !profile.email_verified) return fail(res, 'Your Google account email is not verified.');
  const email = profile.email.toLowerCase();

  let user = await User.findOne({ oauthId: profile.sub });
  let created = false;
  if (!user) {
    user = await User.findOne({ email });
    if (user) {
      // link Google to the existing email account
      user.oauthId = profile.sub;
      user.oauthType = 'google';
      if (!user.emailVerifiedAt) user.emailVerifiedAt = new Date();
      if (user.status === 'pending') user.status = 'active';
    } else {
      const referrer = saved.ref ? await User.findOne({ referralId: saved.ref }).select('_id') : null;
      user = new User({
        name: profile.name || email.split('@')[0],
        email,
        password: crypto.randomBytes(32).toString('hex'), // unusable until reset via "Forgot password"
        oauthId: profile.sub,
        oauthType: 'google',
        country: env.defaultCountry,
        jobRole: 'Happy Person',
        roles: ['user'],
        group: 'user',
        status: 'active',
        emailVerifiedAt: new Date(),
        ...(referrer ? { referredBy: referrer._id } : {}),
      });
      created = true;
    }
  }

  if (blockedMessage(user.status)) return fail(res, blockedMessage(user.status));
  // same rule as the /login page: admins use /admin-login
  if ((user.roles || []).includes('admin')) return fail(res, 'Admin accounts must sign in from the admin login page.');

  user.lastSeen = new Date();
  await user.save();
  await UserActivity.create({ userId: user._id, ipAddress: req.ip, userAgent: req.get('user-agent') });
  await issueTokens(user, res); // sets the refresh cookie; the client page picks up the session

  done(res, { status: created ? 'new' : 'ok' });
});
