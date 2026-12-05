import mongoose from 'mongoose';
import { User, USER_GROUPS, USER_STATUSES, blockedMessage, PLACEHOLDER_COUNTRY, isPlaceholderCountry, UNKNOWN_COUNTRY_FILTER, effectiveCountryExpr } from '../models/User.js';
import { UserInformation } from '../models/UserInformation.js';
import { UserActivity } from '../models/UserActivity.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { Referral, Invoice } from '../models/Referral.js';
import { Project, ProjectApplication, typeLabel } from '../models/Project.js';
import { Assessment, AssessmentUser } from '../models/Assessment.js';
import { COUNTRIES } from '../data/countries.js';
import { COMPLETE_PROFILE_STEPS, optionValue } from '../data/completeProfile.js';
import { readLanguagePairs } from './completeProfile.controller.js';
import { parseKnownLanguages } from './account.controller.js';
import { ApiError, asyncHandler, fieldError } from '../utils/ApiError.js';
import { tableQuery } from '../utils/tableQuery.js';
import { signImpersonationToken } from '../utils/jwt.js';
import { tzOf, monthStart, nowIn, todayStart, registrationYears } from '../utils/zonedTime.js';
import { CREATE_ROLES } from '../validators/adminUsers.validators.js';

/**
 * Admin → User Management — port of legacy Admin/AdminUserController (routes /admin/accounts/*).
 * Dropped with the text-to-speech SaaS: "Add Credits" (characters / minutes), TTS usage stats, subscription plan card.
 * Not ported here: "Create New User List" for the Mailing System (comes with that module).
 */

const { ObjectId } = mongoose.Types;
const ONLINE_MS = 5 * 60 * 1000; // "online" = seen in the last 5 minutes (legacy: a cache of active sessions)
const db = () => mongoose.connection.db;

const isAdmin = (u) => (u?.roles || []).includes('admin');

async function languageNames() {
  const rows = await db().collection('transcribeLanguages').find({}, { projection: { _id: 0, legacyId: 1, language: 1 } }).toArray();
  return new Map(rows.map((l) => [String(l.legacyId), l.language]));
}

async function findUser(id) {
  if (!ObjectId.isValid(id)) throw new ApiError(404, 'User not found');
  const user = await User.findById(id);
  if (!user) throw new ApiError(404, 'User not found');
  return user;
}

const listRow = (u) => ({
  id: String(u._id),
  legacyId: u.legacyId ?? null,
  name: u.name,
  email: u.email,
  profilePhotoPath: u.profilePhotoPath || null,
  group: u.group || (u.roles || [])[0] || null,
  roles: u.roles || [],
  status: u.status || null,
  country: isPlaceholderCountry(u) ? null : u.country || null, // Google placeholder → Unknown
  createdAt: u.createdAt,
  lastSeen: u.lastSeen || null,
});

/** Ends every session of a user (status blocked, password changed, deleted). */
const revokeSessions = (userId) => RefreshToken.updateMany({ user: userId, revokedAt: null }, { $set: { revokedAt: new Date() } });

// GET /api/admin/users/options — choices for filters and forms
export const options = asyncHandler(async (req, res) => {
  const [langs, assessments] = await Promise.all([
    db().collection('transcribeLanguages').find({}, { projection: { _id: 0, legacyId: 1, language: 1 } }).sort({ legacyId: 1 }).toArray(),
    Assessment.find({ status: 'true' }, { name: 1, type: 1 }).sort({ name: 1 }).lean(),
  ]);
  res.json({
    countries: COUNTRIES,
    languages: langs.map((l) => ({ value: String(l.legacyId), label: l.language })),
    assessments: assessments.map((a) => ({ value: String(a._id), label: a.name, type: a.type })),
    groups: USER_GROUPS,
    statuses: USER_STATUSES,
    createRoles: CREATE_ROLES,
  });
});

