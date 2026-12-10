import { Router } from 'express';
import { requireAuth, noImpersonation } from '../middleware/auth.js';
import { requireVerified, requireProfileComplete } from '../middleware/account.js';
import { profilePhotoUpload, payoutInvoiceUpload, answerFileUpload } from '../config/uploads.js';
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
import * as referral from '../controllers/referral.controller.js';
import * as evaluation from '../controllers/evaluation.controller.js';
import * as projects from '../controllers/projects.controller.js';
import * as collection from '../controllers/collectionWork.controller.js';
import * as readAloud from '../controllers/readAloudWork.controller.js';
import { inviteSchema, gatewaySchema } from '../validators/referral.validators.js';

// new support tickets: 10 per 15 minutes per user (legacy had no limit)
const supportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => String(req.user?._id || req.ip),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many support requests, please try again later.' },
});

// invitation emails go to other people: 20 per hour per user (legacy had no limit)
const inviteLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => String(req.user?._id || req.ip),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many invitations sent, please try again later.' },
});

// applying / signing: 30 per hour per user (legacy had no limit)
const applyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  keyGenerator: (req) => String(req.user?._id || req.ip),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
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
router.post('/deactivate', noImpersonation, deactivate);

router.get('/dashboard', requireProfileComplete, dashboard);
router.put('/password', noImpersonation, requireProfileComplete, changePassword);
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

// legacy user/referrals pages (Account, Team, Invite Friends, Payouts, Payment Gateway)
router.get('/referral', requireProfileComplete, referral.referralOverview);
router.get('/referral/statement', requireProfileComplete, referral.referralStatement);
router.get('/referral/team', requireProfileComplete, referral.referralTeam);
router.get('/referral/team/detail', requireProfileComplete, referral.referralTeamDetail);
router.get('/referral/invites', requireProfileComplete, referral.listInvites);
router.post('/referral/invites', requireProfileComplete, inviteLimiter, validate(inviteSchema), referral.sendInvite);
router.post('/referral/invites/:id/resend', requireProfileComplete, inviteLimiter, referral.resendInvite);
router.get('/referral/gateway', requireProfileComplete, referral.getGateway);
router.put('/referral/gateway', requireProfileComplete, validate(gatewaySchema), referral.saveGateway);
router.get('/referral/payouts', requireProfileComplete, referral.listPayouts);
router.get('/referral/payouts/options', requireProfileComplete, referral.payoutOptions);
router.post('/referral/payouts', requireProfileComplete, payoutInvoiceUpload, referral.createPayout);
router.get('/referral/payouts/:id', requireProfileComplete, referral.showPayout);
router.get('/referral/payouts/:id/invoice', requireProfileComplete, referral.downloadPayoutInvoice);
router.post('/referral/payouts/:id/cancel', requireProfileComplete, referral.cancelPayout);

// legacy user/evaluation (Assessments) + user/certification pages and the test page
router.get('/evaluation', requireProfileComplete, evaluation.listAssessments);
router.post('/evaluation/:randomId/start', requireProfileComplete, evaluation.startAssessment);
router.put('/evaluation/results/:resultId/answers', requireProfileComplete, evaluation.autosaveAnswers);
router.post('/evaluation/results/:resultId/files/:questionId', requireProfileComplete, answerFileUpload, evaluation.uploadAnswerFile);
router.post('/evaluation/results/:resultId/submit', requireProfileComplete, evaluation.submitAssessment);

// legacy user/project pages (browse, apply with signed T&C, registration, onboarding steps)
router.get('/projects', requireProfileComplete, projects.overview);
router.get('/projects/category/:category', requireProfileComplete, projects.categoryProjects);
router.get('/projects/legacy/:id', requireProfileComplete, projects.byLegacyId);
router.get('/projects/:uniqueId', requireProfileComplete, projects.details);
router.get('/projects/:uniqueId/terms', requireProfileComplete, projects.terms);
router.post('/projects/:uniqueId/apply', requireProfileComplete, applyLimiter, projects.apply);
router.get('/projects/:uniqueId/registration', requireProfileComplete, projects.registrationForm);
router.post('/projects/:uniqueId/registration', requireProfileComplete, projects.saveRegistration);
router.get('/projects/:uniqueId/steps', requireProfileComplete, projects.steps);
router.post('/projects/:uniqueId/sign', requireProfileComplete, applyLimiter, projects.sign);
router.get('/projects/:uniqueId/contract', requireProfileComplete, projects.contract);

// Collection work area (legacy /folder/{project}, /videos-folder/{project}, /document/folder/{project}, image/video uploads)
const cw = '/work/collection/:projectId';
router.get(cw, requireProfileComplete, collection.home);
router.get(`${cw}/consent`, requireProfileComplete, collection.consentForm);
router.get(`${cw}/submissions`, requireProfileComplete, collection.submissions);
router.post(`${cw}/consent`, requireProfileComplete, applyLimiter, collection.signConsent);
router.post(`${cw}/folders`, requireProfileComplete, collection.createFolder);
router.get(`${cw}/folders/:folderId`, requireProfileComplete, collection.showFolder);
router.patch(`${cw}/folders/:folderId`, requireProfileComplete, collection.renameFolder);
router.delete(`${cw}/folders/:folderId`, requireProfileComplete, collection.deleteFolder);
router.post(`${cw}/folders/:folderId/subfolders`, requireProfileComplete, collection.createSubfolder);
router.patch(`${cw}/folders/:folderId/subfolders/:key`, requireProfileComplete, collection.renameSubfolder);
router.delete(`${cw}/folders/:folderId/subfolders/:key`, requireProfileComplete, collection.deleteSubfolder);
router.post(`${cw}/folders/:folderId/files`, requireProfileComplete, collection.uploadFile);
router.delete(`${cw}/files/:fileId`, requireProfileComplete, collection.deleteFile);

// Read Aloud work area (readAloudWork.controller.js); the consent form is shared with Collection
const ra = '/work/read-aloud/:projectId';
router.get(ra, requireProfileComplete, readAloud.home);
router.get(`${ra}/consent`, requireProfileComplete, collection.consentForm);
router.post(`${ra}/consent`, requireProfileComplete, applyLimiter, collection.signConsent);
router.post(`${ra}/batches`, requireProfileComplete, readAloud.takeBatch);
router.get(`${ra}/batches/:folderId`, requireProfileComplete, readAloud.showBatch);
router.post(`${ra}/batches/:folderId/prompts/:promptId/recording`, requireProfileComplete, readAloud.saveRecording);
router.delete(`${ra}/batches/:folderId/prompts/:promptId/recording`, requireProfileComplete, readAloud.deleteRecording);

export default router;
