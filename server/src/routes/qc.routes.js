import { Router } from 'express';
import * as zipDownload from '../controllers/collectionDownload.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import * as review from '../controllers/collectionReview.controller.js';

/** Quality check (legacy /quality-assurance group, role quality_assurance|admin): only folders assigned to the signed-in user. */
const router = Router();
router.use(requireAuth, requireRole('quality_assurance', 'admin'), review.scope('qc'));

router.get('/collection', review.qcProjects);
const cr = '/collection/:projectId';
router.get(cr, review.overview);
router.get(`${cr}/contributors`, review.contributors);
router.get(`${cr}/contributors/:userId`, review.contributor);
router.get(`${cr}/folders`, review.folderList);
router.post(`${cr}/download`, zipDownload.prepare);
router.post(`${cr}/folders/bulk`, review.bulkFolderAction);
router.get(`${cr}/folders/:folderId/files`, review.folderFiles);
router.post(`${cr}/folders/:folderId/review-all`, review.reviewAll);
router.post(`${cr}/folders/:folderId/action`, review.folderAction);
router.post(`${cr}/files/:fileId/review`, review.reviewFile);

export default router;
