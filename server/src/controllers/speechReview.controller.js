import fs from 'node:fs';
import mongoose from 'mongoose';
import { Project, ProjectRemark } from '../models/Project.js';
import { User } from '../models/User.js';
import { Folder } from '../models/Collection.js';
import { QcTeam } from '../models/QcTeam.js';
import { Recording, recordingState, STATE_STATUS } from '../models/Speech.js';
import { SPEECH, workTypeOf, workTypeLabel } from '../data/workTypes.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { plainText } from '../utils/html.js';
import { signFileLink } from '../utils/signedLinks.js';
import { tableQuery } from '../utils/tableQuery.js';
import { collectionKey, store, remove, legacyFileUrl } from '../services/collectionStorage.js';
import { speechOf } from '../services/speechSettings.js';
import { promptKind, promptModel, linkField, imageSrc, ofProject } from '../services/speechPrompts.js';
import { adoptLegacy, adoptLegacyReviewers, onAccepted, onRejected } from '../services/speechPool.js';
import { trimWav, MIN_TRIM_SECONDS } from '../services/speechTrim.js';
import { countWaitingSpeech, eligibleMembers, shareOutSpeech } from '../services/qcAssign.js';
import { sendTable } from './adminReports.controller.js';
import { moneyByUser, projectMoney, previewPay, payParticipants } from '../services/speechPay.js';

/**
 * Speech review — admin (/api/admin/work/speech/:projectId/…) and QC (/api/qc/speech/:projectId/…). Plan: artifact "Speech
 * module plan" → Quality check.
 *
 *   - The reviewer follows the PARTICIPANT: their speech folder's qualityAssuranceId (given by the project's QC teams on their
 *     first recording, by an admin, or copied from their latest legacy batch). QC users only see their participants' recordings.
 *   - Accept → the prompt is done and the participant's slot is refilled (speechPool.onAccepted). Reject (a project reason and/or
 *     a comment) → the same participant records it again; the 3rd rejection sends the prompt to someone else (onRejected).
 *   - A QC decision is final; an admin can change any decision until the recording is paid (also back to review).
 *   - Trim: the reviewer cuts the ends; the trimmed file is what plays, counts and gets paid; the worker's take is kept in
 *     `original` and can be restored. QC trims only while the recording is in review.
 *   - A recording whose prompt has moved on (released to the pool / someone else) can't change any more.
 */
const { ObjectId } = mongoose.Types;
const DECISION_STATUS = { accept: 'active', reject: 'inactive', reset: 'IN_PROGRESS' };
const userCard = (u) => (u ? { id: String(u._id), name: plainText(u.name || ''), email: u.email, profilePhotoPath: u.profilePhotoPath || null } : null);
const idOk = (x) => mongoose.isValidObjectId(x) && /^[a-f\d]{24}$/i.test(String(x));

export async function loadProject(req) {
  const raw = String(req.params.projectId || '');
  const p = await Project.findOne(idOk(raw) ? { $or: [{ _id: raw }, { uniqueId: raw }] } : { uniqueId: raw }).lean();
  if (!p || workTypeOf(p).workType !== 'speech') throw new ApiError(404, 'This project has no recordings to review.');
  return { p, kind: promptKind(p), s: speechOf(p) };
}

/** null = every participant (admin); else the participants this QC user reviews. */
export async function scopeUsers(req, p) {
  if (req.scope !== 'qc') return null;
  return Folder.distinct('userId', { projectId: p._id, slot: 'speech', qualityAssuranceId: req.user._id, deletedAt: null });
}
const recScope = (p, users) => ({ projectId: p._id, ...(users ? { userId: { $in: users } } : {}) });

/** Legacy batches → prompts with holders + recordings with projectId, and reviewers copied from the batches. */
async function prepare(p, kind) {
  await adoptLegacy(p, kind);
  await adoptLegacyReviewers(p);
}

const remarksOf = async (p) => (await ProjectRemark.find({ projectId: p._id }).sort({ createdAt: 1 }).lean()).map((r) => ({ value: String(r._id), label: plainText(r.remark) }));