// GET /api/admin/users/overview?year= — legacy admin.user.dashboard
export const overview = asyncHandler(async (req, res) => {
  const tz = tzOf(req.user);
  const now = nowIn(tz);
  const years = await registrationYears(User, tz);
  const year = years.includes(Number(req.query.year)) ? Number(req.query.year) : now.year;

  const [total, subscribers, online, today, byGroup, byStatus, countries, byMonth, verified] = await Promise.all([
    User.estimatedDocumentCount(),
    User.countDocuments({ group: 'subscriber' }),
    User.countDocuments({ lastSeen: { $gte: new Date(Date.now() - ONLINE_MS) } }),
    User.countDocuments({ lastSeen: { $gte: todayStart(tz) } }),
    User.aggregate([{ $group: { _id: { $ifNull: ['$group', 'none'] }, n: { $sum: 1 } } }, { $sort: { n: -1 } }]),
    User.aggregate([{ $group: { _id: { $ifNull: ['$status', 'none'] }, n: { $sum: 1 } } }, { $sort: { n: -1 } }]),
    User.aggregate([
      { $group: { _id: effectiveCountryExpr, n: { $sum: 1 } } },
      { $sort: { n: -1, _id: 1 } },
    ]),
    User.aggregate([
      { $match: { createdAt: { $gte: monthStart(year, 1, tz), $lt: monthStart(year + 1, 1, tz) } } },
      { $group: { _id: { $month: { date: '$createdAt', timezone: tz } }, n: { $sum: 1 } } },
    ]),
    User.countDocuments({ emailVerifiedAt: { $ne: null } }),
  ]);

  res.json({
    timezone: tz,
    year,
    years,
    totals: { total, subscribers, online, today, verified },
    groups: byGroup.map((g) => ({ key: g._id, count: g.n })),
    statuses: byStatus.map((s) => ({ key: s._id, count: s.n })),
    countries: countries.filter((c) => c._id).map((c) => ({ country: c._id, count: c.n })), // all (map + top list)
    noCountry: countries.find((c) => !c._id)?.n || 0,
    monthly: Array.from({ length: 12 }, (_, i) => byMonth.find((r) => r._id === i + 1)?.n || 0),
  });
});

const dayStart = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? new Date(`${s}T00:00:00.000Z`) : null);

// GET /api/admin/users — legacy listUsers (DataTables server mode) + filters
export const list = asyncHandler(async (req, res) => {
  const q = req.query;
  const t = tableQuery(q, {
    sortable: { name: 'name', email: 'email', group: 'group', country: 'country', status: 'status', createdAt: 'createdAt', lastSeen: 'lastSeen' },
    defaultSort: 'createdAt',
  });
  const filter = { ...t.search(['name', 'email']) };
  if (USER_GROUPS.includes(q.group)) filter.group = q.group;
  if (USER_STATUSES.includes(q.status)) filter.status = q.status;
  if (q.country === 'unknown') filter.$and = [...(filter.$and || []), UNKNOWN_COUNTRY_FILTER];
  else if (q.country === PLACEHOLDER_COUNTRY) filter.$and = [...(filter.$and || []), { country: PLACEHOLDER_COUNTRY, oauthId: null }];
  else if (typeof q.country === 'string' && q.country) filter.country = q.country.slice(0, 100);
  if (typeof q.language === 'string' && /^\d{1,5}$/.test(q.language)) {
    // users.language is a JSON string like ["9","23"] (legacy) — match the quoted id
    filter.language = new RegExp(`"${q.language}"`);
  }
  // date range on "Registered On" or "Last Seen" (legacy database_columns)
  const field = q.dateField === 'lastSeen' ? 'lastSeen' : 'createdAt';
  const from = dayStart(q.from);
  const to = dayStart(q.to);
  if (from || to) {
    filter[field] = {};
    if (from) filter[field].$gte = from;
    if (to) filter[field].$lt = new Date(to.getTime() + 86_400_000);
  }
  // age range + family members come from the profile questionnaire (userInformation)
  const info = {};
  const ageMin = Number.parseInt(q.ageMin, 10);
  const ageMax = Number.parseInt(q.ageMax, 10);
  if (ageMin >= 0 || ageMax >= 0) {
    const today = new Date();
    const bornBefore = (age) => new Date(Date.UTC(today.getUTCFullYear() - age, today.getUTCMonth(), today.getUTCDate()));
    info.date = {};
    if (ageMin >= 0) info.date.$lte = bornBefore(ageMin); // at least ageMin years old
    if (ageMax >= 0) info.date.$gt = bornBefore(ageMax + 1); // at most ageMax years old
  }
  if (typeof q.family === 'string' && /^\d{1,4}$/.test(q.family)) info.familyParticipation = q.family;
  if (Object.keys(info).length) filter._id = { $in: await UserInformation.distinct('userId', info) };

  const [total, docs] = await Promise.all([
    User.countDocuments(filter),
    User.find(filter, { name: 1, email: 1, profilePhotoPath: 1, group: 1, roles: 1, status: 1, country: 1, oauthId: 1, createdAt: 1, lastSeen: 1, legacyId: 1 })
      .sort(t.sort)
      .skip(t.skip)
      .limit(t.limit)
      .lean(),
  ]);
  res.json(t.result(docs.map(listRow), total));
});

