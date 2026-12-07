import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { dashboard } from '../controllers/adminDashboard.controller.js';
import * as users from '../controllers/adminUsers.controller.js';
import * as permissions from '../controllers/adminPermissions.controller.js';
import * as support from '../controllers/adminSupport.controller.js';
import * as projects from '../controllers/adminProjects.controller.js';
import * as finance from '../controllers/adminFinance.controller.js';
import { invoiceCsvUpload } from '../config/uploads.js';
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

export default router;
