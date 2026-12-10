import sanitizeHtml from 'sanitize-html';
import {
  Project,
  ProjectApplication,
  ProjectQuestion,
  ProjectRegistrationAnswer,
  ProjectRemark,
  PROJECT_CATEGORIES,
  CATEGORY_ALIASES,
  LIVE_STATUSES,
  isApproved,
  typeLabel,
} from '../models/Project.js';
import { Assessment, AssessmentResult } from '../models/Assessment.js';
import { User } from '../models/User.js';
import { Notification, GENERAL_NOTIFICATION } from '../models/Notification.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { plainText, safeHtml, projectHtml } from '../utils/html.js';
import { workTypeOf } from '../data/workTypes.js';
import { grantedProjectsFilter, isGranted, projectKey, withGrant } from '../utils/projectPermissions.js';

/**
 * User project pages — port of legacy User\ProjectController + ProjectService + CategoryService
 * (/account/projects, /{category}/projects, /project-details, /project-applied, /project-registration,
 * /application-steps). The work area (/account/assign-project/{id}) is a separate, generic module.
 *
 * Fixes over legacy:
 *  - applying is keyed by user + project (legacy projectApply looked up by project only → could overwrite
 *    another user's application); a project can't be applied to twice;
 *  - registration answers are stored per user (legacy had no user column, so one person's answers
 *    marked the step done for everyone);
 *  - the details page only shows projects the user may see (live + country / test-user rules), category
 *    pages apply the same rules as the counts (legacy listed test projects to everyone);
 *  - the signature image is really embedded in the signed contract (legacy searched for "signature" but the
 *    contracts say "Signature:"); the T&C HTML is sanitized; the signed copy can be viewed again;
 *  - "Sign e-docs" requires a passed qualification (legacy let a failed one through).
 * Not ported: SMS to the project's phone numbers (hard-coded third-party SMS key in legacy) and the
 * project e-mail notification (commented out in legacy).
 */

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const emailIs = (email) => new RegExp(`^${escapeRegex(email)}$`, 'i');
const csv = (v) => String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/** Legacy `data` column: PHP serialize() of a flat array → { key: value }. */
export function phpData(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  const out = {};
  const re = /s:\d+:"([^"]*)";(?:s:\d+:"([^"]*)"|i:(-?\d+)|b:([01])|N)/g;
  let m;
  while ((m = re.exec(String(raw)))) out[m[1]] = m[2] ?? (m[3] !== undefined ? Number(m[3]) : m[4] !== undefined ? m[4] === '1' : null);
  return out;
}
const autoApproves = (p) => String(phpData(p.data).auto_approve_project) === '1';

/** Legacy getFilteredProjects(): test projects only for their test users, live ones by country. */
function visibleTo(p, user) {
  if (!LIVE_STATUSES.includes(p.status)) return false;
  // test users: legacy ids, or ObjectIds for users created in the new app (see adminProjects testUserKey)
  if (p.status === 'test') return csv(p.testUsers).some((k) => k === String(user._id) || (user.legacyId != null && k === String(user.legacyId)));
  const countries = csv(p.country).map((c) => c.toLowerCase());
  if (!countries.length || countries.includes('all') || !user.country) return true;
  return countries.includes(String(user.country).toLowerCase());
}

/** Admin T&C texts that are only an empty paragraph count as "no terms". */
const hasText = (html) => plainText(sanitizeHtml(html || '', { allowedTags: [], allowedAttributes: {} })).replace(/\s+/g, '').length > 0;
const hasTerms = (p) => hasText(p.termAndCondition);
/** The project has a consent form: signed together with the contract when applying (decided 2026-12-07). */
export const hasConsent = (p) => hasText(p.consentForm);

const categoryOf = (type) => PROJECT_CATEGORIES.find((c) => c.types.includes(type));

