import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Project, ProjectApplication, ProjectQuestion, ProjectRemark } from '../models/Project.js';
import { Assessment } from '../models/Assessment.js';
import { User } from '../models/User.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { tableQuery } from '../utils/tableQuery.js';
import { plainText, projectHtml } from '../utils/html.js';
import { COUNTRIES } from '../data/countries.js';
import {
  MEDIA_VALUES,
  WORK_TYPES,
  WORK_TYPE_VALUES,
  legacyTypeFor,
  workTypeFilter,
  workTypeOf,
  workTypeLabel,
  workTypeOptions,
} from '../data/workTypes.js';
import { PROJECT_STATUSES, QUESTION_TYPES } from '../validators/adminProjects.validators.js';
import { phpData } from './projects.controller.js';
import { QcTeam } from '../models/QcTeam.js';
import { reshareProjects } from '../services/qcAssign.js';
import { setupOf } from './collectionWork.controller.js';
import { readAloudOf } from '../services/readAloudSettings.js';
import { payUnitOf } from '../services/folderPricing.js';

/**
 * Admin → Projects — one list replacing three legacy menus:
 *   "Project" (Admin\ProjectInstructionController: list, activate / deactivate, share, delete),
 *   "Projects Report Data" (Admin\ProjectReportData: users applied / approved per project) and the entry to
 *   "Add Projects" (Task Bucket folders; per-type material pages move into each work-type module).
 * Projects are told apart by work type × media (data/workTypes.js), derived from the legacy `type` for converted ones.
 *
 * Changes from legacy: report counts cover every status (legacy report: active + test only) and approved is matched
 * case-insensitively (legacy counted only lowercase 'approved', missing 'Approved' rows); a project that has
 * applications or folders can't be deleted (deactivate it instead) — legacy deleted it and left orphaned work;
 * deleting no longer calls studio.gts.ai (bucket annotation is not ported).
 */
const { ObjectId } = mongoose.Types;
export { PROJECT_STATUSES };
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
    folders().aggregate([{ $match: { projectId: { $in: ids }, deletedAt: null } }, { $group: { _id: '$projectId', n: { $sum: 1 } } }]).toArray(),
  ]);
  const map = new Map(apps.map((a) => [String(a._id), { applied: a.applied, approved: a.approved, pending: a.pending }]));
  for (const f of dirs) map.set(String(f._id), { ...(map.get(String(f._id)) || {}), folders: f.n });
  return map;
}

// GET /api/admin/projects/options
export const options = (req, res) => res.json({ ...workTypeOptions(), statuses: PROJECT_STATUSES });

// GET /api/admin/projects — ?status=live|active|test|inactive &workType= &media= &q= (name, unique id, legacy id)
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

// POST /api/admin/projects/:id/status { status } — legacy activeProject / inActiveProject (+ test)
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

// DELETE /api/admin/projects/:id — legacy delete(), refused while work is attached
export const remove = asyncHandler(async (req, res) => {
  const p = await findProject(req.params.id);
  const [apps, dirs] = await Promise.all([ProjectApplication.countDocuments({ projectId: p._id }), folders().countDocuments({ projectId: p._id, deletedAt: null })]);
  if (apps || dirs) {
    const parts = [apps && `${apps} application${apps === 1 ? '' : 's'}`, dirs && `${dirs} folder${dirs === 1 ? '' : 's'}`].filter(Boolean).join(' and ');
    throw new ApiError(409, `This project has ${parts}, so it can't be deleted. Deactivate it instead.`);
  }
  await Promise.all([ProjectQuestion.deleteMany({ projectId: p._id }), ProjectRemark.deleteMany({ projectId: p._id }), p.deleteOne()]);
  res.json({ message: `${plainText(p.name)} has been deleted` });
});

