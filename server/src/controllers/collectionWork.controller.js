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
import { Recording } from '../models/ReadAloud.js';
import { priceFolders, priceView, workerRates, priceOf, payUnitOf, fileMoney, filePriceOf } from '../services/folderPricing.js';
import { OTHER_PART, partsOf, setupOf, partOfFile, partMatch } from '../services/collectionParts.js';

export { OTHER_PART, partsOf, setupOf, partOfFile, partMatch };

/** What a worker sees of a folder's price: the amount (paid or current), never the admin's notes or source. */
const workerPrice = (f, price) => {
  const v = priceView(f, price);
  return { amount: v.amount, paid: v.paid };
};

/**
 * Prices as the worker sees them. Per set: each set's price. Per file: each set's paid / owed files and the price per file of
 * each sub-folder (for this worker), never sources or notes. Returns { unit, view(folder, folderView) → folderView with prices }.
 */
async function workerPricing(p, folders, userId) {
  if (payUnitOf(p) === 'file') {
    const rates = await workerRates(p._id, [userId]);
    const m = await fileMoney(p, folders, rates);
    return {
      unit: 'file',
      rates,
      view: (f, v) => {
        const x = m.get(String(f._id));
        const parts = partsOf(p, f);
        return {
          ...v,
          price: { unit: 'file', paidFiles: x.paidFiles, paidAmount: x.paidAmount, owedFiles: x.owedFiles, owed: x.owed },
          parts: v.parts.map((part) => ({ ...part, price: filePriceOf(parts.find((y) => y.key === part.key), userId, p, rates).amount })),
        };
      },
    };
  }
  const prices = await priceFolders(p, folders);
  return { unit: 'set', view: (f, v) => ({ ...v, price: workerPrice(f, prices.get(String(f._id))) }) };
}

/**
 * Collection work area (user side) — replaces legacy ImagesFolderController, ImagesVideoFolderController,
 * DocumentFolderController, ImagesController (+ video / document uploads): /folder/{project}, /videos-folder/{project}, …
 * API /api/account/work/collection/:projectId (projectId = project uniqueId, never its name).
 *
 * Folders (user decisions 2026-12-08): a ROOT folder ("Set 1", "Set 2"…) is ONE unit of work (e.g. one person photographed) —
 * reviewed, completed and paid as a whole. Inside it are SUB-FOLDERS ("Selfie", "Historical", "Latest"): the admin's list,
 * the same in every set (project.options.folders = [{ key, name, media, min/max files, size, instructions }]), plus the ones a
 * worker adds to a set (folder.subfolders, when the project allows it). Each file stores its sub-folder key (`part`).
 * project.options.setup (setupOf): startSets = sets every worker gets on first open; workerSets + maxSets = workers create
 * more (total limit, 0 = none); workerSubfolders + maxSubfolders = workers add sub-folders (limit per set, 0 = none).
 * A set with no sub-folders is a plain folder of files (one implicit part). Legacy projects = workers make plain folders.
 *
 * Fixed legacy bugs: every query is scoped to the signed-in worker (legacy deleted / opened any folder or file by id);
 * the file status is set by the server (legacy took 'Pending' from the request, so a worker could post 'active');
 * folder names are unique per worker + project (legacy: across all users); the worker can't change a folder's status
 * (legacy update() took it from the request); files are checked by their bytes, not the browser's MIME type.
 */
const PAGE = 48;
const MB = 1024 * 1024;
export const mediaLabel = (m) => MEDIA.find((x) => x.value === m)?.label || m;

/** The project, checked: a Collection project the worker is approved for. */
async function access(req, workTypes = ['collection']) {
  const p = await findProject(req.params.projectId);
  const { workType, media } = workTypeOf(p);
  if (!workTypes.includes(workType)) throw new ApiError(404, 'This project has no upload area.');
  if (!isGranted(req.user.projectPermission, p)) throw new ApiError(403, 'You don’t have access to this project yet. Apply and wait for approval.');
  return { p: { ...p, media: media.filter((m) => m !== 'text') } };
}

