import path from 'node:path';
import fs from 'node:fs';
import mongoose from 'mongoose';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { Folder } from '../models/Collection.js';
import { TextPrompt, ImagePrompt, Recording, recordingState } from '../models/ReadAloud.js';
import { READ_ALOUD, workTypeOf } from '../data/workTypes.js';
import { readAloudOf } from '../services/readAloudSettings.js';
import { tableQuery } from '../utils/tableQuery.js';
import { plainText } from '../utils/html.js';
import { parseCsv } from './adminFinance.controller.js';
import { receiveFile } from './collectionWork.controller.js';
import { sniffFile } from '../utils/fileSniff.js';
import { store, remove, collectionKey, legacyFileUrl } from '../services/collectionStorage.js';
import { signFileLink } from '../utils/signedLinks.js';

/**
 * Admin → project → Prompts (Read Aloud). Legacy: admins made a folder per worker (Admin\ImagesFolderController) and imported
 * a CSV "name,text" into it (Adnin\CSVController::store), or uploaded images into it. Now prompts go into the PROJECT's bank
 * (`projectId`, `folderId: null`); batches are made from the bank when workers start (script: copied, pool: moved). Legacy
 * prompts already in folders are listed too ("In a batch"). Bank prompts can be edited / deleted; prompts in batches can't.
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
  if (wt.workType !== 'read-aloud') throw new ApiError(422, 'Only Read Aloud projects have prompts.');
  return { p, kind: wt.media[0] === 'image' ? 'image' : 'text' };
}

const projectFolderIds = async (p) => (await Folder.find({ projectId: p._id, deletedAt: null }, { _id: 1 }).lean()).map((f) => f._id);

/** Every prompt of the project: its bank + the prompts already in its batches (legacy ones only live there). */
function scope(p, kind, folderIds, state) {
  const bank = kind === 'image' ? { projectId: p._id, prompt: true, folderId: null } : { projectId: p._id, folderId: null };
  const inBatches = { folderId: { $in: folderIds } };
  const base = state === 'bank' ? bank : state === 'batches' ? inBatches : { $or: [bank, inBatches] };
  return { $and: [base, ...(kind === 'text' ? [{ type: { $in: [null] } }] : [])] }; // text_translation rows are Translation's
}
const modelOf = (kind) => (kind === 'image' ? ImagePrompt : TextPrompt);
const linkField = (kind) => (kind === 'image' ? 'imageId' : 'textModelId');

function imageSrc(doc) {
  if (doc.storage?.key) return signFileLink({ c: 'images', id: String(doc._id) });
  return legacyFileUrl(doc.image) || null;
}

// GET /api/admin/projects/:id/prompts?state=all|bank|batches&q=&page=&perPage=&sort=
export const list = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  const t = tableQuery(req.query, { sortable: { order: 'order', name: 'name', createdAt: 'createdAt' }, defaultSort: 'order', defaultDir: 'asc' });
  const folderIds = await projectFolderIds(p);
  const state = ['bank', 'batches'].includes(req.query.state) ? req.query.state : 'all';
  const filter = { $and: [scope(p, kind, folderIds, state), t.search(kind === 'image' ? ['name'] : ['name', 'text'])] };
  const Model = modelOf(kind);
  const sort = t.sort.order ? { folderId: 1, order: t.sort.order, legacyId: t.sort.order, _id: t.sort.order } : t.sort;
  const [docs, total] = await Promise.all([Model.find(filter).sort(sort).skip(t.skip).limit(t.limit).lean(), Model.countDocuments(filter)]);

  const batches = new Map((await Folder.find({ _id: { $in: [...new Set(docs.map((d) => d.folderId).filter(Boolean).map(String))] } }, { name: 1, assignUserId: 1, userId: 1 }).lean()).map((f) => [String(f._id), f]));
  const workerIds = [...batches.values()].map((f) => f.assignUserId || f.userId).filter(Boolean);
  const users = new Map((await User.find({ _id: { $in: workerIds } }, { name: 1, email: 1 }).lean()).map((u) => [String(u._id), u]));
  const recs = await Recording.find({ [linkField(kind)]: { $in: docs.map((d) => d._id) } }, { [linkField(kind)]: 1, status: 1 }).lean();
  const recBy = new Map(recs.map((r) => [String(r[linkField(kind)]), r]));

  res.json({
    ...t.result(
      docs.map((d) => {
        const b = d.folderId ? batches.get(String(d.folderId)) : null;
        const w = b && users.get(String(b.assignUserId || b.userId));
        const r = recBy.get(String(d._id));
        return {
          id: String(d._id),
          name: plainText(d.name || ''),
          text: kind === 'text' ? plainText(d.text || '') : null,
          image: kind === 'image' ? imageSrc(d) : null,
          batch: b ? { id: String(b._id), name: plainText(b.name || 'Batch'), worker: w ? { id: String(w._id), name: plainText(w.name || ''), email: w.email } : null } : null,
          recording: r ? recordingState(r.status) : null,
          editable: !d.folderId,
          createdAt: d.createdAt,
        };
      }),
      total
    ),
    kind,
  });
});