/* ───────────── Create / edit (legacy ProjectInstructionController store / edit / update + ProjectService) ─────────────
 * Fixed: legacy update gave the project a NEW unique_id on every save (shared links and the user pages broke) and
 * ignored question / rejection-reason edits (that code was commented out); legacy stored the editor HTML raw. Now the
 * unique id is set once, questions and reasons are synced, and every text is sanitized (projectHtml) on save.
 * Not ported: the "Email" / "Phone Number" notification lists (legacy never sent to them: email commented out, SMS used a
 * hard-coded third-party key) and video_size (unused) — existing values are kept on the document. */

const UNIQUE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/** Legacy Str::random(20). */
const randomId = (n = 20) => Array.from(crypto.randomBytes(n), (b) => UNIQUE_CHARS[b % UNIQUE_CHARS.length]).join('');
const folderKey = () => randomId(10);

/** How a test user is stored in project.testUsers: legacy id (live-site format) or, for new-app users, their ObjectId. */
const testUserKey = (u) => (u.legacyId != null ? String(u.legacyId) : String(u._id));
const userOption = (u) => ({ value: String(u._id), label: `${u.name || '(no name)'} · ${u.email}` });

async function usersFromKeys(raw) {
  const keys = csv(raw);
  const legacy = keys.filter((k) => /^\d+$/.test(k)).map(Number);
  const ids = keys.filter((k) => /^[a-f\d]{24}$/i.test(k)).map((k) => new ObjectId(k));
  if (!legacy.length && !ids.length) return [];
  return User.find({ $or: [{ legacyId: { $in: legacy } }, { _id: { $in: ids } }] }, { name: 1, email: 1, legacyId: 1 }).lean();
}

const fieldError = (errors) => {
  const [first] = Object.values(errors);
  return new ApiError(422, first[0], errors);
};

// GET /api/admin/projects/form-options — everything the create / edit form offers
export const formOptions = asyncHandler(async (req, res) => {
  const [assessments, teams] = await Promise.all([
    Assessment.find({}, { name: 1, type: 1 }).sort({ name: 1 }).lean(),
    QcTeam.find({}, { name: 1, members: 1 }).sort({ nameKey: 1 }).lean(),
  ]);
  res.json({
    ...workTypeOptions(),
    statuses: PROJECT_STATUSES,
    questionTypes: QUESTION_TYPES,
    countries: COUNTRIES,
    assessments: assessments.map((a) => ({ value: String(a._id), label: plainText(a.name), type: a.type || null })),
    qcTeams: teams.map((t) => ({ value: String(t._id), label: `${t.name} · ${t.members.length} member${t.members.length === 1 ? '' : 's'}` })),
  });
});

// GET /api/admin/projects/users?q=text | ?ids=a,b — test-user picker (search by name / email)
export const searchUsers = asyncHandler(async (req, res) => {
  const ids = csv(req.query.ids).filter((x) => ObjectId.isValid(x)).slice(0, 500);
  if (ids.length) return res.json({ users: (await User.find({ _id: { $in: ids } }, { name: 1, email: 1 }).lean()).map(userOption) });
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (q.length < 2) return res.json({ users: [] });
  const re = new RegExp(escapeRegex(q), 'i');
  const users = await User.find({ $or: [{ name: re }, { email: re }], roles: { $ne: 'admin' } }, { name: 1, email: 1 }).sort({ name: 1 }).limit(20).lean();
  res.json({ users: users.map(userOption) });
});