function projectHead(p, kind, s) {
  return { id: String(p._id), uniqueId: p.uniqueId, name: plainText(p.name), typeLabel: workTypeLabel(p), kind, status: p.status, sampleRate: s.sampleRate, minSeconds: s.minSeconds, maxSeconds: s.maxSeconds };
}

async function totalsOf(scope) {
  const rows = await Recording.aggregate([{ $match: scope }, { $group: { _id: '$status', n: { $sum: 1 }, s: { $sum: '$length' } } }]);
  const t = { total: 0, review: 0, accepted: 0, rejected: 0, acceptedSeconds: 0 };
  for (const r of rows) {
    const st = recordingState(r._id);
    t[st] += r.n;
    t.total += r.n;
    if (st === 'accepted') t.acceptedSeconds += r.s || 0;
  }
  t.acceptedSeconds = Math.round(t.acceptedSeconds * 10) / 10;
  return t;
}

// GET …/:projectId — project, totals, reasons, QC users + teams (admin)
export const overview = asyncHandler(async (req, res) => {
  const { p, kind, s } = await loadProject(req);
  await prepare(p, kind);
  const users = await scopeUsers(req, p);
  const scope = recScope(p, users);
  const [totals, participants, remarks] = await Promise.all([totalsOf(scope), Recording.distinct('userId', scope), remarksOf(p)]);
  let admin = {};
  if (req.scope === 'admin') {
    const teams = p.qcTeamIds?.length ? await QcTeam.find({ _id: { $in: p.qcTeamIds } }, { name: 1, members: 1 }).sort({ nameKey: 1 }).lean() : [];
    const [members, waiting, qcUsers] = await Promise.all([
      eligibleMembers(p.qcTeamIds),
      countWaitingSpeech(p._id),
      User.find({ roles: 'quality_assurance', status: { $nin: ['suspended', 'deactivated'] } }, { name: 1, email: 1 }).sort({ name: 1 }).lean(),
    ]);
    admin = {
      money: await projectMoney(p),
      qcTeams: teams.map((t) => ({ id: String(t._id), name: t.name, members: t.members.length })),
      qcMembers: members.length,
      waiting,
      qcUsers: qcUsers.map((u) => ({ value: String(u._id), label: `${plainText(u.name)} · ${u.email}` })),
    };
  }
  res.json({ project: projectHead(p, kind, s), totals, participants: participants.length, remarks, maxRejections: SPEECH.maxRejections, ...admin });
});

/** The recording's prompt has moved on: it's back in the pool or with someone else. */
const movedOn = (prompt, r) => Boolean(prompt) && String(prompt.assignedTo || '') !== String(r.userId);

function rowOf(req, kind, r, { prompts, users, reviewers, remarks }) {
  const x = prompts.get(String(r[linkField(kind)]));
  const state = recordingState(r.status);
  const moved = movedOn(x, r);
  const paid = Boolean(r.paidAt);
  const isNew = Boolean(r.storage?.key);
  return {
    id: String(r._id),
    prompt: x
      ? { id: String(x._id), name: plainText(x.name || ''), text: kind === 'text' ? plainText(x.text || '') : null, image: kind === 'image' ? imageSrc(x) : null, rejections: Number(x.rejections) || 0 }
      : null,
    user: users.get(String(r.userId)) || null,
    state,
    seconds: Number(r.length) || 0,
    src: isNew ? signFileLink({ c: 'transcribeResults', id: String(r._id) }) : legacyFileUrl(r.fileUrl) || null,
    trimmed: Boolean(r.trimmedAt),
    original: r.original?.storage?.key ? { src: signFileLink({ c: 'transcribeResults', id: String(r._id), o: 1 }), seconds: Number(r.original.length) || 0 } : null,
    remarkId: r.remarkId ? String(r.remarkId) : null,
    comment: plainText(r.comment || ''),
    feedback: state === 'rejected' ? [remarks.get(String(r.remarkId)), plainText(r.comment || '')].filter(Boolean).join(' — ') : '',
    reviewedBy: r.reviewedBy ? reviewers.get(String(r.reviewedBy)) || null : null,
    reviewedAt: r.reviewedAt || null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    paid,
    moved,
    canDecide: !paid && !moved && (req.scope === 'admin' || state === 'review'),
    canTrim: isNew && !paid && !moved && (req.scope === 'admin' || state === 'review'),
  };
}

