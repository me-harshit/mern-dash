import mongoose from 'mongoose';
import { Project, ProjectRemark } from '../models/Project.js';
import { User } from '../models/User.js';
import { Folder, STORE_LIST, isLockedFolder } from '../models/Collection.js';
import { workTypeOf, workTypeLabel } from '../data/workTypes.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { plainText } from '../utils/html.js';
import { tableQuery } from '../utils/tableQuery.js';
import { partsOf, partMatch, folderView, fileView, countFiles, mediaLabel } from './collectionWork.controller.js';
import { QcTeam } from '../models/QcTeam.js';
import { countWaiting, eligibleMembers, shareOutProject } from '../services/qcAssign.js';
import { priceFolders, priceView, payUnitOf, fileMoney } from '../services/folderPricing.js';

/**
 * Collection review — admin (/api/admin/work/collection/:projectId/…) and QC (/api/qc/collection/:projectId/…).
 * Replaces legacy Admin/COCOController (user, userFolderList, nextImage, saveImageDetails, assignQuantityAssurance) and
 * QualityAssuranceController (coco-folders, coco-users, approveStatus, approveMultipleStatus, approveImageStatus).
 *
 * Flow (legacy): the admin assigns folders to a QC user (folder.qualityAssuranceId, status 'In QC'); the reviewer accepts
 * ('active'), rejects ('inactive' + rejection reason `remarkId` and/or `comment`) or discards each file; the folder is marked
 * 'complete' once nothing is left in review; the admin pays it ('paid', next step). QC users only ever see folders assigned
 * to them. Fixed legacy bugs: QC could complete / approve ANY folder or image by id (no assignment check); "approve" of a
 * single folder skipped the "no files still in review" check (only the bulk action had it); approveImageStatus wrote a status
 * ('complete') no page understands; paid folders could still be reviewed.
 */
const PAGE = 60;
const DECISIONS = { accept: 'active', reject: 'inactive', discard: 'discard', reset: 'Pending' };
const userCard = (u) => (u ? { id: String(u._id), name: plainText(u.name || ''), email: u.email, profilePhotoPath: u.profilePhotoPath || null, country: u.country || null } : null);

export async function loadProject(req) {
  const raw = String(req.params.projectId || '');
  const p = await Project.findOne(/^[a-f\d]{24}$/i.test(raw) ? { $or: [{ _id: raw }, { uniqueId: raw }] } : { uniqueId: raw }).lean();
  if (!p) throw new ApiError(404, 'Project not found');
  const { workType, media } = workTypeOf(p);
  if (workType !== 'collection') throw new ApiError(404, 'This project has no uploads to review.');
  return { ...p, media: media.filter((m) => m !== 'text') };
}

/** Folders this reviewer may see: every folder of the project for admins, the assigned ones for QC. */
export const folderScope = (req, p) => ({ projectId: p._id, deletedAt: null, ...(req.scope === 'qc' ? { qualityAssuranceId: req.user._id } : {}) });

async function scopedFolder(req, p) {
  const id = req.params.folderId;
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, 'Folder not found');
  const f = await Folder.findOne({ _id: id, ...folderScope(req, p) }).lean();
  if (!f) throw new ApiError(404, 'Folder not found');
  return f;
}

const remarksOf = async (p) => (await ProjectRemark.find({ projectId: p._id }).sort({ createdAt: 1 }).lean()).map((r) => ({ value: String(r._id), label: plainText(r.remark) }));

/** { "<userId>": { total, review, accepted, rejected, discarded, last } } for files in these folders. */
async function countByUser(folderIds) {
  const out = {};
  if (!folderIds.length) return out;
  const rows = await Promise.all(
    STORE_LIST.map(({ model }) =>
      model.aggregate([{ $match: { folderId: { $in: folderIds } } }, { $group: { _id: { u: '$userId', s: '$status' }, n: { $sum: 1 }, last: { $max: '$createdAt' } } }])
    )
  );
  const KEY = { Pending: 'review', active: 'accepted', inactive: 'rejected', discard: 'discarded' };
  for (const r of rows.flat()) {
    const c = (out[String(r._id.u)] ??= { total: 0, review: 0, accepted: 0, rejected: 0, discarded: 0, last: null });
    c.total += r.n;
    if (KEY[r._id.s]) c[KEY[r._id.s]] += r.n;
    if (!c.last || r.last > c.last) c.last = r.last;
  }
  return out;
}