// GET /api/admin/projects/:id — the form's data + a few facts about the project
export const show = asyncHandler(async (req, res) => {
  const p = (await findProject(req.params.id)).toObject();
  const wt = workTypeOf(p);
  const [questions, remarks, testUsers, stats, assessment, teams] = await Promise.all([
    ProjectQuestion.find({ projectId: p._id }).sort({ createdAt: 1, _id: 1 }).lean(),
    ProjectRemark.find({ projectId: p._id }).sort({ createdAt: 1, _id: 1 }).lean(),
    usersFromKeys(p.testUsers),
    statsFor([p._id]),
    p.assessmentId ? Assessment.findById(p.assessmentId, { name: 1 }).lean() : null,
    p.qcTeamIds?.length ? QcTeam.find({ _id: { $in: p.qcTeamIds } }, { name: 1, members: 1 }).sort({ nameKey: 1 }).lean() : [],
  ]);
  const countries = csv(p.country);
  const data = phpData(p.data);
  const module = WORK_TYPES.find((w) => w.value === wt.workType);
  res.json({
    project: {
      workType: wt.workType,
      media: wt.media,
      name: plainText(p.name),
      status: PROJECT_STATUSES.includes(p.status) ? p.status : 'inactive',
      price: p.price ?? '',
      shortDescription: plainText(p.shortDescription),
      description: p.description || '',
      termAndCondition: p.termAndCondition || '',
      consentForm: p.consentForm || '',
      allCountries: !countries.length || countries.some((c) => c.toLowerCase() === 'all'),
      countries: countries.filter((c) => COUNTRIES.includes(c)),
      testUsers: testUsers.map((u) => String(u._id)),
      assessmentId: p.assessmentId ? String(p.assessmentId) : '',
      autoApprove: String(data.auto_approve_project) === '1',
      phoneVerification: Number(p.phoneVerification) === 1,
      questions: questions.map((q) => ({ id: String(q._id), question: plainText(q.question), questionType: QUESTION_TYPES.includes(q.questionType) ? q.questionType : 'text' })),
      remarks: remarks.map((r) => ({ id: String(r._id), remark: plainText(r.remark) })),
      folders: Array.isArray(p.options?.folders) ? p.options.folders.map(({ repeatable, maxCopies, ...f }) => f) : [],
      ...folderSettings(p),
      qcTeamIds: teams.map((t) => String(t._id)),
    },
    testUserOptions: testUsers.map(userOption),
    meta: {
      id: String(p._id),
      legacyId: p.legacyId ?? null,
      legacyType: p.type || null,
      uniqueId: p.uniqueId || null,
      typeLabel: workTypeLabel(p),
      moduleBuilt: Boolean(module?.built),
      // test users stored on the project that no longer exist (deleted on the live site)
      missingTestUsers: csv(p.testUsers).length - testUsers.length,
      assessmentName: assessment ? plainText(assessment.name) : null,
      qcTeams: teams.map((t) => ({ id: String(t._id), name: t.name, members: t.members.length })),
      // read-only project page: the stored HTML, sanitized for display (legacy rows were saved raw)
      html: { description: projectHtml(p.description || ''), terms: projectHtml(p.termAndCondition || ''), consent: projectHtml(p.consentForm || '') },
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      ...(stats.get(String(p._id)) || {}),
    },
  });
});

/** Cross-field checks + the document fields shared by create and update. */
async function projectFields(body, { workType, media }) {
  const errors = {};
  const module = WORK_TYPES.find((w) => w.value === workType);
  if (media.some((m) => !module.media.includes(m))) errors.media = [`${module.label} projects can’t use this media.`];
  if (media.length > module.maxMedia) errors.media = [`${module.label} projects take ${module.maxMedia === 1 ? 'one media' : `at most ${module.maxMedia} media`}.`];
  body.folders.forEach((f, i) => {
    if (f.media.some((m) => !media.includes(m))) errors[`folders.${i}.media`] = ['A folder can only take the project’s media.'];
  });
  const teamIds = [...new Set(body.qcTeamIds || [])];
  const [users, assessment, teamCount] = await Promise.all([
    body.testUsers.length ? User.find({ _id: { $in: body.testUsers } }, { legacyId: 1 }).lean() : [],
    body.assessmentId ? Assessment.exists({ _id: body.assessmentId }) : true,
    teamIds.length ? QcTeam.countDocuments({ _id: { $in: teamIds } }) : 0,
  ]);
  if (teamCount !== teamIds.length) errors.qcTeamIds = ['A selected QC team no longer exists.'];
  if (users.length !== new Set(body.testUsers).size) errors.testUsers = ['A selected test user no longer exists.'];
  if (!assessment) errors.assessmentId = ['The selected assessment no longer exists.'];
  if (Object.keys(errors).length) throw fieldError(errors);

  const byId = new Map(users.map((u) => [String(u._id), u]));
  return {
    name: body.name,
    status: body.status,
    price: body.price,
    shortDescription: body.shortDescription,
    description: projectHtml(body.description),
    termAndCondition: projectHtml(body.termAndCondition),
    consentForm: projectHtml(body.consentForm),
    country: body.allCountries ? 'all' : body.countries.join(','),
    testUsers: body.testUsers.map((id) => testUserKey(byId.get(id))).join(','),
    assessmentId: body.assessmentId ? new ObjectId(body.assessmentId) : undefined,
    phoneVerification: body.phoneVerification ? 1 : 0,
    qcTeamIds: teamIds.map((t) => new ObjectId(t)),
  };
}