// POST /api/admin/users — legacy store()
export const create = asyncHandler(async (req, res) => {
  const b = req.body;
  if (await User.exists({ email: b.email })) throw fieldError('email', 'The email has already been taken.');
  const user = await User.create({
    name: b.name,
    email: b.email,
    password: b.password,
    country: b.country,
    phoneNumber: b.phoneNumber,
    address: b.address,
    city: b.city,
    postalCode: b.postalCode,
    jobRole: 'Happy Person',
    roles: [b.role],
    group: b.role,
    status: 'active',
    // created by an admin → no verification email round-trip (legacy left it unverified)
    emailVerifiedAt: new Date(),
  });
  res.status(201).json({ message: 'Congratulation! New user has been created', id: String(user._id) });
});

/** Questionnaire answers as label/value rows, grouped like the user's "Complete Profile" steps. */
function profileAnswers(info, langs) {
  if (!info) return [];
  const lang = (id) => langs.get(String(id)) || String(id);
  const label = (f, v) => {
    const o = (f.options || []).find((x) => String(optionValue(x)) === String(v));
    return o ? (Array.isArray(o) ? o[1] : o) : String(v);
  };
  const out = [];
  for (const step of COMPLETE_PROFILE_STEPS) {
    const rows = [];
    for (const f of step.fields) {
      const v = info[f.name];
      if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
      let value;
      switch (f.type) {
        case 'language':
          value = lang(v);
          break;
        case 'languages':
          value = (Array.isArray(v) ? v : [v]).map(lang).join(', ');
          break;
        case 'languagePairs':
          value = readLanguagePairs(v)
            .map((p) => `${lang(p.from)} → ${lang(p.to)}${p.reverse ? ' (both ways)' : ''}`)
            .join(', ');
          break;
        case 'income':
          value = [v, info[f.currencyField], info[f.periodField]].filter(Boolean).join(' ');
          break;
        case 'check':
          value = ['1', 1, true, 'true', 'yes'].includes(v) ? 'Yes' : 'No';
          break;
        case 'date':
          value = new Date(v).toISOString().slice(0, 10);
          break;
        case 'checkboxes':
          value = (Array.isArray(v) ? v : String(v).split(',')).map((x) => label(f, x)).join(', ');
          break;
        default:
          value = label(f, v);
      }
      if (f.other && info[f.other]) value += ` — ${info[f.other]}`;
      if (value) rows.push({ name: f.name, label: f.label, value });
    }
    if (rows.length) out.push({ key: step.key, title: step.tab, rows });
  }
  // answers to questions the current questionnaire no longer asks (older legacy versions: gender, englishSkills, …)
  const known = new Set(COMPLETE_PROFILE_STEPS.flatMap((st) => st.fields.flatMap((f) => [f.name, f.other, f.currencyField, f.periodField])));
  const meta = new Set(['_id', 'legacyId', 'userId', 'createdAt', 'updatedAt', '__v']);
  const humanize = (k) => k.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
  const show = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v));
  const rest = Object.entries(info)
    .filter(([k, v]) => !known.has(k) && !meta.has(k) && v !== null && v !== '' && !(Array.isArray(v) && !v.length))
    .map(([k, v]) => ({ name: k, label: humanize(k), value: show(v).slice(0, 500) }));
  if (rest.length) out.push({ key: 'other', title: 'Other answers (earlier questionnaire)', rows: rest });
  return out;
}