const myFolders = (userId, projectId) => Folder.find({ userId, projectId, deletedAt: null }).sort({ createdAt: 1, _id: 1 }).lean();
const setSlot = (i) => `set-${i}`; // the starting sets: unique per worker + project, so opening twice can't double them

/**
 * The sets every worker starts with ("Set 1" … "Set N"), made the first time they open the project. A worker who already
 * works in the project with folders of their own (legacy, or made before the setup changed) gets none.
 */
async function ensureFolders(p, user) {
  const folders = await myFolders(user._id, p._id);
  const { startSets } = setupOf(p);
  if (!startSets) return folders;
  if (folders.length && !folders.some((f) => f.slot)) return folders;
  const missing = Array.from({ length: startSets }, (_, i) => i + 1).filter((i) => !folders.some((f) => f.slot === setSlot(i)));
  if (!missing.length) return folders;
  for (const i of missing) {
    try {
      await Folder.create({ name: `Set ${i}`, userId: user._id, projectId: p._id, slot: setSlot(i) });
    } catch (err) {
      if (err?.code !== 11000) throw err; // opened twice at once: the other request made it
    }
  }
  return myFolders(user._id, p._id);
}

const blankCounts = () => ({ total: 0, review: 0, accepted: 0, rejected: 0, discarded: 0 });
const COUNT_KEYS = ['total', 'review', 'accepted', 'rejected', 'discarded'];

/** { "<folderId>": { total, review, accepted, rejected, discarded, byPart: { "<stored part or ''>": counts } } }. */
export async function countFiles(folderIds) {
  const out = {};
  if (!folderIds.length) return out;
  const rows = await Promise.all(
    STORE_LIST.map(({ model }) => model.aggregate([{ $match: { folderId: { $in: folderIds } } }, { $group: { _id: { f: '$folderId', s: '$status', p: '$part' }, n: { $sum: 1 } } }]))
  );
  for (const r of rows.flat()) {
    const c = (out[String(r._id.f)] ??= { ...blankCounts(), byPart: {} });
    const pc = (c.byPart[r._id.p || ''] ??= blankCounts());
    const key = FILE_STATUS[r._id.s]?.key;
    for (const t of [c, pc]) {
      t.total += r.n;
      if (key) t[key] += r.n;
    }
  }
  return out;
}

/** Counts per current part (+ files that fit none), with stored parts resolved like partOfFile. */
function partCounts(folder, parts, c) {
  const out = Object.fromEntries(parts.map((x) => [x.key, blankCounts()]));
  const other = blankCounts();
  for (const [raw, n] of Object.entries(c?.byPart || {})) {
    const key = partOfFile(raw ? { part: raw } : null, folder, parts);
    const t = key ? out[key] : other;
    for (const k of COUNT_KEYS) t[k] += n[k];
  }
  return { byPart: out, other };
}

/** Upload rules of a part, as the pages need them. */
const rulesView = (x) => ({
  media: x.media,
  minFiles: Number(x.minFiles) || 0,
  maxFiles: Number(x.maxFiles) || COLLECTION_LIMITS.maxFiles,
  maxSizeMb: Number(x.maxSizeMb) || 20,
  instructions: plainText(x.instructions || ''),
  accept: x.media.flatMap((m) => ACCEPT[m] || []).join(','),
});

/** The parts as the worker / reviewer see them (no counts): name null = the implicit part of a plain folder. */
export const partsView = (parts) => parts.map((x) => ({ key: x.key, name: x.implicit ? null : plainText(x.name), custom: Boolean(x.custom), rules: rulesView(x) }));

export const FOLDER_STATUS_LABEL = { in_progress: 'In progress', 'In QC': 'In review', complete: 'Complete', paid: 'Paid', active: 'Active' };

/**
 * A folder with its parts: counts per part, and progress = files towards each part's minimum (else its maximum), summed.
 * `ready` = every part with a minimum has enough files (in review or accepted).
 */
