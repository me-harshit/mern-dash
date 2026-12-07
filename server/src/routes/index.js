import { Router } from 'express';
import authRoutes from './auth.routes.js';
import accountRoutes from './account.routes.js';
import adminRoutes from './admin.routes.js';
import qcRoutes from './qc.routes.js';
import { serveFile } from '../controllers/collectionWork.controller.js';

const router = Router();

router.get('/health', (req, res) => res.json({ status: 'ok', ts: Date.now() }));
router.get('/files/:token', serveFile); // signed links to private uploads (utils/signedLinks.js)
router.use('/auth', authRoutes);
router.use('/account', accountRoutes);
router.use('/admin', adminRoutes);
router.use('/qc', qcRoutes);

export default router;
