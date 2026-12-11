import fs from 'node:fs';
import mongoose from 'mongoose';
import multer from 'multer';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { ProjectRemark } from '../models/Project.js';
import { Recording, recordingState, STATE_STATUS } from '../models/Speech.js';
import { SPEECH, workTypeOf, workTypeLabel } from '../data/workTypes.js';
import { plainText, projectHtml } from '../utils/html.js';
import { isGranted } from '../utils/projectPermissions.js';
import { signFileLink } from '../utils/signedLinks.js';
import { tableQuery } from '../utils/tableQuery.js';
import { readWavInfo } from '../utils/wav.js';
import { collectionKey, store, remove, legacyFileUrl } from '../services/collectionStorage.js';
import { speechOf } from '../services/speechSettings.js';
import { workerRates } from '../services/folderPricing.js';
import { promptKind, promptModel, linkField, imageSrc, ofProject, poolFilter } from '../services/speechPrompts.js';
import { HELD, adoptLegacy, adoptLegacyReviewers, fillWindow, participantFolder, touch, skip, markRecorded, markDeleted } from '../services/speechPool.js';
import { autoAssignFolder } from '../services/qcAssign.js';
import { findProject } from './projects.controller.js';
import { consentState, receiveFile } from './collectionWork.controller.js';

/**
 * Speech work area, participant side (was Read Aloud; legacy /transcribe-studio, text_to_speech + image_to_speech).
 * API /api/account/work/speech/:projectId (projectId = uniqueId).
 *
 * The page shows the prompts the participant HOLDS (services/speechPool.js: N at a time from the shared pool, to record / in
 * review / to record again) and their history. Every visit tops them up, so prompts added to the pool or a higher N reach them.
 *
 * A recording = one mono PCM WAV per participant + prompt, recorded in the browser at the project's sample rate. The server reads
 * the WAV header (format, sample rate, length): the length that is paid comes from the file, never from the browser. A take can be
 * replaced or deleted until it is accepted or paid. Files are PRIVATE (services/collectionStorage.js), read through signed links.
 */
const MB = 1024 * 1024;

async function access(req) {
  const p = await findProject(req.params.projectId);
  if (workTypeOf(p).workType !== 'speech') throw new ApiError(404, 'This project has no recording area.');
  if (!isGranted(req.user.projectPermission, p)) throw new ApiError(403, 'You don’t have access to this project yet. Apply and wait for approval.');
  return { p, kind: promptKind(p), s: speechOf(p) };
}

async function requireConsent(p, user) {
  const c = await consentState(p, user);
  if (c.required && !c.signed) throw new ApiError(403, 'Sign the project’s consent form before recording.');
}

/** What the participant earns per accepted minute / hour: their negotiated rate (same unit) or the project price. */
async function yourRate(p, user) {
  const r = (await workerRates(p._id, [user._id])).get(String(user._id));
  return Number(r?.rate) > 0 ? Number(r.rate) : Number(p.price) || 0;
}

const remarksOf = async (recs) => {
  const ids = [...new Set(recs.map((r) => r.remarkId).filter(Boolean).map(String))];
  return new Map((ids.length ? await ProjectRemark.find({ _id: { $in: ids } }, { remark: 1 }).lean() : []).map((r) => [String(r._id), plainText(r.remark)]));
};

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

/** The participant's latest recording of each prompt. */
async function latestRecordings(kind, userId, ids) {
  const field = linkField(kind);
  const recs = await Recording.find({ userId, [field]: { $in: ids } }).sort({ updatedAt: -1 }).lean();
  const by = new Map();
  for (const r of recs) if (!by.has(String(r[field]))) by.set(String(r[field]), r);
  return by;
}

const promptView = (kind, x, r, remarks) => ({
  id: String(x._id),
  name: plainText(x.name || ''),
  text: kind === 'text' ? plainText(x.text || '') : undefined,
  image: kind === 'image' ? imageSrc(x) : undefined,
  recording: recordingView(r, remarks),
  rejections: Number(x.rejections) || 0,
  canRecord: !r || (!r.paidAt && recordingState(r.status) !== 'accepted'),
  canSkip: x.poolState !== 'review',
});