export function folderView(f, p, counts) {
  const parts = partsOf(p, f);
  const setup = setupOf(p);
  const { byPart: _ignored, ...c } = counts[String(f._id)] || { ...blankCounts(), byPart: {} };
  const { byPart, other } = partCounts(f, parts, counts[String(f._id)]);
  const views = partsView(parts).map((x) => ({ ...x, counts: byPart[x.key] }));
  let done = 0;
  let target = 0;
  let ready = true;
  for (const x of views) {
    const live = x.counts.accepted + x.counts.review;
    const goal = x.rules.minFiles || (x.rules.maxFiles < COLLECTION_LIMITS.maxFiles ? x.rules.maxFiles : 0);
    if (goal) {
      done += Math.min(live, goal);
      target += goal;
    }
    if (x.rules.minFiles && live < x.rules.minFiles) ready = false;
  }
  if (!target) done = c.accepted + c.review;
  return {
    id: String(f._id),
    name: plainText(f.name || 'Folder'),
    own: !f.slot, // the worker made it (or a legacy folder): they can rename / delete it
    status: Number(f.isFrozen) === 1 ? 'frozen' : f.status || 'in_progress',
    statusLabel: Number(f.isFrozen) === 1 ? 'Frozen' : FOLDER_STATUS_LABEL[f.status] || plainText(String(f.status || 'In progress').replace(/_/g, ' ')),
    locked: isLockedFolder(f),
    parts: views,
    // the worker may add sub-folders to this set (project setting + limit per set)
    canAddSubfolder: setup.workerSubfolders && !isLockedFolder(f) && (!setup.maxSubfolders || parts.filter((x) => !x.implicit).length < setup.maxSubfolders),
    other: other.total ? other : null,
    counts: c,
    progress: { done, target, ready },
    createdAt: f.createdAt,
  };
}

// applicants sign it when applying; this is the fallback for those who applied before that (or were granted by an admin)
const consentRequired = (p) => hasConsent(p);

export async function consentState(p, user) {
  const application = await myApplication(user._id, p._id);
  return { required: consentRequired(p), signed: Boolean(application?.appliedForm), application };
}

async function requireConsent(p, user) {
  const c = await consentState(p, user);
  if (c.required && !c.signed) throw new ApiError(403, 'Sign the project’s consent form before uploading.');
}

// GET /api/account/work/collection/:projectId — the work area: project, consent, folders with counts
export const home = asyncHandler(async (req, res) => {
  const { p } = await access(req);
  const [folders, consent] = await Promise.all([ensureFolders(p, req.user), consentState(p, req.user)]);
  const counts = await countFiles(folders.map((f) => f._id));
  const pricing = await workerPricing(p, folders, req.user._id);
  const views = folders.map((f) => pricing.view(f, folderView(f, p, counts)));
  // shown before they upload. Per set: what a NEW set pays them (their rate, else the project price). Per file: the prices per
  // file of the project's sub-folders for them (one, or a range)
  const rates = pricing.rates || (await workerRates(p._id, [req.user._id]));
  const yourPrice = pricing.unit === 'set' ? priceOf({ userId: req.user._id }, p, rates).amount : null;
  const filePrices = pricing.unit === 'file' ? [...new Set(partsOf(p).map((x) => filePriceOf(x, req.user._id, p, rates).amount).filter((x) => x != null))].sort((a, b) => a - b) : [];
  // the project's own folder first, then the worker's folders, newest first
  views.sort((a, b) => (a.own === b.own ? new Date(b.createdAt) - new Date(a.createdAt) : a.own ? 1 : -1));
  const setup = setupOf(p);
  const totals = views.reduce((t, f) => ({ total: t.total + f.counts.total, review: t.review + f.counts.review, accepted: t.accepted + f.counts.accepted, rejected: t.rejected + f.counts.rejected }), { total: 0, review: 0, accepted: 0, rejected: 0 });
  res.json({
    project: {
      uniqueId: p.uniqueId,
      name: plainText(p.name),
      typeLabel: workTypeLabel(p),
      media: p.media.map((m) => ({ value: m, label: mediaLabel(m) })),
      payUnit: pricing.unit,
      price: yourPrice ?? 0,
      filePrices,
      status: p.status,
      shortDescription: plainText(p.shortDescription || ''),
      description: projectHtml(p.description),
    },
    consent: { required: consent.required, signed: consent.signed },
    // what goes in each folder, and whether the worker makes folders themselves
    parts: partsView(partsOf(p)),
    setup: { ...setup, sets: folders.length, canAdd: setup.workerSets && (!setup.maxSets || folders.length < setup.maxSets) },
    // one folder the worker can't add to: the page opens straight on it (per-file document projects: "just upload")
    single: !setup.workerSets && folders.length === 1 ? views[0].id : null,
    folders: views,
    totals,
  });
});