// GET /api/admin/users/:id — legacy show()
export const show = asyncHandler(async (req, res) => {
  const user = await findUser(req.params.id);
  const [langs, info, applications, referrals, invoices, assigned, activity, logins] = await Promise.all([
    languageNames(),
    UserInformation.findOne({ userId: user._id }).lean(),
    ProjectApplication.find({ userId: user._id }, { contractForm: 0, appliedForm: 0 }).sort({ createdAt: -1 }).lean(),
    Referral.find({ referrerId: user._id }).sort({ createdAt: -1 }).limit(200).lean(),
    Invoice.find({ userId: user._id }).sort({ createdAt: -1 }).limit(200).lean(),
    AssessmentUser.find({ userId: user._id }).lean(),
    UserActivity.find({ userId: user._id }).sort({ createdAt: -1 }).limit(5).lean(),
    UserActivity.countDocuments({ userId: user._id }),
  ]);
  const withDocs = await ProjectApplication.find(
    { userId: user._id, $or: [{ contractForm: { $nin: [null, ''] } }, { appliedForm: { $nin: [null, ''] } }] },
    { contractForm: 1, appliedForm: 1 },
  ).lean();
  const docs = new Map(withDocs.map((a) => [String(a._id), { contract: Boolean(a.contractForm), consent: Boolean(a.appliedForm) }]));

  const projectIds = applications.map((a) => a.projectId).filter(Boolean);
  const referredIds = referrals.map((r) => r.referredId).filter(Boolean);
  const [projects, referred, assessments] = await Promise.all([
    Project.find({ _id: { $in: projectIds } }, { name: 1, type: 1, uniqueId: 1, legacyId: 1 }).lean(),
    User.find({ _id: { $in: referredIds } }, { name: 1, email: 1 }).lean(),
    Assessment.find({ _id: { $in: assigned.map((a) => a.assessmentId) } }, { name: 1, type: 1 }).lean(),
  ]);
  const projectById = new Map(projects.map((p) => [String(p._id), p]));
  const referredById = new Map(referred.map((u) => [String(u._id), u]));

  // recruiters: projects they were given applicants for (legacy "Assigned Projects")
  let recruiterProjects = [];
  if ((user.roles || []).includes('recruiter')) {
    const rows = await db()
      .collection('assignedApplicants')
      .aggregate([{ $match: { assignedUserId: user._id } }, { $group: { _id: '$projectMappingId', n: { $sum: 1 } } }])
      .toArray();
    const maps = await db().collection('projectMappings').find({ _id: { $in: rows.map((r) => r._id) } }, { projection: { name: 1, createdAt: 1 } }).toArray();
    recruiterProjects = maps.map((m) => ({ id: String(m._id), name: m.name, createdAt: m.createdAt, applicants: rows.find((r) => String(r._id) === String(m._id))?.n || 0 }));
  }

  const u = user.toJSON();
  res.json({
    user: {
      ...listRow(u),
      phoneNumber: u.phoneNumber || null,
      phoneNumberVerifiedAt: u.phoneNumberVerifiedAt || null,
      emailVerifiedAt: u.emailVerifiedAt || null,
      company: u.company || null,
      website: u.website || null,
      address: u.address || null,
      city: u.city || null,
      postalCode: u.postalCode || null,
      timezone: u.timezone || null,
      referralId: u.referralId || null,
      balance: u.balance ?? 0,
      updatedAt: u.updatedAt,
      knownLanguages: parseKnownLanguages(u.language).map((id) => ({ id, name: langs.get(String(id)) || id })),
      languageIds: parseKnownLanguages(u.language),
      profileComplete: u.profileComplete,
      isSelf: String(user._id) === String(req.user._id),
    },
    profile: profileAnswers(info, langs),
    applications: applications.map((a) => {
      const p = projectById.get(String(a.projectId));
      return {
        id: String(a._id),
        project: p ? { name: p.name, type: typeLabel(p.type), uniqueId: p.uniqueId } : null,
        status: a.status,
        createdAt: a.createdAt,
        respondedAt: a.readAt || null,
        documents: docs.get(String(a._id)) || { contract: false, consent: false },
      };
    }),
    referrals: referrals.map((r) => {
      const ref = referredById.get(String(r.referredId));
      return { id: String(r._id), name: ref?.name || r.referredEmail || 'Deleted user', email: ref?.email || r.referredEmail || null, project: r.orderId || null, commission: r.commission || 0, createdAt: r.createdAt };
    }),
    invoices: invoices.map((i) => ({
      id: String(i._id),
      projectName: i.projectName,
      acceptedData: i.acceptedData ?? null,
      rejectedData: i.rejectedData ?? null,
      earning: i.earning || 0,
      createdAt: i.createdAt,
    })),
    assessments: assessments.map((a) => ({ id: String(a._id), name: a.name, type: a.type })),
    activity: { total: logins, latest: activity.map((a) => ({ id: String(a._id), ipAddress: a.ipAddress, userAgent: a.userAgent, action: a.action || 'login', createdAt: a.createdAt })) },
    recruiterProjects,
  });
});

