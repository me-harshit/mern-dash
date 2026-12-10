import fs from 'node:fs';
import mongoose from 'mongoose';
import multer from 'multer';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { ProjectRemark } from '../models/Project.js';
import { Folder, isLockedFolder } from '../models/Collection.js';
import { Recording, recordingState } from '../models/ReadAloud.js';
import { READ_ALOUD, workTypeOf, workTypeLabel } from '../data/workTypes.js';
import { plainText, projectHtml } from '../utils/html.js';
import { isGranted } from '../utils/projectPermissions.js';
import { signFileLink } from '../utils/signedLinks.js';
import { readWavInfo } from '../utils/wav.js';
import { collectionKey, store, remove, legacyFileUrl } from '../services/collectionStorage.js';
import { readAloudOf } from '../services/readAloudSettings.js';
import { workerRates } from '../services/folderPricing.js';
import { promptKind, promptScope, promptModel, linkField, imageSrc } from '../services/readAloudPrompts.js';
import { findProject } from './projects.controller.js';
import { consentState, receiveFile, FOLDER_STATUS_LABEL } from './collectionWork.controller.js';

/**
 * Read Aloud work area, worker side (legacy /transcribe-studio, text_to_speech + image_to_speech).
 * API /api/account/work/read-aloud/:projectId (projectId = uniqueId).
 *
 *  - pool:   the worker takes the next `batchSize` prompts of the bank ("Get next batch"): a new folder (slot `batch-<n>`, so a double
 *            click can't make two) and the prompts move into it. One unfinished batch at a time, `maxBatches` in total (0 = no limit).
 *  - script: every worker gets one batch (slot `script`) with a COPY of the bank (copies keep `sourceId`); prompts added to the bank
 *            later are copied in the next time they open the project. Copies keep the text as it was when it was handed out.
 *  Legacy batches (an admin set `assignUserId`) show up as they are.
 *
 * A recording = one mono PCM WAV per worker + prompt, recorded in the browser at the project's sample rate. The server reads the
 * WAV header (format, sample rate, length) — the length that is paid comes from the file, never from the browser. Re-recording is
 * allowed until the recording is accepted, its batch is closed (complete / paid / frozen) or it was paid. Files are PRIVATE
 * (services/collectionStorage.js) and read through signed links.
 */
const MB = 1024 * 1024;

async function access(req) {
  const p = await findProject(req.params.projectId);
  if (workTypeOf(p).workType !== 'read-aloud') throw new ApiError(404, 'This project has no recording area.');
  if (!isGranted(req.user.projectPermission, p)) throw new ApiError(403, 'You don’t have access to this project yet. Apply and wait for approval.');
  return { p, kind: promptKind(p), s: readAloudOf(p) };
}

async function requireConsent(p, user) {
  const c = await consentState(p, user);
  if (c.required && !c.signed) throw new ApiError(403, 'Sign the project’s consent form before recording.');
}

/** The worker's batches: legacy ones point at them with `assignUserId`; new ones set it too. */
const myBatches = (p, user) => Folder.find({ projectId: p._id, assignUserId: user._id, deletedAt: null }).sort({ createdAt: 1, _id: 1 }).lean();

const promptFilter = (kind, folderIds) => ({ folderId: { $in: folderIds }, ...(kind === 'text' ? { type: { $in: [null] } } : {}) });

/**
 * "Same script" projects: the worker's single batch, holding a copy of every bank prompt. Made on first open; prompts added to the
 * bank later are copied in on the next open. Workers who already have (legacy) batches in the project get none.
 */
