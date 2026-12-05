import mongoose from 'mongoose';
import sanitizeHtml from 'sanitize-html';
import { User } from '../models/User.js';
import { Project, ProjectApplication, typeLabel } from '../models/Project.js';
import { Notification, GENERAL_NOTIFICATION } from '../models/Notification.js';
import { approve, CONTRACT_HTML } from './projects.controller.js';
import { parsePermissions } from '../utils/projectPermissions.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { tableQuery } from '../utils/tableQuery.js';
import { plainText } from '../utils/html.js';
import { sendMail, notificationMail } from '../utils/mailer.js';

/**
 * Admin → User Management → Project Permissions — legacy AdminUserController projectPermission* (route
 * admin.user.permission.request). Approve = grant users.projectPermission[legacyId] + "Approved" + email + notification;
 * Disagree = revoke + "Failed" + notification. The signed contract / consent form are shown as HTML (legacy: dompdf PDF).
 * Not ported: legacy video_image starter folders (folders are defined per project in the new work modules) and the
 * studio.gts.ai sign-up call for the bucket `annotation` type (skipped type).
 */

const { ObjectId } = mongoose.Types;
export const PERMISSION_STATUSES = ['pending', 'Applied', 'Approved', 'Failed'];
const statusMatch = (s) => new RegExp(`^${s}$`, 'i'); // legacy has both "approved" and "Approved"

async function findApplication(id) {
  if (!ObjectId.isValid(id)) throw new ApiError(404, 'Permission request not found');
  const a = await ProjectApplication.findById(id).lean();
  if (!a) throw new ApiError(404, 'Permission request not found');
  return a;
}

// GET /api/admin/project-permissions/options — projects for the filter
export const options = asyncHandler(async (req, res) => {
  const projects = await Project.find({}, { name: 1, type: 1 }).sort({ name: 1 }).lean();
  res.json({
    statuses: PERMISSION_STATUSES,
    projects: projects.map((p) => ({ value: String(p._id), label: plainText(p.name), type: typeLabel(p.type) })),
  });
});

// GET /api/admin/project-permissions — filters: status, projectId, from, to, q (user name / email)
export const list = asyncHandler(async (req, res) => {
  const q = req.query;
  const t = tableQuery(q, { sortable: { createdAt: 'createdAt', status: 'status', readAt: 'readAt' }, defaultSort: 'createdAt' });
  const filter = {};
  if (PERMISSION_STATUSES.includes(q.status)) filter.status = statusMatch(q.status);
  if (ObjectId.isValid(q.projectId)) filter.projectId = new ObjectId(q.projectId);
  const day = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? new Date(`${s}T00:00:00.000Z`) : null);
  const from = day(q.from);
  const to = day(q.to);
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = from;
    if (to) filter.createdAt.$lt = new Date(to.getTime() + 86_400_000);
  }
  if (t.q) filter.userId = { $in: await User.distinct('_id', t.search(['name', 'email'])) };

  const [total, docs] = await Promise.all([
    ProjectApplication.countDocuments(filter),
    ProjectApplication.find(filter, { userId: 1, projectId: 1, status: 1, createdAt: 1, readAt: 1 })
      .sort(t.sort)
      .skip(t.skip)
      .limit(t.limit)
      .lean(),
  ]);
  const ids = docs.map((d) => d._id);
  const [users, projects, withDocs] = await Promise.all([
    User.find({ _id: { $in: docs.map((d) => d.userId) } }, { name: 1, email: 1, profilePhotoPath: 1 }).lean(),
    Project.find({ _id: { $in: docs.map((d) => d.projectId) } }, { name: 1, type: 1, uniqueId: 1 }).lean(),
    ProjectApplication.aggregate([
      { $match: { _id: { $in: ids } } },
      {
        $project: {
          contract: { $gt: [{ $strLenCP: { $ifNull: ['$contractForm', ''] } }, 0] },
          consent: { $gt: [{ $strLenCP: { $ifNull: ['$appliedForm', ''] } }, 0] },
        },
      },
    ]),
  ]);
  const user = new Map(users.map((u) => [String(u._id), u]));
  const project = new Map(projects.map((p) => [String(p._id), p]));
  const docFlags = new Map(withDocs.map((d) => [String(d._id), { contract: d.contract, consent: d.consent }]));

  res.json(
    t.result(
      docs.map((a) => {
        const u = user.get(String(a.userId));
        const p = project.get(String(a.projectId));
        return {
          id: String(a._id),
          user: u ? { id: String(u._id), name: u.name, email: u.email, profilePhotoPath: u.profilePhotoPath || null } : null,
          project: p ? { name: plainText(p.name), type: typeLabel(p.type), uniqueId: p.uniqueId } : null,
          status: a.status,
          createdAt: a.createdAt,
          respondedAt: a.readAt || null,
          documents: docFlags.get(String(a._id)) || { contract: false, consent: false },
        };
      }),
      total,
    ),
  );
});

