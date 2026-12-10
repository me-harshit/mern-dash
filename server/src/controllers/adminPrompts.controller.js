import path from 'node:path';
import fs from 'node:fs';
import mongoose from 'mongoose';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { promptModel, linkField, imageSrc, removeUnusedImages, ofProject, poolFilter } from '../services/speechPrompts.js';
import { HELD, adoptLegacy, fillWindow, takeBack as takeBackPrompts, give as givePrompts, resume as resumeParticipant } from '../services/speechPool.js';
import { Project, ProjectApplication } from '../models/Project.js';
import { User } from '../models/User.js';
import { Folder } from '../models/Collection.js';
import { TextPrompt, ImagePrompt, Recording } from '../models/Speech.js';
import { SPEECH, workTypeOf } from '../data/workTypes.js';
import { speechOf } from '../services/speechSettings.js';
import { tableQuery } from '../utils/tableQuery.js';
import { plainText } from '../utils/html.js';
import { isGranted } from '../utils/projectPermissions.js';
import { parseCsv } from './adminFinance.controller.js';
import { sendTable } from './adminReports.controller.js';
import { receiveFile } from './collectionWork.controller.js';
import { sniffFile } from '../utils/fileSniff.js';
import { store, collectionKey } from '../services/collectionStorage.js';

/**
 * Admin → project → Prompts (Speech). Legacy: admins made a folder per worker (Admin\ImagesFolderController) and imported a CSV
 * "name,text" into it (Adnin\CSVController::store), or uploaded images into it. Now prompts go into the project's POOL
 * (`projectId`, `folderId: null`, `order` = import order) and services/speechPool.js hands them out: N per participant, each
 * prompt to one person. This page shows where every prompt is (in the pool / to record / in review / to record again /
 * accepted, and who holds it), the participants with their prompts, and lets admins take prompts back, give them, resume.
 * Only prompts nobody has recorded and nobody holds can be edited or deleted.
 *
 * Fixed legacy: the CSV import had no preview or checks (an empty "text" column or a missing header failed half-way, duplicates
 * went in twice); prompts were attached to whichever folder was picked in a dropdown of every active folder of every project.
 */
const { ObjectId } = mongoose.Types;
const idOf = (v) => (mongoose.isValidObjectId(v) ? new ObjectId(String(v)) : null);

async function loadProject(req) {
  const id = idOf(req.params.id);
  const p = id && (await Project.findById(id).lean());
  if (!p) throw new ApiError(404, 'Project not found');
  const wt = workTypeOf(p);
  if (wt.workType !== 'speech') throw new ApiError(422, 'Only Speech projects have prompts.');
  return { p, kind: wt.media[0] === 'image' ? 'image' : 'text' };
}

/** Everyone approved on the project (application status Approved). */
const approvedIds = async (p) => (await ProjectApplication.find({ projectId: p._id, status: { $regex: /^approved$/i } }, { userId: 1 }).lean()).map((a) => a.userId);

/** New prompts in the pool: everyone approved below their N gets topped up. */
async function topUpEveryone(p, kind) {
  const users = await User.find({ _id: { $in: await approvedIds(p) } }, { projectPermission: 1 }).lean();
  for (const u of users) if (isGranted(u.projectPermission, p)) await fillWindow(p, u._id, { kind });
}

/** State filter → query. 'pool' = nobody holds it. */
const STATES = ['pool', 'todo', 'review', 'rejected', 'accepted', 'closed'];
const stateFilter = (state) => (state === 'pool' ? { assignedTo: null, folderId: null } : STATES.includes(state) ? { poolState: state } : {});
const stateOf = (d) => (d.assignedTo ? d.poolState || 'todo' : d.folderId ? 'closed' : 'pool');

