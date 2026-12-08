import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import multer from 'multer';
import exifr from 'exifr';
import { ProjectApplication, ProjectRemark } from '../models/Project.js';
import { Folder, FILE_STORES, STORE_LIST, FILE_STATUS, STATUS_OF_KEY, isLockedFolder } from '../models/Collection.js';
import { MEDIA, COLLECTION_LIMITS, workTypeOf, workTypeLabel } from '../data/workTypes.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { plainText, projectHtml } from '../utils/html.js';
import { isGranted } from '../utils/projectPermissions.js';
import { sniffFile, ACCEPT } from '../utils/fileSniff.js';
import { tableQuery } from '../utils/tableQuery.js';
import { signFileLink, verifyFileLink } from '../utils/signedLinks.js';
import { collectionKey, store, remove, locate, legacyFileUrl, TMP_ROOT } from '../services/collectionStorage.js';
import { findProject, myApplication, fillTerms, signedContract, hasConsent } from './projects.controller.js';
import { autoAssignFolder } from '../services/qcAssign.js';
import { priceFolders, priceView, workerRates, priceOf } from '../services/folderPricing.js';

/** What a worker sees of a folder's price: the amount (paid or current), never the admin's notes or source. */
const workerPrice = (f, price) => {
  const v = priceView(f, price);
  return { amount: v.amount, paid: v.paid };
};

/**
 * Collection work area (user side) — replaces legacy ImagesFolderController, ImagesVideoFolderController,
 * DocumentFolderController, ImagesController (+ video / document uploads): /folder/{project}, /videos-folder/{project}, …
 * API /api/account/work/collection/:projectId (projectId = project uniqueId, never its name).
 *
 * Folders: the admin defines them per project (project.options.folders). Fixed folders are created once per worker the
 * first time they open the work area; "repeatable" ones are copies the worker adds (legacy COCO: one folder per person).
 * Legacy projects without admin-defined folders keep the legacy behaviour: the worker creates their own folders.
 * Legacy worker folders are matched to a fixed folder by name ("<user name>-<folder name>"), else listed as they are.
 *
 * Fixed legacy bugs: every query is scoped to the signed-in worker (legacy deleted / opened any folder or file by id);
 * the file status is set by the server (legacy took 'Pending' from the request, so a worker could post 'active');
 * folder names are unique per worker + project (legacy: across all users); the worker can't change a folder's status
 * (legacy update() took it from the request); files are checked by their bytes, not the browser's MIME type.
 */
const PAGE = 48;
const MB = 1024 * 1024;
const ownTemplateKey = '_own';
// legacy Dropzone limits: images 30 MB, videos 4 GB (capped to the new app's per-file maximum)
const LEGACY_SIZE_MB = { image: 30, video: COLLECTION_LIMITS.maxSizeMb, audio: 100, document: 25 };

export const mediaLabel = (m) => MEDIA.find((x) => x.value === m)?.label || m;

/** The project, checked: a Collection project the worker is approved for. */
async function access(req) {
  const p = await findProject(req.params.projectId);
  const { workType, media } = workTypeOf(p);
  if (workType !== 'collection') throw new ApiError(404, 'This project has no upload area.');
  if (!isGranted(req.user.projectPermission, p)) throw new ApiError(403, 'You don’t have access to this project yet. Apply and wait for approval.');
  const project = { ...p, media: media.filter((m) => m !== 'text') };
  return { p: project, templates: templatesOf(project) };
}

/** Admin-defined folders, or the legacy "make your own folders" for projects that have none. */
export function templatesOf(p) {
  const defined = Array.isArray(p.options?.folders) ? p.options.folders.filter((f) => f?.key) : [];
  if (defined.length) return defined;
  return [
    {
      key: ownTemplateKey,
      name: 'Folder',
      media: p.media,
      minFiles: 0,
      maxFiles: COLLECTION_LIMITS.maxFiles,
      maxSizeMb: Math.max(...p.media.map((m) => LEGACY_SIZE_MB[m] || 25)),
      instructions: '',
      repeatable: true,
      maxCopies: 0,
      implicit: true,
    },
  ];
}

