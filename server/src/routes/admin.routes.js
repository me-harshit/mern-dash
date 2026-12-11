import { Router } from 'express';
import * as review from '../controllers/collectionReview.controller.js';
import * as zipDownload from '../controllers/collectionDownload.controller.js';
import * as pricing from '../controllers/pricing.controller.js';
import { priceSchema, payFoldersSchema } from '../validators/pricing.validators.js';
import rateLimit from 'express-rate-limit';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { dashboard } from '../controllers/adminDashboard.controller.js';
import * as users from '../controllers/adminUsers.controller.js';
import * as permissions from '../controllers/adminPermissions.controller.js';
import * as support from '../controllers/adminSupport.controller.js';
import * as projects from '../controllers/adminProjects.controller.js';
import * as prompts from '../controllers/adminPrompts.controller.js';
import * as speechReview from '../controllers/speechReview.controller.js';
import * as speechZip from '../controllers/speechDownload.controller.js';
import * as finance from '../controllers/adminFinance.controller.js';
import * as qcTeams from '../controllers/adminQcTeams.controller.js';
import * as reports from '../controllers/adminReports.controller.js';
import { qcTeamSchema } from '../validators/adminQc.validators.js';
import { invoiceCsvUpload, promptCsvUpload } from '../config/uploads.js';
import { projectSchema } from '../validators/adminProjects.validators.js';
import { supportResponseSchema, supportDeleteSchema, payoutUpdateSchema, referralSettingsSchema } from '../validators/adminFinance.validators.js';
import {
  createUserSchema,
  updateUserSchema,
  accountSettingsSchema,
  idsSchema,
  assignAssessmentSchema,
} from '../validators/adminUsers.validators.js';

/** /api/admin/* — legacy `admin` route group (role:admin). */
const router = Router();
router.use(requireAuth, requireRole('admin'));

// "Login as user" tokens: a handful per admin per hour is plenty
const impersonateLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, keyGenerator: (req) => String(req.user._id), standardHeaders: true, legacyHeaders: false });

router.get('/dashboard', dashboard);

// User Management (legacy /admin/accounts/*)
router.get('/users/options', users.options);
router.get('/users/overview', users.overview);
router.get('/users/activity', users.activity);
router.get('/users/activity/:email', users.activityByEmail);
router.get('/users', users.list);
router.post('/users', validate(createUserSchema), users.create);
router.post('/users/delete', validate(idsSchema), users.bulkDelete);
router.post('/users/assign-assessment', validate(assignAssessmentSchema), users.assignAssessment);
router.get('/users/:id', users.show);
router.put('/users/:id', validate(updateUserSchema), users.update);
router.put('/users/:id/account', validate(accountSettingsSchema), users.updateAccount);
router.post('/users/:id/status', users.setStatus);
router.post('/users/:id/phone-verified', users.phoneVerified);
router.post('/users/:id/impersonate', impersonateLimiter, users.impersonate);

// Project permission requests (legacy /admin/user-projects-permission-request)
router.get('/project-permissions/options', permissions.options);
router.get('/project-permissions', permissions.list);
router.post('/project-permissions/:id/approve', permissions.approveRequest);
router.post('/project-permissions/:id/reject', permissions.rejectRequest);
router.get('/project-permissions/:id/document/:kind', permissions.document);
router.get('/project-permissions/:id/review', permissions.review);

// Projects (legacy /admin/project-instruction + /admin/project-report-data)
router.get('/projects/options', projects.options);
router.get('/projects/form-options', projects.formOptions);
router.get('/projects/users', projects.searchUsers);
router.get('/projects', projects.list);
router.post('/projects', validate(projectSchema), projects.create);
router.get('/projects/:id', projects.show);
router.put('/projects/:id', validate(projectSchema), projects.update);
router.post('/projects/:id/status', projects.setStatus);
router.delete('/projects/:id', projects.remove);
// Speech prompt pool (controllers/adminPrompts.controller.js)
router.get('/projects/:id/prompts', prompts.list);
router.get('/projects/:id/prompts/summary', prompts.summary);
router.get('/projects/:id/prompts/participants', prompts.participants);
router.post('/projects/:id/prompts/take-back', prompts.takeBack);
router.post('/projects/:id/prompts/give', prompts.give);
router.post('/projects/:id/prompts/resume', prompts.resume);
router.post('/projects/:id/prompts/preview', promptCsvUpload, prompts.preview);
router.post('/projects/:id/prompts/import', promptCsvUpload, prompts.importPrompts);
router.post('/projects/:id/prompts/images', prompts.uploadImage);
router.patch('/projects/:id/prompts/:promptId', prompts.updatePrompt);
router.delete('/projects/:id/prompts', prompts.removePrompts);