// GET /api/admin/projects/:id/prompts?state=all|pool|todo|review|rejected|accepted|closed&userId=&q=&page=&perPage=&sort=
export const list = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  await adoptLegacy(p, kind);
  const t = tableQuery(req.query, { sortable: { order: 'order', name: 'name', assignedAt: 'assignedAt' }, defaultSort: 'order', defaultDir: 'asc' });
  const holder = idOf(req.query.userId);
  const filter = { ...ofProject(p, kind), ...stateFilter(req.query.state), ...(holder ? { assignedTo: holder } : {}), ...t.search(kind === 'image' ? ['name'] : ['name', 'text']) };
  const Model = promptModel(kind);
  const sort = t.sort.order ? { order: t.sort.order, legacyId: t.sort.order, _id: t.sort.order } : t.sort;
  const [docs, total] = await Promise.all([Model.find(filter).sort(sort).skip(t.skip).limit(t.limit).lean(), Model.countDocuments(filter)]);

  const people = [...new Set(docs.flatMap((d) => [d.assignedTo, ...(d.events || []).map((e) => e.userId)]).filter(Boolean).map(String))];
  const users = new Map((await User.find({ _id: { $in: people } }, { name: 1, email: 1 }).lean()).map((u) => [String(u._id), u]));
  const field = linkField(kind);
  const recs = await Recording.find({ [field]: { $in: docs.map((d) => d._id) } }, { [field]: 1, userId: 1, status: 1, length: 1 }).sort({ updatedAt: -1 }).lean();
  const recorded = new Set(recs.map((r) => String(r[field])));
  const holderRec = new Map();
  for (const r of recs) {
    const d = docs.find((x) => String(x._id) === String(r[field]));
    if (d?.assignedTo && String(d.assignedTo) === String(r.userId) && !holderRec.has(String(d._id))) holderRec.set(String(d._id), r);
  }
  const person = (id) => {
    const u = id && users.get(String(id));
    return u ? { id: String(u._id), name: plainText(u.name || ''), email: u.email } : null;
  };

  res.json({
    ...t.result(
      docs.map((d) => {
        const state = stateOf(d);
        const last = (d.events || []).at(-1);
        return {
          id: String(d._id),
          name: plainText(d.name || ''),
          text: kind === 'text' ? plainText(d.text || '') : null,
          image: kind === 'image' ? imageSrc(d) : null,
          state,
          holder: person(d.assignedTo),
          assignedAt: d.assignedAt || null,
          seconds: holderRec.get(String(d._id))?.length ?? null,
          rejections: Number(d.rejections) || 0,
          skips: (d.events || []).filter((e) => e.event === 'skipped').length,
          lastEvent: last ? { event: last.event, reason: last.reason || '', note: last.note || '', at: last.at, user: person(last.userId) } : null,
          editable: state === 'pool' && !recorded.has(String(d._id)),
          canTakeBack: ['todo', 'rejected'].includes(state),
          createdAt: d.createdAt,
        };
      }),
      total
    ),
    kind,
  });
});

// GET /api/admin/projects/:id/prompts/summary — counts per state, participants, settings
export const summary = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  await adoptLegacy(p, kind);
  const Model = promptModel(kind);
  const [rows, pool, holders, skipped] = await Promise.all([
    Model.aggregate([{ $match: { ...ofProject(p, kind), assignedTo: { $ne: null } } }, { $group: { _id: '$poolState', n: { $sum: 1 } } }]),
    Model.countDocuments(poolFilter(p, kind)),
    Model.distinct('assignedTo', { ...ofProject(p, kind), poolState: { $in: HELD } }),
    Model.countDocuments({ ...ofProject(p, kind), 'events.event': 'skipped' }),
  ]);
  const by = { todo: 0, review: 0, rejected: 0, accepted: 0, closed: 0 };
  for (const r of rows) if (r._id in by) by[r._id] += r.n;
  const closedUnheld = await Model.countDocuments({ ...ofProject(p, kind), assignedTo: null, folderId: { $ne: null } });
  by.closed += closedUnheld;
  res.json({
    kind,
    total: pool + by.todo + by.review + by.rejected + by.accepted + by.closed,
    pool,
    ...by,
    holding: holders.length,
    skipped,
    settings: speechOf(p),
  });
});