function projectHead(p) {
  return { id: String(p._id), uniqueId: p.uniqueId, name: plainText(p.name), typeLabel: workTypeLabel(p), status: p.status, payUnit: payUnitOf(p), price: Number(p.price) || 0, media: p.media.map((m) => ({ value: m, label: mediaLabel(m) })) };
}

// GET …/:projectId — project, totals, folder states, QC users (admin) — the review home
export const overview = asyncHandler(async (req, res) => {
  const p = await loadProject(req);
  const folders = await Folder.find(folderScope(req, p), { status: 1, isFrozen: 1, userId: 1, qualityAssuranceId: 1 }).lean();
  const counts = await countFiles(folders.map((f) => f._id));
  const totals = Object.values(counts).reduce((t, c) => ({ total: t.total + c.total, review: t.review + c.review, accepted: t.accepted + c.accepted, rejected: t.rejected + c.rejected, discarded: t.discarded + c.discarded }), { total: 0, review: 0, accepted: 0, rejected: 0, discarded: 0 });
  const byStatus = {};
  for (const f of folders) {
    const k = Number(f.isFrozen) === 1 ? 'frozen' : f.status || 'in_progress';
    byStatus[k] = (byStatus[k] || 0) + 1;
  }
  const qcUsers =
    req.scope === 'admin'
      ? (await User.find({ roles: 'quality_assurance', status: { $nin: ['suspended', 'deactivated'] } }, { name: 1, email: 1 }).sort({ name: 1 }).lean()).map((u) => ({ value: String(u._id), label: `${plainText(u.name)} · ${u.email}` }))
      : [];
  res.json({
    project: projectHead(p),
    totals,
    folders: { total: folders.length, byStatus, needsReview: folders.filter((f) => (counts[String(f._id)]?.review || 0) > 0).length },
    contributors: new Set(folders.map((f) => String(f.userId))).size,
    remarks: await remarksOf(p),
    qcUsers,
    ...(req.scope === 'admin' ? await teamInfo(p) : {}),
  });
});

/** Admin: the project's QC teams, how many members can take work, folders waiting without a reviewer. */
async function teamInfo(p) {
  const teams = p.qcTeamIds?.length ? await QcTeam.find({ _id: { $in: p.qcTeamIds } }, { name: 1, members: 1 }).sort({ nameKey: 1 }).lean() : [];
  const [members, waiting] = await Promise.all([eligibleMembers(p.qcTeamIds), countWaiting(p._id)]);
  return { qcTeams: teams.map((t) => ({ id: String(t._id), name: t.name, members: t.members.length })), qcMembers: members.length, waiting };
}

// POST …/:projectId/share-out — admin: waiting folders without a reviewer go to the project's QC teams
export const shareOut = asyncHandler(async (req, res) => {
  const p = await loadProject(req);
  if (!p.qcTeamIds?.length) throw new ApiError(422, 'This project has no QC team. Add one in the project settings.');
  const { assigned, left } = await shareOutProject(p);
  if (!assigned && left) throw new ApiError(422, 'The project’s QC teams have no active members.');
  res.json({ message: assigned ? `${assigned} folder${assigned === 1 ? '' : 's'} shared out.` : 'No folders are waiting.', assigned, left });
});

