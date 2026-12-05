import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { dashboard } from '../controllers/adminDashboard.controller.js';

/** /api/admin/* — legacy `admin` route group (role:admin). */
const router = Router();
router.use(requireAuth, requireRole('admin'));

router.get('/dashboard', dashboard);

export default router;
