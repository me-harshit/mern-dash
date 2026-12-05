import { verifyAccessToken } from '../utils/jwt.js';
import { ApiError } from '../utils/ApiError.js';
import { User, blockedMessage } from '../models/User.js';

const SEEN_EVERY_MS = 60_000; // lastSeen is written at most once a minute per user

// Requires a valid access token; attaches req.user.
export async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new ApiError(401, 'Authentication required');

    const payload = verifyAccessToken(token);
    const user = await User.findById(payload.sub);
    if (!user) throw new ApiError(401, 'User no longer exists');
    const blocked = blockedMessage(user.status);
    if (blocked) throw new ApiError(403, blocked);

    req.user = user;
    req.impersonatorId = payload.imp || null;
    // legacy updated users.last_seen on every request (admin "Online Users" / "Visitors Today")
    if (!payload.imp && (!user.lastSeen || Date.now() - user.lastSeen.getTime() > SEEN_EVERY_MS)) {
      User.updateOne({ _id: user._id }, { $set: { lastSeen: new Date() } }, { timestamps: false }).catch(() => {});
    }
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') return next(new ApiError(401, 'Access token expired'));
    if (err.name === 'JsonWebTokenError') return next(new ApiError(401, 'Invalid token'));
    next(err);
  }
}

// Blocks an action while an admin is signed in as this user ("Login as user"): password / account deletion.
export function noImpersonation(req, res, next) {
  if (req.impersonatorId) return next(new ApiError(403, 'This is not available while you are signed in as this user.'));
  next();
}

// Role-based guard: requireRole('admin'), requireRole('admin', 'recruiter')
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new ApiError(401, 'Authentication required'));
    const ok = (req.user.roles || []).some((r) => roles.includes(r));
    if (!ok) return next(new ApiError(403, 'Insufficient permissions'));
    next();
  };
}
