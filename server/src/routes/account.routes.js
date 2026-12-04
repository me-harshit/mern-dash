import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { requireVerified, requireProfileComplete } from '../middleware/account.js';
import { profilePhotoUpload } from '../config/uploads.js';
import {
  dashboard,
  profileOptions,
  updateProfile,
  changePassword,
  deactivate,
  nav,
} from '../controllers/account.controller.js';
import {
  listNotifications,
  showNotification,
  unreadNotifications,
  markNotificationsRead,
  deleteNotification,
  deleteNotifications,
} from '../controllers/notifications.controller.js';
import { getCompleteProfile, saveCompleteProfile } from '../controllers/completeProfile.controller.js';
import { supportOptions, listSupport, showSupport, createSupport, deleteSupport } from '../controllers/support.controller.js';
import { createSupportSchema } from '../validators/support.validators.js';
import { validate } from '../middleware/validate.js';
import rateLimit from 'express-rate-limit';

// new support tickets: 10 per 15 minutes per user (legacy had no limit)
const supportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => String(req.user?._id || req.ip),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many support requests, please try again later.' },
});

// legacy `account/*` group: auth + verified + CheckProfileCompletion.
// The profile edit endpoints skip the completion check (that's where users are sent to fix it).
const router = Router();
router.use(requireAuth, requireVerified);

router.get('/nav', nav);
// top bar (on every app page, including the profile page) — no completion check
router.get('/notifications/unread', unreadNotifications);
router.post('/notifications/mark-read', markNotificationsRead);
router.get('/profile/options', profileOptions);
router.put('/profile', profilePhotoUpload, updateProfile);
router.post('/deactivate', deactivate);

router.get('/dashboard', requireProfileComplete, dashboard);
router.put('/password', requireProfileComplete, changePassword);
router.get('/complete-profile', requireProfileComplete, getCompleteProfile);
router.put('/complete-profile', requireProfileComplete, saveCompleteProfile);

// legacy user/notification pages
router.get('/notifications', requireProfileComplete, listNotifications);
router.post('/notifications/delete', requireProfileComplete, deleteNotifications);
router.get('/notifications/:id', requireProfileComplete, showNotification);
router.delete('/notifications/:id', requireProfileComplete, deleteNotification);

// legacy user/support pages
router.get('/support/options', requireProfileComplete, supportOptions);
router.get('/support', requireProfileComplete, listSupport);
router.post('/support', requireProfileComplete, supportLimiter, validate(createSupportSchema), createSupport);
router.get('/support/:ticketId', requireProfileComplete, showSupport);
router.delete('/support/:id', requireProfileComplete, deleteSupport);

export default router;