const card = (p) => ({
  id: p.legacyId ?? String(p._id),
  uniqueId: p.uniqueId,
  name: plainText(p.name),
  type: p.type,
  typeLabel: typeLabel(p.type),
  category: categoryOf(p.type)?.value || null,
  shortDescription: plainText(p.shortDescription || ''),
  price: Number(p.price) || 0,
  status: p.status,
  hasAssessment: Boolean(p.assessmentId),
  hasTerms: hasTerms(p),
  hasConsent: hasConsent(p),
  workType: workTypeOf(p).workType,
});

async function appliedProjectIds(userId) {
  return ProjectApplication.distinct('projectId', { userId });
}

export async function findProject(uniqueId) {
  const p = await Project.findOne({ uniqueId: String(uniqueId) }).lean();
  if (!p) throw new ApiError(404, 'Project not found');
  return p;
}

export const myApplication = (userId, projectId) => ProjectApplication.findOne({ userId, projectId }).sort({ createdAt: -1 }).lean();

// GET /api/account/projects — legacy index(): the three tabs (Live Projects categories, My Applications, My Projects)
export const overview = asyncHandler(async (req, res) => {
  const user = req.user;
  const applied = await appliedProjectIds(user._id);
  const granted = grantedProjectsFilter(user.projectPermission);

  const [live, pending, mine] = await Promise.all([
    Project.find({ status: { $in: LIVE_STATUSES }, _id: { $nin: applied } }, { type: 1, status: 1, country: 1, testUsers: 1 }).lean(),
    ProjectApplication.find({ userId: user._id, status: 'pending' }).sort({ createdAt: -1 }).lean(),
    granted ? Project.find({ ...granted, status: { $in: LIVE_STATUSES } }).sort({ createdAt: -1 }).lean() : [],
  ]);

  const visible = live.filter((p) => visibleTo(p, user));
  const categories = PROJECT_CATEGORIES.map(({ types, ...c }) => ({
    ...c,
    count: visible.filter((p) => types.includes(p.type)).length,
  }));

  const pendingProjects = await Project.find({ _id: { $in: pending.map((a) => a.projectId) } }).lean();
  const byId = new Map(pendingProjects.map((p) => [String(p._id), p]));
  const applications = pending
    .filter((a) => byId.has(String(a.projectId)))
    .map((a) => ({ ...card(byId.get(String(a.projectId))), applicationStatus: a.status, appliedAt: a.createdAt }));

  res.json({ categories, applications, myProjects: mine.map(card) });
});

// GET /api/account/projects/category/:category — legacy categoryProjects(): live projects not applied to yet
export const categoryProjects = asyncHandler(async (req, res) => {
  const slug = CATEGORY_ALIASES[req.params.category] || req.params.category;
  const category = PROJECT_CATEGORIES.find((c) => c.value === slug);
  if (!category) throw new ApiError(404, 'Category not found');
  const applied = await appliedProjectIds(req.user._id);
  const projects = await Project.find({ status: { $in: LIVE_STATUSES }, type: { $in: category.types }, _id: { $nin: applied } })
    .sort({ createdAt: -1 })
    .lean();
  const meta = { value: category.value, name: category.name, description: category.description, icon: category.icon };
  res.json({ category: meta, projects: projects.filter((p) => visibleTo(p, req.user)).map(card) });
});

// GET /api/account/projects/legacy/:id — old numeric links (/project-applied/{id}, /assign-project/{id}); projects created in
// the new app have no legacy id and use their ObjectId here (same key as users.projectPermission)
export const byLegacyId = asyncHandler(async (req, res) => {
  const raw = String(req.params.id);
  const p = /^\d{1,9}$/.test(raw)
    ? await Project.findOne({ legacyId: Number(raw) }).lean()
    : /^[a-f\d]{24}$/i.test(raw)
      ? await Project.findOne({ _id: raw, legacyId: { $in: [null] } }).lean()
      : null;
  if (!p) throw new ApiError(404, 'Project not found');
  const permitted = isGranted(req.user.projectPermission, p);
  res.json({ project: card(p), permitted });
});

