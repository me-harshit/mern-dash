import { Folder, isLockedFolder } from '../models/Collection.js';
import { Project } from '../models/Project.js';
import { Recording, recordingState } from '../models/Speech.js';
import { SPEECH, workTypeOf } from '../data/workTypes.js';
import { speechOf } from './speechSettings.js';
import { promptKind, promptModel, linkField, ofProject, poolFilter, POOL_SORT } from './speechPrompts.js';

/**
 * Speech hand-out (user decisions 2026-12-10, plan: artifact "Speech module plan").
 *
 * One shared POOL per project, handed out in import order; a prompt is held by ONE participant at a time (`assignedTo`), so
 * every participant records different prompts. A participant holds `perParticipant` (N) prompts at a time:
 *   approved            → N prompts from the pool (fillWindow, also on every visit, so raising N or new prompts top people up)
 *   recorded            → 'review': keeps its slot, nothing new arrives while all N wait for review
 *   accepted            → 'accepted': leaves the window (stays with the recorder) and the slot is refilled
 *   rejected            → 'rejected': the same person records it again; the 3rd rejection sends it back to the pool for
 *                         someone else (the participant is excluded from it) and refills the slot
 *   skipped (+ reason)  → back to the pool for someone else, refill
 *   idle 14 days        → the participant's unrecorded prompts go back to the pool (releaseIdle)
 *   admin               → take back one prompt / all of a participant's (all = paused: nothing new until resumed), give prompts
 * Pool empty → no refill. Optional cap: at most `maxAccepted` accepted per participant (held + accepted never pass it).
 *
 * Legacy batches (an admin gave a worker a folder of prompts) are ADOPTED: their prompts get `assignedTo` = the batch's worker
 * and a `poolState` from the worker's recording, so they count as held / accepted like new ones; never-recorded prompts in a
 * batch the admin closed are 'closed' (not handed out again). convert:legacy wipes these fields; adoption simply runs again.
 */
export const HELD = ['todo', 'review', 'rejected'];
export const RELEASABLE = ['todo', 'rejected']; // not recorded, or to record again (in review / accepted prompts stay)
const DAY = 24 * 60 * 60 * 1000;

/* ───────────── participant folder ───────────── */

/** The participant's one folder in the project (slot 'speech'): new recordings point at it; it holds lastActiveAt + paused. */
export async function participantFolder(p, userId) {
  const f = await Folder.findOne({ projectId: p._id, userId, slot: 'speech' }).lean();
  if (f) return f;
  try {
    return (await Folder.create({ name: 'Recordings', slot: 'speech', projectId: p._id, userId, assignUserId: userId, status: 'active', lastActiveAt: new Date() })).toObject();
  } catch (err) {
    if (err?.code !== 11000) throw err;
    return Folder.findOne({ projectId: p._id, userId, slot: 'speech' }).lean(); // opened twice at once
  }
}

export const touch = (p, userId) => Folder.updateOne({ projectId: p._id, userId, slot: 'speech' }, { $set: { lastActiveAt: new Date() } });

/* ───────────── legacy batches ───────────── */

/** Adopts the project's legacy batch prompts (all workers, or one). Returns how many prompts were adopted. */
export async function adoptLegacy(p, kind = promptKind(p), userId = null) {
  const folders = await Folder.find(
    { projectId: p._id, assignUserId: userId || { $ne: null }, slot: { $ne: 'speech' }, deletedAt: null },
    { assignUserId: 1, status: 1, isFrozen: 1, createdAt: 1 }
  ).lean();
  if (!folders.length) return 0;
  let adopted = 0;
  // a batch at a time (its prompts share a worker, a date and open/closed), four batches in parallel
  const queue = [...folders];
  const work = async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const n = await adoptBatch(p, kind, f); // not `adopted += await …`: that reads `adopted` before the other workers add theirs
      adopted += n;
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  return adopted;
}

