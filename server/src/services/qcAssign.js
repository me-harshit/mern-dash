import mongoose from 'mongoose';
import { Folder, STORE_LIST } from '../models/Collection.js';
import { Project } from '../models/Project.js';
import { QcTeam } from '../models/QcTeam.js';
import { User } from '../models/User.js';

/**
 * Shares folders out to the QC teams of their project (project.qcTeamIds → team members with the quality_assurance role).
 *
 *   - A worker's folders stay with one QC user: if another folder of the same worker in this project is with an eligible
 *     member, the new one goes to them too.
 *   - Otherwise the member with the fewest open folders (any project: not complete / paid / deleted) gets it; ties are random.
 *   - Folders the team system assigned carry `qcAuto: true`. Only those move again when teams change (a member leaves, a team
 *     is deleted or taken off the project); a QC user the admin picked by hand is never replaced.
 *   - Assigning never touches finished folders (complete / paid).
 */
const { ObjectId } = mongoose.Types;
const OPEN = { deletedAt: null, status: { $nin: ['complete', 'paid'] } };

/** Active QC users in these teams (ObjectIds, de-duplicated). */
export async function eligibleMembers(teamIds) {
  if (!teamIds?.length) return [];
  const teams = await QcTeam.find({ _id: { $in: teamIds } }, { members: 1 }).lean();
  const ids = [...new Set(teams.flatMap((t) => t.members.map(String)))];
  if (!ids.length) return [];
  const users = await User.find({ _id: { $in: ids }, roles: 'quality_assurance', status: { $nin: ['suspended', 'deactivated'] } }, { _id: 1 }).lean();
  return users.map((u) => u._id);
}

/** { "<qcId>": open folders } for these users. */
export async function openLoad(memberIds) {
  const rows = await Folder.aggregate([{ $match: { ...OPEN, qualityAssuranceId: { $in: memberIds } } }, { $group: { _id: '$qualityAssuranceId', n: { $sum: 1 } } }]);
  return Object.fromEntries(rows.map((r) => [String(r._id), r.n]));
}

function leastLoaded(members, load) {
  const min = Math.min(...members.map((m) => load[String(m)] || 0));
  const pool = members.filter((m) => (load[String(m)] || 0) === min);
  return pool[Math.floor(Math.random() * pool.length)];
}

async function pick(folder, members, load) {
  const same = await Folder.findOne(
    { projectId: folder.projectId, userId: folder.userId, _id: { $ne: folder._id }, qualityAssuranceId: { $in: members }, deletedAt: null },
    { qualityAssuranceId: 1 },
    { sort: { updatedAt: -1 } }
  ).lean();
  return same ? same.qualityAssuranceId : leastLoaded(members, load);
}

/** Gives the folder to one of `members` if it still has no QC user. Returns the QC id, or null. */
async function assign(folder, members, load) {
  const qc = await pick(folder, members, load);
  const r = await Folder.updateOne(
    { _id: folder._id, qualityAssuranceId: null, ...OPEN },
    // a Speech participant folder (slot 'speech') keeps its status: it is never completed, the reviewer just follows the person
    [{ $set: { qualityAssuranceId: qc, qcAuto: true, updatedAt: new Date(), status: { $cond: [{ $and: [{ $ne: ['$slot', 'speech'] }, { $in: [{ $ifNull: ['$status', 'in_progress'] }, ['in_progress', 'active']] }] }, 'In QC', '$status'] } } }]
  );
  if (!r.modifiedCount) return null;
  load[String(qc)] = (load[String(qc)] || 0) + 1;
  return qc;
}

/** After an upload: hand the folder to the project's QC teams if nobody reviews it yet. Never throws. */
export async function autoAssignFolder(project, folderId) {
  try {
    if (!project.qcTeamIds?.length) return null;
    const folder = await Folder.findOne({ _id: folderId, qualityAssuranceId: null, ...OPEN }).lean();
    if (!folder) return null;
    const members = await eligibleMembers(project.qcTeamIds);
    if (!members.length) return null;
    return await assign(folder, members, await openLoad(members));
  } catch (err) {
    console.error('[qc] auto-assign failed', err);
    return null;
  }
}