/** Upload rules of a worker folder: its project folder's, or the legacy ones for folders made before folders were defined. */
export function rulesOf(folder, templates, p) {
  const t = templates.find((x) => x.key === folder.templateKey);
  if (t) return t;
  return { key: null, name: folder.name, media: p.media, minFiles: 0, maxFiles: COLLECTION_LIMITS.maxFiles, maxSizeMb: Math.max(...p.media.map((m) => LEGACY_SIZE_MB[m] || 25)), instructions: '', repeatable: true, maxCopies: 0 };
}

const myFolders = (userId, projectId) => Folder.find({ userId, projectId, deletedAt: null }).sort({ createdAt: 1, _id: 1 }).lean();

/** Creates the fixed folders this worker doesn't have yet (legacy: 4 hard-coded folders made on approval). */
async function ensureFolders(p, templates, user) {
  let folders = await myFolders(user._id, p._id);
  const fixed = templates.filter((t) => !t.repeatable);
  let changed = false;
  for (const t of fixed) {
    if (folders.some((f) => f.slot === t.key)) continue;
    const name = t.name.toLowerCase();
    const legacy = folders.find((f) => !f.templateKey && (f.name?.toLowerCase() === name || f.name?.toLowerCase().endsWith(`-${name}`)));
    try {
      if (legacy) await Folder.updateOne({ _id: legacy._id, templateKey: { $in: [null] } }, { $set: { templateKey: t.key, slot: t.key } });
      else await Folder.create({ name: t.name, userId: user._id, projectId: p._id, templateKey: t.key, slot: t.key });
    } catch (err) {
      if (err?.code !== 11000) throw err; // opened twice at once: the other request made it
    }
    changed = true;
  }
  if (changed) folders = await myFolders(user._id, p._id);
  return folders;
}

/** { "<folderId>": { total, review, accepted, rejected, discarded } } over images, videos and documents. */
export async function countFiles(folderIds) {
  const out = {};
  if (!folderIds.length) return out;
  const rows = await Promise.all(
    STORE_LIST.map(({ model }) => model.aggregate([{ $match: { folderId: { $in: folderIds } } }, { $group: { _id: { f: '$folderId', s: '$status' }, n: { $sum: 1 } } }]))
  );
  for (const r of rows.flat()) {
    const c = (out[String(r._id.f)] ??= { total: 0, review: 0, accepted: 0, rejected: 0, discarded: 0 });
    c.total += r.n;
    const key = FILE_STATUS[r._id.s]?.key;
    if (key) c[key] += r.n;
  }
  return out;
}

export const FOLDER_STATUS_LABEL = { in_progress: 'In progress', 'In QC': 'In review', complete: 'Complete', paid: 'Paid', active: 'Active' };

export function folderView(f, templates, p, counts) {
  const rules = rulesOf(f, templates, p);
  const c = counts[String(f._id)] || { total: 0, review: 0, accepted: 0, rejected: 0, discarded: 0 };
  const locked = isLockedFolder(f);
  return {
    id: String(f._id),
    name: plainText(f.name || 'Folder'),
    templateKey: f.templateKey || null,
    own: !f.slot, // a copy the worker made (or a legacy folder): they can rename / delete it
    status: Number(f.isFrozen) === 1 ? 'frozen' : f.status || 'in_progress',
    statusLabel: Number(f.isFrozen) === 1 ? 'Frozen' : FOLDER_STATUS_LABEL[f.status] || plainText(String(f.status || 'In progress').replace(/_/g, ' ')),
    locked,
    rules: {
      name: plainText(rules.name),
      media: rules.media,
      minFiles: Number(rules.minFiles) || 0,
      maxFiles: Number(rules.maxFiles) || COLLECTION_LIMITS.maxFiles,
      maxSizeMb: Number(rules.maxSizeMb) || 20,
      instructions: plainText(rules.instructions || ''),
      accept: rules.media.flatMap((m) => ACCEPT[m] || []).join(','),
    },
    counts: c,
    createdAt: f.createdAt,
  };
}

