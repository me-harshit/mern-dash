import mongoose from 'mongoose';
import sanitizeHtml from 'sanitize-html';
import { User } from '../models/User.js';
import { Project, ProjectApplication, ProjectQuestion, ProjectRegistrationAnswer, typeLabel } from '../models/Project.js';
import { Notification, GENERAL_NOTIFICATION } from '../models/Notification.js';
import { approve, CONTRACT_HTML } from './projects.controller.js';
import { withRevoke } from '../utils/projectPermissions.js';
import { releaseParticipant } from '../services/speechPool.js';
import { workTypeOf } from '../data/workTypes.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { tableQuery } from '../utils/tableQuery.js';
import { plainText } from '../utils/html.js';
import { sendMail, notificationMail } from '../utils/mailer.js';

/**
 * Admin → User Management → Project Permissions — legacy AdminUserController projectPermission* (route
 * admin.user.permission.request). Approve = grant users.projectPermission[legacyId or ObjectId] + "Approved" + email + notification;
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
    ProjectApplication.find(filter, { userId: 1, projectId: 1, status: 1, createdAt: 1, readAt: 1, rejectReason: 1 })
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
          rejectReason: a.rejectReason || null,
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

// POST /api/admin/project-permissions/:id/reject { reason } — legacy projectPermissionDisagree (no reason, no email).
// Now the admin writes why; the applicant gets it in the notification and by email (MAIL_DRIVER).
export const rejectRequest = asyncHandler(async (req, res) => {
  const reason = plainText(sanitizeHtml(String(req.body?.reason ?? ''), { allowedTags: [], allowedAttributes: {} }))
    .replace(/\s+/g, ' ')
    .trim();
  if (reason.length < 3) throw new ApiError(422, 'Write why the application is rejected.', { reason: ['Write why the application is rejected.'] });
  if (reason.length > 1000) throw new ApiError(422, 'Keep the reason under 1000 characters.', { reason: ['Keep the reason under 1000 characters.'] });
  const { a, user, project } = await decisionContext(req.params.id);
  if (/^failed$/i.test(a.status)) return res.json({ message: 'This request was already declined.', status: 'Failed' });
  const revoked = withRevoke(user.projectPermission, project);
  if (revoked) await User.updateOne({ _id: user._id }, { $set: { projectPermission: revoked } });
  // Speech: unrecorded prompts the participant held go back to the pool
  if (workTypeOf(project).workType === 'speech') await releaseParticipant(project, user._id);
  await ProjectApplication.updateOne({ _id: a._id }, { $set: { status: 'Failed', readAt: new Date(), rejectReason: reason, rejectedBy: req.user._id } });
  const name = plainText(project.name);
  await Notification.create({
    type: GENERAL_NOTIFICATION,
    notifiableType: 'User',
    notifiableId: user._id,
    data: { sender: 'Admin', subject: 'Project Permission', message: `Your application for ${name} was not approved. Reason: ${reason}`, type: 'project-permission', action: 'Info' },
  });
  const mail = notificationMail({
    subject: `Your application for ${name}`,
    greeting: 'Application not approved',
    introLines: [`Your application for the project ${name} was not approved.`, `Reason: ${reason}`],
  });
  await sendMail({ to: user.email, ...mail }).catch((err) => console.error('[mail] rejection mail failed:', err.message));
  res.json({ message: 'Application rejected', status: 'Failed' });
});

const answerText = (raw) => {
  const s = String(raw ?? '');
  try {
    const v = JSON.parse(s);
    if (Array.isArray(v)) return v.map((x) => plainText(String(x))).join(', ');
  } catch {
    /* plain text */
  }
  return plainText(s);
};

// GET /api/admin/project-permissions/:id/review — everything the applicant submitted, for the approve / reject dialog
export const review = asyncHandler(async (req, res) => {
  const a = await findApplication(req.params.id);
  const [user, project, questions, answers] = await Promise.all([
    User.findById(a.userId, { name: 1, email: 1, profilePhotoPath: 1, phoneNumber: 1, country: 1, city: 1, language: 1, createdAt: 1, legacyId: 1 }).lean(),
    Project.findById(a.projectId, { name: 1, type: 1, uniqueId: 1, workType: 1, media: 1 }).lean(),
    ProjectQuestion.find({ projectId: a.projectId }).sort({ createdAt: 1, _id: 1 }).lean(),
    ProjectRegistrationAnswer.find({ projectId: a.projectId, userId: a.userId }).lean(),
  ]);
  const byQuestion = new Map(answers.map((x) => [String(x.questionId), x]));
  const rejectedBy = a.rejectedBy ? await User.findById(a.rejectedBy, { name: 1 }).lean() : null;
  res.json({
    id: String(a._id),
    status: a.status,
    appliedAt: a.createdAt,
    respondedAt: a.readAt || null,
    rejectReason: a.rejectReason || null,
    rejectedBy: rejectedBy ? plainText(rejectedBy.name) : null,
    user: user
      ? { id: String(user._id), name: plainText(user.name), email: user.email, profilePhotoPath: user.profilePhotoPath || null, phone: user.phoneNumber || null, country: user.country || null, city: user.city || null, language: user.language || null, registeredAt: user.createdAt }
      : null,
    project: project ? { id: String(project._id), name: plainText(project.name), uniqueId: project.uniqueId, type: typeLabel(project.type) } : null,
    contract: a.contractForm ? sanitizeHtml(a.contractForm, CONTRACT_HTML) : null,
    consent: a.appliedForm ? sanitizeHtml(a.appliedForm, CONTRACT_HTML) : null,
    consentSignedAt: a.consentSignedAt || null,
    // legacy answers were saved without the user (fixed): those can't be shown per applicant
    answers: questions.map((q) => {
      const x = byQuestion.get(String(q._id));
      return { question: plainText(q.question), type: q.questionType || 'text', answer: x ? answerText(x.answer) : null };
    }),
  });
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
