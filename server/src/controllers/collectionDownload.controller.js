import { once } from 'node:events';
import mongoose from 'mongoose';
import archiver from 'archiver';
import { User } from '../models/User.js';
import { Project } from '../models/Project.js';
import { Folder, STORE_LIST, FILE_STATUS, STATUS_OF_KEY, CollectionDownload } from '../models/Collection.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { workTypeOf } from '../data/workTypes.js';
import { plainText } from '../utils/html.js';
import { signToken, verifyToken } from '../utils/signedLinks.js';
import { openStored, openLegacyUrl, slug } from '../services/collectionStorage.js';
import { partsOf, partOfFile } from './collectionWork.controller.js';
import { loadProject, folderScope } from './collectionReview.controller.js';

/**
 * Zip download of uploaded files (legacy COCOController downloadMultipleFolders / userImageDownload). Admins: any folder of the
 * project; QC users: only folders assigned to them (same folderScope as the review pages).
 * POST …/work/collection/:projectId/download (admin) or /api/qc/collection/:projectId/download (QC) { userIds | folderIds, status: accepted | all } checks the selection and returns a
 * 15-minute signed link; GET /api/downloads/:token streams the zip (a link, so the browser's own download manager handles
 * multi-GB files — the access token can't ride along on a plain link, like /api/files).
 * Zip layout: <project>/<worker (email)>/<folder>/[<part>/]<file> + manifest.csv (every file, its status and path) — files that can't be
 * read (e.g. gone from storage) are listed there and in _missing-files.txt instead of failing the whole download.
 * Fixed legacy: images only (videos/documents were left out), names could collide and overwrite each other in the zip,
 * a file that failed to download was dropped silently, everything was buffered in PHP memory first.
 */
const LINK_TTL = 15 * 60;
const MAX_FILES = 20000;
const AHEAD = 4; // files fetched in parallel while the zip is written
export const DOWNLOAD_STATUSES = { accepted: ['accepted'], all: ['review', 'accepted', 'rejected', 'discarded'] };

const objectIds = (list) => {
  if (list == null) return [];
  if (!Array.isArray(list) || list.length > 2000 || !list.every((x) => mongoose.isValidObjectId(x))) throw new ApiError(422, 'Invalid selection.');
  return list.map((x) => new mongoose.Types.ObjectId(String(x)));
};

// POST …/:projectId/download — prepare
export const prepare = asyncHandler(async (req, res) => {
  const p = await loadProject(req);
  const userIds = objectIds(req.body?.userIds);
  const folderIds = objectIds(req.body?.folderIds);
  const status = req.body?.status === 'all' ? 'all' : 'accepted';
  if (!userIds.length && !folderIds.length) throw new ApiError(422, 'Select workers or folders to download.');
  const or = [];
  if (userIds.length) or.push({ userId: { $in: userIds } });
  if (folderIds.length) or.push({ _id: { $in: folderIds } });
  const folders = await Folder.find({ ...folderScope(req, p), $or: or }, { _id: 1, userId: 1 }).lean();
  if (!folders.length) throw new ApiError(404, 'Those folders weren’t found in this project.');
  const statuses = DOWNLOAD_STATUSES[status].map((k) => STATUS_OF_KEY[k]);
  const ids = folders.map((f) => f._id);
  const counts = await Promise.all(STORE_LIST.map(({ model }) => model.countDocuments({ folderId: { $in: ids }, status: { $in: statuses } })));
  const files = counts.reduce((a, b) => a + b, 0);
  if (!files) throw new ApiError(422, status === 'accepted' ? 'There are no accepted files in this selection.' : 'There are no files in this selection.');
  if (files > MAX_FILES) throw new ApiError(422, `That’s ${files.toLocaleString('en')} files — download at most ${MAX_FILES.toLocaleString('en')} at a time (select fewer workers or folders).`);
  const stamp = new Date().toISOString().slice(0, 10);
  const who = new Set(folders.map((f) => String(f.userId))).size;
  const d = await CollectionDownload.create({
    projectId: p._id,
    folderIds: ids,
    statuses,
    files,
    filename: `${slug(p.name)}-${status}-${stamp}.zip`,
    createdBy: req.user._id,
    expiresAt: new Date(Date.now() + LINK_TTL * 1000),
  });
  res.json({ url: `/api/downloads/${signToken({ k: 'zip', id: String(d._id) }, LINK_TTL)}`, files, folders: folders.length, workers: who, filename: d.filename });
});