// GET …/:projectId/contributors?q&needs=review&page&perPage&sort&dir — workers with their file counts (legacy admin.coco.user / qa.coco-users)
export const contributors = asyncHandler(async (req, res) => {
  const p = await loadProject(req);
  const t = tableQuery(req.query, { sortable: { last: 'last', name: 'name', review: 'review', total: 'total', accepted: 'accepted' }, defaultSort: 'last' });
  const folders = await Folder.find(folderScope(req, p), { userId: 1, status: 1 }).lean();
  const counts = await countByUser(folders.map((f) => f._id));
  const folderCount = {};
  for (const f of folders) folderCount[String(f.userId)] = (folderCount[String(f.userId)] || 0) + 1;
  const ids = Object.keys(folderCount);
  const users = await User.find({ _id: { $in: ids }, ...t.search(['name', 'email']) }, { name: 1, email: 1, profilePhotoPath: 1, country: 1 }).lean();
  let rows = users.map((u) => {
    const c = counts[String(u._id)] || { total: 0, review: 0, accepted: 0, rejected: 0, discarded: 0, last: null };
    return { ...userCard(u), folders: folderCount[String(u._id)], ...c };
  });
  if (req.query.needs === 'review') rows = rows.filter((r) => r.review > 0);
  const [key, dir] = Object.entries(t.sort)[0];
  rows.sort((a, b) => {
    const x = key === 'name' ? a.name.localeCompare(b.name) : (key === 'last' ? new Date(a.last || 0) - new Date(b.last || 0) : (a[key] || 0) - (b[key] || 0));
    return x * dir;
  });
  res.json(t.result(rows.slice(t.skip, t.skip + t.limit), rows.length));
});

async function folderRows(req, p, filter) {
  const folders = await Folder.find({ ...folderScope(req, p), ...filter }).sort({ createdAt: 1, _id: 1 }).lean();
  const counts = await countFiles(folders.map((f) => f._id));
  const qcIds = [...new Set(folders.map((f) => f.qualityAssuranceId).filter(Boolean).map(String))];
  const qc = new Map((await User.find({ _id: { $in: qcIds } }, { name: 1, email: 1 }).lean()).map((u) => [String(u._id), userCard(u)]));
  // QC never sees prices; per-file projects show paid / owed files instead of one folder price
  const perFile = payUnitOf(p) === 'file';
  const prices = req.scope === 'admin' && !perFile ? await priceFolders(p, folders) : null;
  const owed = req.scope === 'admin' && perFile ? await fileMoney(p, folders) : null;
  return folders.map((f) => ({
    ...folderView(f, p, counts),
    ...(prices ? { price: { ...priceView(f, prices.get(String(f._id))), own: f.price ?? null, ownNote: f.priceNote || '' } } : {}),
    ...(owed ? { price: { unit: 'file', ...owed.get(String(f._id)) } } : {}),
    qc: f.qualityAssuranceId ? qc.get(String(f.qualityAssuranceId)) || null : null,
    userId: String(f.userId),
    paid: f.status === 'paid',
    updatedAt: f.updatedAt,
  }));
}

// GET …/:projectId/contributors/:userId — one worker's folders (legacy userFolderList / qa.coco-folder?user_id=)
export const contributor = asyncHandler(async (req, res) => {
  const p = await loadProject(req);
  if (!mongoose.isValidObjectId(req.params.userId)) throw new ApiError(404, 'Contributor not found');
  const folders = await folderRows(req, p, { userId: new mongoose.Types.ObjectId(req.params.userId) });
  if (!folders.length) throw new ApiError(404, 'Contributor not found');
  const u = await User.findById(req.params.userId, { name: 1, email: 1, profilePhotoPath: 1, country: 1, phoneNumber: 1, createdAt: 1 }).lean();
  res.json({ project: projectHead(p), user: userCard(u), folders });
});

// GET …/:projectId/folders?needs=review — the QC queue: every folder in scope (assigned ones for QC)
export const folderList = asyncHandler(async (req, res) => {
  const p = await loadProject(req);
  let rows = await folderRows(req, p, {});
  const owners = new Map((await User.find({ _id: { $in: [...new Set(rows.map((r) => r.userId))] } }, { name: 1, email: 1 }).lean()).map((u) => [String(u._id), userCard(u)]));
  rows = rows.map((r) => ({ ...r, user: owners.get(r.userId) || null }));
  if (req.query.needs === 'review') rows = rows.filter((r) => r.counts.review > 0);
  rows.sort((a, b) => b.counts.review - a.counts.review || new Date(b.updatedAt) - new Date(a.updatedAt));
  res.json({ project: projectHead(p), folders: rows });
});