async function assessmentState(p, user) {
  if (!p.assessmentId) return null;
  const a = await Assessment.findById(p.assessmentId, { name: 1, randomId: 1, description: 1, generalInformation: 1 }).lean();
  if (!a) return null;
  const result = await AssessmentResult.findOne({ assessmentId: a._id, email: emailIs(user.email) }).sort({ updatedAt: -1 }).lean();
  return {
    name: plainText(a.name),
    randomId: a.randomId,
    description: safeHtml(a.description || a.generalInformation),
    status: result?.status || null, // null | in_progress | submitted | passed | failed
  };
}

// GET /api/account/projects/:uniqueId — legacy details()
export const details = asyncHandler(async (req, res) => {
  const p = await findProject(req.params.uniqueId);
  const application = await myApplication(req.user._id, p._id);
  if (!application && !visibleTo(p, req.user)) throw new ApiError(404, 'Project not found');
  const [remarks, assessment] = await Promise.all([
    ProjectRemark.find({ projectId: p._id }).sort({ createdAt: 1 }).lean(),
    assessmentState(p, req.user),
  ]);
  res.json({
    project: { ...card(p), description: projectHtml(p.description) },
    remarks: remarks.map((r) => plainText(r.remark)).filter(Boolean),
    assessment: assessment && { name: assessment.name, description: assessment.description },
    application: application ? { status: application.status, approved: isApproved(application.status) } : null,
    canApply: !application && visibleTo(p, req.user),
  });
});

/** Legacy JS filled these placeholders (first occurrence each) before showing the contract (also the consent form). */
export function fillTerms(p, user, date = new Date(), source = p.termAndCondition) {
  const today = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
  let html = projectHtml(source);
  const esc = (s) => sanitizeHtml(String(s || ''), { allowedTags: [], allowedAttributes: {} });
  for (const [token, value] of [
    ['participant_name', user.name],
    ['Vendor Name', user.name],
    ['Address', [user.address, user.city, user.country].filter(Boolean).join(', ')],
    ['current_date', today],
    ['start time', today],
  ]) {
    html = html.replace(token, esc(value) || token);
  }
  return html;
}

// GET /api/account/projects/:uniqueId/terms[?for=sign] — the contract and consent form to sign, with the user's details
// filled in (html / consentHtml, null when the project has none). ?for=sign: only the ones not signed yet.
export const terms = asyncHandler(async (req, res) => {
  const p = await findProject(req.params.uniqueId);
  let terms = hasTerms(p);
  let consent = hasConsent(p);
  if (req.query.for === 'sign') {
    const a = await myApplication(req.user._id, p._id);
    terms = terms && !a?.contractForm;
    consent = consent && !a?.appliedForm;
  }
  if (!terms && !consent) throw new ApiError(404, 'This project has no documents to sign');
  const now = new Date();
  res.json({ html: terms ? fillTerms(p, req.user, now) : null, consentHtml: consent ? fillTerms(p, req.user, now, p.consentForm) : null });
});

const PNG = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/;
const MAX_SIGNATURE = 300 * 1024;

/** Validates the drawn signature (PNG data URL from the signature pad) and returns the signed contract (or consent) HTML. */
export function signedContract(p, user, body, source = p.termAndCondition) {
  const errors = {};
  if (body?.accept !== true) errors.accept = [source === p.termAndCondition ? 'Please accept the terms and conditions.' : 'Please accept the consent form.'];
  const m = PNG.exec(String(body?.signature || ''));
  const bytes = m ? Buffer.from(m[1], 'base64') : null;
  if (!bytes || bytes.length < 100) errors.signature = ['Please sign in the box.'];
  else if (bytes.length > MAX_SIGNATURE) errors.signature = ['The signature image is too large.'];
  else if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') errors.signature = ['The signature must be a PNG image.'];
  if (Object.keys(errors).length) throw new ApiError(422, Object.values(errors)[0][0], errors);

  const now = new Date();
  const img = `<img src="data:image/png;base64,${m[1]}" alt="Signature" style="max-height:90px">`;
  let html = fillTerms(p, user, now, source);
  const at = html.search(/Signature:\s*(&nbsp;)?/i);
  if (at >= 0) {
    const end = at + html.slice(at).match(/Signature:\s*(&nbsp;)?/i)[0].length;
    html = `${html.slice(0, end)} ${img}${html.slice(end)}`;
  } else {
    html += `<p>Signature:</p><p>${img}</p>`;
  }
  const name = sanitizeHtml(user.name || '', { allowedTags: [], allowedAttributes: {} });
  return `${html}<p><em>Signed electronically by ${name} (${user.email}) on ${now.toISOString()}.</em></p>`;
}