// GET /api/admin/projects/:id/prompts/participants — approved participants + anyone holding prompts, with their counts
export const participants = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  await adoptLegacy(p, kind);
  const Model = promptModel(kind);
  const s = speechOf(p);
  const [counts, audio, approved, folders] = await Promise.all([
    Model.aggregate([{ $match: { ...ofProject(p, kind), assignedTo: { $ne: null } } }, { $group: { _id: { u: '$assignedTo', s: '$poolState' }, n: { $sum: 1 } } }]),
    Recording.aggregate([{ $match: { projectId: p._id, status: 'active' } }, { $group: { _id: '$userId', s: { $sum: '$length' } } }]),
    approvedIds(p),
    Folder.find({ projectId: p._id, slot: 'speech' }, { userId: 1, paused: 1, lastActiveAt: 1 }).lean(),
  ]);
  const by = new Map();
  const row = (id) => {
    const k = String(id);
    if (!by.has(k)) by.set(k, { todo: 0, review: 0, rejected: 0, accepted: 0, closed: 0 });
    return by.get(k);
  };
  for (const c of counts) if (c._id.s in row(c._id.u)) row(c._id.u)[c._id.s] += c.n;
  approved.forEach(row);
  const users = new Map((await User.find({ _id: { $in: [...by.keys()] } }, { name: 1, email: 1, lastSeen: 1, projectPermission: 1 }).lean()).map((u) => [String(u._id), u]));
  const secs = new Map(audio.map((a) => [String(a._id), a.s]));
  const fold = new Map(folders.map((f) => [String(f.userId), f]));
  const rows = [...by.entries()]
    .filter(([id]) => users.has(id))
    .map(([id, c]) => {
      const u = users.get(id);
      const f = fold.get(id);
      return {
        id,
        name: plainText(u.name || ''),
        email: u.email,
        access: isGranted(u.projectPermission, p),
        ...c,
        held: c.todo + c.review + c.rejected,
        acceptedSeconds: Math.round((secs.get(id) || 0) * 100) / 100,
        paused: Boolean(f?.paused),
        lastActiveAt: f?.lastActiveAt || null,
      };
    });
  sendTable(
    req,
    res,
    rows,
    {
      sortable: ['name', 'held', 'accepted', 'rejected', 'acceptedSeconds', 'lastActiveAt'],
      defaultSort: 'held',
      search: (r) => `${r.name} ${r.email}`,
      csv: Object.assign(
        [
          ['Participant', (r) => r.name],
          ['Email', (r) => r.email],
          ['To record', (r) => r.todo],
          ['In review', (r) => r.review],
          ['To record again', (r) => r.rejected],
          ['Accepted', (r) => r.accepted],
          ['Accepted seconds', (r) => r.acceptedSeconds],
          ['Paused', (r) => (r.paused ? 'yes' : '')],
          ['Last active', (r) => r.lastActiveAt],
        ],
        { filename: 'speech-participants' }
      ),
    },
    { perParticipant: s.perParticipant }
  );
});

/** The participant of a take-back / give / resume: must exist; giving needs project access. */
async function participantOf(p, id, { needsAccess = false } = {}) {
  const uid = idOf(id);
  const u = uid && (await User.findById(uid, { name: 1, email: 1, projectPermission: 1 }).lean());
  if (!u) throw new ApiError(422, 'Choose a participant.', { userId: ['Choose a participant.'] });
  if (needsAccess && !isGranted(u.projectPermission, p)) throw new ApiError(422, `${plainText(u.name || u.email)} doesn’t have access to this project.`, { userId: ['No access to this project.'] });
  return u;
}

const idsOf = (body, max = 5000) => {
  const ids = Array.isArray(body?.ids) ? body.ids.map(idOf).filter(Boolean) : [];
  if (!ids.length || ids.length > max) throw new ApiError(422, `Select between 1 and ${max.toLocaleString('en-US')} prompts.`);
  return ids;
};
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

