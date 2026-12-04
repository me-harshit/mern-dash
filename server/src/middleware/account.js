import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';

// legacy 'verified' middleware on the /account group.
export function requireVerified(req, res, next) {
  if (env.emailVerification && !req.user.emailVerifiedAt) {
    return next(new ApiError(403, 'Your email address is not verified.', { code: ['EMAIL_UNVERIFIED'] }));
  }
  next();
}

// legacy CheckProfileCompletion middleware (role `user` only).
export function requireProfileComplete(req, res, next) {
  if (!req.user.isProfileComplete()) {
    return next(
      new ApiError(409, 'Please complete your profile before accessing other pages.', { code: ['PROFILE_INCOMPLETE'] })
    );
  }
  next();
}