async function rowsOf(req, p, kind, recs) {
  const field = linkField(kind);
  const ids = (key) => [...new Set(recs.map((r) => r[key]).filter(Boolean).map(String))];
  const [prompts, users, reviewers, remarks] = await Promise.all([
    promptModel(kind).find({ _id: { $in: ids(field) } }).lean(),
    User.find({ _id: { $in: ids('userId') } }, { name: 1, email: 1, profilePhotoPath: 1 }).lean(),
    User.find({ _id: { $in: ids('reviewedBy') } }, { name: 1 }).lean(),
    ProjectRemark.find({ _id: { $in: ids('remarkId') } }, { remark: 1 }).lean(),
  ]);
  const maps = {
    prompts: new Map(prompts.map((x) => [String(x._id), x])),
    users: new Map(users.map((u) => [String(u._id), userCard(u)])),
    reviewers: new Map(reviewers.map((u) => [String(u._id), plainText(u.name || '')])),
    remarks: new Map(remarks.map((x) => [String(x._id), plainText(x.remark)])),
  };
  return recs.map((r) => rowOf(req, kind, r, maps));
}

// GET …/recordings?state=review|accepted|rejected|all&userId&q&page&perPage&sort&dir — oldest first while reviewing
export const recordings = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  const state = STATE_STATUS[req.query.state] ? req.query.state : req.query.state === 'all' ? 'all' : 'review';
  const t = tableQuery(req.query, { sortable: { createdAt: 'createdAt', updatedAt: 'updatedAt', length: 'length' }, defaultSort: state === 'review' ? 'createdAt' : 'updatedAt', defaultDir: state === 'review' ? 'asc' : 'desc' });
  const users = await scopeUsers(req, p);
  const filter = recScope(p, users);
  if (state !== 'all') filter.status = STATE_STATUS[state];
  if (req.query.userId) {
    if (!idOk(req.query.userId) || (users && !users.some((u) => String(u) === String(req.query.userId)))) throw new ApiError(404, 'Participant not found');
    filter.userId = new ObjectId(String(req.query.userId));
  }
  if (t.q) {
    const field = linkField(kind);
    const [prompts, people] = await Promise.all([
      promptModel(kind).find({ ...ofProject(p, kind), ...t.search(kind === 'image' ? ['name'] : ['name', 'text']) }, { _id: 1 }).limit(5000).lean(),
      User.find(t.search(['name', 'email']), { _id: 1 }).limit(500).lean(),
    ]);
    filter.$or = [{ [field]: { $in: prompts.map((x) => x._id) } }, { userId: { $in: people.map((u) => u._id) } }];
  }
  const [recs, total] = await Promise.all([Recording.find(filter).sort(t.sort).skip(t.skip).limit(t.limit).lean(), Recording.countDocuments(filter)]);
  res.json(t.result(await rowsOf(req, p, kind, recs), total));
});

async function scopedRecording(req, p) {
  const id = req.params.recordingId;
  if (!idOk(id)) throw new ApiError(404, 'Recording not found');
  const users = await scopeUsers(req, p);
  const r = await Recording.findOne({ _id: id, ...recScope(p, users) }).lean();
  if (!r) throw new ApiError(404, 'Recording not found');
  return r;
}

async function oneRow(req, p, kind, id) {
  const [row] = await rowsOf(req, p, kind, [await Recording.findById(id).lean()]);
  return row;
}