// GET …/consent — the consent form with the worker's details filled in
const CONSENT_WORK_TYPES = ['collection', 'read-aloud']; // the consent endpoints are mounted under each module's work area

export const consentForm = asyncHandler(async (req, res) => {
  const { p } = await access(req, CONSENT_WORK_TYPES);
  if (!consentRequired(p)) throw new ApiError(404, 'This project has no consent form.');
  res.json({ html: fillTerms(p, req.user, new Date(), p.consentForm) });
});

// POST …/consent { accept, signature } — legacy consentForm(): stored on the application (`appliedForm`).
// Legacy also set the application to Approved from this request (a user could approve themselves); not ported.
export const signConsent = asyncHandler(async (req, res) => {
  const { p } = await access(req, CONSENT_WORK_TYPES);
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

// POST …/folders { name } — a new folder (one unit of work, e.g. one person) in a 'worker' project (legacy store())
export const createFolder = asyncHandler(async (req, res) => {
  const { p } = await access(req);
  await requireConsent(p, req.user);
  const { workerSets, maxSets } = setupOf(p);
  if (!workerSets) throw new ApiError(422, 'This project gives you your folders; you can’t add more.');
  const name = validName(req.body?.name);
  if (await nameTaken(req.user, p, name)) throw new ApiError(422, 'You already have a folder with this name.', { name: ['You already have a folder with this name.'] });
  if (maxSets) {
    const made = await Folder.countDocuments({ userId: req.user._id, projectId: p._id, deletedAt: null });
    if (made >= maxSets) throw new ApiError(422, `You can make at most ${maxSets} folder${maxSets === 1 ? '' : 's'} in this project.`);
  }
  const f = await Folder.create({ name, userId: req.user._id, projectId: p._id });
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

/** A sub-folder name for this set: required, ≤ 60 chars, not used by another sub-folder of the set (case ignored). */
function subfolderName(raw, parts, exceptKey) {
  const name = cleanName(raw);
  const fail = (m) => new ApiError(422, m, { name: [m] });
  if (!name) throw fail('Give the sub-folder a name.');
  if (name.length > 60) throw fail('The sub-folder name may not be greater than 60 characters.');
  if (parts.some((x) => !x.implicit && x.key !== exceptKey && plainText(x.name).toLowerCase() === name.toLowerCase())) throw fail('This set already has a sub-folder with this name.');
  return name;
}

async function subfolderTarget(req) {
  const { p } = await access(req);
  const f = await ownFolder(req, p);
  if (isLockedFolder(f)) throw new ApiError(422, 'This folder is closed.');
  return { p, f, parts: partsOf(p, f), setup: setupOf(p) };
}

// POST …/folders/:folderId/subfolders { name } — the worker adds a sub-folder to one of their sets (project setting + limit)
export const createSubfolder = asyncHandler(async (req, res) => {
  const { p, f, parts, setup } = await subfolderTarget(req);
  if (!setup.workerSubfolders) throw new ApiError(422, 'In this project you upload into the sub-folders the project gives you.');
  await requireConsent(p, req.user);
  const name = subfolderName(req.body?.name, parts);
  const used = parts.filter((x) => !x.implicit).length;
  if (setup.maxSubfolders && used >= setup.maxSubfolders) throw new ApiError(422, `A set can have at most ${setup.maxSubfolders} sub-folders.`);
  const key = `w${crypto.randomBytes(5).toString('hex')}`;
  // the limit is checked again in the update itself, so two quick adds can't pass it together
  const max = setup.maxSubfolders ? setup.maxSubfolders - partsOf(p).filter((x) => !x.implicit).length : 0;
  const ok = await Folder.updateOne(
    { _id: f._id, ...(max > 0 ? { [`subfolders.${max - 1}`]: { $exists: false } } : {}) },
    { $push: { subfolders: { key, name, createdAt: new Date() } } }
  );
  if (!ok.modifiedCount) throw new ApiError(422, `A set can have at most ${setup.maxSubfolders} sub-folders.`);
  res.status(201).json({ message: 'Sub-folder created.', key });
});

// PATCH …/folders/:folderId/subfolders/:key { name } — rename a sub-folder the worker added
export const renameSubfolder = asyncHandler(async (req, res) => {
  const { f, parts } = await subfolderTarget(req);
  const part = parts.find((x) => x.key === req.params.key);
  if (!part?.custom) throw new ApiError(404, 'Sub-folder not found');
  const name = subfolderName(req.body?.name, parts, part.key);
  await Folder.updateOne({ _id: f._id, 'subfolders.key': part.key }, { $set: { 'subfolders.$.name': name } });
  res.json({ message: 'Sub-folder renamed.' });
});

// DELETE …/folders/:folderId/subfolders/:key — remove an EMPTY sub-folder the worker added
export const deleteSubfolder = asyncHandler(async (req, res) => {
  const { f, parts } = await subfolderTarget(req);
  const part = parts.find((x) => x.key === req.params.key);
  if (!part?.custom) throw new ApiError(404, 'Sub-folder not found');
  const files = await Promise.all(STORE_LIST.map(({ model }) => model.countDocuments({ folderId: f._id, part: part.key })));
  if (files.some(Boolean)) throw new ApiError(422, 'Delete the files in this sub-folder first.');
  await Folder.updateOne({ _id: f._id }, { $pull: { subfolders: { key: part.key } } });
  res.json({ message: 'Sub-folder deleted.' });
});

export function fileView(doc, store, folder, remarks, parts) {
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
    ...(parts ? { part: partOfFile(doc, folder, parts) || OTHER_PART } : {}),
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
    paid: Boolean(doc.paidAt),
    canDelete: !isLockedFolder(folder) && !doc.paidAt && ['Pending', 'inactive'].includes(doc.status),
    canReplace: !isLockedFolder(folder) && doc.status === 'inactive',
    reviewedAt: doc.reviewedAt || null,
    remarkId: doc.remarkId ? String(doc.remarkId) : null,
    comment: plainText(doc.comment || '') || null,
    createdAt: doc.createdAt,
  };
}

// GET …/folders/:folderId?part=<key>|_other&status=all|review|accepted|rejected|discarded&page=1
export const showFolder = asyncHandler(async (req, res) => {
  const { p } = await access(req);
  const f = await ownFolder(req, p);
  const parts = partsOf(p, f);
  const status = STATUS_OF_KEY[req.query.status] || null;
  const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
  const inPart = req.query.part ? partMatch(String(req.query.part), f, parts) : {};
  if (!inPart) throw new ApiError(404, 'This folder has no such part.');
  const match = { folderId: f._id, userId: req.user._id, ...(status ? { status } : {}), ...inPart };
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
    project: { uniqueId: p.uniqueId, name: plainText(p.name), payUnit: payUnitOf(p), media: p.media.map((m) => ({ value: m, label: mediaLabel(m) })) },
    folder: (await workerPricing(p, [f], req.user._id)).view(f, folderView(f, p, counts)),
    single: !setupOf(p).workerSets && (await Folder.countDocuments({ userId: req.user._id, projectId: p._id, deletedAt: null })) === 1,
    consent: await consentState(p, req.user).then((c) => ({ required: c.required, signed: c.signed })),
    files: rows.slice(0, PAGE).map((r) => fileView(r, STORE_LIST.find((s) => s.collection === r._store), f, remarks, parts)),
    page,
    hasMore: rows.length > PAGE,
  });
});

// GET …/submissions?status&q&page&perPage — everything the worker sent in this project, with status and feedback
export const submissions = asyncHandler(async (req, res) => {
  const { p } = await access(req);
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
    const parts = partsOf(p, folder);
    const v = fileView(r, STORE_LIST.find((s) => s.collection === r._store), folder, remarks, parts);
    const part = parts.find((x) => x.key === v.part);
    return { ...v, partName: part && !part.implicit ? plainText(part.name) : null, folder: { id: String(folder._id), name: plainText(folder.name || 'Folder') } };
  });
  res.json(t.result(rows, out.total[0]?.n || 0));
});