// applicants sign it when applying; this is the fallback for those who applied before that (or were granted by an admin)
const consentRequired = (p) => hasConsent(p);

async function consentState(p, user) {
  const application = await myApplication(user._id, p._id);
  return { required: consentRequired(p), signed: Boolean(application?.appliedForm), application };
}

async function requireConsent(p, user) {
  const c = await consentState(p, user);
  if (c.required && !c.signed) throw new ApiError(403, 'Sign the project’s consent form before uploading.');
}

// GET /api/account/work/collection/:projectId — the work area: project, consent, folders with counts
export const home = asyncHandler(async (req, res) => {
  const { p, templates } = await access(req);
  const [folders, consent] = await Promise.all([ensureFolders(p, templates, req.user), consentState(p, req.user)]);
  const counts = await countFiles(folders.map((f) => f._id));
  const prices = await priceFolders(p, folders);
  const views = folders.map((f) => ({ ...folderView(f, templates, p, counts), price: workerPrice(f, prices.get(String(f._id))) }));
  // the price a NEW folder of this worker gets (their negotiated rate, else the project price) — shown before they upload
  const yourPrice = priceOf({ userId: req.user._id }, p, await workerRates(p._id, [req.user._id])).amount;
  // fixed folders first, in the admin's order; then each template's copies; then legacy folders, newest first
  const order = new Map(templates.map((t, i) => [t.key, i]));
  views.sort((a, b) => {
    const ia = order.has(a.templateKey) ? order.get(a.templateKey) : 1e6;
    const ib = order.has(b.templateKey) ? order.get(b.templateKey) : 1e6;
    if (ia !== ib) return ia - ib;
    if (!a.own && b.own) return -1;
    if (a.own && !b.own) return 1;
    return ia === 1e6 ? new Date(b.createdAt) - new Date(a.createdAt) : new Date(a.createdAt) - new Date(b.createdAt);
  });
  const totals = views.reduce((t, f) => ({ total: t.total + f.counts.total, review: t.review + f.counts.review, accepted: t.accepted + f.counts.accepted, rejected: t.rejected + f.counts.rejected }), { total: 0, review: 0, accepted: 0, rejected: 0 });
  res.json({
    project: {
      uniqueId: p.uniqueId,
      name: plainText(p.name),
      typeLabel: workTypeLabel(p),
      media: p.media.map((m) => ({ value: m, label: mediaLabel(m) })),
      price: yourPrice ?? 0,
      status: p.status,
      shortDescription: plainText(p.shortDescription || ''),
      description: projectHtml(p.description),
    },
    consent: { required: consent.required, signed: consent.signed },
    templates: templates
      .filter((t) => t.repeatable)
      .map((t) => {
        const copies = folders.filter((f) => (t.implicit ? !f.slot && (!f.templateKey || f.templateKey === t.key) : f.templateKey === t.key)).length;
        const maxCopies = Number(t.maxCopies) || 0;
        return { key: t.key, name: t.implicit ? null : plainText(t.name), instructions: plainText(t.instructions || ''), media: t.media, copies, maxCopies, canAdd: !maxCopies || copies < maxCopies };
      }),
    folders: views,
    totals,
  });
});

// GET …/consent — the consent form with the worker's details filled in
export const consentForm = asyncHandler(async (req, res) => {
  const { p } = await access(req);
  if (!consentRequired(p)) throw new ApiError(404, 'This project has no consent form.');
  res.json({ html: fillTerms(p, req.user, new Date(), p.consentForm) });
});

