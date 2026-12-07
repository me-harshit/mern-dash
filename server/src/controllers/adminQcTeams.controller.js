import mongoose from 'mongoose';
import sanitizeHtml from 'sanitize-html';
import { QcTeam } from '../models/QcTeam.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { tableQuery } from '../utils/tableQuery.js';
import { plainText } from '../utils/html.js';
import { openLoad, projectsUsingTeam, reshareProjects } from '../services/qcAssign.js';

/**
 * Admin → QC Management → QC Teams (new: legacy only assigned folders to QC users one by one).
 * A team = name + description + QC users. Projects pick one or more teams (project form, "Quality check" step); uploads are then
 * shared out among the members (services/qcAssign.js). Removing a member or deleting a team moves the open folders the team
 * system gave them to the remaining members; folders an admin assigned by hand stay where they are.
 */
const { ObjectId } = mongoose.Types;
const ACTIVE_QC = { roles: 'quality_assurance', status: { $nin: ['suspended', 'deactivated'] } };
const memberCard = (u, load = {}) => ({
  id: String(u._id),
  name: plainText(u.name || ''),
  email: u.email,
  profilePhotoPath: u.profilePhotoPath || null,
  active: !['suspended', 'deactivated'].includes(u.status) && (u.roles || []).includes('quality_assurance'),
  openFolders: load[String(u._id)] || 0,
});

async function findTeam(id) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, 'Team not found');
  const t = await QcTeam.findById(id);
  if (!t) throw new ApiError(404, 'Team not found');
  return t;
}

const projectsOf = async (teamIds) => {
  const projects = await Project.find({ qcTeamIds: { $in: teamIds } }, { name: 1, qcTeamIds: 1, status: 1 }).sort({ name: 1 }).lean();
  const out = {};
  for (const p of projects) for (const t of p.qcTeamIds) (out[String(t)] ??= []).push({ id: String(p._id), name: plainText(p.name), status: p.status });
  return out;
};

// GET /api/admin/qc-teams?q&page&perPage&sort&dir
export const list = asyncHandler(async (req, res) => {
  const t = tableQuery(req.query, { sortable: { name: 'nameKey', createdAt: 'createdAt', updatedAt: 'updatedAt' }, defaultSort: 'name', defaultDir: 'asc' });
  const filter = t.search(['name', 'description']);
  const [teams, total] = await Promise.all([QcTeam.find(filter).sort(t.sort).skip(t.skip).limit(t.limit).lean(), QcTeam.countDocuments(filter)]);
  const memberIds = [...new Set(teams.flatMap((x) => x.members.map(String)))].map((x) => new ObjectId(x));
  const [users, load, projects] = await Promise.all([
    User.find({ _id: { $in: memberIds } }, { name: 1, email: 1, profilePhotoPath: 1, status: 1, roles: 1 }).lean(),
    openLoad(memberIds),
    projectsOf(teams.map((x) => x._id)),
  ]);
  const byId = new Map(users.map((u) => [String(u._id), u]));
  res.json(
    t.result(
      teams.map((x) => {
        const members = x.members.map((m) => byId.get(String(m))).filter(Boolean).map((u) => memberCard(u, load));
        return {
          id: String(x._id),
          name: x.name,
          description: x.description || '',
          members,
          toReview: members.reduce((n, m) => n + m.openFolders, 0),
          projects: projects[String(x._id)] || [],
          createdAt: x.createdAt,
          updatedAt: x.updatedAt,
        };
      }),
      total
    )
  );
});

// GET /api/admin/qc-teams/options — QC users for the member picker + teams for the project form
export const options = asyncHandler(async (req, res) => {
  const [users, teams] = await Promise.all([
    User.find(ACTIVE_QC, { name: 1, email: 1 }).sort({ name: 1 }).lean(),
    QcTeam.find({}, { name: 1, members: 1 }).sort({ nameKey: 1 }).lean(),
  ]);
  res.json({
    qcUsers: users.map((u) => ({ value: String(u._id), label: `${plainText(u.name)} · ${u.email}` })),
    teams: teams.map((x) => ({ value: String(x._id), label: x.name, members: x.members.length })),
  });
});

// GET /api/admin/qc-teams/:id
export const show = asyncHandler(async (req, res) => {
  const x = (await findTeam(req.params.id)).toObject();
  const users = await User.find({ _id: { $in: x.members } }, { name: 1, email: 1, profilePhotoPath: 1, status: 1, roles: 1 }).lean();
  const load = await openLoad(x.members);
  const byId = new Map(users.map((u) => [String(u._id), u]));
  res.json({
    team: { id: String(x._id), name: x.name, description: x.description || '', members: x.members.map(String).filter((m) => byId.has(m)) },
    members: x.members.map((m) => byId.get(String(m))).filter(Boolean).map((u) => memberCard(u, load)),
    projects: (await projectsOf([x._id]))[String(x._id)] || [],
    createdAt: x.createdAt,
    updatedAt: x.updatedAt,
  });
});

async function checkBody(body, id) {
  const errors = {};
  const nameKey = body.name.toLowerCase();
  if (await QcTeam.exists({ nameKey, ...(id ? { _id: { $ne: id } } : {}) })) errors.name = ['Another team has this name.'];
  const members = [...new Set(body.members)];
  if (members.length) {
    const found = await User.countDocuments({ _id: { $in: members }, ...ACTIVE_QC });
    if (found !== members.length) errors.members = ['Members must be active QC users.'];
  }
  if (Object.keys(errors).length) throw new ApiError(422, Object.values(errors)[0][0], errors);
  return { name: body.name, nameKey, description: plainText(sanitizeHtml(body.description, { allowedTags: [], allowedAttributes: {} })).trim(), members: members.map((m) => new ObjectId(m)) };
}

// POST /api/admin/qc-teams
export const create = asyncHandler(async (req, res) => {
  const fields = await checkBody(req.body);
  const t = await QcTeam.create({ ...fields, createdBy: req.user._id, updatedBy: req.user._id });
  res.status(201).json({ message: `${t.name} has been created.`, id: String(t._id) });
});

// PUT /api/admin/qc-teams/:id — removed members' auto-assigned open folders are shared out again
export const update = asyncHandler(async (req, res) => {
  const t = await findTeam(req.params.id);
  const fields = await checkBody(req.body, t._id);
  const removed = t.members.map(String).filter((m) => !fields.members.some((x) => String(x) === m));
  t.set({ ...fields, updatedBy: req.user._id });
  await t.save();
  const moved = removed.length ? await reshareProjects(await projectsUsingTeam(t._id)) : 0;
  res.json({ message: `${t.name} has been saved.${moved ? ` ${moved} folder${moved === 1 ? '' : 's'} moved to other members.` : ''}`, id: String(t._id), moved });
});

// DELETE /api/admin/qc-teams/:id — taken off its projects; their auto-assigned open folders are shared out again
export const remove = asyncHandler(async (req, res) => {
  const t = await findTeam(req.params.id);
  const projectIds = await projectsUsingTeam(t._id);
  await Project.updateMany({ _id: { $in: projectIds } }, { $pull: { qcTeamIds: t._id } });
  await t.deleteOne();
  const moved = await reshareProjects(projectIds);
  res.json({ message: `${t.name} has been deleted.${moved ? ` ${moved} folder${moved === 1 ? '' : 's'} moved to other teams.` : ''}`, moved });
});
