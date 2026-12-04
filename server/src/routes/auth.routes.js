import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  register,
  login,
  refresh,
  logout,
  me,
  verifyEmail,
  resendVerification,
  forgotPassword,
  resetPassword,
} from '../controllers/auth.controller.js';
import { googleRedirect, googleCallback, googleConfigured } from '../controllers/google.controller.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';
import {
  registerSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '../validators/auth.validators.js';
import { env } from '../config/env.js';
import { COUNTRIES } from '../data/countries.js';

const router = Router();

// Throttle credential endpoints to slow brute-force attempts.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts, try again later' },
});

// legacy: throttle:6,1 on the verification routes
const verifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 6,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too Many Attempts.' },
});

// Public config the auth pages need (no secrets).
router.get('/config', (req, res) =>
  res.json({
    emailVerification: env.emailVerification,
    defaultCountry: env.defaultCountry,
    countries: COUNTRIES,
    recaptchaSiteKey: env.recaptcha.enabled ? env.recaptcha.siteKey : null,
    googleLogin: googleConfigured(),
  })
);

router.post('/register', authLimiter, validate(registerSchema), register);
router.post('/login', authLimiter, validate(loginSchema), login);
router.get('/google', authLimiter, googleRedirect);
router.get('/google/callback', authLimiter, googleCallback);
router.post('/refresh', refresh);
router.post('/logout', logout);
router.get('/me', requireAuth, me);

router.post('/verify-email', verifyLimiter, validate(verifyEmailSchema), verifyEmail);
router.post('/email/verification-notification', verifyLimiter, requireAuth, resendVerification);
router.post('/forgot-password', authLimiter, validate(forgotPasswordSchema), forgotPassword);
router.post('/reset-password', authLimiter, validate(resetPasswordSchema), resetPassword);

export default router;