async function readDecision(p, body, scope) {
  const decision = String(body?.decision || '');
  if (!DECISION_STATUS[decision] || (decision === 'reset' && scope !== 'admin')) throw new ApiError(422, 'Choose accept or reject.');
  const comment = plainText(String(body?.comment ?? '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1000);
  let remarkId = null;
  if (decision === 'reject') {
    if (body?.remarkId) {
      if (!idOk(body.remarkId) || !(await ProjectRemark.exists({ _id: body.remarkId, projectId: p._id }))) throw new ApiError(422, 'Choose one of the project’s rejection reasons.', { remarkId: ['Unknown reason.'] });
      remarkId = new ObjectId(String(body.remarkId));
    }
    if (!remarkId && !comment) throw new ApiError(422, 'Give a reason so the participant knows what to fix.', { remarkId: ['Choose a reason or write a comment.'] });
  }
  return { decision, status: DECISION_STATUS[decision], remarkId, comment };
}

// POST …/recordings/:recordingId/review { decision: accept|reject|reset (admin), remarkId?, comment? }
export const review = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  const r = await scopedRecording(req, p);
  const d = await readDecision(p, req.body, req.scope);
  const Model = promptModel(kind);
  const prompt = await Model.findById(r[linkField(kind)], { assignedTo: 1, poolState: 1, rejections: 1 }).lean();
  const prev = recordingState(r.status);
  if (r.paidAt) throw new ApiError(422, 'This recording has been paid, so its decision can’t change.');
  if (req.scope === 'qc' && prev !== 'review') throw new ApiError(422, 'This recording already has a decision. Ask an admin to change it.');
  if (movedOn(prompt, r)) throw new ApiError(422, 'This prompt has moved on to someone else, so this recording can’t change.');
  if (d.decision === 'reset' && prev === 'review') throw new ApiError(422, 'This recording is already in review.');

  const set = { status: d.status, reviewedBy: req.user._id, reviewedAt: new Date(), updatedAt: new Date() };
  const unset = {};
  if (d.decision === 'reject') {
    if (d.remarkId) set.remarkId = d.remarkId;
    else unset.remarkId = '';
    if (d.comment) set.comment = d.comment;
    else unset.comment = '';
  } else {
    unset.remarkId = '';
    unset.comment = '';
  }
  if (d.decision === 'reset') {
    delete set.reviewedBy;
    delete set.reviewedAt;
    unset.reviewedBy = '';
    unset.reviewedAt = '';
  }
  // the status in the filter: a participant's new take or another reviewer's decision a moment ago wins
  const u = await Recording.collection.updateOne({ _id: r._id, status: r.status, paidAt: null }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) });
  if (!u.matchedCount) throw new ApiError(409, 'This recording changed a moment ago. Reload the list.');

  let outcome = null;
  if (prompt) {
    if (d.decision === 'accept' && prev !== 'accepted') await onAccepted(p, r, kind);
    else if (d.decision === 'reject' && prev !== 'rejected') outcome = await onRejected(p, r, kind);
    else if (d.decision === 'reset') {
      await Model.updateOne({ _id: prompt._id, assignedTo: r.userId }, { $set: { poolState: 'review' } });
      if (prev === 'rejected') await Model.updateOne({ _id: prompt._id, rejections: { $gt: 0 } }, { $inc: { rejections: -1 } });
    }
  }
  const message =
    d.decision === 'accept'
      ? 'Accepted.'
      : d.decision === 'reset'
        ? 'Back in review.'
        : outcome === 'released'
          ? `Rejected ${SPEECH.maxRejections} times: the prompt goes to someone else.`
          : 'Rejected. The participant records it again.';
  res.json({ message, outcome, recording: await oneRow(req, p, kind, r._id) });
});

function assertTrimmable(req, r, prompt) {
  if (!r.storage?.key) throw new ApiError(422, 'Only recordings made in the new app can be trimmed.');
  if (r.paidAt) throw new ApiError(422, 'This recording has been paid, so it can’t change.');
  if (req.scope === 'qc' && recordingState(r.status) !== 'review') throw new ApiError(422, 'This recording already has a decision. Ask an admin to change it.');
  if (movedOn(prompt, r)) throw new ApiError(422, 'This prompt has moved on to someone else, so this recording can’t change.');
}

