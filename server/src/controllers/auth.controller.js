import { User } from '../models/User.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../utils/jwt.js';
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
async function issueTokens(user, res) {
  const accessToken = signAccessToken(user);
  const { token: refreshToken, jti, expiresAt } = signRefreshToken(user);

  await RefreshToken.create({ jti, user: user._id, expiresAt });
  res.cookie(REFRESH_COOKIE, refreshToken, refreshCookieOptions());

  return accessToken;
}

// POST /api/auth/register
export const register = asyncHandler(async (req, res) => {
  const { name, email, password, company, country } = req.body;

  const exists = await User.findOne({ email });
  if (exists) throw new ApiError(409, 'Email already registered');

  // Mirrors legacy RegisteredUserController::createNewUser. Email verification
  // isn't built yet, so new accounts start 'active' (legacy: 'pending' when enabled).
  const user = await User.create({
    name,
    email,
    password,
    company,
    country,
    jobRole: 'Happy Person',
    roles: ['user'],
    group: 'user',
    status: 'active',
  });
  const accessToken = await issueTokens(user, res);

  res.status(201).json({ user, accessToken });
});

// POST /api/auth/login
export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email }).select('+password');
  if (!user) throw new ApiError(401, 'Invalid credentials');

  const match = await user.comparePassword(password);
  if (!match) throw new ApiError(401, 'Invalid credentials');
  if (user.status === 'deactivated') throw new ApiError(403, 'Account deactivated');

  user.lastSeen = new Date();
  await user.save({ timestamps: false });

  const accessToken = await issueTokens(user, res);
  res.json({ user, accessToken });
});

// POST /api/auth/refresh  — rotates the refresh token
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
  if (!stored || stored.revokedAt) {
    // Reuse of a revoked/unknown token — treat as compromise, revoke all sessions.
    await RefreshToken.updateMany(
      { user: payload.sub, revokedAt: null },
      { revokedAt: new Date() }
    );
    throw new ApiError(401, 'Refresh token no longer valid');
  }

  // Rotate: revoke the old token, issue a new pair.
  stored.revokedAt = new Date();
  await stored.save();

  const user = await User.findById(payload.sub);
  if (!user) throw new ApiError(401, 'User no longer exists');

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