// GET …/:projectId/folders/:folderId/files?part=<key>|_other&status=review|all|accepted|rejected|discarded&page — the review workspace
export const folderFiles = asyncHandler(async (req, res) => {
  const p = await loadProject(req);
  const f = await scopedFolder(req, p);
  const STATUS = { review: 'Pending', accepted: 'active', rejected: 'inactive', discarded: 'discard' };
  const status = STATUS[req.query.status] || null;
  const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
  const parts = partsOf(p, f);
  const inPart = req.query.part ? partMatch(String(req.query.part), f, parts) : {};
  if (!inPart) throw new ApiError(404, 'This folder has no such part.');
  const match = { folderId: f._id, ...(status ? { status } : {}), ...inPart };
  const [first, ...rest] = STORE_LIST;
  const rows = await first.model.aggregate([
    { $match: match },
    { $addFields: { _store: first.collection } },
    ...rest.map((s) => ({ $unionWith: { coll: s.collection, pipeline: [{ $match: match }, { $addFields: { _store: s.collection } }] } })),
    { $sort: { createdAt: 1, _id: 1 } }, // oldest first: review in upload order
    { $skip: (page - 1) * PAGE },
    { $limit: PAGE + 1 },
  ]);
  const remarks = await remarksOf(p);
  const remarkMap = new Map(remarks.map((r) => [r.value, r.label]));
  const reviewerIds = [...new Set(rows.map((r) => r.reviewedBy).filter(Boolean).map(String))];
  const reviewers = new Map((await User.find({ _id: { $in: reviewerIds } }, { name: 1 }).lean()).map((u) => [String(u._id), plainText(u.name)]));
  const [folder] = await folderRows(req, p, { _id: f._id });
  const owner = await User.findById(f.userId, { name: 1, email: 1, profilePhotoPath: 1, country: 1 }).lean();
  const canReview = f.status !== 'paid';
  res.json({
    project: projectHead(p),
    folder,
    user: userCard(owner),
    remarks,
    canReview,
    files: rows.slice(0, PAGE).map((r) => {
      const v = fileView(r, STORE_LIST.find((s) => s.collection === r._store), f, remarkMap, parts);
      return { ...v, canDelete: false, canReplace: false, reviewedBy: r.reviewedBy ? reviewers.get(String(r.reviewedBy)) || null : null };
    }),
    page,
    hasMore: rows.length > PAGE,
  });
});

async function findFileInScope(req, p) {
  const id = req.params.fileId;
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, 'File not found');
  for (const s of STORE_LIST) {
    const doc = await s.model.findById(id).lean();
    if (!doc) continue;
    const f = await Folder.findOne({ _id: doc.folderId, ...folderScope(req, p) }).lean();
    if (!f) break;
    return { doc, store: s, folder: f };
  }
  throw new ApiError(404, 'File not found');
}

async function decisionUpdate(p, body) {
  const decision = String(body?.decision || '');
  if (!DECISIONS[decision]) throw new ApiError(422, 'Choose accept, reject or discard.');
  const comment = plainText(String(body?.comment ?? '')).trim().slice(0, 1000);
  let remarkId = null;
  if (decision === 'reject') {
    if (body?.remarkId) {
      if (!mongoose.isValidObjectId(body.remarkId) || !(await ProjectRemark.exists({ _id: body.remarkId, projectId: p._id }))) throw new ApiError(422, 'Choose one of the project’s rejection reasons.', { remarkId: ['Unknown reason.'] });
      remarkId = new mongoose.Types.ObjectId(body.remarkId);
    }
    if (!remarkId && !comment) throw new ApiError(422, 'Give a reason so the worker knows what to fix.', { remarkId: ['Choose a reason or write a comment.'] });
  }
  return { decision, status: DECISIONS[decision], remarkId, comment };
}