// POST …/recordings/:recordingId/trim { start, end } (seconds of the current file) — keeps the worker's take as `original`
export const trim = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  const r = await scopedRecording(req, p);
  const prompt = await promptModel(kind).findById(r[linkField(kind)], { assignedTo: 1 }).lean();
  assertTrimmable(req, r, prompt);
  const start = Number(req.body?.start);
  const end = Number(req.body?.end);
  const length = Number(r.length) || 0;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > length + 0.05 || end - start < MIN_TRIM_SECONDS) {
    throw new ApiError(422, `Keep at least ${MIN_TRIM_SECONDS} seconds of the recording.`, { start: ['Invalid range.'] });
  }
  if (start < 0.01 && end > length - 0.01) throw new ApiError(422, 'Move a handle first: nothing would be cut.');
  let out;
  try {
    out = await trimWav(r.storage, start, end);
  } catch (err) {
    if (err.code === 'TOO_BIG') throw new ApiError(422, 'This recording is too long to trim here.');
    if (err.code === 'BAD_FILE') throw new ApiError(422, 'This recording isn’t a mono 16-bit WAV, so it can’t be trimmed.');
    if (err.code === 'BAD_RANGE') throw new ApiError(422, `Keep at least ${MIN_TRIM_SECONDS} seconds of the recording.`);
    if (err.code === 'ENOENT' || err.name === 'NoSuchKey') throw new ApiError(422, 'The recording file is missing.');
    throw err;
  }
  let storage;
  try {
    const owner = await User.findById(r.userId, { name: 1 }).lean();
    const base = String(r.name || 'recording.wav').replace(/\.wav$/i, '');
    storage = await store(out.file, collectionKey(p.name, owner?.name || String(r.userId), `${base}-trim.wav`), 'audio/wav');
  } finally {
    await fs.promises.rm(out.file, { force: true }).catch(() => {});
  }
  const now = new Date();
  const set = { storage, length: out.seconds, trimmedBy: req.user._id, trimmedAt: now, updatedAt: now, ...(r.original?.storage?.key ? {} : { original: { storage: r.storage, length } }) };
  // the same file still in place (a new take or another trim a moment ago wins)
  const u = await Recording.collection.updateOne({ _id: r._id, 'storage.key': r.storage.key, paidAt: null }, { $set: set });
  if (!u.matchedCount) {
    await remove(storage).catch(() => {});
    throw new ApiError(409, 'This recording changed a moment ago. Reload the list.');
  }
  if (r.original?.storage?.key) await remove(r.storage).catch(() => {}); // an earlier trim: the worker's take stays in `original`
  res.json({ message: `Trimmed to ${out.seconds.toFixed(1)} s.`, recording: await oneRow(req, p, kind, r._id) });
});

// POST …/recordings/:recordingId/restore — back to the worker's original take
export const restore = asyncHandler(async (req, res) => {
  const { p, kind } = await loadProject(req);
  const r = await scopedRecording(req, p);
  const prompt = await promptModel(kind).findById(r[linkField(kind)], { assignedTo: 1 }).lean();
  assertTrimmable(req, r, prompt);
  if (!r.original?.storage?.key) throw new ApiError(422, 'This recording hasn’t been trimmed.');
  const u = await Recording.collection.updateOne(
    { _id: r._id, 'storage.key': r.storage.key, paidAt: null },
    { $set: { storage: r.original.storage, length: r.original.length, updatedAt: new Date() }, $unset: { original: '', trimmedBy: '', trimmedAt: '' } }
  );
  if (!u.matchedCount) throw new ApiError(409, 'This recording changed a moment ago. Reload the list.');
  await remove(r.storage).catch(() => {});
  res.json({ message: 'Original recording restored.', recording: await oneRow(req, p, kind, r._id) });
});