/** Work settings per module: Read Aloud → options.readAloud (services/readAloudSettings.js); Collection → sets + sub-folders. */
const modeOptions = (b) => (b.workType === 'read-aloud' ? readAloudOptions(b) : collectionOptions(b));
const readAloudOptions = (b) => ({
  payUnit: b.payUnit,
  readAloud: {
    promptMode: b.promptMode,
    batchSize: b.batchSize,
    maxBatches: b.promptMode === 'pool' ? b.maxBatches : 0,
    sampleRate: b.sampleRate,
    minSeconds: b.minSeconds,
    maxSeconds: b.maxSeconds,
  },
});
/** Sets + sub-folders setup (options.setup; setupOf() also reads projects saved before it existed). */
const collectionOptions = (b) => ({
  payUnit: b.payUnit,
  setup: {
    startSets: b.startSets,
    workerSets: b.workerSets,
    maxSets: b.workerSets ? b.maxSets : 0,
    workerSubfolders: b.workerSubfolders,
    maxSubfolders: b.workerSubfolders ? b.maxSubfolders : 0,
  },
});

/** The setup of a saved project, for the form and the project page. */
const folderSettings = (p) => (workTypeOf(p).workType === 'read-aloud' ? readAloudOf(p) : { ...setupOf(p), payUnit: payUnitOf(p) });

/** Parts with stable keys (kept from the saved list so uploaded files stay linked to their part). */
function withFolderKeys(folders, saved = []) {
  const known = new Set(saved.map((f) => f.key));
  return folders.map((f) => ({ ...f, key: f.key && known.has(f.key) ? f.key : folderKey() }));
}

/** Legacy updateOrCreateQuestions / Remarks (commented out in legacy): update kept rows, add new, delete removed. */
async function syncRows(Model, projectId, rows, field) {
  const existing = await Model.find({ projectId }, { _id: 1 }).lean();
  const ids = new Set(existing.map((r) => String(r._id)));
  const keep = rows.filter((r) => r.id && ids.has(r.id));
  const ops = [
    ...keep.map((r) => ({ updateOne: { filter: { _id: new ObjectId(r.id) }, update: { $set: field(r) } } })),
    ...rows.filter((r) => !(r.id && ids.has(r.id))).map((r) => ({ insertOne: { document: { projectId, ...field(r), createdAt: new Date(), updatedAt: new Date() } } })),
  ];
  const keepIds = new Set(keep.map((r) => r.id));
  const removed = existing.filter((r) => !keepIds.has(String(r._id))).map((r) => r._id);
  if (removed.length) ops.push({ deleteMany: { filter: { _id: { $in: removed } } } }); // registration answers are kept
  if (ops.length) await Model.bulkWrite(ops, { ordered: true });
}
const syncQuestions = (projectId, rows) => syncRows(ProjectQuestion, projectId, rows, (r) => ({ question: r.question, questionType: r.questionType, updatedAt: new Date() }));
const syncRemarks = (projectId, rows) => syncRows(ProjectRemark, projectId, rows, (r) => ({ remark: r.remark, updatedAt: new Date() }));