// POST /api/admin/projects/:id/prompts/take-back { ids } | { userId } — back to the pool; all of a participant's = paused too
export const takeBack = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  if (req.body?.userId) {
    const u = await participantOf(p, req.body.userId);
    const out = await takeBackPrompts(p, kind, { userId: u._id }, req.user._id);
    const name = plainText(u.name || u.email);
    return res.json({ message: `${plural(out.length, 'prompt')} taken back from ${name}. They get no new prompts until you resume them.`, released: out.length });
  }
  const out = await takeBackPrompts(p, kind, { ids: idsOf(req.body) }, req.user._id);
  if (!out.length) throw new ApiError(422, 'None of these prompts can be taken back: only prompts still to record (or to record again) can.');
  res.json({ message: `${plural(out.length, 'prompt')} back in the pool.`, released: out.length });
});

// POST /api/admin/projects/:id/prompts/give { ids, userId } — hand pool prompts to a participant
export const give = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  const u = await participantOf(p, req.body?.userId, { needsAccess: true });
  const n = await givePrompts(p, kind, idsOf(req.body, 1000), u._id);
  if (!n) throw new ApiError(422, 'None of these prompts is in the pool any more.');
  res.json({ message: `${plural(n, 'prompt')} given to ${plainText(u.name || u.email)}.`, given: n });
});

// POST /api/admin/projects/:id/prompts/resume { userId } — a paused participant gets prompts again
export const resume = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  const u = await participantOf(p, req.body?.userId);
  const n = isGranted(u.projectPermission, p) ? await resumeParticipant(p, kind, u._id) : 0;
  res.json({ message: `${plainText(u.name || u.email)} gets prompts again${n ? `: ${plural(n, 'new prompt')}` : ''}.`, given: n });
});

/* ───────────── CSV import ───────────── */

const NAME_COLS = ['name', 'id', 'key', 'prompt_id', 'file_name', 'filename'];
const TEXT_COLS = ['text', 'prompt', 'sentence', 'script', 'transcript'];

/**
 * Rows of a prompt file → { prompts: [{ line, name, text }], issues: [{ line, problem }] }. Accepted layouts: a header with
 * name + text columns (legacy), a header with only a text column, or no header: one column = text, two = name, text.
 * A .txt file = one prompt per line.
 */