// GET …/participants?needs=review&reviewer=none&q&page&perPage&sort&dir — who recorded, how much, and their reviewer
export const participants = asyncHandler(async (req, res) => {
  const { p } = await loadProject(req);
  const users = await scopeUsers(req, p);
  const scope = recScope(p, users);
  const [counts, folders] = await Promise.all([
    Recording.aggregate([{ $match: scope }, { $group: { _id: { u: '$userId', s: '$status' }, n: { $sum: 1 }, sec: { $sum: '$length' }, last: { $max: '$createdAt' } } }]),
    Folder.find({ projectId: p._id, slot: 'speech', ...(users ? { userId: { $in: users } } : {}) }, { userId: 1, qualityAssuranceId: 1, qcAuto: 1 }).lean(),
  ]);
  const by = new Map();
  for (const c of counts) {
    const k = String(c._id.u);
    const x = by.get(k) || { review: 0, accepted: 0, rejected: 0, total: 0, acceptedSeconds: 0, last: null };
    const st = recordingState(c._id.s);
    x[st] += c.n;
    x.total += c.n;
    if (st === 'accepted') x.acceptedSeconds += c.sec || 0;
    if (!x.last || c.last > x.last) x.last = c.last;
    by.set(k, x);
  }
  const folderOf = new Map(folders.map((f) => [String(f.userId), f]));
  const ids = [...by.keys()];
  const qcIds = [...new Set(folders.map((f) => f.qualityAssuranceId).filter(Boolean).map(String))];
  const [people, qcs] = await Promise.all([
    User.find({ _id: { $in: ids } }, { name: 1, email: 1, profilePhotoPath: 1 }).lean(),
    User.find({ _id: { $in: qcIds } }, { name: 1, email: 1 }).lean(),
  ]);
  const qcMap = new Map(qcs.map((u) => [String(u._id), userCard(u)]));
  const cash = req.scope === 'admin' ? await moneyByUser(p, people.map((u) => u._id)) : null; // QC never sees money
  let rows = people.map((u) => {
    const f = folderOf.get(String(u._id));
    const reviewer = f?.qualityAssuranceId ? qcMap.get(String(f.qualityAssuranceId)) || null : null;
    const c = by.get(String(u._id));
    const m = cash?.get(String(u._id));
    return {
      ...userCard(u),
      ...c,
      acceptedSeconds: Math.round(c.acceptedSeconds * 10) / 10,
      reviewer,
      reviewerAuto: Boolean(f?.qcAuto),
      reviewerName: reviewer?.name || '',
      ...(m ? { owed: m.owed, owedSeconds: m.owedSeconds, owedCount: m.owedCount, paid: m.paid, rate: m.rate, legacyAccepted: m.legacyAccepted } : {}),
    };
  });
  if (req.query.needs === 'review') rows = rows.filter((r) => r.review > 0);
  if (req.scope === 'admin' && req.query.reviewer === 'none') rows = rows.filter((r) => !r.reviewer);
  if (req.scope === 'admin' && req.query.needs === 'owed') rows = rows.filter((r) => r.owedCount > 0);
  sendTable(req, res, rows, {
    sortable: ['last', 'name', 'review', 'accepted', 'rejected', 'acceptedSeconds', 'reviewerName', 'owed', 'paid'],
    defaultSort: 'review',
    search: (r) => `${r.name} ${r.email} ${r.reviewerName}`,
  });
});

// POST …/participants/reviewer { userIds: [], qcId | null } — admin picks (or removes) the reviewer of participants
export const setReviewer = asyncHandler(async (req, res) => {
  const { p } = await loadProject(req);
  const ids = [...new Set((Array.isArray(req.body?.userIds) ? req.body.userIds : []).filter(idOk).map(String))].slice(0, 500);
  if (!ids.length) throw new ApiError(422, 'Select at least one participant.');
  let qc = null;
  if (req.body?.qcId) {
    if (!idOk(req.body.qcId) || !(await User.exists({ _id: req.body.qcId, roles: 'quality_assurance', status: { $nin: ['suspended', 'deactivated'] } }))) throw new ApiError(422, 'Choose a QC user.', { qcId: ['Choose a QC user.'] });
    qc = new ObjectId(String(req.body.qcId));
  }
  const known = await Recording.distinct('userId', { projectId: p._id, userId: { $in: ids.map((x) => new ObjectId(x)) } });
  if (known.length !== ids.length) throw new ApiError(404, 'Some participants have no recordings in this project.');
  // picked by hand: the QC teams never move them (qcAuto off); qcSynced stops the legacy copy from undoing "no reviewer"
  await Folder.bulkWrite(
    known.map((userId) => ({
      updateOne: {
        filter: { projectId: p._id, userId, slot: 'speech' },
        update: {
          $set: { qcSynced: true, ...(qc ? { qualityAssuranceId: qc } : {}) },
          $unset: { qcAuto: '', ...(qc ? {} : { qualityAssuranceId: '' }) },
          $setOnInsert: { name: 'Recordings', assignUserId: userId, status: 'active' },
        },
        upsert: true,
      },
    })),
    { ordered: false }
  );
  res.json({ message: qc ? `Reviewer set for ${known.length} participant${known.length === 1 ? '' : 's'}.` : 'Reviewer removed.', updated: known.length });
});