export const clean = (s, fallback) =>
  String(s || '')
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 120) || fallback;

export const csvCell = (v) => {
  let s = v == null ? '' : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function fileName(doc, store) {
  const url = doc[store.urlField];
  const fromUrl = url ? decodeURIComponent(String(url).split('?')[0].split('/').pop() || '') : '';
  const fromKey = doc.storage?.key ? String(doc.storage.key).split('/').pop() : '';
  let name = plainText(doc.name && doc.name !== 'imageName' ? doc.name : fromUrl || fromKey || 'file');
  if (!/\.[a-z0-9]{2,5}$/i.test(name)) {
    const ext = (fromUrl || fromKey).match(/\.[a-z0-9]{2,5}$/i)?.[0];
    if (ext) name += ext;
  }
  return clean(name, 'file');
}

/** "a.jpg" → "a (2).jpg" when the folder already has one. */
export function unique(name, taken) {
  if (!taken.has(name.toLowerCase())) {
    taken.add(name.toLowerCase());
    return name;
  }
  const dot = name.lastIndexOf('.');
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let i = 2; ; i++) {
    const n = `${base} (${i})${ext}`;
    if (!taken.has(n.toLowerCase())) {
      taken.add(n.toLowerCase());
      return n;
    }
  }
}

// GET /api/downloads/:token — stream the zip
export const stream = asyncHandler(async (req, res) => {
  const link = verifyToken(req.params.token);
  if (!link || link.k !== 'zip' || !mongoose.isValidObjectId(link.id)) throw new ApiError(404, 'This download link has expired. Start the download again.');
  const d = await CollectionDownload.findById(link.id).lean();
  if (!d) throw new ApiError(404, 'This download link has expired. Start the download again.');
  if (d.kind === 'speech') return (await import('./speechDownload.controller.js')).streamSpeech(d, res);
  const raw = await Project.findById(d.projectId).lean();
  if (!raw) throw new ApiError(404, 'Project not found');
  const p = { ...raw, media: workTypeOf(raw).media.filter((m) => m !== 'text') }; // as loadProject (legacy projects have no media field)
  const folders = await Folder.find({ _id: { $in: d.folderIds }, projectId: p._id, deletedAt: null }).lean();
  const partDir = (doc, f) => {
    // sub-folders → a directory each (files that fit none → "Other files"); a plain folder has none
    const parts = partsOf(p, f);
    if (parts.length === 1 && parts[0].implicit) return '';
    const part = parts.find((x) => x.key === partOfFile(doc, f, parts));
    return `/${clean(part ? plainText(part.name) : 'Other files', 'part')}`;
  };
  const users = new Map((await User.find({ _id: { $in: [...new Set(folders.map((f) => String(f.userId)))] } }, { name: 1, email: 1 }).lean()).map((u) => [String(u._id), u]));

  // folder → path "<project>/<worker (email)>/<folder>"
  const root = clean(plainText(p.name), 'project');
  const workerDir = new Map();
  const folderDir = new Map();
  const takenFolders = new Map();
  for (const f of folders) {
    const uid = String(f.userId);
    if (!workerDir.has(uid)) {
      const u = users.get(uid);
      workerDir.set(uid, clean(u ? `${plainText(u.name || '')} (${u.email})` : `deleted-user-${uid}`, uid));
    }
    const taken = takenFolders.get(uid) || new Set();
    takenFolders.set(uid, taken);
    folderDir.set(String(f._id), `${root}/${workerDir.get(uid)}/${unique(clean(plainText(f.name || 'Folder'), 'folder'), taken)}`);
  }

  const docs = (
    await Promise.all(
      STORE_LIST.map(async (store) =>
        (await store.model.find({ folderId: { $in: folders.map((f) => f._id) }, status: { $in: d.statuses } }, { name: 1, storage: 1, [store.urlField]: 1, folderId: 1, userId: 1, status: 1, part: 1, createdAt: 1 }).lean()).map((doc) => ({
          doc,
          store,
        }))
      )
    )
  )
    .flat()
    .sort((a, b) => String(a.doc.folderId).localeCompare(String(b.doc.folderId)) || new Date(a.doc.createdAt) - new Date(b.doc.createdAt));

  const folderById = new Map(folders.map((f) => [String(f._id), f]));
  const takenFiles = new Map();
  const entries = docs.map(({ doc, store }) => {
    const dir = folderDir.get(String(doc.folderId)) + partDir(doc, folderById.get(String(doc.folderId)));
    const taken = takenFiles.get(dir) || new Set();
    takenFiles.set(dir, taken);
    return { doc, store, date: doc.createdAt, path: `${dir}/${unique(fileName(doc, store), taken)}` };
  });

  const open = (e, signal) =>
    e.doc.storage?.key ? openStored(e.doc.storage) : e.doc[e.store.urlField] ? openLegacyUrl(e.doc[e.store.urlField], { signal }) : Promise.reject(new Error('No file'));
  await writeZip(res, d, entries, open, root, (archive) => {
    const rows = [['Worker', 'Email', 'Folder', 'File', 'Status', 'Uploaded at', 'Path in zip', 'Included']];
    for (const e of entries) {
      const u = users.get(String(e.doc.userId));
      const folderPath = folderDir.get(String(e.doc.folderId));
      rows.push([
        plainText(u?.name || ''),
        u?.email || '',
        folderPath.split('/').pop(),
        e.path.split('/').pop(),
        FILE_STATUS[e.doc.status]?.label || e.doc.status,
        e.doc.createdAt,
        e.missing ? '' : e.path,
        e.missing ? 'no — file not found in storage' : 'yes',
      ]);
    }
    archive.append(`﻿${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`, { name: `${root}/manifest.csv` });
  });
});