async function ensureScript(p, kind, user, batches) {
  if (batches.length && !batches.some((b) => b.slot === 'script')) return batches;
  const Model = promptModel(kind);
  const bank = await Model.find(promptScope(p, kind, [], 'bank')).sort({ order: 1, _id: 1 }).lean();
  if (!bank.length) return batches;
  let batch = batches.find((b) => b.slot === 'script');
  if (!batch) {
    try {
      batch = (await Folder.create({ name: 'Your script', slot: 'script', projectId: p._id, userId: user._id, assignUserId: user._id, status: 'active' })).toObject();
    } catch (err) {
      if (err?.code !== 11000) throw err;
      batch = await Folder.findOne({ projectId: p._id, userId: user._id, slot: 'script' }).lean(); // opened twice at once
    }
  }
  const have = new Set((await Model.distinct('sourceId', { folderId: batch._id })).map(String));
  const missing = bank.filter((b) => !have.has(String(b._id)));
  if (missing.length) {
    const copy = (b) =>
      kind === 'image'
        ? { name: b.name, storage: b.storage, image: b.image, mime: b.mime, size: b.size, prompt: true, projectId: p._id, folderId: batch._id, order: b.order, sourceId: b._id, userId: b.userId, status: 'active' }
        : { name: b.name, text: b.text, projectId: p._id, folderId: batch._id, order: b.order, sourceId: b._id, userId: b.userId, status: 'active' };
    await Model.insertMany(missing.map(copy), { ordered: false });
  }
  return batches.some((b) => String(b._id) === String(batch._id)) ? batches : [...batches, batch];
}

/** Per batch: prompts, recorded, in review / accepted / rejected, accepted seconds — the worker's own recordings only. */
async function batchCounts(kind, user, folderIds) {
  const out = new Map(folderIds.map((id) => [String(id), { prompts: 0, recorded: 0, review: 0, accepted: 0, rejected: 0, acceptedSeconds: 0, seconds: 0 }]));
  if (!folderIds.length) return out;
  const Model = promptModel(kind);
  const prompts = await Model.find(promptFilter(kind, folderIds), { folderId: 1 }).lean();
  const folderOf = new Map(prompts.map((x) => [String(x._id), String(x.folderId)]));
  for (const x of prompts) out.get(String(x.folderId)).prompts += 1;
  const field = linkField(kind);
  const recs = await Recording.find({ userId: user._id, [field]: { $in: prompts.map((x) => x._id) } }, { [field]: 1, status: 1, length: 1 }).lean();
  const seen = new Set();
  for (const r of recs) {
    const key = String(r[field]);
    if (seen.has(key)) continue; // legacy duplicates: count a prompt once
    seen.add(key);
    const c = out.get(folderOf.get(key));
    const st = recordingState(r.status);
    c.recorded += 1;
    c[st] += 1;
    c.seconds += Number(r.length) || 0;
    if (st === 'accepted') c.acceptedSeconds += Number(r.length) || 0;
  }
  return out;
}

function batchView(f, c) {
  const left = Math.max(0, c.prompts - c.recorded);
  const status = Number(f.isFrozen) === 1 ? 'frozen' : f.status || 'active';
  return {
    id: String(f._id),
    name: plainText(f.name || 'Batch'),
    status,
    statusLabel: status === 'frozen' ? 'Frozen' : status === 'active' ? (left ? 'Recording' : 'Recorded') : FOLDER_STATUS_LABEL[status] || status,
    locked: isLockedFolder(f),
    counts: { ...c, left },
    finished: c.prompts > 0 && left === 0,
    createdAt: f.createdAt,
  };
}

/** What the worker earns per accepted minute / hour: their negotiated rate (same unit) or the project price. */
async function yourRate(p, user) {
  const r = (await workerRates(p._id, [user._id])).get(String(user._id));
  return Number(r?.rate) > 0 ? Number(r.rate) : Number(p.price) || 0;
}

/** Whether the worker may take a new pool batch now, and why not. */
function nextBatchState(s, batches, bankLeft) {
  if (s.promptMode !== 'pool') return { can: false };
  const open = batches.find((b) => !b.locked && !b.finished);
  if (open) return { can: false, reason: `Finish “${open.name}” first: ${open.counts.left} prompt${open.counts.left === 1 ? '' : 's'} left to record.` };
  if (s.maxBatches && batches.length >= s.maxBatches) return { can: false, reason: `You have taken all ${s.maxBatches} batch${s.maxBatches === 1 ? '' : 'es'} this project allows.` };
  if (!bankLeft) return { can: false, reason: 'No prompts are waiting right now. Check back later.' };
  return { can: true };
}

function settingsView(s) {
  return { promptMode: s.promptMode, batchSize: s.batchSize, maxBatches: s.maxBatches, sampleRate: s.sampleRate, minSeconds: s.minSeconds, maxSeconds: s.maxSeconds, payUnit: s.payUnit };
}