// POST …/share-out — admin: participants with recordings waiting and no reviewer go to the project's QC teams
export const shareOut = asyncHandler(async (req, res) => {
  const { p } = await loadProject(req);
  if (!p.qcTeamIds?.length) throw new ApiError(422, 'This project has no QC team. Add one in the project settings.');
  const { assigned, left } = await shareOutSpeech(p);
  if (!assigned && left) throw new ApiError(422, 'The project’s QC teams have no active members.');
  res.json({ message: assigned ? `${assigned} participant${assigned === 1 ? '' : 's'} shared out.` : 'Nobody is waiting for a reviewer.', assigned, left });
});

// GET /api/qc/speech — QC home: Speech projects with participants assigned to me
export const qcProjects = asyncHandler(async (req, res) => {
  const me = req.user._id;
  // legacy: projects where I reviewed a batch (their reviewers are copied to the participants first)
  const legacy = await Folder.distinct('projectId', { qualityAssuranceId: me, slot: { $ne: 'speech' }, deletedAt: null });
  const legacyProjects = (await Project.find({ _id: { $in: legacy } }).lean()).filter((p) => workTypeOf(p).workType === 'speech');
  for (const p of legacyProjects) await prepare(p, promptKind(p));
  const mine = await Folder.find({ slot: 'speech', qualityAssuranceId: me, deletedAt: null }, { projectId: 1, userId: 1 }).lean();
  const byProject = new Map();
  for (const f of mine) byProject.set(String(f.projectId), [...(byProject.get(String(f.projectId)) || []), f.userId]);
  const projects = (await Project.find({ _id: { $in: [...byProject.keys()] } }).lean()).filter((p) => workTypeOf(p).workType === 'speech');
  const out = [];
  for (const p of projects) {
    const users = byProject.get(String(p._id));
    const t = await totalsOf(recScope(p, users));
    out.push({ ...projectHead(p, promptKind(p), speechOf(p)), participants: users.length, ...t });
  }
  out.sort((a, b) => b.review - a.review || a.name.localeCompare(b.name));
  res.json({ projects: out });
});

/** Participants of the project picked for a payment (they must have recordings here). */
async function payees(req, p) {
  const ids = [...new Set((Array.isArray(req.body?.userIds) ? req.body.userIds : []).filter(idOk).map(String))].slice(0, 500);
  if (!ids.length) throw new ApiError(422, 'Select at least one participant.');
  const known = await Recording.distinct('userId', { projectId: p._id, userId: { $in: ids.map((x) => new ObjectId(x)) } });
  if (known.length !== ids.length) throw new ApiError(404, 'Some participants have no recordings in this project.');
  return known;
}

// POST …/pay/preview { userIds } — admin: what each participant would get
export const payPreview = asyncHandler(async (req, res) => {
  const { p } = await loadProject(req);
  res.json(await previewPay(p, await payees(req, p)));
});

// POST …/pay { userIds } — admin: pays every accepted, unpaid recording of these participants (one invoice each)
export const pay = asyncHandler(async (req, res) => {
  const { p } = await loadProject(req);
  const out = await payParticipants(p, await payees(req, p), req.user);
  if (!out.paid.length) throw new ApiError(422, out.skipped[0]?.reason ? `Nothing was paid: ${out.skipped[0].reason.toLowerCase()}.` : 'Nothing was paid.');
  res.json({ message: `Paid ${out.paid.length} participant${out.paid.length === 1 ? '' : 's'}.`, ...out });
});