export function readPromptFile(buffer, filename) {
  const raw = buffer.toString('utf8');
  if (raw.includes('\u0000')) return { prompts: [], issues: [{ line: 0, problem: 'This isn’t a text file.' }] };
  const isTxt = /\.txt$/i.test(filename || '');
  const rows = isTxt
    ? raw
        .replace(/^﻿/, '')
        .split(/\r?\n/)
        .map((l) => [l])
        .filter((r) => r[0].trim())
    : parseCsv(raw);
  if (!rows.length) return { prompts: [], issues: [{ line: 0, problem: 'The file is empty.' }] };

  const head = rows[0].map((c) => c.trim().toLowerCase().replace(/\s+/g, '_'));
  let nameAt = head.findIndex((c) => NAME_COLS.includes(c));
  let textAt = head.findIndex((c) => TEXT_COLS.includes(c));
  let start = 1;
  if (textAt < 0) {
    if (!isTxt && nameAt >= 0) return { prompts: [], issues: [{ line: 1, problem: 'The header has no “text” column.' }] };
    start = 0; // no header
    nameAt = rows[0].length >= 2 && !isTxt ? 0 : -1;
    textAt = nameAt === 0 ? 1 : 0;
  }
  const prompts = [];
  const issues = [];
  const seen = new Map();
  for (let i = start; i < rows.length; i++) {
    const line = i + 1;
    const text = String(rows[i][textAt] ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    const name = nameAt >= 0 ? String(rows[i][nameAt] ?? '').trim().slice(0, 150) : '';
    if (!text) {
      issues.push({ line, problem: 'No text' });
      continue;
    }
    if (text.length > SPEECH.maxPromptChars) {
      issues.push({ line, problem: `Longer than ${SPEECH.maxPromptChars.toLocaleString('en-US')} characters` });
      continue;
    }
    const key = text.toLowerCase();
    if (seen.has(key)) {
      issues.push({ line, problem: `Same text as line ${seen.get(key)}`, duplicate: true });
      continue;
    }
    seen.set(key, line);
    prompts.push({ line, name, text });
  }
  return { prompts, issues };
}

async function readUpload(req, p, kind) {
  if (kind !== 'text') throw new ApiError(422, 'This project uses image prompts: upload images instead.');
  if (!req.file) throw new ApiError(422, 'Choose a CSV file.', { prompts: ['Choose a CSV file.'] });
  const out = readPromptFile(req.file.buffer, req.file.originalname);
  if (out.prompts.length + out.issues.length > SPEECH.maxImportRows) {
    throw new ApiError(422, `A file can have at most ${SPEECH.maxImportRows.toLocaleString('en-US')} prompts. Split it into smaller files.`, { prompts: ['Too many rows.'] });
  }
  // texts the project already has (pool, handed out, legacy batches) count as duplicates too
  await adoptLegacy(p, 'text');
  const existing = new Set((await TextPrompt.distinct('text', ofProject(p, 'text'))).map((t) => String(t).replace(/\s+/g, ' ').trim().toLowerCase()));
  const fresh = [];
  for (const x of out.prompts) {
    if (existing.has(x.text.toLowerCase())) out.issues.push({ line: x.line, problem: 'Already in this project', duplicate: true });
    else fresh.push(x);
  }
  out.issues.sort((a, b) => a.line - b.line);
  return { prompts: fresh, issues: out.issues };
}

// POST /api/admin/projects/:id/prompts/preview (multipart "prompts") — what would be imported, nothing is saved
export const preview = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  const { prompts, issues } = await readUpload(req, p, kind);
  res.json({
    ready: prompts.length,
    skipped: issues.length,
    duplicates: issues.filter((x) => x.duplicate).length,
    sample: prompts.slice(0, 10).map(({ line, name, text }) => ({ line, name: name || null, text: text.length > 300 ? `${text.slice(0, 300)}…` : text })),
    issues: issues.slice(0, 200),
    namesMissing: prompts.filter((x) => !x.name).length,
  });
});

const nextOrder = async (Model, filter) => {
  const last = await Model.findOne({ ...filter, order: { $type: 'number' } }, { order: 1 }).sort({ order: -1 }).lean();
  return (last?.order || 0) + 1;
};

// POST /api/admin/projects/:id/prompts/import (multipart "prompts") — adds the new prompts to the pool (import order); problem rows are skipped
export const importPrompts = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  const { prompts, issues } = await readUpload(req, p, kind);
  if (!prompts.length) throw new ApiError(422, 'There is nothing new to import in this file.', { prompts: ['Nothing to import.'] });
  let order = await nextOrder(TextPrompt, { projectId: p._id });
  const now = new Date();
  const docs = prompts.map((x) => {
    const o = order++;
    return { name: x.name || `P${String(o).padStart(5, '0')}`, text: x.text, projectId: p._id, folderId: null, order: o, userId: req.user._id, status: 'active', createdAt: now, updatedAt: now };
  });
  for (let i = 0; i < docs.length; i += 1000) await TextPrompt.collection.insertMany(docs.slice(i, i + 1000), { ordered: false });
  await topUpEveryone(p, kind);
  res.status(201).json({ message: `${docs.length.toLocaleString('en-US')} prompt${docs.length === 1 ? '' : 's'} added${issues.length ? `, ${issues.length} skipped` : ''}.`, added: docs.length, skipped: issues.length });
});

/* ───────────── Image prompts ───────────── */

