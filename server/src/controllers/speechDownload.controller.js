import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { Project } from '../models/Project.js';
import { CollectionDownload } from '../models/Collection.js';
import { Recording, recordingState } from '../models/Speech.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { plainText } from '../utils/html.js';
import { signToken } from '../utils/signedLinks.js';
import { openStored, openLegacyUrl, slug } from '../services/collectionStorage.js';
import { promptKind, promptModel, linkField } from '../services/speechPrompts.js';
import { loadProject, scopeUsers } from './speechReview.controller.js';
import { clean, csvCell, unique, writeZip } from './collectionDownload.controller.js';

/**
 * Zip download of Speech recordings — admin (/api/admin/work/speech/:projectId/download, any participant) and QC
 * (/api/qc/speech/:projectId/download, only the participants they review). { userIds | all: true, status: accepted | all } →
 * a 15-minute signed link; GET /api/downloads/:token streams it (collectionDownload.stream hands `kind: 'speech'` here).
 * Layout: <project>/<participant (email)>/<prompt name>.wav, image projects also <project>/prompts/<prompt name>.<ext> (each
 * prompt picture once), and manifest.csv: participant, prompt (+ text), status, seconds, trimmed, paid, path.
 */
const LINK_TTL = 15 * 60;
const MAX_FILES = 20000;
const STATUSES = { accepted: ['active'], all: ['IN_PROGRESS', 'COMPLETED', 'FAILED', 'active', 'inactive'] };
const LABEL = { review: 'In review', accepted: 'Accepted', rejected: 'Rejected' };

const recordingFilter = (projectId, userIds, statuses) => ({ projectId, userId: { $in: userIds }, status: { $in: statuses } });

// POST …/:projectId/download { userIds | all, status }
export const prepare = asyncHandler(async (req, res) => {
  const { p } = await loadProject(req);
  const scope = await scopeUsers(req, p); // null = admin
  const status = req.body?.status === 'all' ? 'all' : 'accepted';
  let userIds;
  if (req.body?.all === true) {
    userIds = scope || (await Recording.distinct('userId', { projectId: p._id }));
  } else {
    const raw = req.body?.userIds;
    if (!Array.isArray(raw) || !raw.length || raw.length > 2000 || !raw.every((x) => mongoose.isValidObjectId(x))) throw new ApiError(422, 'Select participants to download.');
    userIds = [...new Set(raw.map(String))].map((x) => new mongoose.Types.ObjectId(x));
    if (scope && userIds.some((u) => !scope.some((s) => String(s) === String(u)))) throw new ApiError(404, 'Some participants weren’t found.');
  }
  const files = await Recording.countDocuments(recordingFilter(p._id, userIds, STATUSES[status]));
  if (!files) throw new ApiError(422, status === 'accepted' ? 'There are no accepted recordings in this selection.' : 'There are no recordings in this selection.');
  if (files > MAX_FILES) throw new ApiError(422, `That’s ${files.toLocaleString('en')} recordings — download at most ${MAX_FILES.toLocaleString('en')} at a time (select fewer participants).`);
  const people = (await Recording.distinct('userId', recordingFilter(p._id, userIds, STATUSES[status]))).length;
  const d = await CollectionDownload.create({
    kind: 'speech',
    projectId: p._id,
    userIds,
    statuses: STATUSES[status],
    files,
    filename: `${slug(p.name)}-recordings-${status}-${new Date().toISOString().slice(0, 10)}.zip`,
    createdBy: req.user._id,
    expiresAt: new Date(Date.now() + LINK_TTL * 1000),
  });
  res.json({ url: `/api/downloads/${signToken({ k: 'zip', id: String(d._id) }, LINK_TTL)}`, files, workers: people, filename: d.filename });
});

const extOf = (s, fallback) => String(s || '').split('?')[0].match(/\.[a-z0-9]{2,5}$/i)?.[0]?.toLowerCase() || fallback;