/** Runs multer for one file with this folder's size limit (written to server/storage/tmp). */
export function receiveFile(req, res, maxBytes) {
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

/** Files that count towards a part's maximum: everything except rejected / discarded. */
async function liveFileCount(folderId, inPart) {
  const n = await Promise.all(STORE_LIST.map(({ model }) => model.countDocuments({ folderId, status: { $nin: ['inactive', 'discard'] }, ...inPart })));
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

// POST …/folders/:folderId/files?part=<key> (multipart: file, replaces?) — one file per request (the page uploads a queue).
// The part is in the query: its size limit is needed before the file is read.
export const uploadFile = asyncHandler(async (req, res) => {
  const { p } = await access(req);
  const f = await ownFolder(req, p);
  const parts = partsOf(p, f);
  if (isLockedFolder(f)) throw new ApiError(422, 'This folder is closed, so it takes no more files.');
  await requireConsent(p, req.user);
  const rules = parts.find((x) => x.key === String(req.query.part || '')) || (parts.length === 1 ? parts[0] : null);
  if (!rules) throw new ApiError(422, 'Choose which part of the folder this file is for.', { part: ['Choose a part.'] });
  const inPart = partMatch(rules.key, f, parts);
  const partName = rules.implicit ? 'This folder' : `“${plainText(rules.name)}”`;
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
    if (!kind) throw new ApiError(422, `This file type isn’t supported. ${partName} takes ${takes} files.`, { file: ['Unsupported file type.'] });
    if (!rules.media.includes(kind.media)) throw new ApiError(422, `${partName} takes ${takes} files only.`, { file: [`${partName} takes ${takes} files only.`] });

    let replaced = null;
    if (req.body?.replaces) {
      replaced = await findOwnFile(req.user, req.body.replaces);
      if (!replaced || String(replaced.doc.folderId) !== String(f._id) || replaced.doc.status !== 'inactive' || partOfFile(replaced.doc, f, parts) !== rules.key) {
        throw new ApiError(422, 'Only a rejected file of this part of the folder can be replaced.');
      }
    }
    const max = Number(rules.maxFiles) || COLLECTION_LIMITS.maxFiles;
    if ((await liveFileCount(f._id, inPart)) >= max) throw new ApiError(422, `${partName} is full: it takes at most ${max} file${max === 1 ? '' : 's'}.`);

    const meta = await readMeta(tmp, kind.media);
    const originalName = plainText(path.basename(String(file.originalname || `file.${kind.ext}`))).slice(0, 200) || `file.${kind.ext}`;
    const storage = await store(tmp, collectionKey(p.name, req.user.name, originalName), kind.mime);
    const target = FILE_STORES[kind.media];
    const doc = await target.model.create({
      name: originalName,
      userId: req.user._id,
      folderId: f._id,
      projectId: p._id,
      part: rules.key,
      status: 'Pending', // always set here (legacy took it from the request)
      media: kind.media,
      mime: kind.mime,
      size: file.size,
      storage,
      ...(kind.media === 'audio' ? { type: 'audio' } : kind.media === 'document' ? { type: 'document' } : {}),
      ...(meta ? { meta } : {}),
    });
    // two uploads at once can both pass the check above: the later one gives way
    if ((await liveFileCount(f._id, inPart)) > max) {
      await target.model.deleteOne({ _id: doc._id });
      await remove(storage).catch(() => {});
      throw new ApiError(422, `${partName} is full: it takes at most ${max} file${max === 1 ? '' : 's'}.`);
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
  // Collection files + Read Aloud recordings (`o`: the worker's original take of a trimmed recording)
  const model = link.c === 'transcribeResults' ? Recording : STORE_LIST.find((x) => x.collection === link.c)?.model;
  if (!model || !mongoose.isValidObjectId(link.id)) throw new ApiError(404, 'File not found');
  const found = await model.findById(link.id, { storage: 1, mime: 1, name: 1, original: 1 }).lean();
  const doc = link.o ? found?.original && { ...found.original, mime: found.mime, name: found.name } : found;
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
