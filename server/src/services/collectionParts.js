import { COLLECTION_LIMITS } from '../data/workTypes.js';

/**
 * Sets and sub-folders of a Collection project (user decisions 2026-12-08) — pure helpers shared by the work area, review,
 * downloads and payments. See controllers/collectionWork.controller.js for the model.
 */
export const IMPLICIT_PART = '_files';
export const OTHER_PART = '_other';
// legacy Dropzone limits: images 30 MB, videos 4 GB (capped to the new app's per-file maximum)
export const LEGACY_SIZE_MB = { image: 30, video: COLLECTION_LIMITS.maxSizeMb, audio: 100, document: 25 };

export const definedParts = (p) => (Array.isArray(p.options?.folders) ? p.options.folders.filter((f) => f?.key) : []);
const legacyLimit = (p) => Math.max(...p.media.map((m) => LEGACY_SIZE_MB[m] || 25));

/**
 * The sub-folders of a set: the admin's (same in every set) + the ones the worker added to it; a set with none is a plain
 * folder of files (one implicit part, legacy limits). Without `folder`: the admin's list only.
 */
export function partsOf(p, folder) {
  const own = (folder?.subfolders || []).map((s) => ({
    key: s.key,
    name: s.name,
    media: p.media,
    minFiles: 0,
    maxFiles: COLLECTION_LIMITS.maxFiles,
    maxSizeMb: Math.max(legacyLimit(p), ...definedParts(p).map((x) => Number(x.maxSizeMb) || 0)),
    instructions: '',
    custom: true,
  }));
  const parts = [...definedParts(p), ...own];
  if (parts.length) return parts;
  return [{ key: IMPLICIT_PART, name: 'Files', media: p.media, minFiles: 0, maxFiles: COLLECTION_LIMITS.maxFiles, maxSizeMb: legacyLimit(p), instructions: '', implicit: true }];
}

/**
 * The project's folder setup. Saved projects keep it in options.setup; before 2026-12-08 a "repeatable" switch sat on each
 * folder (any repeatable → workers make their own sets, else every worker got the folders once), and legacy projects
 * without folders let workers make their own.
 */
export function setupOf(p) {
  const s = p.options?.setup;
  if (s && typeof s === 'object') {
    return {
      startSets: Math.max(0, Number(s.startSets) || 0),
      workerSets: Boolean(s.workerSets),
      maxSets: Math.max(0, Number(s.maxSets) || 0),
      workerSubfolders: Boolean(s.workerSubfolders),
      maxSubfolders: Math.max(0, Number(s.maxSubfolders) || 0),
    };
  }
  const defined = definedParts(p);
  const repeatable = defined.filter((f) => f.repeatable);
  const base = { workerSubfolders: false, maxSubfolders: 0 };
  if (defined.length && !repeatable.length) return { ...base, startSets: 1, workerSets: false, maxSets: 0 };
  const limits = repeatable.map((f) => Number(f.maxCopies) || 0);
  return { ...base, startSets: 0, workerSets: true, maxSets: !limits.length || limits.includes(0) ? 0 : Math.max(...limits) };
}

/** The part a file belongs to: its own `part`; files without one → the part their (older) folder was made from, else the only part. */
export function partOfFile(doc, folder, parts) {
  if (doc?.part && parts.some((x) => x.key === doc.part)) return doc.part;
  if (doc?.part) return null; // a sub-folder removed since → "Other files"
  if (folder.templateKey && parts.some((x) => x.key === folder.templateKey)) return folder.templateKey;
  return parts.length === 1 ? parts[0].key : null;
}

const NO_PART = [{ part: { $exists: false } }, { part: null }, { part: '' }];

/** Mongo match for the files of one part of a folder (OTHER_PART = files that fit no current part). */
export function partMatch(key, folder, parts) {
  const known = parts.map((x) => x.key);
  const fallback = partOfFile(null, folder, parts);
  if (key === OTHER_PART) return { $or: [{ part: { $exists: true, $nin: [...known, null, ''] } }, ...(fallback ? [] : NO_PART)] };
  if (!known.includes(key)) return null;
  return key === fallback ? { $or: [{ part: key }, ...NO_PART] } : { part: key };
}