async function adoptBatch(p, kind, f) {
  const Model = promptModel(kind);
  const field = linkField(kind);
  const closed = isLockedFolder(f) || f.status === 'inactive';
  let adopted = 0;
  for (let round = 0; round < 100; round += 1) {
    const rows = await Model.find({ folderId: f._id, poolState: null, ...(kind === 'text' ? { type: { $in: [null] } } : {}) }, { _id: 1 }).limit(5000).lean();
    if (!rows.length) break;
    const ids = rows.map((x) => x._id);
    const recs = await Recording.find({ [field]: { $in: ids }, userId: f.assignUserId }, { [field]: 1, status: 1, projectId: 1 }).sort({ updatedAt: -1 }).lean();
    const stateOf = new Map();
    for (const r of recs) if (!stateOf.has(String(r[field]))) stateOf.set(String(r[field]), recordingState(r.status)); // the worker's latest take
    const groups = new Map(); // state → prompt ids (one write per state, not per prompt)
    for (const id of ids) {
      const st = stateOf.get(String(id)) || (closed ? 'closed' : 'todo');
      if (!groups.has(st)) groups.set(st, []);
      groups.get(st).push(id);
    }
    const base = { projectId: p._id, assignedTo: f.assignUserId, assignedAt: f.createdAt || new Date(), ...(kind === 'image' ? { prompt: true } : {}) };
    // timestamps: false — adopting isn't an edit: legacy updatedAt (review dates, the latest take, idle activity) must stay
    await Promise.all([...groups].map(([st, list]) => Model.updateMany({ _id: { $in: list }, poolState: null }, { $set: { ...base, poolState: st } }, { timestamps: false })));
    const untagged = recs.filter((r) => !r.projectId).map((r) => r._id);
    if (untagged.length) await Recording.updateMany({ _id: { $in: untagged } }, { $set: { projectId: p._id } }, { timestamps: false }); // history + reviews look up by project
    adopted += rows.length;
  }
  return adopted;
}

/**
 * The reviewer follows the participant (their speech folder's qualityAssuranceId). Legacy batches each had a QC user: the
 * reviewer of the worker's LATEST batch is copied once (qcSynced), so legacy workers stay with their reviewer. An admin's later
 * choice (even "no reviewer") is never overwritten. The folder is made without lastActiveAt: this isn't the worker's activity.
 */
export async function adoptLegacyReviewers(p, userId = null) {
  const rows = await Folder.aggregate([
    { $match: { projectId: p._id, slot: { $ne: 'speech' }, assignUserId: userId || { $ne: null }, qualityAssuranceId: { $ne: null }, deletedAt: null } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $group: { _id: '$assignUserId', qc: { $first: '$qualityAssuranceId' } } },
  ]);
  if (!rows.length) return 0;
  const done = new Set((await Folder.find({ projectId: p._id, slot: 'speech', userId: { $in: rows.map((r) => r._id) }, $or: [{ qcSynced: true }, { qualityAssuranceId: { $ne: null } }] }, { userId: 1 }).lean()).map((f) => String(f.userId)));
  const todo = rows.filter((r) => !done.has(String(r._id)));
  if (!todo.length) return 0;
  await Folder.bulkWrite(
    todo.map((r) => ({
      updateOne: {
        filter: { projectId: p._id, userId: r._id, slot: 'speech' },
        update: { $set: { qualityAssuranceId: r.qc, qcSynced: true }, $setOnInsert: { name: 'Recordings', assignUserId: r._id, status: 'active' } },
        upsert: true,
      },
    })),
    { ordered: false }
  ).catch((err) => {
    if (err?.code !== 11000) throw err; // made at the same moment by another request
  });
  return todo.length;
}

/* ───────────── hand out ───────────── */