/**
 * Signs the project's documents with one drawn signature: the contract (`accept`) and the consent form (`acceptConsent`).
 * Returns the fields to store on the application. Signing never approves anyone (legacy's consent route did).
 */
export function signedDocs(p, user, body, { terms = hasTerms(p), consent = hasConsent(p) } = {}) {
  const errors = {};
  const out = {};
  const run = (acceptKey, fn) => {
    try {
      fn();
    } catch (err) {
      if (!err.errors) throw err;
      for (const [k, v] of Object.entries(err.errors)) errors[k === 'accept' ? acceptKey : k] ??= v;
    }
  };
  if (terms) run('accept', () => (out.contractForm = signedContract(p, user, body)));
  if (consent) {
    run('acceptConsent', () => {
      out.appliedForm = signedContract(p, user, { accept: body?.acceptConsent, signature: body?.signature }, p.consentForm);
      out.consentSignedAt = new Date();
    });
  }
  if (Object.keys(errors).length) throw new ApiError(422, Object.values(errors)[0][0], errors);
  return out;
}

/** Legacy autoApproveProject(): grant the permission, approve the application, notify the user. */
export async function approve(p, user, applicationId) {
  const fresh = await User.findById(user._id, { projectPermission: 1 }).lean();
  await User.updateOne({ _id: user._id }, { $set: { projectPermission: withGrant(fresh?.projectPermission, p) } });
  await ProjectApplication.updateOne({ _id: applicationId }, { $set: { status: 'Approved', readAt: new Date() } });
  // Work folders are not made here (legacy: four hard-coded folders for video_image): the Collection work area creates
  // the project's folders the first time the worker opens it (collectionWork.controller.js ensureFolders).
  // Speech: the participant gets their first prompts from the pool right away (loaded lazily: speechPool imports this file)
  if (workTypeOf(p).workType === 'speech') {
    const { fillWindow } = await import('../services/speechPool.js');
    await fillWindow(p, user._id).catch((err) => console.error('[speech] first prompts failed:', err.message));
  }
  const subject = `Your Project Permission ${plainText(p.name)} is Approved Please check`;
  await Notification.create({
    type: GENERAL_NOTIFICATION,
    notifiableType: 'User',
    notifiableId: user._id,
    data: { sender: 'Admin', subject: 'Project Permission', message: subject, type: 'project-permission', action: 'Info' },
  });
}

/** Where the user goes after applying / registering (legacy projectApplied + handleProjectRedirect). */
async function nextStep(p, user) {
  const questions = await ProjectQuestion.countDocuments({ projectId: p._id });
  if (questions) {
    const answered = await ProjectRegistrationAnswer.countDocuments({ projectId: p._id, userId: user._id });
    if (answered < questions) return { to: `/account/project-registration/${p.uniqueId}` };
  }
  const a = await assessmentState(p, user);
  if (a && !a.status) return { to: `/account/evaluation-assessment-test/${encodeURIComponent(a.randomId)}`, assessment: a.name };
  return { to: `/account/application-steps/${p.uniqueId}` };
}

