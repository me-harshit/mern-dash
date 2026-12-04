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

export default router;