// GET /api/admin/projects/:id/prompts/summary — { kind, total, bank, inBatches, recorded, accepted, rejected, review, settings }
export const summary = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  const folderIds = await projectFolderIds(p);
  const Model = modelOf(kind);
  const [bank, inBatches] = await Promise.all([Model.countDocuments(scope(p, kind, folderIds, 'bank')), Model.countDocuments(scope(p, kind, folderIds, 'batches'))]);
  // recordings by state: new ones carry folderId; legacy ones only link to the prompt
  const rows = inBatches
    ? await Model.aggregate([
        { $match: scope(p, kind, folderIds, 'batches') },
        { $project: { _id: 1 } },
        { $lookup: { from: 'transcribeResults', localField: '_id', foreignField: linkField(kind), as: 'r', pipeline: [{ $project: { status: 1 } }, { $limit: 1 }] } },
        { $unwind: '$r' },
        { $group: { _id: '$r.status', n: { $sum: 1 } } },
      ]).allowDiskUse(true)
    : [];
  const by = { review: 0, accepted: 0, rejected: 0 };
  for (const r of rows) by[recordingState(r._id)] += r.n;
  res.json({
    kind,
    total: bank + inBatches,
    bank,
    inBatches,
    recorded: by.review + by.accepted + by.rejected,
    ...by,
    batches: folderIds.length,
    settings: readAloudOf(p),
  });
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
    if (text.length > READ_ALOUD.maxPromptChars) {
      issues.push({ line, problem: `Longer than ${READ_ALOUD.maxPromptChars.toLocaleString('en-US')} characters` });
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
  if (out.prompts.length + out.issues.length > READ_ALOUD.maxImportRows) {
    throw new ApiError(422, `A file can have at most ${READ_ALOUD.maxImportRows.toLocaleString('en-US')} prompts. Split it into smaller files.`, { prompts: ['Too many rows.'] });
  }
  // texts the project already has (bank + batches) count as duplicates too
  const folderIds = await projectFolderIds(p);
  const existing = new Set((await TextPrompt.distinct('text', scope(p, 'text', folderIds, 'all'))).map((t) => String(t).replace(/\s+/g, ' ').trim().toLowerCase()));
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

// POST /api/admin/projects/:id/prompts/import (multipart "prompts") — adds the new prompts to the bank; problem rows are skipped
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
  res.status(201).json({ message: `${docs.length.toLocaleString('en-US')} prompt${docs.length === 1 ? '' : 's'} added${issues.length ? `, ${issues.length} skipped` : ''}.`, added: docs.length, skipped: issues.length });
});

/* ───────────── Image prompts ───────────── */

// POST /api/admin/projects/:id/prompts/images (multipart "file", one image per request) — image_to_speech prompts
export const uploadImage = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  if (kind !== 'image') throw new ApiError(422, 'This project uses text prompts: import a CSV instead.');
  let file;
  try {
    file = await receiveFile(req, res, READ_ALOUD.maxImageMb * 1024 * 1024);
  } catch (err) {
    if (err?.code === 'LIMIT_FILE_SIZE') throw new ApiError(422, `The image is larger than ${READ_ALOUD.maxImageMb} MB.`, { file: [`The image is larger than ${READ_ALOUD.maxImageMb} MB.`] });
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

/* ───────────── Edit / delete (bank only) ───────────── */

// PATCH /api/admin/projects/:id/prompts/:promptId { name, text } — bank prompts only (a batch's prompt may already be recorded)
export const updatePrompt = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  const id = idOf(req.params.promptId);
  const Model = modelOf(kind);
  const doc = id && (await Model.findOne({ _id: id, ...scope(p, kind, [], 'bank') }).lean());
  if (!doc) throw new ApiError(404, 'Prompt not found, or it is already in a batch.');
  const name = String(req.body?.name ?? '').trim().slice(0, 150);
  const errors = {};
  if (!name) errors.name = ['Give the prompt a name.'];
  const set = { name, updatedAt: new Date() };
  if (kind === 'text') {
    const text = String(req.body?.text ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) errors.text = ['Write the text to read.'];
    else if (text.length > READ_ALOUD.maxPromptChars) errors.text = [`At most ${READ_ALOUD.maxPromptChars} characters.`];
    set.text = text;
  }
  if (Object.keys(errors).length) throw new ApiError(422, Object.values(errors)[0][0], errors);
  await Model.updateOne({ _id: doc._id }, { $set: set });
  res.json({ message: 'Prompt saved.' });
});

// DELETE /api/admin/projects/:id/prompts { ids: [..] } | { all: true } — only prompts still in the bank
export const removePrompts = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  const Model = modelOf(kind);
  const filter = scope(p, kind, [], 'bank');
  if (!req.body?.all) {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(idOf).filter(Boolean) : [];
    if (!ids.length || ids.length > 5000) throw new ApiError(422, 'Select between 1 and 5,000 prompts.');
    filter.$and.push({ _id: { $in: ids } });
  }
  const docs = await Model.find(filter, { storage: 1 }).lean();
  await Model.deleteMany({ _id: { $in: docs.map((d) => d._id) } });
  if (kind === 'image') await Promise.all(docs.filter((d) => d.storage?.key).map((d) => remove(d.storage).catch(() => {})));
  res.json({ message: `${docs.length.toLocaleString('en-US')} prompt${docs.length === 1 ? '' : 's'} deleted.`, deleted: docs.length });
});