// Projects → Report (legacy Projects Report Data + folder report)
router.get('/reports/projects', reports.projects);
router.get('/reports/projects/:id', reports.project);
router.get('/reports/projects/:id/:tab', reports.projectTab);

// QC Management → QC Teams
router.get('/qc-teams/options', qcTeams.options);
router.get('/qc-teams', qcTeams.list);
router.post('/qc-teams', validate(qcTeamSchema), qcTeams.create);
router.get('/qc-teams/:id', qcTeams.show);
router.put('/qc-teams/:id', validate(qcTeamSchema), qcTeams.update);
router.delete('/qc-teams/:id', qcTeams.remove);

// Support Requests (legacy /admin/support)
router.get('/support/options', support.options);
router.get('/support', support.list);
router.post('/support/delete', validate(supportDeleteSchema), support.remove);
router.get('/support/:ticketId', support.show);
router.put('/support/:ticketId', validate(supportResponseSchema), support.respond);

// Finance (legacy /admin/referral/*, /admin/invoices)
router.get('/finance/payouts', finance.listPayouts);
router.get('/finance/payouts/:id', finance.showPayout);
router.get('/finance/payouts/:id/invoice', finance.payoutInvoice);
router.put('/finance/payouts/:id', validate(payoutUpdateSchema), finance.updatePayout);
router.get('/finance/referrals/overview', finance.referralOverview);
router.put('/finance/referrals/settings', validate(referralSettingsSchema), finance.saveReferralSettings);
router.get('/finance/referrals/top', finance.topReferrers);
router.get('/finance/referrals', finance.listReferrals);
router.get('/finance/invoices', finance.listInvoices);
router.post('/finance/invoices/preview', invoiceCsvUpload, finance.previewInvoices);
router.post('/finance/invoices/import', invoiceCsvUpload, finance.importInvoices);


// Collection review (legacy admin /coco, /user/{name}, /user-folder/{project}/{user}, save-feedback, assign-quality-assurance)
const cr = '/work/collection/:projectId';
router.get(cr, review.scope('admin'), review.overview);
router.post(`${cr}/share-out`, review.scope('admin'), review.shareOut);
router.post(`${cr}/download`, review.scope('admin'), zipDownload.prepare);
router.post(`${cr}/pay/preview`, review.scope('admin'), validate(payFoldersSchema), pricing.payPreview);
router.post(`${cr}/pay`, review.scope('admin'), validate(payFoldersSchema), pricing.pay);
router.put(`${cr}/folders/:folderId/price`, review.scope('admin'), validate(priceSchema('price')), pricing.setFolderPrice);
router.get('/projects/:id/rates', pricing.rates);
router.put('/projects/:id/rates/:userId', validate(priceSchema('rate')), pricing.setRate);
router.get(`${cr}/contributors`, review.scope('admin'), review.contributors);
router.get(`${cr}/contributors/:userId`, review.scope('admin'), review.contributor);
router.get(`${cr}/folders`, review.scope('admin'), review.folderList);
router.post(`${cr}/folders/bulk`, review.scope('admin'), review.bulkFolderAction);
router.get(`${cr}/folders/:folderId/files`, review.scope('admin'), review.folderFiles);
router.post(`${cr}/folders/:folderId/review-all`, review.scope('admin'), review.reviewAll);
router.post(`${cr}/folders/:folderId/action`, review.scope('admin'), review.folderAction);
router.post(`${cr}/files/:fileId/review`, review.scope('admin'), review.reviewFile);

// Speech review (admin: every participant; decisions can change until paid)
const sr = '/work/speech/:projectId';
const asAdmin = review.scope('admin');
router.get(sr, asAdmin, speechReview.overview);
router.post(`${sr}/share-out`, asAdmin, speechReview.shareOut);
router.get(`${sr}/recordings`, asAdmin, speechReview.recordings);
router.post(`${sr}/recordings/:recordingId/review`, asAdmin, speechReview.review);
router.post(`${sr}/recordings/:recordingId/trim`, asAdmin, speechReview.trim);
router.post(`${sr}/recordings/:recordingId/restore`, asAdmin, speechReview.restore);
router.get(`${sr}/participants`, asAdmin, speechReview.participants);
router.post(`${sr}/participants/reviewer`, asAdmin, speechReview.setReviewer);
router.post(`${sr}/pay/preview`, asAdmin, speechReview.payPreview);
router.post(`${sr}/pay`, asAdmin, speechReview.pay);
router.post(`${sr}/download`, asAdmin, speechZip.prepare);

export default router;