/** Loads the request + its user and project, or explains why it can't be decided. */
async function decisionContext(id) {
  const a = await findApplication(id);
  const [user, project] = await Promise.all([User.findById(a.userId), Project.findById(a.projectId).lean()]);
  if (!user) throw new ApiError(422, 'The user of this request no longer exists.');
  if (!project) throw new ApiError(422, 'The project of this request no longer exists.');
  return { a, user, project };
}

// POST /api/admin/project-permissions/:id/approve — legacy projectPermissionApproved
export const approveRequest = asyncHandler(async (req, res) => {
  const { a, user, project } = await decisionContext(req.params.id);
  if (/^approved$/i.test(a.status)) return res.json({ message: 'This request was already approved.', status: 'Approved' });
  await approve(project, user, a._id); // grant + status + in-app notification
  const name = plainText(project.name);
  const mail = notificationMail({
    subject: `${name} Project has been approved`,
    greeting: 'Project Approved by Admin',
    introLines: [`Your Project Permission ${name} is Approved Please check`],
  });
  await sendMail({ to: user.email, ...mail }).catch((err) => console.error('[mail] approval mail failed:', err.message));
  res.json({ message: 'Permission approved', status: 'Approved' });
});

// POST /api/admin/project-permissions/:id/reject — legacy projectPermissionDisagree
export const rejectRequest = asyncHandler(async (req, res) => {
  const { a, user, project } = await decisionContext(req.params.id);
  if (/^failed$/i.test(a.status)) return res.json({ message: 'This request was already declined.', status: 'Failed' });
  if (project.legacyId != null) {
    const perms = parsePermissions(user.projectPermission);
    if (Object.hasOwn(perms, String(project.legacyId))) {
      perms[String(project.legacyId)] = false;
      await User.updateOne({ _id: user._id }, { $set: { projectPermission: JSON.stringify(perms) } });
    }
  }
  await ProjectApplication.updateOne({ _id: a._id }, { $set: { status: 'Failed', readAt: new Date() } });
  await Notification.create({
    type: GENERAL_NOTIFICATION,
    notifiableType: 'User',
    notifiableId: user._id,
    data: { sender: 'Admin', subject: 'Project Permission', message: `Your Project Permission ${plainText(project.name)} is Failed.`, type: 'project-permission', action: 'Info' },
  });
  res.json({ message: 'Permission declined', status: 'Failed' });
});

// GET /api/admin/project-permissions/:id/document/:kind — kind contract | consent (legacy PDF downloads)
export const document = asyncHandler(async (req, res) => {
  const kind = req.params.kind === 'consent' ? 'consent' : 'contract';
  const a = await ProjectApplication.findById(ObjectId.isValid(req.params.id) ? req.params.id : null, { contractForm: 1, appliedForm: 1, userId: 1, projectId: 1, updatedAt: 1 }).lean();
  const html = a && (kind === 'consent' ? a.appliedForm : a.contractForm);
  if (!html) throw new ApiError(404, 'There is no document of this kind for this request.');
  const [user, project] = await Promise.all([User.findById(a.userId, { name: 1 }).lean(), Project.findById(a.projectId, { name: 1 }).lean()]);
  res.json({
    title: kind === 'consent' ? 'Consent form' : 'Signed contract',
    userName: user?.name || null,
    projectName: project ? plainText(project.name) : null,
    html: sanitizeHtml(html, CONTRACT_HTML),
    updatedAt: a.updatedAt,
  });
});