/** Folders of the project with files still in review and no QC user. */
async function waitingFolders(projectId) {
  const folders = await Folder.find({ projectId, qualityAssuranceId: null, ...OPEN }, { _id: 1, projectId: 1, userId: 1 }).lean();
  if (!folders.length) return [];
  const ids = folders.map((f) => f._id);
  const withPending = new Set(
    (await Promise.all(STORE_LIST.map(({ model }) => model.distinct('folderId', { folderId: { $in: ids }, status: 'Pending' })))).flat().map(String)
  );
  return folders.filter((f) => withPending.has(String(f._id)));
}

export const countWaiting = async (projectId) => (await waitingFolders(projectId)).length;

/*
 * Speech: the reviewer follows the PARTICIPANT — their one folder in the project (slot 'speech') carries qualityAssuranceId,
 * and every recording they make in the project (legacy batches included) goes to that reviewer.
 */

/** Participant folders of a Speech project with recordings in review and no reviewer. */
async function waitingParticipants(projectId) {
  const { Recording } = await import('../models/Speech.js');
  const folders = await Folder.find({ projectId, slot: 'speech', qualityAssuranceId: null, ...OPEN }, { _id: 1, projectId: 1, userId: 1 }).lean();
  if (!folders.length) return [];
  const waiting = new Set((await Recording.distinct('userId', { projectId, userId: { $in: folders.map((f) => f.userId) }, status: { $nin: ['active', 'inactive'] } })).map(String));
  return folders.filter((f) => waiting.has(String(f.userId)));
}

export const countWaitingSpeech = async (projectId) => (await waitingParticipants(projectId)).length;

/** Admin "Share out" on a Speech project: participants waiting without a reviewer go to the project's teams. */
export async function shareOutSpeech(project) {
  const folders = await waitingParticipants(project._id);
  const members = await eligibleMembers(project.qcTeamIds);
  if (!members.length || !folders.length) return { assigned: 0, left: folders.length };
  const load = await openLoad(members);
  let assigned = 0;
  for (const f of folders) if (await assign(f, members, load)) assigned++;
  return { assigned, left: folders.length - assigned };
}

/** Admin "Share out": every waiting folder of the project goes to its teams. → { assigned, left } */
export async function shareOutProject(project) {
  const folders = await waitingFolders(project._id);
  const members = await eligibleMembers(project.qcTeamIds);
  if (!members.length || !folders.length) return { assigned: 0, left: folders.length };
  const load = await openLoad(members);
  let assigned = 0;
  for (const f of folders) if (await assign(f, members, load)) assigned++;
  return { assigned, left: folders.length - assigned };
}

/**
 * Teams changed (member removed, team deleted, project teams edited): open folders the team system gave to someone who is no
 * longer eligible for that project are given back and shared out again. → folders moved
 */
export async function reshareProjects(projectIds) {
  let moved = 0;
  for (const pid of projectIds) {
    const project = await Project.findById(pid, { qcTeamIds: 1 }).lean();
    if (!project) continue;
    const members = await eligibleMembers(project.qcTeamIds);
    const stale = await Folder.find({ projectId: project._id, qcAuto: true, qualityAssuranceId: { $nin: [null, ...members] }, ...OPEN }, { _id: 1, projectId: 1, userId: 1 }).lean();
    if (!stale.length) continue;
    const ids = stale.map((f) => f._id);
    await Folder.updateMany({ _id: { $in: ids } }, [
      { $set: { status: { $cond: [{ $eq: ['$status', 'In QC'] }, 'in_progress', '$status'] }, updatedAt: new Date() } },
      { $unset: ['qualityAssuranceId', 'qcAuto'] },
    ]);
    if (members.length) {
      const load = await openLoad(members);
      for (const f of stale) if (await assign(f, members, load)) moved++;
    }
  }
  return moved;
}

export const projectsUsingTeam = (teamId) => Project.find({ qcTeamIds: new ObjectId(String(teamId)) }, { _id: 1 }).lean().then((r) => r.map((p) => p._id));