// POST …/consent { accept, signature } — legacy consentForm(): stored on the application (`appliedForm`).
// Legacy also set the application to Approved from this request (a user could approve themselves); not ported.
export const signConsent = asyncHandler(async (req, res) => {
  const { p } = await access(req);
  if (!consentRequired(p)) throw new ApiError(404, 'This project has no consent form.');
  const { application } = await consentState(p, req.user);
  if (application?.appliedForm) throw new ApiError(409, 'You have already signed the consent form.');
  const appliedForm = signedContract(p, req.user, req.body, p.consentForm);
  if (application) {
    await ProjectApplication.updateOne({ _id: application._id, appliedForm: { $in: [null, ''] } }, { $set: { appliedForm, consentSignedAt: new Date() } });
  } else {
    // approved by an admin without an application (legacy admin grant): keep the signed copy on a new application row
    await ProjectApplication.create({ userId: req.user._id, projectId: p._id, status: 'Approved', appliedForm, consentSignedAt: new Date() });
  }
  res.json({ message: 'Consent form signed.' });
});

const cleanName = (raw) => plainText(String(raw ?? '')).replace(/\s+/g, ' ').trim();

async function nameTaken(user, p, name, exceptId) {
  const re = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  return Folder.exists({ userId: user._id, projectId: p._id, deletedAt: null, name: re, ...(exceptId ? { _id: { $ne: exceptId } } : {}) });
}

function validName(raw) {
  const name = cleanName(raw);
  if (!name) throw new ApiError(422, 'Give the folder a name.', { name: ['Give the folder a name.'] });
  if (name.length > 100) throw new ApiError(422, 'The folder name may not be greater than 100 characters.', { name: ['The folder name may not be greater than 100 characters.'] });
  return name;
}

// POST …/folders { templateKey, name } — add a copy of a repeatable folder (legacy store(): "Create folder")
export const createFolder = asyncHandler(async (req, res) => {
  const { p, templates } = await access(req);
  await requireConsent(p, req.user);
  const t = templates.find((x) => x.key === req.body?.templateKey && x.repeatable);
  if (!t) throw new ApiError(422, 'Workers can’t add folders of this kind.');
  const name = validName(req.body?.name);
  if (await nameTaken(req.user, p, name)) throw new ApiError(422, 'You already have a folder with this name.', { name: ['You already have a folder with this name.'] });
  const max = Number(t.maxCopies) || 0;
  if (max) {
    const copies = await Folder.countDocuments({ userId: req.user._id, projectId: p._id, deletedAt: null, templateKey: t.key });
    if (copies >= max) throw new ApiError(422, `You can add at most ${max} folders of this kind.`);
  }
  const f = await Folder.create({ name, userId: req.user._id, projectId: p._id, templateKey: t.key });
  res.status(201).json({ message: 'Folder created.', id: String(f._id) });
});

async function ownFolder(req, p) {
  const id = req.params.folderId;
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, 'Folder not found');
  const f = await Folder.findOne({ _id: id, userId: req.user._id, projectId: p._id, deletedAt: null }).lean();
  if (!f) throw new ApiError(404, 'Folder not found');
  return f;
}

// PATCH …/folders/:folderId { name } — rename one of the worker's own folders
export const renameFolder = asyncHandler(async (req, res) => {
  const { p } = await access(req);
  const f = await ownFolder(req, p);
  if (f.slot) throw new ApiError(422, 'This folder is set by the project and can’t be renamed.');
  if (isLockedFolder(f)) throw new ApiError(422, 'This folder is closed.');
  const name = validName(req.body?.name);
  if (await nameTaken(req.user, p, name, f._id)) throw new ApiError(422, 'You already have a folder with this name.', { name: ['You already have a folder with this name.'] });
  await Folder.updateOne({ _id: f._id }, { $set: { name } });
  res.json({ message: 'Folder renamed.' });
});

