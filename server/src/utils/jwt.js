import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { env } from '../config/env.js';

export function signAccessToken(user) {
  return jwt.sign(
    { sub: user._id.toString(), roles: user.roles, type: 'access' },
    env.jwt.accessSecret,
    { expiresIn: env.jwt.accessTtl }
  );
}

// "Login as user" (legacy loginAsUser): an access token for `user` that records the admin in `imp`.
// No refresh token is issued, so the admin's own session (refresh cookie) is untouched.
export function signImpersonationToken(user, admin) {
  return jwt.sign(
    { sub: user._id.toString(), roles: user.roles, type: 'access', imp: admin._id.toString() },
    env.jwt.accessSecret,
    { expiresIn: env.jwt.accessTtl }
  );
}

// Refresh tokens carry a unique jti so we can track/revoke them in the DB.
export function signRefreshToken(user) {
  const jti = crypto.randomUUID();
  const token = jwt.sign(
    { sub: user._id.toString(), jti, type: 'refresh' },
    env.jwt.refreshSecret,
    { expiresIn: env.jwt.refreshTtl }
  );
  const { exp } = jwt.decode(token);
  return { token, jti, expiresAt: new Date(exp * 1000) };
}

export function verifyAccessToken(token) {
  const payload = jwt.verify(token, env.jwt.accessSecret);
  // Other tokens (e.g. email-verify links) share the secret — never accept them as access tokens.
  if (payload.type !== 'access') throw new jwt.JsonWebTokenError('wrong token type');
  return payload;
}

export function verifyRefreshToken(token) {
  return jwt.verify(token, env.jwt.refreshSecret);
}

// Email verification link token (replaces Laravel's 60-minute signed URL).
// Bound to the email so changing the email invalidates old links.
export function signEmailVerifyToken(user) {
  return jwt.sign(
    { sub: user._id.toString(), email: user.email, type: 'verify-email' },
    env.jwt.accessSecret,
    { expiresIn: '60m' }
  );
}

export function verifyEmailVerifyToken(token) {
  const payload = jwt.verify(token, env.jwt.accessSecret);
  if (payload.type !== 'verify-email') throw new jwt.JsonWebTokenError('wrong token type');
  return payload;
}