// POST /api/account/projects/:uniqueId/apply { accept, signature } — legacy projectApply / projectApplied
export const apply = asyncHandler(async (req, res) => {
  const p = await findProject(req.params.uniqueId);
  if (!visibleTo(p, req.user)) throw new ApiError(404, 'Project not found');
  if (await myApplication(req.user._id, p._id)) {
    return res.status(409).json({ error: 'You have already applied to this project.', next: { to: `/account/application-steps/${p.uniqueId}` } });
  }
  const docs = hasTerms(p) || hasConsent(p) ? signedDocs(p, req.user, req.body) : {};

  let application;
  try {
    application = await ProjectApplication.create({ userId: req.user._id, projectId: p._id, status: 'pending', ...docs });
  } catch (err) {
    if (err.code === 11000) throw new ApiError(409, 'You have already applied to this project.');
    throw err;
  }
  // a double click can race past the check above: keep the oldest application only
  const dupes = await ProjectApplication.find({ userId: req.user._id, projectId: p._id }).sort({ createdAt: 1, _id: 1 }).lean();
  if (dupes.length > 1 && String(dupes[0]._id) !== String(application._id)) {
    await ProjectApplication.deleteOne({ _id: application._id });
    return res.status(409).json({ error: 'You have already applied to this project.', next: { to: `/account/application-steps/${p.uniqueId}` } });
  }

  // legacy auto-approved on apply only when the project has no qualification test
  let approved = false;
  if (autoApproves(p) && !p.assessmentId) {
    await approve(p, req.user, application._id);
    approved = true;
  }
  res.status(201).json({ message: approved ? 'You have been approved for this project.' : 'Your application has been submitted.', approved, next: await nextStep(p, req.user) });
});

// GET /api/account/projects/:uniqueId/registration — legacy projectRegistration()
export const registrationForm = asyncHandler(async (req, res) => {
  const p = await findProject(req.params.uniqueId);
  if (!(await myApplication(req.user._id, p._id))) throw new ApiError(403, 'Apply to the project first.');
  const [questions, answers] = await Promise.all([
    ProjectQuestion.find({ projectId: p._id }).sort({ createdAt: 1, _id: 1 }).lean(),
    ProjectRegistrationAnswer.find({ projectId: p._id, userId: req.user._id }).lean(),
  ]);
  const given = new Map(answers.map((a) => [String(a.questionId), a.answer]));
  res.json({
    project: card(p),
    questions: questions.map((q) => ({
      id: q._id,
      question: plainText(q.question),
      type: ['text', 'number', 'email', 'date', 'url', 'tel'].includes(q.questionType) ? q.questionType : 'text',
      answer: given.get(String(q._id)) ?? '',
    })),
  });
});

// POST /api/account/projects/:uniqueId/registration { answers: { questionId: value } } — legacy projectRegistrationStore()
export const saveRegistration = asyncHandler(async (req, res) => {
  const p = await findProject(req.params.uniqueId);
  if (!(await myApplication(req.user._id, p._id))) throw new ApiError(403, 'Apply to the project first.');
  const questions = await ProjectQuestion.find({ projectId: p._id }).lean();
  const input = req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {};
  const errors = {};
  const rows = questions.map((q) => {
    const value = String(input[String(q._id)] ?? '').trim();
    if (!value) errors[String(q._id)] = ['This field is required.'];
    else if (value.length > 2000) errors[String(q._id)] = ['Please keep the answer under 2000 characters.'];
    return { q, value };
  });
  if (Object.keys(errors).length) throw new ApiError(422, 'Please answer every question.', errors);

  await ProjectRegistrationAnswer.bulkWrite(
    rows.map(({ q, value }) => ({
      updateOne: {
        filter: { projectId: p._id, questionId: q._id, userId: req.user._id },
        update: { $set: { answer: value } },
        upsert: true,
      },
    }))
  );
  res.json({ message: 'Registration saved.', next: await nextStep(p, req.user) });
});