/**
 * Streams a zip of `entries` ([{ path, date?, … }]) to `res` (Collection and Speech downloads). `open(entry, signal)` → a readable
 * stream; AHEAD entries are fetched in parallel. Entries that can't be read get `missing = true` and are listed in
 * <root>/_missing-files.txt; `finish(archive)` appends the manifest. The browser cancelling stops everything.
 */
export async function writeZip(res, d, entries, open, root, finish) {
  await CollectionDownload.updateOne({ _id: d._id }, { $set: { startedAt: new Date() } });
  const abort = new AbortController();
  const archive = archiver('zip', { store: true });
  let closed = false;
  // the browser cancelled (res 'close' before the zip ended — req 'close' fires as soon as a GET is read, so not that one)
  res.on('close', () => {
    if (res.writableFinished) return;
    closed = true;
    abort.abort();
    archive.abort();
  });
  archive.on('warning', () => {});
  archive.on('error', () => res.destroy());
  res.set({
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${d.filename.replace(/[^\w.-]+/g, '_')}"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  archive.pipe(res);

  const fetchOne = (e) =>
    Promise.resolve()
      .then(() => open(e, abort.signal))
      .then((s) => {
        s.on('error', () => {}); // fetched ahead and maybe never appended (cancel): an unhandled stream error would crash the process
        return { s };
      })
      .catch((err) => ({ err }));
  const missing = [];
  const pending = entries.slice(0, AHEAD).map(fetchOne);
  for (let i = 0; i < entries.length && !closed; i++) {
    const e = entries[i];
    const r = await pending[i];
    pending[i] = null;
    if (i + AHEAD < entries.length) pending.push(fetchOne(entries[i + AHEAD]));
    if (r.err) {
      missing.push(e);
      e.missing = true;
      continue;
    }
    archive.append(r.s, { name: e.path, date: e.date || undefined });
    try {
      await once(archive, 'entry');
    } catch {
      break;
    }
  }
  if (closed) {
    for (const x of pending) x?.then((r) => r.s?.destroy?.());
    return;
  }
  finish(archive);
  if (missing.length) {
    archive.append(`These ${missing.length} file(s) could not be read from storage and are not in this zip:\r\n\r\n${missing.map((e) => e.path).join('\r\n')}\r\n`, {
      name: `${root}/_missing-files.txt`,
    });
  }
  await archive.finalize();
}