/**
 * Read Aloud: the prompt mode can't change once batches exist (their prompts were handed out under the old mode), and the
 * prompt media (text ↔ image) can't change once there are prompts.
 */
async function assertReadAloudChange(p, body, current) {
  const errors = {};
  const batches = await folders().countDocuments({ projectId: p._id, deletedAt: null });
  if (readAloudOf(p).promptMode !== body.promptMode && batches) errors.promptMode = ['Workers already have batches in this project, so the way prompts are given out can’t change.'];
  if (body.media.join() !== current.media.join()) {
    const db = mongoose.connection.db;
    const prompts = batches || (await db.collection('textModels').countDocuments({ projectId: p._id })) || (await db.collection('images').countDocuments({ projectId: p._id, prompt: true }));
    if (prompts) errors.media = ['This project already has prompts, so its media can’t change.'];
  }
  if (Object.keys(errors).length) throw fieldError(errors);
}

// POST /api/admin/projects — legacy store()
export const create = asyncHandler(async (req, res) => {
  const body = req.body;
  const module = WORK_TYPES.find((w) => w.value === body.workType);
  if (!module.built) throw fieldError({ workType: [`${module.label} projects can’t be created yet: their module is still being built.`] });
  const fields = await projectFields(body, body);
  const p = await Project.create({
    ...fields,
    userId: req.user._id,
    uniqueId: randomId(),
    default: false,
    workType: body.workType,
    media: body.media,
    type: legacyTypeFor(body.workType, body.media),
    options: { folders: body.workType === 'collection' ? withFolderKeys(body.folders) : [], ...modeOptions(body) },
    data: { auto_approve_project: body.autoApprove ? '1' : '0' },
  });
  await Promise.all([syncQuestions(p._id, body.questions), syncRemarks(p._id, body.remarks)]);
  res.status(201).json({ message: `${p.name} has been created`, id: String(p._id), uniqueId: p.uniqueId });
});

// PUT /api/admin/projects/:id — legacy update(); the unique id never changes
export const update = asyncHandler(async (req, res) => {
  const body = req.body;
  const p = await findProject(req.params.id);
  const current = workTypeOf(p.toObject());
  if (body.workType !== current.workType) throw fieldError({ workType: ['The work type can’t be changed after the project is created.'] });
  const module = WORK_TYPES.find((w) => w.value === current.workType);
  // modules not built yet: their media and options stay as they are (the form shows them read-only)
  const media = module.built ? body.media : current.media;
  const fields = await projectFields(module.built ? body : { ...body, folders: [] }, { workType: current.workType, media });
  const { assessmentId, ...rest } = fields;
  const teamsBefore = (p.qcTeamIds || []).map(String).sort().join(); // before set(): a removed team moves its folders
  p.set(rest);
  p.assessmentId = assessmentId; // undefined clears it
  p.data = { ...phpData(p.data), auto_approve_project: body.autoApprove ? '1' : '0' };
  if (module.built && current.workType === 'read-aloud') await assertReadAloudChange(p, body, current);
  if (module.built) {
    p.workType = current.workType;
    p.media = media;
    p.type = legacyTypeFor(current.workType, media);
    p.options = { ...(p.options || {}), folders: current.workType === 'collection' ? withFolderKeys(body.folders, p.options?.folders) : [], ...modeOptions({ ...body, workType: current.workType }) };
    p.markModified('options');
  }
  p.markModified('data');
  await p.save();
  await Promise.all([syncQuestions(p._id, body.questions), syncRemarks(p._id, body.remarks)]);
  // a team taken off: folders it was given move to the remaining teams' members
  const moved = teamsBefore !== rest.qcTeamIds.map(String).sort().join() ? await reshareProjects([p._id]) : 0;
  res.json({ message: `${p.name} has been saved${moved ? `. ${moved} folder${moved === 1 ? '' : 's'} moved to the new QC teams` : ''}`, id: String(p._id), uniqueId: p.uniqueId });
});