/** A recording the participant already has for a prompt sets its state when the prompt comes back to them. */
async function syncWithRecordings(Model, kind, userId, ids) {
  const field = linkField(kind);
  const recs = await Recording.find({ userId, [field]: { $in: ids } }, { [field]: 1, status: 1 }).sort({ updatedAt: -1 }).lean();
  const seen = new Set();
  const ops = [];
  for (const r of recs) {
    const k = String(r[field]);
    if (seen.has(k)) continue;
    seen.add(k);
    ops.push({ updateOne: { filter: { _id: r[field], assignedTo: userId }, update: { $set: { poolState: recordingState(r.status) } } } });
  }
  if (ops.length) await Model.bulkWrite(ops, { ordered: false });
}

/**
 * Tops the participant up to N held prompts from the pool (respecting the cap). Nothing while an admin has paused them, unless
 * `force`. A short lock on their folder stops two tabs from filling at once. Returns how many prompts were given.
 */
export async function fillWindow(p, userId, { kind = promptKind(p), s = speechOf(p) } = {}) {
  const f = await participantFolder(p, userId);
  if (f.paused) return 0;
  const now = new Date();
  const lock = await Folder.updateOne({ _id: f._id, $or: [{ fillingUntil: null }, { fillingUntil: { $lt: now } }] }, { $set: { fillingUntil: new Date(now.getTime() + 15000) } });
  if (!lock.modifiedCount) return 0;
  try {
    const Model = promptModel(kind);
    const mine = { ...ofProject(p, kind), assignedTo: userId };
    const [held, accepted] = await Promise.all([
      Model.countDocuments({ ...mine, poolState: { $in: HELD } }),
      s.maxAccepted ? Model.countDocuments({ ...mine, poolState: 'accepted' }) : 0,
    ]);
    let want = s.perParticipant - held;
    if (s.maxAccepted) want = Math.min(want, s.maxAccepted - accepted - held);
    const got = [];
    for (let i = 0; i < want; i += 1) {
      const x = await Model.findOneAndUpdate(
        { ...poolFilter(p, kind), excludedUsers: { $ne: userId } },
        { $set: { assignedTo: userId, assignedAt: now, poolState: 'todo', rejections: 0 } },
        { sort: POOL_SORT, new: true, projection: { _id: 1 } }
      ).lean();
      if (!x) break; // the pool is empty (for this participant)
      got.push(x._id);
    }
    if (got.length) {
      await syncWithRecordings(Model, kind, userId, got);
      await Folder.updateOne({ _id: f._id }, { $set: { lastActiveAt: now } }); // new prompts restart the idle clock
    }
    return got.length;
  } finally {
    await Folder.updateOne({ _id: f._id }, { $unset: { fillingUntil: '' } });
  }
}

/**
 * Sends prompts back to the pool. `filter` picks them (only RELEASABLE ones move: in review / accepted prompts stay);
 * `event` = { event, reason?, note?, by?, exclude? } — exclude = the holder never gets the prompt again. Returns the released
 * prompts ({ _id, assignedTo }).
 */
export async function release(p, kind, filter, { exclude = false, ...event }) {
  const Model = promptModel(kind);
  const docs = await Model.find({ ...ofProject(p, kind), assignedTo: { $ne: null }, ...filter, poolState: { $in: RELEASABLE } }, { assignedTo: 1, folderId: 1 }).lean();
  if (!docs.length) return [];
  const at = new Date();
  const ops = docs.map((d) => ({
    updateOne: {
      filter: { _id: d._id, assignedTo: d.assignedTo, poolState: { $in: RELEASABLE } },
      update: {
        $set: { assignedTo: null, assignedAt: null, poolState: 'pool', rejections: 0, folderId: null, ...(d.folderId ? { fromFolderId: d.folderId } : {}) },
        $push: { events: { $each: [{ userId: d.assignedTo, ...event, at }], $slice: -20 } },
        ...(exclude ? { $addToSet: { excludedUsers: d.assignedTo } } : {}),
      },
    },
  }));
  await Model.bulkWrite(ops, { ordered: false });
  return docs;
}