// POST /api/admin/projects/:id/prompts/images (multipart "file", one image per request) — image_to_speech prompts
export const uploadImage = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  if (kind !== 'image') throw new ApiError(422, 'This project uses text prompts: import a CSV instead.');
  let file;
  try {
    file = await receiveFile(req, res, SPEECH.maxImageMb * 1024 * 1024);
  } catch (err) {
    if (err?.code === 'LIMIT_FILE_SIZE') throw new ApiError(422, `The image is larger than ${SPEECH.maxImageMb} MB.`, { file: [`The image is larger than ${SPEECH.maxImageMb} MB.`] });
    throw new ApiError(422, 'Send one image at a time.', { file: ['Send one image at a time.'] });
  }
  if (!file) throw new ApiError(422, 'Choose an image.', { file: ['Choose an image.'] });
  const kindOf = await sniffFile(file.path, file.originalname);
  if (kindOf?.media !== 'image') {
    await fs.promises.unlink(file.path).catch(() => {});
    throw new ApiError(422, 'Only image files can be prompts.', { file: ['Only image files can be prompts.'] });
  }
  const name = plainText(path.basename(String(file.originalname || `image.${kindOf.ext}`))).slice(0, 150) || `image.${kindOf.ext}`;
  const storage = await store(file.path, collectionKey(p.name, 'prompts', name), kindOf.mime);
  const order = await nextOrder(ImagePrompt, { projectId: p._id, prompt: true });
  const doc = await ImagePrompt.create({ name: name.replace(/\.[^.]+$/, ''), projectId: p._id, prompt: true, folderId: null, order, userId: req.user._id, status: 'active', media: 'image', mime: kindOf.mime, size: file.size, storage });
  res.status(201).json({ message: 'Image added.', id: String(doc._id) });
});

/* ───────────── Edit / delete (pool only) ───────────── */

/** A prompt nobody holds and nobody has recorded (a released one may carry someone's old take). */
async function editableFilter(p, kind, ids) {
  const field = linkField(kind);
  const recorded = await Recording.distinct(field, { [field]: { $in: ids } });
  return { ...poolFilter(p, kind), _id: { $in: ids.filter((id) => !recorded.some((r) => String(r) === String(id))) } };
}

// PATCH /api/admin/projects/:id/prompts/:promptId { name, text } — only prompts in the pool that nobody has recorded
export const updatePrompt = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  const id = idOf(req.params.promptId);
  const Model = promptModel(kind);
  const doc = id && (await Model.findOne(await editableFilter(p, kind, [id])).lean());
  if (!doc) throw new ApiError(404, 'Prompt not found, or it is already handed out or recorded.');
  const name = String(req.body?.name ?? '').trim().slice(0, 150);
  const errors = {};
  if (!name) errors.name = ['Give the prompt a name.'];
  const set = { name, updatedAt: new Date() };
  if (kind === 'text') {
    const text = String(req.body?.text ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) errors.text = ['Write the text to read.'];
    else if (text.length > SPEECH.maxPromptChars) errors.text = [`At most ${SPEECH.maxPromptChars} characters.`];
    set.text = text;
  }
  if (Object.keys(errors).length) throw new ApiError(422, Object.values(errors)[0][0], errors);
  await Model.updateOne({ _id: doc._id, assignedTo: null }, { $set: set });
  res.json({ message: 'Prompt saved.' });
});

// DELETE /api/admin/projects/:id/prompts { ids: [..] } | { all: true } — only prompts in the pool that nobody has recorded
export const removePrompts = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  const Model = promptModel(kind);
  const ids = req.body?.all ? (await Model.find(poolFilter(p, kind), { _id: 1 }).lean()).map((d) => d._id) : idsOf(req.body);
  const docs = ids.length ? await Model.find(await editableFilter(p, kind, ids), { storage: 1 }).lean() : [];
  await Model.deleteMany({ _id: { $in: docs.map((d) => d._id) }, assignedTo: null });
  if (kind === 'image') await removeUnusedImages(docs);
  const kept = ids.length - docs.length;
  res.json({ message: `${plural(docs.length, 'prompt')} deleted${kept ? `; ${plural(kept, 'prompt')} kept (handed out or recorded)` : ''}.`, deleted: docs.length });
});