/** Totals over everything the participant recorded in the project (legacy batches included once adopted). */
async function totalsOf(p, kind, userId) {
  const Model = promptModel(kind);
  const [byState, audio] = await Promise.all([
    Model.aggregate([{ $match: { ...ofProject(p, kind), assignedTo: userId } }, { $group: { _id: '$poolState', n: { $sum: 1 } } }]),
    Recording.aggregate([{ $match: { projectId: p._id, userId, status: 'active' } }, { $group: { _id: null, s: { $sum: '$length' } } }]),
  ]);
  const t = { todo: 0, review: 0, rejected: 0, accepted: 0, closed: 0 };
  for (const r of byState) if (r._id in t) t[r._id] = r.n;
  return { ...t, held: t.todo + t.review + t.rejected, acceptedSeconds: audio[0]?.s || 0 };
}

const settingsView = (s) => ({ perParticipant: s.perParticipant, maxAccepted: s.maxAccepted, sampleRate: s.sampleRate, minSeconds: s.minSeconds, maxSeconds: s.maxSeconds, payUnit: s.payUnit });

// GET /api/account/work/speech/:projectId — project, settings, consent, the prompts the participant holds (+ a top-up first)
export const home = asyncHandler(async (req, res) => {
  const { p, kind, s } = await access(req);
  const uid = req.user._id;
  await adoptLegacy(p, kind, uid);
  await adoptLegacyReviewers(p, uid);
  await fillWindow(p, uid, { kind, s });
  const Model = promptModel(kind);
  const [held, folder, consent, rate, totals, poolLeft] = await Promise.all([
    Model.find({ ...ofProject(p, kind), assignedTo: uid, poolState: { $in: HELD } }).sort({ assignedAt: 1, order: 1, legacyId: 1, _id: 1 }).lean(),
    participantFolder(p, uid),
    consentState(p, req.user),
    yourRate(p, req.user),
    totalsOf(p, kind, uid),
    Model.countDocuments({ ...poolFilter(p, kind), excludedUsers: { $ne: uid } }),
  ]);
  const recs = await latestRecordings(kind, uid, held.map((x) => x._id));
  const remarks = await remarksOf([...recs.values()]);
  const capReached = s.maxAccepted > 0 && totals.accepted >= s.maxAccepted;
  res.json({
    project: {
      uniqueId: p.uniqueId,
      workType: 'speech',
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
    prompts: held.map((x) => promptView(kind, x, recs.get(String(x._id)), remarks)),
    totals,
    // why nothing new arrives: paused by an admin, cap reached, or the pool is empty
    paused: Boolean(folder.paused),
    capReached,
    poolEmpty: poolLeft === 0,
    skipReasons: SPEECH.skipReasons,
    maxRejections: SPEECH.maxRejections,
  });
});

// GET …/history?page&perPage&q&state=all|review|accepted|rejected — every recording the participant made in the project
export const history = asyncHandler(async (req, res) => {
  const { p, kind } = await access(req);
  const t = tableQuery(req.query, { sortable: { updatedAt: 'updatedAt', length: 'length' }, defaultSort: 'updatedAt' });
  const filter = { projectId: p._id, userId: req.user._id };
  if (STATE_STATUS[req.query.state]) filter.status = STATE_STATUS[req.query.state];
  const field = linkField(kind);
  const Model = promptModel(kind);
  if (t.q) {
    const ids = await Model.find({ ...ofProject(p, kind), ...t.search(kind === 'image' ? ['name'] : ['name', 'text']) }, { _id: 1 }).limit(5000).lean();
    filter[field] = { $in: ids.map((x) => x._id) };
  }
  const [recs, total] = await Promise.all([Recording.find(filter).sort(t.sort).skip(t.skip).limit(t.limit).lean(), Recording.countDocuments(filter)]);
  const prompts = new Map((await Model.find({ _id: { $in: recs.map((r) => r[field]).filter(Boolean) } }).lean()).map((x) => [String(x._id), x]));
  const remarks = await remarksOf(recs);
  res.json(
    t.result(
      recs.map((r) => {
        const x = prompts.get(String(r[field]));
        return {
          id: String(r._id),
          prompt: x ? { name: plainText(x.name || ''), text: kind === 'text' ? plainText(x.text || '') : null, image: kind === 'image' ? imageSrc(x) : null } : null,
          // still theirs to work on (shown in "Your prompts") vs. moved on (accepted, skipped, sent to someone else)
          held: Boolean(x && String(x.assignedTo) === String(req.user._id) && HELD.includes(x.poolState)),
          ...recordingView(r, remarks),
        };
      }),
      total
    )
  );
});

/** A prompt the participant holds. */
async function heldPrompt(req, p, kind) {
  const id = req.params.promptId;
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, 'Prompt not found');
  const x = await promptModel(kind).findOne({ _id: id, ...ofProject(p, kind), assignedTo: req.user._id, poolState: { $in: HELD } }).lean();
  if (!x) throw new ApiError(404, 'This prompt isn’t yours to record any more. Reload the page.');
  return x;
}