/** Streams a prepared Speech download (called from collectionDownload.stream). */
export async function streamSpeech(d, res) {
  const p = await Project.findById(d.projectId).lean();
  if (!p) throw new ApiError(404, 'Project not found');
  const kind = promptKind(p);
  const field = linkField(kind);
  const recs = await Recording.find(recordingFilter(p._id, d.userIds, d.statuses)).sort({ userId: 1, createdAt: 1, _id: 1 }).lean();
  const prompts = new Map((await promptModel(kind).find({ _id: { $in: recs.map((r) => r[field]).filter(Boolean) } }).lean()).map((x) => [String(x._id), x]));
  const users = new Map((await User.find({ _id: { $in: [...new Set(recs.map((r) => String(r.userId)))] } }, { name: 1, email: 1 }).lean()).map((u) => [String(u._id), u]));

  const root = clean(plainText(p.name), 'project');
  const dirOf = new Map();
  const takenDirs = new Set();
  const takenFiles = new Map();
  const entries = [];
  const promptFiles = new Map(); // image prompts: one picture each, in <root>/prompts/
  const takenPrompts = new Set();
  for (const r of recs) {
    const uid = String(r.userId);
    if (!dirOf.has(uid)) {
      const u = users.get(uid);
      dirOf.set(uid, `${root}/${unique(clean(u ? `${plainText(u.name || '')} (${u.email})` : `deleted-user-${uid}`, uid), takenDirs)}`);
    }
    const dir = dirOf.get(uid);
    const x = prompts.get(String(r[field]));
    const base = clean(plainText(x?.name || r.name || 'recording').replace(/\.[a-z0-9]{2,5}$/i, ''), 'recording');
    const taken = takenFiles.get(dir) || new Set();
    takenFiles.set(dir, taken);
    entries.push({ kind: 'recording', r, prompt: x, date: r.createdAt, path: `${dir}/${unique(`${base}${extOf(r.storage?.key || r.fileUrl, '.wav')}`, taken)}` });
    if (kind === 'image' && x && !promptFiles.has(String(x._id)) && (x.storage?.key || x.image)) {
      const e = { kind: 'prompt', prompt: x, date: x.createdAt, path: `${root}/prompts/${unique(`${clean(plainText(x.name || 'prompt'), 'prompt')}${extOf(x.storage?.key || x.image, '.jpg')}`, takenPrompts)}` };
      promptFiles.set(String(x._id), e);
    }
  }
  const all = [...entries, ...promptFiles.values()];
  const open = (e, signal) => {
    const doc = e.kind === 'recording' ? e.r : e.prompt;
    const url = e.kind === 'recording' ? doc.fileUrl : doc.image;
    if (doc.storage?.key) return openStored(doc.storage);
    if (url) return openLegacyUrl(url, { signal });
    return Promise.reject(new Error('No file'));
  };
  await writeZip(res, d, all, open, root, (archive) => {
    const rows = [['Participant', 'Email', 'Prompt', kind === 'image' ? 'Prompt image' : 'Prompt text', 'Status', 'Seconds', 'Trimmed', 'Paid', 'Recorded at', 'Path in zip', 'Included']];
    for (const e of entries) {
      const u = users.get(String(e.r.userId));
      rows.push([
        plainText(u?.name || ''),
        u?.email || '',
        plainText(e.prompt?.name || ''),
        kind === 'image' ? promptFiles.get(String(e.prompt?._id))?.path || '' : plainText(e.prompt?.text || ''),
        LABEL[recordingState(e.r.status)],
        Number(e.r.length) || 0,
        e.r.trimmedAt ? 'yes' : '',
        e.r.paidAt ? 'yes' : '',
        e.r.createdAt,
        e.missing ? '' : e.path,
        e.missing ? 'no — file not found in storage' : 'yes',
      ]);
    }
    archive.append(`﻿${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`, { name: `${root}/manifest.csv` });
  });
}