// DELETE …/folders/:folderId — legacy delete() (soft delete). Refused once QC accepted any of its files.
export const deleteFolder = asyncHandler(async (req, res) => {
  const { p } = await access(req);
  const f = await ownFolder(req, p);
  if (f.slot) throw new ApiError(422, 'This folder is set by the project and can’t be deleted.');
  if (isLockedFolder(f) || f.status === 'In QC') throw new ApiError(422, 'This folder is being reviewed or is closed, so it can’t be deleted.');
  const counts = (await countFiles([f._id]))[String(f._id)];
  if (counts?.accepted) throw new ApiError(422, 'This folder has accepted files, so it can’t be deleted.');
  for (const { model } of STORE_LIST) {
    const files = await model.find({ folderId: f._id, userId: req.user._id }, { storage: 1 }).lean();
    await model.deleteMany({ _id: { $in: files.map((x) => x._id) } });
    await Promise.all(files.map((x) => remove(x.storage).catch(() => {})));
  }
  await Folder.updateOne({ _id: f._id }, { $set: { deletedAt: new Date() } });
  res.json({ message: 'Folder deleted.' });
});

export function fileView(doc, store, folder, remarks) {
  const media = doc.media || (store.media === 'document' && (doc.type === 'audio' || /^audio\//.test(doc.mime || '')) ? 'audio' : store.media);
  const st = FILE_STATUS[doc.status] || { key: 'review', label: 'In review' };
  const rawUrl = doc[store.urlField];
  const legacyUrl = legacyFileUrl(rawUrl); // old bucket → current bucket (same keys)
  const src = doc.storage?.key ? signFileLink({ c: store.collection, id: String(doc._id) }) : legacyUrl || null;
  const download = doc.storage?.key ? signFileLink({ c: store.collection, id: String(doc._id), d: 1 }) : legacyUrl || null;
  let meta = doc.meta;
  if (typeof meta === 'string') {
    try {
      meta = JSON.parse(meta);
    } catch {
      meta = null;
    }
  }
  const feedback = [remarks.get(String(doc.remarkId)), plainText(doc.comment || '')].filter(Boolean).join(' — ');
  const name = plainText(doc.name && doc.name !== 'imageName' ? doc.name : decodeURIComponent(String(rawUrl || '').split('/').pop() || '') || 'File');
  return {
    id: String(doc._id),
    media,
    name,
    status: st.key,
    statusLabel: st.label,
    feedback: feedback || null,
    size: doc.size || null,
    mime: doc.mime || null,
    takenAt: meta?.clicked_at || null,
    camera: [meta?.make, meta?.model].filter(Boolean).join(' ') || null,
    width: meta?.width || null,
    height: meta?.height || null,
    src,
    download,
    canDelete: !isLockedFolder(folder) && ['Pending', 'inactive'].includes(doc.status),
    canReplace: !isLockedFolder(folder) && doc.status === 'inactive',
    reviewedAt: doc.reviewedAt || null,
    remarkId: doc.remarkId ? String(doc.remarkId) : null,
    comment: plainText(doc.comment || '') || null,
    createdAt: doc.createdAt,
  };
}

// GET …/folders/:folderId?status=all|review|accepted|rejected|discarded&page=1
export const showFolder = asyncHandler(async (req, res) => {
  const { p, templates } = await access(req);
  const f = await ownFolder(req, p);
  const status = STATUS_OF_KEY[req.query.status] || null;
  const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
  const match = { folderId: f._id, userId: req.user._id, ...(status ? { status } : {}) };
  const [first, ...rest] = STORE_LIST;
  const rows = await first.model.aggregate([
    { $match: match },
    { $addFields: { _store: first.collection } },
    ...rest.map((s) => ({ $unionWith: { coll: s.collection, pipeline: [{ $match: match }, { $addFields: { _store: s.collection } }] } })),
    { $sort: { createdAt: -1, _id: -1 } },
    { $skip: (page - 1) * PAGE },
    { $limit: PAGE + 1 },
  ]);
  const remarkIds = rows.map((r) => r.remarkId).filter(Boolean);
  const remarks = new Map((remarkIds.length ? await ProjectRemark.find({ _id: { $in: remarkIds } }, { remark: 1 }).lean() : []).map((r) => [String(r._id), plainText(r.remark)]));
  const counts = await countFiles([f._id]);
  res.json({
    project: { uniqueId: p.uniqueId, name: plainText(p.name), media: p.media.map((m) => ({ value: m, label: mediaLabel(m) })) },
    folder: { ...folderView(f, templates, p, counts), price: workerPrice(f, (await priceFolders(p, [f])).get(String(f._id))) },
    consent: await consentState(p, req.user).then((c) => ({ required: c.required, signed: c.signed })),
    files: rows.slice(0, PAGE).map((r) => fileView(r, STORE_LIST.find((s) => s.collection === r._store), f, remarks)),
    page,
    hasMore: rows.length > PAGE,
  });
});

// GET …/submissions?status&q&page&perPage — everything the worker sent in this project, with status and feedback
export const submissions = asyncHandler(async (req, res) => {
  const { p, templates } = await access(req);
  const t = tableQuery(req.query, { sortable: { createdAt: 'createdAt', name: 'name', status: 'status' }, defaultSort: 'createdAt' });
  const folders = await Folder.find({ userId: req.user._id, projectId: p._id, deletedAt: null }).lean();
  const byId = new Map(folders.map((f) => [String(f._id), f]));
  const status = STATUS_OF_KEY[req.query.status] || null;
  const match = { folderId: { $in: folders.map((f) => f._id) }, userId: req.user._id, ...(status ? { status } : {}), ...t.search(['name']) };
  const [first, ...rest] = STORE_LIST;
  const union = [{ $match: match }, { $addFields: { _store: first.collection } }, ...rest.map((s) => ({ $unionWith: { coll: s.collection, pipeline: [{ $match: match }, { $addFields: { _store: s.collection } }] } }))];
  const [out] = await first.model.aggregate([...union, { $facet: { rows: [{ $sort: t.sort }, { $skip: t.skip }, { $limit: t.limit }], total: [{ $count: 'n' }] } }]);
  const remarkIds = out.rows.map((r) => r.remarkId).filter(Boolean);
  const remarks = new Map((remarkIds.length ? await ProjectRemark.find({ _id: { $in: remarkIds } }, { remark: 1 }).lean() : []).map((r) => [String(r._id), plainText(r.remark)]));
  const rows = out.rows.map((r) => {
    const folder = byId.get(String(r.folderId));
    return { ...fileView(r, STORE_LIST.find((s) => s.collection === r._store), folder, remarks), folder: { id: String(folder._id), name: folderView(folder, templates, p, {}).name } };
  });
  res.json(t.result(rows, out.total[0]?.n || 0));
});

/** Runs multer for one file with this folder's size limit (written to server/storage/tmp). */
function receiveFile(req, res, maxBytes) {
  const upload = multer({
    storage: multer.diskStorage({ destination: TMP_ROOT, filename: (r, file, cb) => cb(null, `${Date.now()}_${crypto.randomBytes(8).toString('hex')}`) }),
    limits: { fileSize: maxBytes, files: 1, fields: 5 },
  }).single('file');
  return new Promise((resolve, reject) => upload(req, res, (err) => (err ? reject(err) : resolve(req.file))));
}

async function readMeta(file, media) {
  if (media !== 'image') return undefined;
  try {
    const x = await exifr.parse(file, { pick: ['DateTimeOriginal', 'CreateDate', 'Make', 'Model', 'ExifImageWidth', 'ExifImageHeight', 'ImageWidth', 'ImageHeight'] });
    if (!x) return undefined;
    const taken = x.DateTimeOriginal || x.CreateDate;
    const meta = {
      width: x.ExifImageWidth || x.ImageWidth || undefined,
      height: x.ExifImageHeight || x.ImageHeight || undefined,
      // legacy meta.clicked_at "YYYY-MM-DD HH:mm:ss" (camera local time)
      clicked_at: taken instanceof Date ? taken.toISOString().slice(0, 19).replace('T', ' ') : undefined,
      make: x.Make ? String(x.Make).trim().slice(0, 60) : undefined,
      model: x.Model ? String(x.Model).trim().slice(0, 60) : undefined,
    };
    Object.keys(meta).forEach((k) => meta[k] === undefined && delete meta[k]);
    return Object.keys(meta).length ? meta : undefined;
  } catch {
    return undefined;
  }
}

/** Files that count towards a folder's maximum: everything except rejected / discarded. */
async function liveFileCount(folderId, exceptId) {
  const n = await Promise.all(STORE_LIST.map(({ model }) => model.countDocuments({ folderId, status: { $nin: ['inactive', 'discard'] }, ...(exceptId ? { _id: { $ne: exceptId } } : {}) })));
  return n.reduce((a, b) => a + b, 0);
}

async function findOwnFile(user, id) {
  if (!mongoose.isValidObjectId(id)) return null;
  for (const s of STORE_LIST) {
    const doc = await s.model.findOne({ _id: id, userId: user._id }).lean();
    if (doc) return { doc, store: s };
  }
  return null;
}

// POST …/folders/:folderId/files (multipart: file, replaces?) — one file per request (the page uploads a queue)
export const uploadFile = asyncHandler(async (req, res) => {
  const { p, templates } = await access(req);
  const f = await ownFolder(req, p);
  if (isLockedFolder(f)) throw new ApiError(422, 'This folder is closed, so it takes no more files.');
  await requireConsent(p, req.user);
  const rules = rulesOf(f, templates, p);
  const maxSizeMb = Number(rules.maxSizeMb) || 20;

  let file;
  try {
    file = await receiveFile(req, res, maxSizeMb * MB);
  } catch (err) {
    if (err?.code === 'LIMIT_FILE_SIZE') throw new ApiError(422, `The file is larger than ${maxSizeMb} MB.`, { file: [`The file is larger than ${maxSizeMb} MB.`] });
    if (err instanceof multer.MulterError) throw new ApiError(422, 'Send one file at a time.', { file: ['Send one file at a time.'] });
    throw err;
  }
  if (!file) throw new ApiError(422, 'Choose a file to upload.', { file: ['Choose a file to upload.'] });
  const tmp = file.path;
  try {
    const kind = await sniffFile(tmp, file.originalname);
    const takes = rules.media.map(mediaLabel).join(' or ').toLowerCase();
    if (!kind) throw new ApiError(422, `This file type isn’t supported. This folder takes ${takes} files.`, { file: ['Unsupported file type.'] });
    if (!rules.media.includes(kind.media)) throw new ApiError(422, `This folder takes ${takes} files only.`, { file: [`This folder takes ${takes} files only.`] });

    let replaced = null;
    if (req.body?.replaces) {
      replaced = await findOwnFile(req.user, req.body.replaces);
      if (!replaced || String(replaced.doc.folderId) !== String(f._id) || replaced.doc.status !== 'inactive') {
        throw new ApiError(422, 'Only a rejected file of this folder can be replaced.');
      }
    }
    const max = Number(rules.maxFiles) || COLLECTION_LIMITS.maxFiles;
    if ((await liveFileCount(f._id)) >= max) throw new ApiError(422, `This folder is full: it takes at most ${max} file${max === 1 ? '' : 's'}.`);

    const meta = await readMeta(tmp, kind.media);
    const originalName = plainText(path.basename(String(file.originalname || `file.${kind.ext}`))).slice(0, 200) || `file.${kind.ext}`;
    const storage = await store(tmp, collectionKey(p.name, req.user.name, originalName), kind.mime);
    const target = FILE_STORES[kind.media];
    const doc = await target.model.create({
      name: originalName,
      userId: req.user._id,
      folderId: f._id,
      projectId: p._id,
      status: 'Pending', // always set here (legacy took it from the request)
      media: kind.media,
      mime: kind.mime,
      size: file.size,
      storage,
      ...(kind.media === 'audio' ? { type: 'audio' } : kind.media === 'document' ? { type: 'document' } : {}),
      ...(meta ? { meta } : {}),
    });
    // two uploads at once can both pass the check above: the later one gives way
    if ((await liveFileCount(f._id)) > max) {
      await target.model.deleteOne({ _id: doc._id });
      await remove(storage).catch(() => {});
      throw new ApiError(422, `This folder is full: it takes at most ${max} file${max === 1 ? '' : 's'}.`);
    }
    if (replaced) {
      await replaced.store.model.deleteOne({ _id: replaced.doc._id, status: 'inactive' });
      await remove(replaced.doc.storage).catch(() => {});
    }
    // new files reopen a finished folder: back to its reviewer if it has one (was always 'in_progress')
    if (f.status === 'complete' || f.status === 'active') await Folder.updateOne({ _id: f._id }, { $set: { status: f.qualityAssuranceId ? 'In QC' : 'in_progress' } });
    // no reviewer yet → the project's QC teams (services/qcAssign.js)
    if (!f.qualityAssuranceId) await autoAssignFolder(p, f._id);
    res.status(201).json({ message: 'File uploaded.', id: String(doc._id), media: kind.media });
  } finally {
    fs.promises.rm(tmp, { force: true }).catch(() => {});
  }
});

// DELETE …/files/:fileId — the worker's own file, while in review or rejected (legacy deleted any file by id)
export const deleteFile = asyncHandler(async (req, res) => {
  const { p } = await access(req);
  const found = await findOwnFile(req.user, req.params.fileId);
  if (!found) throw new ApiError(404, 'File not found');
  const f = await Folder.findOne({ _id: found.doc.folderId, userId: req.user._id, projectId: p._id, deletedAt: null }).lean();
  if (!f) throw new ApiError(404, 'File not found');
  if (isLockedFolder(f)) throw new ApiError(422, 'This folder is closed.');
  if (!['Pending', 'inactive'].includes(found.doc.status)) throw new ApiError(422, 'Accepted files can’t be deleted.');
  await found.store.model.deleteOne({ _id: found.doc._id });
  await remove(found.doc.storage).catch(() => {});
  res.json({ message: 'File deleted.' });
});

// GET /api/files/:token — signed link to a private file (no login: <img>/<video> can't send the token)
export const serveFile = asyncHandler(async (req, res) => {
  const link = verifyFileLink(req.params.token);
  if (!link) throw new ApiError(404, 'This link has expired. Reload the page.');
  const s = STORE_LIST.find((x) => x.collection === link.c);
  if (!s || !mongoose.isValidObjectId(link.id)) throw new ApiError(404, 'File not found');
  const doc = await s.model.findById(link.id, { storage: 1, mime: 1, name: 1 }).lean();
  if (!doc?.storage?.key) throw new ApiError(404, 'File not found');
  const where = await locate(doc.storage, { download: Boolean(link.d), filename: doc.name, mime: doc.mime });
  if (where.redirect) return res.redirect(302, where.redirect);
  res.set({
    'Content-Type': doc.mime || 'application/octet-stream',
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "sandbox; default-src 'none'",
    'Content-Disposition': `${link.d ? 'attachment' : 'inline'}; filename="${String(doc.name || 'file').replace(/[^\w.-]+/g, '_')}"`,
  });
  res.sendFile(where.file, (err) => {
    if (err && !res.headersSent) res.status(err.statusCode || 404).json({ error: 'File not found' });
  });
});