// GET /api/account/work/read-aloud/:projectId — the work area: project, settings, consent, the worker's batches
export const home = asyncHandler(async (req, res) => {
  const { p, kind, s } = await access(req);
  let batches = await myBatches(p, req.user);
  if (s.promptMode === 'script') batches = await ensureScript(p, kind, req.user, batches);
  const [consent, counts, rate, bankLeft] = await Promise.all([
    consentState(p, req.user),
    batchCounts(kind, req.user, batches.map((b) => b._id)),
    yourRate(p, req.user),
    s.promptMode === 'pool' ? promptModel(kind).countDocuments(promptScope(p, kind, [], 'bank')) : 0,
  ]);
  const views = batches.map((b) => batchView(b, counts.get(String(b._id))));
  const totals = views.reduce(
    (t, b) => ({ prompts: t.prompts + b.counts.prompts, recorded: t.recorded + b.counts.recorded, review: t.review + b.counts.review, accepted: t.accepted + b.counts.accepted, rejected: t.rejected + b.counts.rejected, acceptedSeconds: t.acceptedSeconds + b.counts.acceptedSeconds }),
    { prompts: 0, recorded: 0, review: 0, accepted: 0, rejected: 0, acceptedSeconds: 0 }
  );
  const next = nextBatchState(s, views, bankLeft);
  res.json({
    project: {
      uniqueId: p.uniqueId,
      workType: 'read-aloud',
      name: plainText(p.name),
      typeLabel: workTypeLabel(p),
      kind,
      status: p.status,
      price: rate,
      shortDescription: plainText(p.shortDescription || ''),
      description: projectHtml(p.description),
    },
    settings: settingsView(s),
    consent: { required: consent.required, signed: consent.signed },
    batches: views.reverse(), // newest first
    totals,
    next,
    // "same script" with one batch: the page opens it straight away
    single: s.promptMode === 'script' && views.length === 1 ? views[0].id : null,
  });
});

// POST …/batches — take the next batch of the pool
export const takeBatch = asyncHandler(async (req, res) => {
  const { p, kind, s } = await access(req);
  if (s.promptMode !== 'pool') throw new ApiError(422, 'Every worker records the same script in this project.');
  await requireConsent(p, req.user);
  const batches = await myBatches(p, req.user);
  const counts = await batchCounts(kind, req.user, batches.map((b) => b._id));
  const Model = promptModel(kind);
  const next = nextBatchState(s, batches.map((b) => batchView(b, counts.get(String(b._id)))), await Model.countDocuments(promptScope(p, kind, [], 'bank')));
  if (!next.can) throw new ApiError(422, next.reason);

  const n = batches.length + 1;
  let folder;
  try {
    folder = await Folder.create({ name: `Batch ${n}`, slot: `batch-${n}`, projectId: p._id, userId: req.user._id, assignUserId: req.user._id, status: 'active' });
  } catch (err) {
    if (err?.code === 11000) throw new ApiError(409, 'A batch is already being prepared for you. Reload the page.');
    throw err;
  }
  // move the next prompts in; two workers taking at the same moment can collide on a few rows, so top up until the batch is full
  let moved = 0;
  for (let tries = 0; tries < 5 && moved < s.batchSize; tries += 1) {
    const ids = (await Model.find(promptScope(p, kind, [], 'bank'), { _id: 1 }).sort({ order: 1, _id: 1 }).limit(s.batchSize - moved).lean()).map((x) => x._id);
    if (!ids.length) break;
    const r = await Model.updateMany({ _id: { $in: ids }, folderId: null }, { $set: { folderId: folder._id } });
    moved += r.modifiedCount;
  }
  if (!moved) {
    await Folder.deleteOne({ _id: folder._id });
    throw new ApiError(422, 'No prompts are waiting right now. Check back later.');
  }
  res.status(201).json({ message: `Batch ${n} is ready: ${moved} prompt${moved === 1 ? '' : 's'} to record.`, id: String(folder._id) });
});

async function ownBatch(req, p) {
  const id = req.params.folderId;
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, 'Batch not found');
  const f = await Folder.findOne({ _id: id, projectId: p._id, assignUserId: req.user._id, deletedAt: null }).lean();
  if (!f) throw new ApiError(404, 'Batch not found');
  return f;
}