const reviewSet = (d, user) => {
  const set = { status: d.status, reviewedBy: user._id, reviewedAt: new Date(), updatedAt: new Date() };
  const unset = {};
  if (d.decision === 'reject') {
    if (d.remarkId) set.remarkId = d.remarkId;
    else unset.remarkId = '';
    if (d.comment) set.comment = d.comment;
    else unset.comment = '';
  } else if (d.decision === 'accept' || d.decision === 'reset') {
    unset.remarkId = '';
    unset.comment = '';
  } else if (d.comment) set.comment = d.comment;
  return { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) };
};

function assertReviewable(folder) {
  if (folder.status === 'paid') throw new ApiError(422, 'This folder has been paid, so its files can no longer change.');
}

// POST …/files/:fileId/review { decision: accept|reject|discard|reset, remarkId?, comment? } — legacy saveImageDetails
export const reviewFile = asyncHandler(async (req, res) => {
  const p = await loadProject(req);
  const { doc, store, folder } = await findFileInScope(req, p);
  assertReviewable(folder);
  if (doc.paidAt) throw new ApiError(422, 'This file has been paid, so its decision can’t change.');
  if (req.scope === 'qc' && folder.status === 'complete') throw new ApiError(422, 'This folder is complete. Ask an admin to reopen it.');
  const d = await decisionUpdate(p, req.body);
  // paidAt in the filter: a payment that lands between the check and here wins
  const r = await store.model.collection.updateOne({ _id: doc._id, paidAt: { $exists: false } }, reviewSet(d, req.user));
  if (!r.matchedCount) throw new ApiError(422, 'This file has just been paid, so its decision can’t change.');
  if (folder.status === 'complete' && d.status === 'Pending') await Folder.updateOne({ _id: folder._id }, { $set: { status: folder.qualityAssuranceId ? 'In QC' : 'in_progress' } });
  res.json({ message: 'Saved.', status: d.status });
});

// POST …/folders/:folderId/review-all { decision: 'accept' } — accept every file still in review in this folder
export const reviewAll = asyncHandler(async (req, res) => {
  const p = await loadProject(req);
  const f = await scopedFolder(req, p);
  assertReviewable(f);
  if (req.body?.decision !== 'accept') throw new ApiError(422, 'Only “accept all” is available for a whole folder.');
  const d = await decisionUpdate(p, { decision: 'accept' });
  const results = await Promise.all(STORE_LIST.map(({ model }) => model.collection.updateMany({ folderId: f._id, status: 'Pending' }, reviewSet(d, req.user))));
  res.json({ message: 'Accepted.', updated: results.reduce((n, r) => n + r.modifiedCount, 0) });
});

async function pendingIn(folderIds) {
  const n = await Promise.all(STORE_LIST.map(({ model }) => model.countDocuments({ folderId: { $in: folderIds }, status: 'Pending' })));
  return n.reduce((a, b) => a + b, 0);
}

/**
 * Folder actions. Admin: assign-qc { qcId | null }, complete, reopen, freeze, unfreeze. QC: complete.
 * Paid folders don't change (payment comes with the payments step).
 */