// GET /api/account/projects/:uniqueId/steps — legacy steps(): the onboarding checklist of an application
export const steps = asyncHandler(async (req, res) => {
  const p = await findProject(req.params.uniqueId);
  const application = await myApplication(req.user._id, p._id);
  if (!application) throw new ApiError(404, 'You have not applied to this project yet.');

  const [questions, answered, assessment] = await Promise.all([
    ProjectQuestion.countDocuments({ projectId: p._id }),
    ProjectRegistrationAnswer.countDocuments({ projectId: p._id, userId: req.user._id }),
    assessmentState(p, req.user),
  ]);

  const list = [];
  let blocked = false; // an earlier step isn't finished
  const push = (step) => {
    list.push({ ...step, state: blocked && step.state !== 'done' ? 'locked' : step.state });
    if (step.state !== 'done') blocked = true;
  };

  if (questions) {
    push({ key: 'register', title: 'Register', text: 'Initial and essential information is required to commence work on this project.', state: answered >= questions ? 'done' : 'todo', progress: `${Math.min(answered, questions)}/${questions}` });
  }
  if (Number(p.phoneVerification) === 1) {
    push({ key: 'phone', title: 'SmartPhone Verification', text: "Some tasks must be performed using a smartphone, so we check your device's O.S.", state: 'done' });
  }
  if (assessment) {
    const map = { passed: 'done', submitted: 'review', in_progress: 'todo', failed: 'failed' };
    push({ key: 'qualify', title: 'Qualify', text: 'The qualification assesses your ability to deliver professional services for the project.', state: map[assessment.status] || 'todo', assessment: { name: assessment.name, randomId: assessment.randomId, status: assessment.status } });
  }
  if (hasTerms(p) || hasConsent(p)) {
    const signed = (!hasTerms(p) || application.contractForm) && (!hasConsent(p) || application.appliedForm);
    push({ key: 'sign', title: 'Sign E-docs', text: 'Sign the electronic contract and service documents for Dash projects.', state: signed ? 'done' : 'todo' });
  }
  const approved = isApproved(application.status);
  list.push({
    key: 'start',
    title: 'Start Project',
    text: 'Start with your onboarding, sign electronic contracts and service documents for projects.',
    state: approved ? 'done' : blocked ? 'locked' : String(application.status).toLowerCase() === 'failed' ? 'failed' : 'review',
  });

  res.json({
    project: card(p),
    application: { status: application.status, approved, appliedAt: application.createdAt, signed: Boolean(application.contractForm), rejectReason: application.rejectReason || null },
    steps: list,
    startUrl: approved ? `/account/assign-project/${projectKey(p)}` : null,
  });
});

// POST /api/account/projects/:uniqueId/sign { accept, signature } — the "Sign e-docs" step
export const sign = asyncHandler(async (req, res) => {
  const p = await findProject(req.params.uniqueId);
  const application = await myApplication(req.user._id, p._id);
  if (!application) throw new ApiError(404, 'You have not applied to this project yet.');
  const todo = { terms: hasTerms(p) && !application.contractForm, consent: hasConsent(p) && !application.appliedForm };
  if (!hasTerms(p) && !hasConsent(p)) throw new ApiError(422, 'This project has no documents to sign.');
  if (!todo.terms && !todo.consent) throw new ApiError(409, 'You have already signed the documents.');
  const a = await assessmentState(p, req.user);
  if (a && a.status !== 'passed') throw new ApiError(422, 'Finish the qualification step first.');
  const docs = signedDocs(p, req.user, req.body, todo);
  // only fill what is still empty (a second tab can't overwrite a signed copy)
  await ProjectApplication.updateOne({ _id: application._id, ...(todo.terms ? { contractForm: { $in: [null, ''] } } : {}), ...(todo.consent ? { appliedForm: { $in: [null, ''] } } : {}) }, { $set: docs });
  res.json({ message: 'Documents signed.' });
});

// signed copies embed the signature as a data: image — allowed only here
export const CONTRACT_HTML = {
  allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img', 'span', 'u', 's', 'font'],
  allowedAttributes: { a: ['href', 'target', 'rel'], img: ['src', 'alt', 'width', 'height', 'style'], '*': ['style', 'class'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['data', 'http', 'https'] },
};

// GET /api/account/projects/:uniqueId/contract — the user's signed copy
export const contract = asyncHandler(async (req, res) => {
  const p = await findProject(req.params.uniqueId);
  const application = await myApplication(req.user._id, p._id);
  if (!application?.contractForm) throw new ApiError(404, 'No signed documents for this project.');
  res.json({ html: sanitizeHtml(application.contractForm, CONTRACT_HTML), signedAt: application.updatedAt });
});