function recordingView(r, remarks) {
  if (!r) return null;
  const state = recordingState(r.status);
  const src = r.storage?.key ? signFileLink({ c: 'transcribeResults', id: String(r._id) }) : legacyFileUrl(r.fileUrl) || null;
  return {
    id: String(r._id),
    state,
    seconds: Number(r.length) || 0,
    src,
    feedback: state === 'rejected' ? [remarks.get(String(r.remarkId)), plainText(r.comment || '')].filter(Boolean).join(' — ') : '',
    trimmed: Boolean(r.trimmedAt),
    paid: Boolean(r.paidAt),
    updatedAt: r.updatedAt || r.createdAt,
  };
}

const canRedo = (f, r) => !isLockedFolder(f) && (!r || (!r.paidAt && recordingState(r.status) !== 'accepted'));

// GET …/batches/:folderId — the batch's prompts in order, with the worker's recording of each
export const showBatch = asyncHandler(async (req, res) => {
  const { p, kind, s } = await access(req);
  const f = await ownBatch(req, p);
  const Model = promptModel(kind);
  const prompts = await Model.find(promptFilter(kind, [f._id])).sort({ order: 1, legacyId: 1, _id: 1 }).lean();
  const field = linkField(kind);
  const recs = await Recording.find({ userId: req.user._id, [field]: { $in: prompts.map((x) => x._id) } }).sort({ updatedAt: -1 }).lean();
  const byPrompt = new Map();
  for (const r of recs) if (!byPrompt.has(String(r[field]))) byPrompt.set(String(r[field]), r);
  const remarkIds = [...new Set(recs.map((r) => r.remarkId).filter(Boolean).map(String))];
  const remarks = new Map((remarkIds.length ? await ProjectRemark.find({ _id: { $in: remarkIds } }, { remark: 1 }).lean() : []).map((r) => [String(r._id), plainText(r.remark)]));
  const counts = (await batchCounts(kind, req.user, [f._id])).get(String(f._id));
  const consent = await consentState(p, req.user);
  res.json({
    project: { uniqueId: p.uniqueId, workType: 'read-aloud', name: plainText(p.name), kind, price: await yourRate(p, req.user) },
    settings: settingsView(s),
    consent: { required: consent.required, signed: consent.signed },
    batch: batchView(f, counts),
    prompts: prompts.map((x) => {
      const r = byPrompt.get(String(x._id));
      return {
        id: String(x._id),
        name: plainText(x.name || ''),
        text: kind === 'text' ? plainText(x.text || '') : undefined,
        image: kind === 'image' ? imageSrc(x) : undefined,
        recording: recordingView(r, remarks),
        canRecord: canRedo(f, r),
      };
    }),
  });
});

async function batchPrompt(req, p, kind, f) {
  const id = req.params.promptId;
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, 'Prompt not found');
  const x = await promptModel(kind).findOne({ _id: id, ...promptFilter(kind, [f._id]) }).lean();
  if (!x) throw new ApiError(404, 'Prompt not found');
  return x;
}

const secondsText = (n) => `${n} second${n === 1 ? '' : 's'}`;