const secondsText = (n) => `${n} second${n === 1 ? '' : 's'}`;

// POST …/prompts/:promptId/recording (multipart `file`, a WAV) — save or replace the participant's recording
export const saveRecording = asyncHandler(async (req, res) => {
  const { p, kind, s } = await access(req);
  await requireConsent(p, req.user);
  const prompt = await heldPrompt(req, p, kind);
  const field = linkField(kind);
  const filter = { userId: req.user._id, [field]: prompt._id };
  const existing = await Recording.findOne(filter).sort({ updatedAt: -1 }).lean();
  if (existing && (existing.paidAt || recordingState(existing.status) === 'accepted')) throw new ApiError(422, 'This recording was accepted and can’t be replaced.');

  // the longest allowed take (or the module's maximum) as 16-bit mono at the project's rate, plus room for the header
  const maxBytes = (s.maxSeconds || SPEECH.maxSeconds) * s.sampleRate * 2 + MB;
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

    const folder = await participantFolder(p, req.user._id);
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
      folderId: folder._id,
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
    await markRecorded(p, kind, req.user._id, prompt._id);
    await touch(p, req.user._id);
    if (!folder.qualityAssuranceId) await autoAssignFolder(p, folder._id); // the project's QC teams pick a reviewer (never throws)
    res.status(existing ? 200 : 201).json({ message: existing ? 'Recording replaced.' : 'Recording saved.', recording: recordingView(saved, new Map()) });
  } finally {
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
  }
});

// DELETE …/prompts/:promptId/recording — remove the participant's take (not once accepted or paid)
export const deleteRecording = asyncHandler(async (req, res) => {
  const { p, kind } = await access(req);
  const prompt = await heldPrompt(req, p, kind);
  const r = await Recording.findOne({ userId: req.user._id, [linkField(kind)]: prompt._id }).sort({ updatedAt: -1 }).lean();
  if (!r) throw new ApiError(404, 'There is no recording to delete.');
  if (r.paidAt || recordingState(r.status) === 'accepted') throw new ApiError(422, 'This recording was accepted and can’t be deleted.');
  const gone = await Recording.deleteOne({ _id: r._id, status: { $ne: 'active' }, paidAt: null });
  if (!gone.deletedCount) throw new ApiError(422, 'This recording was accepted and can’t be deleted.');
  for (const st of [r.storage, r.original?.storage]) if (st?.key) await remove(st).catch(() => {});
  await markDeleted(p, kind, req.user._id, prompt._id, (Number(prompt.rejections) || 0) > 0);
  await touch(p, req.user._id);
  res.json({ message: 'Recording deleted.' });
});

// POST …/prompts/:promptId/skip { reason, note } — hand a prompt back with a reason; it goes to someone else
export const skipPrompt = asyncHandler(async (req, res) => {
  const { p, kind } = await access(req);
  const reason = String(req.body?.reason ?? '');
  const note = plainText(String(req.body?.note ?? '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
  if (!SPEECH.skipReasons.some((r) => r.value === reason)) throw new ApiError(422, 'Choose why you are skipping this prompt.', { reason: ['Choose a reason.'] });
  if (reason === 'other' && note.length < 3) throw new ApiError(422, 'Tell us what is wrong with this prompt.', { note: ['Write a few words.'] });
  const prompt = await heldPrompt(req, p, kind);
  if (prompt.poolState === 'review') throw new ApiError(422, 'This prompt is waiting for review and can’t be skipped.');
  const ok = await skip(p, kind, req.user._id, prompt._id, reason, note || undefined);
  if (!ok) throw new ApiError(409, 'This prompt changed a moment ago. Reload the page.');
  res.json({ message: 'Prompt skipped. It goes to someone else.' });
});
