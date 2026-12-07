import mongoose from 'mongoose';
import { Project, ProjectApplication, ProjectQuestion, ProjectRemark } from '../models/Project.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { tableQuery } from '../utils/tableQuery.js';
import { plainText } from '../utils/html.js';
import { MEDIA_VALUES, WORK_TYPE_VALUES, workTypeFilter, workTypeOf, workTypeLabel, workTypeOptions } from '../data/workTypes.js';

/**
 * Admin â†’ Projects â€” one list replacing three legacy menus:
 *   "Project" (Admin\ProjectInstructionController: list, activate / deactivate, share, delete),
 *   "Projects Report Data" (Admin\ProjectReportData: users applied / approved per project) and the entry to
 *   "Add Projects" (Task Bucket folders; per-type material pages move into each work-type module).
 * Projects are told apart by work type Ã— media (data/workTypes.js), derived from the legacy `type` for converted ones.
 *
 * Changes from legacy: report counts cover every status (legacy report: active + test only) and approved is matched
 * case-insensitively (legacy counted only lowercase 'approved', missing 'Approved' rows); a project that has
 * applications or folders can't be deleted (deactivate it instead) â€” legacy deleted it and left orphaned work;
 * deleting no longer calls studio.gts.ai (bucket annotation is not ported).
 */
const { ObjectId } = mongoose.Types;
export const PROJECT_STATUSES = ['active', 'test', 'inactive'];
const LIVE = ['active', 'test'];
const folders = () => mongoose.connection.db.collection('folders'); // Folder model comes with the Collection module

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const csv = (v) => String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean);

function audience(p) {
  const countries = csv(p.country).filter((c) => c.toLowerCase() !== 'all');
  return {
    countries: countries.length,
    allCountries: !countries.length || csv(p.country).some((c) => c.toLowerCase() === 'all'),
    testUsers: csv(p.testUsers).length,
  };
}

const row = (p, stats = {}) => {
  const wt = workTypeOf(p);
  return {
    id: String(p._id),
    legacyId: p.legacyId ?? null,
    uniqueId: p.uniqueId || null,
    name: plainText(p.name),
    shortDescription: plainText(p.shortDescription),
    workType: wt.workType,
    media: wt.media,
    typeLabel: workTypeLabel(p),
    legacyType: p.type || null,
    status: p.status || 'inactive',
    price: p.price ?? null,
    ...audience(p),
    createdAt: p.createdAt,
    applied: stats.applied || 0,
    approved: stats.approved || 0,
    pending: stats.pending || 0,
    folders: stats.folders || 0,
  };
};

/** { "<projectId>": { applied, approved, pending, folders } } for these projects. */
async function statsFor(ids) {
  if (!ids.length) return new Map();
  const [apps, dirs] = await Promise.all([
    ProjectApplication.aggregate([
      { $match: { projectId: { $in: ids } } },
      { $project: { projectId: 1, s: { $toLower: { $ifNull: ['$status', ''] } } } },
      {
        $group: {
          _id: '$projectId',
          applied: { $sum: 1 },
          approved: { $sum: { $cond: [{ $eq: ['$s', 'approved'] }, 1, 0] } },
          pending: { $sum: { $cond: [{ $in: ['$s', ['pending', 'applied']] }, 1, 0] } },
        },
      },
    ]),
    folders().aggregate([{ $match: { projectId: { $in: ids } } }, { $group: { _id: '$projectId', n: { $sum: 1 } } }]).toArray(),
  ]);
  const map = new Map(apps.map((a) => [String(a._id), { applied: a.applied, approved: a.approved, pending: a.pending }]));
  for (const f of dirs) map.set(String(f._id), { ...(map.get(String(f._id)) || {}), folders: f.n });
  return map;
}

// GET /api/admin/projects/options
export const options = (req, res) => res.json({ ...workTypeOptions(), statuses: PROJECT_STATUSES });

// GET /api/admin/projects â€” ?status=live|active|test|inactive &workType= &media= &q= (name, unique id, legacy id)
export const list = asyncHandler(async (req, res) => {
  const q = req.query;
  const t = tableQuery(q, {
    sortable: { createdAt: 'createdAt', name: 'name', status: 'status', price: 'price' },
    defaultSort: 'createdAt',
  });
  const and = [];
  if (WORK_TYPE_VALUES.includes(q.workType) || MEDIA_VALUES.includes(q.media)) {
    and.push(workTypeFilter(WORK_TYPE_VALUES.includes(q.workType) ? q.workType : null, MEDIA_VALUES.includes(q.media) ? q.media : null));
  }
  if (t.q) {
    const or = [{ name: new RegExp(escapeRegex(t.q), 'i') }, { uniqueId: t.q }];
    if (/^\d{1,9}$/.test(t.q)) or.push({ legacyId: Number(t.q) });
    and.push({ $or: or });
  }
  const base = and.length ? { $and: and } : {};
  const filter = { ...base };
  if (PROJECT_STATUSES.includes(q.status)) filter.status = q.status;
  else if (q.status === 'live') filter.status = { $in: LIVE };

  const [total, docs, counts] = await Promise.all([
    Project.countDocuments(filter),
    Project.find(filter, { description: 0, termAndCondition: 0, consentForm: 0, contractForm: 0 }).sort(t.sort).skip(t.skip).limit(t.limit).lean(),
    Project.aggregate([{ $match: base }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const stats = await statsFor(docs.map((d) => d._id));
  res.json({
    ...t.result(docs.map((d) => row(d, stats.get(String(d._id)))), total),
    counts: Object.fromEntries(counts.map((c) => [c._id || 'inactive', c.n])),
  });
});

async function findProject(id) {
  const p = ObjectId.isValid(id) ? await Project.findById(id) : null;
  if (!p) throw new ApiError(404, 'Project not found');
  return p;
}

// POST /api/admin/projects/:id/status { status } â€” legacy activeProject / inActiveProject (+ test)
export const setStatus = asyncHandler(async (req, res) => {
  const { status } = req.body || {};
  if (!PROJECT_STATUSES.includes(status)) throw new ApiError(422, 'Choose a valid status', { status: ['Choose a valid status'] });
  const p = await findProject(req.params.id);
  p.status = status;
  await p.save();
  const name = plainText(p.name);
  const message =
    status === 'active' ? `${name} is now active` : status === 'test' ? `${name} is now in test mode (visible to its test users only)` : `${name} has been deactivated`;
  res.json({ message, status });
});

// DELETE /api/admin/projects/:id â€” legacy delete(), refused while work is attached
export const remove = asyncHandler(async (req, res) => {
  const p = await findProject(req.params.id);
  const [apps, dirs] = await Promise.all([ProjectApplication.countDocuments({ projectId: p._id }), folders().countDocuments({ projectId: p._id })]);
  if (apps || dirs) {
    const parts = [apps && `${apps} application${apps === 1 ? '' : 's'}`, dirs && `${dirs} folder${dirs === 1 ? '' : 's'}`].filter(Boolean).join(' and ');
    throw new ApiError(409, `This project has ${parts}, so it can't be deleted. Deactivate it instead.`);
  }
  await Promise.all([ProjectQuestion.deleteMany({ projectId: p._id }), ProjectRemark.deleteMany({ projectId: p._id }), p.deleteOne()]);
  res.json({ message: `${plainText(p.name)} has been deleted` });
});