// PUT /api/admin/users/:id — legacy update() (profile fields)
export const update = asyncHandler(async (req, res) => {
  const user = await findUser(req.params.id);
  const b = req.body;
  if (b.email !== user.email && (await User.exists({ email: b.email, _id: { $ne: user._id } }))) {
    throw fieldError('email', 'The email has already been taken.');
  }
  for (const k of ['name', 'email', 'country', 'phoneNumber', 'company', 'website', 'address', 'city', 'postalCode']) {
    user[k] = b[k] ?? undefined;
  }
  if (b.language) user.language = JSON.stringify(b.language);
  await user.save();
  res.json({ message: 'User profile was successfully updated' });
});

// PUT /api/admin/users/:id/account — legacy change(): status, group (= role), new password
export const updateAccount = asyncHandler(async (req, res) => {
  const user = await findUser(req.params.id);
  const b = req.body;
  if (String(user._id) === String(req.user._id) && (b.group !== 'admin' || b.status !== 'active')) {
    throw new ApiError(422, 'You can’t remove your own admin access or deactivate your own account.');
  }
  user.status = b.status;
  user.group = b.group;
  user.roles = [b.group];
  if (b.password) user.password = b.password;
  await user.save();
  if (b.password || blockedMessage(b.status)) await revokeSessions(user._id);
  res.json({ message: 'User data was successfully updated' });
});

// POST /api/admin/users/:id/status { status: 'active' | 'deactivated' } — legacy enable / disable
export const setStatus = asyncHandler(async (req, res) => {
  const user = await findUser(req.params.id);
  const status = req.body?.status === 'active' ? 'active' : 'deactivated';
  if (status === 'deactivated' && (String(user._id) === String(req.user._id) || isAdmin(user))) {
    throw new ApiError(422, 'Admin accounts can’t be disabled here. Change the group first.');
  }
  user.status = status;
  await user.save();
  if (status === 'deactivated') await revokeSessions(user._id);
  res.json({ message: status === 'active' ? 'User has been enabled' : 'User has been disabled', status });
});

// POST /api/admin/users/:id/phone-verified — legacy SMS_Verification (marks the phone as verified)
export const phoneVerified = asyncHandler(async (req, res) => {
  const user = await findUser(req.params.id);
  user.phoneNumberVerifiedAt = new Date();
  await user.save();
  res.json({ message: 'Phone number marked as verified', phoneNumberVerifiedAt: user.phoneNumberVerifiedAt });
});

// POST /api/admin/users/delete { ids } — legacy multipleDeleteUser (admins and yourself are skipped)
export const bulkDelete = asyncHandler(async (req, res) => {
  const ids = [...new Set(req.body.ids)].map((id) => new ObjectId(id));
  const users = await User.find({ _id: { $in: ids } }, { roles: 1 }).lean();
  const deletable = users.filter((u) => !isAdmin(u) && String(u._id) !== String(req.user._id)).map((u) => u._id);
  if (deletable.length) {
    await User.deleteMany({ _id: { $in: deletable } });
    await RefreshToken.deleteMany({ user: { $in: deletable } });
  }
  const skipped = users.length - deletable.length;
  res.json({
    message: `${deletable.length} user${deletable.length === 1 ? '' : 's'} deleted${skipped ? `; ${skipped} admin account${skipped === 1 ? '' : 's'} skipped` : ''}`,
    deleted: deletable.length,
    skipped,
  });
});