// POST …/batches/:folderId/prompts/:promptId/recording (multipart `file`, a WAV) — save or replace the worker's recording
export const saveRecording = asyncHandler(async (req, res) => {
  const { p, kind, s } = await access(req);
  await requireConsent(p, req.user);
  const f = await ownBatch(req, p);
  const prompt = await batchPrompt(req, p, kind, f);
  const field = linkField(kind);
  const filter = { userId: req.user._id, [field]: prompt._id };
  const existing = await Recording.findOne(filter).sort({ updatedAt: -1 }).lean();
  if (isLockedFolder(f)) throw new ApiError(422, 'This batch is closed.');
  if (!canRedo(f, existing)) throw new ApiError(422, 'This recording was accepted and can’t be replaced.');

  // the longest allowed take (or the module's maximum) as 16-bit mono at the project's rate, plus room for the header
  const maxBytes = (s.maxSeconds || READ_ALOUD.maxSeconds) * s.sampleRate * 2 + MB;
  let file;
  try {
    file = await receiveFile(req, res, maxBytes);
  } catch (err) {
    if (err?.code === 'LIMIT_FILE_SIZE') throw new ApiError(422, 'The recording is too long.', { file: ['The recording is too long.'] });
    if (err instanceof multer.MulterError) throw new ApiError(422, 'Send one recording at a time.', { file: ['Send one recording at a time.'] });
    throw err;
  }
  if (!file) throw new ApiError(422, 'Record the prompt first.', { file: ['Record the prompt first.'] });
  const tmp = file.path;
  try {
    const wav = await readWavInfo(tmp);
    if (!wav || wav.format !== 1 || wav.bitsPerSample !== 16) throw new ApiError(422, 'The recording must be a 16-bit PCM WAV file.', { file: ['Not a 16-bit PCM WAV file.'] });
    if (wav.channels !== 1) throw new ApiError(422, 'The recording must be mono (one channel).', { file: ['Not mono.'] });
    if (wav.sampleRate !== s.sampleRate) throw new ApiError(422, `The recording must be at ${s.sampleRate / 1000} kHz (it is ${wav.sampleRate / 1000} kHz). Reload the page and record again.`, { file: ['Wrong sample rate.'] });
    const seconds = Math.round(wav.seconds * 100) / 100;
    if (seconds < Math.max(0.3, s.minSeconds)) throw new ApiError(422, `The recording is too short: at least ${secondsText(Math.max(1, s.minSeconds))}.`, { file: ['Too short.'] });
    if (s.maxSeconds && seconds > s.maxSeconds + 0.5) throw new ApiError(422, `The recording is too long: at most ${secondsText(s.maxSeconds)}.`, { file: ['Too long.'] });

    const base = String(prompt.name || 'prompt').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'prompt';
    const storage = await store(tmp, collectionKey(p.name, req.user.name || String(req.user._id), `${base}.wav`), 'audio/wav');
    const set = {
      storage,
      mime: 'audio/wav',
      name: `${base}.wav`,
      length: seconds,
      sampleRate: wav.sampleRate,
      audioType: 'audio/wav',
      status: 'IN_PROGRESS',
      folderId: f._id,
      projectId: p._id,
      mode: 'live',
    };
    const unset = { comment: '', remarkId: '', reviewedBy: '', reviewedAt: '', fileUrl: '', original: '', trimmedBy: '', trimmedAt: '' };
    // only replace a take that can still be replaced (a reviewer may have accepted it a moment ago)
    const saved = existing
      ? await Recording.findOneAndUpdate({ _id: existing._id, status: { $ne: 'active' }, paidAt: null }, { $set: set, $unset: unset }, { new: true }).lean()
      : (await Recording.create({ ...filter, ...set })).toObject();
    if (!saved) {
      await remove(storage).catch(() => {});
      throw new ApiError(422, 'This recording was accepted and can’t be replaced.');
    }
    if (existing?.storage?.key) await remove(existing.storage).catch(() => {});
    if (existing?.original?.storage?.key) await remove(existing.original.storage).catch(() => {});
    res.status(existing ? 200 : 201).json({ message: existing ? 'Recording replaced.' : 'Recording saved.', recording: recordingView(saved, new Map()) });
  } finally {
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
  }
});

// DELETE …/batches/:folderId/prompts/:promptId/recording — remove the worker's take (not once accepted or paid)
export const deleteRecording = asyncHandler(async (req, res) => {
  const { p, kind } = await access(req);
  const f = await ownBatch(req, p);
  const prompt = await batchPrompt(req, p, kind, f);
  const r = await Recording.findOne({ userId: req.user._id, [linkField(kind)]: prompt._id }).sort({ updatedAt: -1 }).lean();
  if (!r) throw new ApiError(404, 'There is no recording to delete.');
  if (!canRedo(f, r)) throw new ApiError(422, 'This recording was accepted and can’t be deleted.');
  const gone = await Recording.deleteOne({ _id: r._id, status: { $ne: 'active' }, paidAt: null });
  if (!gone.deletedCount) throw new ApiError(422, 'This recording was accepted and can’t be deleted.');
  for (const st of [r.storage, r.original?.storage]) if (st?.key) await remove(st).catch(() => {});
  res.json({ message: 'Recording deleted.' });
});