async function applyFolderAction(req, p, folders, body) {
  const action = String(body?.action || '');
  const allowed = req.scope === 'qc' ? ['complete'] : ['assign-qc', 'complete', 'reopen', 'freeze', 'unfreeze'];
  if (!allowed.includes(action)) throw new ApiError(422, 'This action isn’t available.');
  const ids = folders.filter((f) => f.status !== 'paid').map((f) => f._id);
  if (!ids.length) throw new ApiError(422, 'Paid folders can’t be changed.');
  const now = new Date();
  if (action === 'complete') {
    const pending = await pendingIn(ids);
    if (pending) throw new ApiError(422, `${pending} file${pending === 1 ? ' is' : 's are'} still in review. Review ${pending === 1 ? 'it' : 'them'} before completing.`);
    await Folder.updateMany({ _id: { $in: ids } }, { $set: { status: 'complete', completedAt: now, completedBy: req.user._id, updatedAt: now } });
  } else if (action === 'reopen') {
    await Folder.updateMany({ _id: { $in: ids } }, [{ $set: { status: { $cond: [{ $ifNull: ['$qualityAssuranceId', false] }, 'In QC', 'in_progress'] }, updatedAt: now } }, { $unset: ['completedAt', 'completedBy'] }]);
  } else if (action === 'freeze' || action === 'unfreeze') {
    await Folder.updateMany({ _id: { $in: ids } }, { $set: { isFrozen: action === 'freeze' ? 1 : 0, updatedAt: now } });
  } else if (action === 'assign-qc') {
    if (body.qcId) {
      if (!mongoose.isValidObjectId(body.qcId) || !(await User.exists({ _id: body.qcId, roles: 'quality_assurance' }))) throw new ApiError(422, 'Choose a QC user.', { qcId: ['Choose a QC user.'] });
      const qc = new mongoose.Types.ObjectId(body.qcId);
      await Folder.updateMany({ _id: { $in: ids } }, { $set: { qualityAssuranceId: qc, updatedAt: now }, $unset: { qcAuto: '' } }); // picked by hand: teams never move it
      // legacy assignQuantityAssurance: status 'In QC' (finished folders keep their state)
      await Folder.updateMany({ _id: { $in: ids }, status: { $in: ['in_progress', 'active', null] } }, { $set: { status: 'In QC' } });
    } else {
      await Folder.updateMany({ _id: { $in: ids } }, { $unset: { qualityAssuranceId: '', qcAuto: '' }, $set: { updatedAt: now } });
      await Folder.updateMany({ _id: { $in: ids }, status: 'In QC' }, { $set: { status: 'in_progress' } });
    }
  }
  return { action, updated: ids.length, skippedPaid: folders.length - ids.length };
}

// POST …/folders/:folderId/action { action, qcId? }
export const folderAction = asyncHandler(async (req, res) => {
  const p = await loadProject(req);
  const f = await scopedFolder(req, p);
  res.json({ message: 'Saved.', ...(await applyFolderAction(req, p, [f], req.body)) });
});

// POST …/folders/bulk { folderIds: [], action, qcId? } — legacy assign-quality-assurance / approve-multiple-status
export const bulkFolderAction = asyncHandler(async (req, res) => {
  const p = await loadProject(req);
  const ids = (Array.isArray(req.body?.folderIds) ? req.body.folderIds : []).filter((x) => mongoose.isValidObjectId(x)).slice(0, 500);
  if (!ids.length) throw new ApiError(422, 'Select at least one folder.');
  const folders = await Folder.find({ _id: { $in: ids }, ...folderScope(req, p) }).lean();
  if (folders.length !== ids.length) throw new ApiError(404, 'Some folders were not found.');
  res.json({ message: 'Saved.', ...(await applyFolderAction(req, p, folders, req.body)) });
});

// GET /api/qc/collection — QC home: projects with folders assigned to me (legacy QC dashboard → coco-folders)
export const qcProjects = asyncHandler(async (req, res) => {
  const folders = await Folder.find({ qualityAssuranceId: req.user._id, deletedAt: null }, { projectId: 1, status: 1 }).lean();
  const projectIds = [...new Set(folders.map((f) => String(f.projectId)))];
  const projects = (await Project.find({ _id: { $in: projectIds } }).lean()).filter((p) => workTypeOf(p).workType === 'collection');
  const counts = await countFiles(folders.map((f) => f._id));
  res.json({
    projects: projects
      .map((p) => {
        const mine = folders.filter((f) => String(f.projectId) === String(p._id));
        const c = mine.reduce((t, f) => {
          const x = counts[String(f._id)] || {};
          return { review: t.review + (x.review || 0), total: t.total + (x.total || 0) };
        }, { review: 0, total: 0 });
        return {
          ...projectHead({ ...p, media: workTypeOf(p).media }),
          folders: mine.length,
          foldersToReview: mine.filter((f) => (counts[String(f._id)]?.review || 0) > 0).length,
          complete: mine.filter((f) => ['complete', 'paid'].includes(f.status)).length,
          ...c,
        };
      })
      .sort((a, b) => b.review - a.review || a.name.localeCompare(b.name)),
  });
});

/** Sets req.scope for the shared handlers. */
export const scope = (name) => (req, res, next) => {
  req.scope = name;
  next();
};