/** Refills everyone who lost prompts (not paused ones; fillWindow checks). */
async function refill(p, kind, docs) {
  for (const u of new Set(docs.map((d) => String(d.assignedTo)))) await fillWindow(p, docs.find((d) => String(d.assignedTo) === u).assignedTo, { kind });
}

/* ───────────── participant actions ───────────── */

/** The participant skips a held prompt (not in review) with a reason: back to the pool for someone else, then a new one. */
export async function skip(p, kind, userId, promptId, reason, note) {
  const out = await release(p, kind, { _id: promptId, assignedTo: userId }, { event: 'skipped', reason, note, exclude: true });
  if (!out.length) return false;
  await touch(p, userId);
  await fillWindow(p, userId, { kind });
  return true;
}

/** A new or replaced recording: the prompt waits for review. */
export const markRecorded = (p, kind, userId, promptId) =>
  promptModel(kind).updateOne({ _id: promptId, assignedTo: userId, poolState: { $in: HELD } }, { $set: { poolState: 'review' } });

/** The participant deleted their recording: the prompt is to record again (keeps its rejection count). */
export const markDeleted = (p, kind, userId, promptId, wasRejected) =>
  promptModel(kind).updateOne({ _id: promptId, assignedTo: userId, poolState: { $in: HELD } }, { $set: { poolState: wasRejected ? 'rejected' : 'todo' } });

/* ───────────── review decisions (called by the review step) ───────────── */

/** Accepted: the prompt leaves the window and the slot is refilled. */
export async function onAccepted(p, recording, kind = promptKind(p)) {
  const id = recording[linkField(kind)];
  await promptModel(kind).updateOne({ _id: id, assignedTo: recording.userId }, { $set: { poolState: 'accepted' } });
  await fillWindow(p, recording.userId, { kind });
}

/** Rejected: the same participant records it again, until the 3rd rejection sends it to someone else. Returns 'redo' | 'released'. */
export async function onRejected(p, recording, kind = promptKind(p)) {
  const id = recording[linkField(kind)];
  const Model = promptModel(kind);
  const x = await Model.findOneAndUpdate({ _id: id, assignedTo: recording.userId }, { $set: { poolState: 'rejected' }, $inc: { rejections: 1 } }, { new: true, projection: { rejections: 1 } }).lean();
  if (!x || x.rejections < SPEECH.maxRejections) return 'redo';
  await release(p, kind, { _id: id, assignedTo: recording.userId }, { event: 'rejected', reason: `Rejected ${x.rejections} times`, exclude: true });
  await fillWindow(p, recording.userId, { kind });
  return 'released';
}

/* ───────────── admin ───────────── */

/** Takes back prompts (ids) or all of a participant's (userId → also paused). In-review / accepted ones stay. */
export async function takeBack(p, kind, { ids, userId }, by) {
  if (userId) {
    await participantFolder(p, userId);
    await Folder.updateOne({ projectId: p._id, userId, slot: 'speech' }, { $set: { paused: true, pausedAt: new Date(), pausedBy: by } });
    return release(p, kind, { assignedTo: userId }, { event: 'taken-back', by });
  }
  const out = await release(p, kind, { _id: { $in: ids } }, { event: 'taken-back', by, exclude: true });
  await refill(p, kind, out);
  return out;
}

/** Lets a paused participant get prompts again (and tops them up). */
export async function resume(p, kind, userId) {
  await Folder.updateOne({ projectId: p._id, userId, slot: 'speech' }, { $unset: { paused: '', pausedAt: '', pausedBy: '' } });
  return fillWindow(p, userId, { kind });
}