// POST /api/admin/users/assign-assessment { assessmentId, ids } — legacy AssessmentAssignUser
export const assignAssessment = asyncHandler(async (req, res) => {
  const assessment = await Assessment.findById(req.body.assessmentId, { name: 1 }).lean();
  if (!assessment) throw fieldError('assessmentId', 'Select an assessment.');
  const ids = [...new Set(req.body.ids)].map((id) => new ObjectId(id));
  const existing = new Set((await AssessmentUser.find({ assessmentId: assessment._id, userId: { $in: ids } }, { userId: 1 }).lean()).map((a) => String(a.userId)));
  const valid = await User.find({ _id: { $in: ids } }, { _id: 1 }).lean();
  const add = valid.filter((u) => !existing.has(String(u._id))).map((u) => ({ userId: u._id, assessmentId: assessment._id }));
  if (add.length) await AssessmentUser.insertMany(add);
  res.json({
    message: `${assessment.name} assigned to ${add.length} user${add.length === 1 ? '' : 's'}${existing.size ? ` (${existing.size} already had it)` : ''}`,
    added: add.length,
  });
});

// POST /api/admin/users/:id/impersonate — legacy loginAsUser. Returns a user access token (no refresh cookie).
export const impersonate = asyncHandler(async (req, res) => {
  const user = await findUser(req.params.id);
  if (isAdmin(user)) throw new ApiError(422, 'You can’t sign in as another admin.');
  if (blockedMessage(user.status)) throw new ApiError(422, `This account is ${user.status}. Enable it first.`);
  // audit trail: shows up in Activity Monitoring for the admin
  await UserActivity.create({
    userId: req.user._id,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
    action: 'impersonate',
    targetUserId: user._id,
    targetEmail: user.email,
  });
  res.json({ accessToken: signImpersonationToken(user, req.user), user });
});

const ACTIVITY_SORT = { createdAt: 'createdAt', name: 'user.name', email: 'user.email', group: 'user.group', ipAddress: 'ipAddress' };

const activityRow = (a, user) => ({
  id: String(a._id),
  user: user ? { id: String(user._id), name: user.name, email: user.email, group: user.group || null, profilePhotoPath: user.profilePhotoPath || null } : null,
  ipAddress: a.ipAddress || null,
  userAgent: a.userAgent || null,
  action: a.action || 'login',
  targetEmail: a.targetEmail || null,
  createdAt: a.createdAt,
  logins: a.logins,
});

// GET /api/admin/users/activity — legacy activity(): each user's most recent activity
export const activity = asyncHandler(async (req, res) => {
  const t = tableQuery(req.query, { sortable: ACTIVITY_SORT, defaultSort: 'createdAt' });
  const sortKey = Object.keys(t.sort)[0];
  const match = t.q ? t.search(['user.name', 'user.email']) : {};
  const [out] = await UserActivity.aggregate([
    { $match: { userId: { $ne: null } } },
    { $sort: { createdAt: -1 } },
    { $group: { _id: '$userId', doc: { $first: '$$ROOT' }, logins: { $sum: 1 } } },
    { $replaceRoot: { newRoot: { $mergeObjects: ['$doc', { logins: '$logins' }] } } },
    { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'user', pipeline: [{ $project: { name: 1, email: 1, group: 1, profilePhotoPath: 1 } }] } },
    { $unwind: '$user' },
    { $match: match },
    { $facet: { total: [{ $count: 'n' }], rows: [{ $sort: { [sortKey]: t.sort[sortKey], _id: -1 } }, { $skip: t.skip }, { $limit: t.limit }] } },
  ]).allowDiskUse(true);
  res.json(t.result(out.rows.map((a) => activityRow(a, a.user)), out.total[0]?.n || 0));
});

// GET /api/admin/users/activity/:email — legacy activityByEmail(): one user's full history
export const activityByEmail = asyncHandler(async (req, res) => {
  const email = String(req.params.email || '').toLowerCase().slice(0, 255);
  const user = await User.findOne({ email }, { name: 1, email: 1, group: 1, profilePhotoPath: 1 }).lean();
  if (!user) throw new ApiError(404, 'User not found');
  const t = tableQuery(req.query, { sortable: { createdAt: 'createdAt', ipAddress: 'ipAddress', userAgent: 'userAgent' }, defaultSort: 'createdAt' });
  const filter = { userId: user._id, ...t.search(['ipAddress', 'userAgent', 'targetEmail']) };
  const [total, docs] = await Promise.all([
    UserActivity.countDocuments(filter),
    UserActivity.find(filter).sort(t.sort).skip(t.skip).limit(t.limit).lean(),
  ]);
  res.json({ ...t.result(docs.map((a) => activityRow(a, user)), total), user: { id: String(user._id), name: user.name, email: user.email, group: user.group || null } });
});