/** Gives pool prompts to a participant by hand (may go past N; lifts an earlier skip / exclusion). Returns how many. */
export async function give(p, kind, ids, userId) {
  await participantFolder(p, userId);
  const Model = promptModel(kind);
  const now = new Date();
  const r = await Model.updateMany(
    { ...poolFilter(p, kind), _id: { $in: ids } },
    { $set: { assignedTo: userId, assignedAt: now, poolState: 'todo', rejections: 0 }, $pull: { excludedUsers: userId } }
  );
  if (r.modifiedCount) {
    await syncWithRecordings(Model, kind, userId, ids);
    await touch(p, userId);
  }
  return r.modifiedCount;
}

/** Access removed (application declined after approval): unrecorded prompts go back to the pool. */
export const releaseParticipant = (p, userId, event = 'access-removed') => release(p, promptKind(p), { assignedTo: userId }, { event });

/* ───────────── idle participants ───────────── */

/** Every Speech project (new ones, renamed "read-aloud" ones and legacy text/image_to_speech ones). */
export const speechProjects = () =>
  Project.find({ $or: [{ workType: { $in: ['speech', 'read-aloud'] } }, { workType: null, type: { $in: ['text_to_speech', 'image_to_speech'] } }] }).lean();

/**
 * Returns the unrecorded prompts of participants with no activity for SPEECH.idleDays days to the pool. Activity = newest of
 * their folder's lastActiveAt (recording, skip, new prompts), their latest recording in the project and their newest prompt.
 * Returns { projects, participants, prompts }.
 */
export async function releaseIdle(now = new Date(), projects = null) {
  const cutoff = new Date(now.getTime() - SPEECH.idleDays * DAY);
  const out = { projects: 0, participants: 0, prompts: 0 };
  for (const p of projects || (await speechProjects())) {
    if (workTypeOf(p).workType !== 'speech') continue;
    const kind = promptKind(p);
    await adoptLegacy(p, kind);
    const Model = promptModel(kind);
    const holders = await Model.aggregate([
      { $match: { ...ofProject(p, kind), poolState: { $in: RELEASABLE }, assignedTo: { $ne: null } } },
      { $group: { _id: '$assignedTo', last: { $max: '$assignedAt' } } },
      { $match: { last: { $lt: cutoff } } },
    ]);
    let touched = false;
    for (const h of holders) {
      const [f, r] = await Promise.all([
        Folder.findOne({ projectId: p._id, userId: h._id, slot: 'speech' }, { lastActiveAt: 1 }).lean(),
        Recording.findOne({ projectId: p._id, userId: h._id }, { updatedAt: 1 }).sort({ updatedAt: -1 }).lean(),
      ]);
      const last = Math.max(h.last?.getTime() || 0, f?.lastActiveAt?.getTime() || 0, r?.updatedAt?.getTime() || 0);
      if (last >= cutoff.getTime()) continue;
      const gone = await release(p, kind, { assignedTo: h._id }, { event: 'idle', reason: `No activity for ${SPEECH.idleDays} days` });
      if (gone.length) {
        out.participants += 1;
        out.prompts += gone.length;
        touched = true;
      }
    }
    if (touched) out.projects += 1;
  }
  return out;
}

/**
 * Runs releaseIdle every hour (server.js). On by default in production; elsewhere only with SPEECH_IDLE_RELEASE=on, so a
 * development server never moves the converted legacy data on its own.
 */
export function startIdleRelease() {
  const flag = String(process.env.SPEECH_IDLE_RELEASE || (process.env.NODE_ENV === 'production' ? 'on' : 'off')).toLowerCase();
  if (!['on', '1', 'true'].includes(flag)) return null;
  const run = () =>
    releaseIdle()
      .then((r) => r.prompts && console.log(`[speech] ${r.prompts} idle prompt(s) of ${r.participants} participant(s) back in the pool`))
      .catch((err) => console.error('[speech] idle release failed:', err.message));
  const first = setTimeout(run, 60 * 1000);
  const timer = setInterval(run, 60 * 60 * 1000);
  first.unref();
  timer.unref();
  return timer;
}
