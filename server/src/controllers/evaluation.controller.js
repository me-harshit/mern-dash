import mongoose from 'mongoose';
import {
  Assessment,
  AssessmentCategory,
  AssessmentResult,
  AssessmentUser,
  Answer,
  Question,
  QuestionOption,
  FINISHED,
  FILE_ANSWER_TYPES,
  MAX_ATTEMPTS,
} from '../models/Assessment.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { plainText, safeHtml } from '../utils/html.js';
import { putPublicFile, storageKey } from '../services/storage.js';

/**
 * Evaluation (Assessments) + Certifications — port of legacy User\EvaluationAssessmentController,
 * User\CertificationController and the test part of User\AssessmentController::saveAnswers.
 *
 * Deviations from legacy (agreed 2026-12-04):
 *  - server-enforced timer: starting a test records startedAt + deadline; reloading resumes the same sitting with
 *    the real remaining time (legacy restarted the clock and burned an attempt on every page load). An attempt is
 *    used only when a new sitting starts. Answers autosave; a sitting past its deadline is closed as submitted.
 *  - answers are upserted per question (legacy inserted duplicates on every save)
 *  - mandatory questions are enforced on a manual submit (not when time runs out)
 *  - inactive (status "false") and expired assessments aren't offered
 *  - admin HTML (general information / description) is sanitized
 * Kept: answer files are uploaded public-read to S3 like legacy (ANSWER_STORAGE=local for dev/tests).
 */

const GRACE_MS = 30 * 1000; // network slack after the deadline for the final submit
const DAY = 864e5;
const isTrue = (v) => v === true || v === 'true' || v === 1 || v === '1';
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// legacy results matched users by email, stored as typed → match case-insensitively
const emailIs = (email) => new RegExp(`^${escapeRegex(email)}$`, 'i');
const minutes = (a) => Math.max(1, parseInt(a.duration, 10) || 30);
const isOffered = (a) => a.status !== 'false' && !(a.expiryDate && a.expiryDate < new Date(Date.now() - DAY));

const offered = () => ({
  status: { $ne: 'false' },
  $or: [{ expiryDate: { $exists: false } }, { expiryDate: null }, { expiryDate: { $gte: new Date(Date.now() - DAY) } }],
});

/** Close sittings whose time ran out (legacy auto-submitted from the browser when the clock hit zero). */
async function closeExpired(filter) {
  await AssessmentResult.updateMany({ ...filter, status: 'in_progress', deadline: { $lt: new Date(Date.now() - GRACE_MS) } }, [
    { $set: { status: 'submitted', submittedAt: '$deadline' } },
  ]);
}

const card = (a, result) => ({
  id: a._id,
  randomId: a.randomId,
  name: plainText(a.name),
  type: a.type,
  duration: minutes(a),
  generalInformation: safeHtml(a.generalInformation),
  attempts: result?.attempts ?? MAX_ATTEMPTS,
  inProgress: Boolean(result?.status === 'in_progress' && result.deadline && result.deadline > new Date()),
});

// GET /api/account/evaluation?type=test|certification — the four tabs of legacy evaluation/index + certification/index
export const listAssessments = asyncHandler(async (req, res) => {
  const certification = req.query.type === 'certification';
  const email = emailIs(req.user.email);
  await closeExpired({ email });

  let candidateIds;
  if (certification) {
    candidateIds = await Assessment.distinct('_id', { type: 'certification', ...offered() });
  } else {
    // assessments of projects the user applied to (application still pending) + assessments assigned to the user
    const db = mongoose.connection.db;
    const projectIds = await db.collection('projectApplications').distinct('projectId', { userId: req.user._id, status: 'pending' });
    const viaProjects = projectIds.length ? await db.collection('projects').distinct('assessmentId', { _id: { $in: projectIds } }) : [];
    const assigned = await AssessmentUser.distinct('assessmentId', { userId: req.user._id });
    candidateIds = await Assessment.distinct('_id', {
      _id: { $in: [...viaProjects, ...assigned].filter(Boolean) },
      type: { $ne: 'certification' },
      ...offered(),
    });
  }

  const typeFilter = certification ? { type: 'certification' } : { type: { $ne: 'certification' } };
  const [results, available] = await Promise.all([
    AssessmentResult.find({ email }).sort({ updatedAt: -1 }).lean(),
    Assessment.find({ _id: { $in: candidateIds } }).sort({ createdAt: -1 }).lean(),
  ]);
  const latest = new Map();
  for (const r of results) if (!latest.has(String(r.assessmentId))) latest.set(String(r.assessmentId), r);

  const finishedIds = results.filter((r) => FINISHED.includes(r.status)).map((r) => r.assessmentId);
  const finished = await Assessment.find({ _id: { $in: finishedIds }, ...typeFilter }).lean();
  const aById = new Map(finished.map((a) => [String(a._id), a]));
  const tab = (status) =>
    results
      .filter((r) => r.status === status && aById.has(String(r.assessmentId)))
      .map((r) => ({ ...card(aById.get(String(r.assessmentId)), r), resultId: r._id, status: r.status, submittedAt: r.submittedAt || r.updatedAt }));

  res.json({
    available: available
      .map((a) => [a, latest.get(String(a._id))])
      .filter(([, r]) => !r || !FINISHED.includes(r.status))
      .map(([a, r]) => ({ ...card(a, r), description: safeHtml(a.description) })),
    pending: tab('submitted'),
    failed: tab('failed'),
    passed: tab('passed'),
  });
});

/** Questions grouped by category (legacy $assessment->category.question), without marks. */
async function paper(assessment) {
  const categories = await AssessmentCategory.find({ assessmentId: assessment._id }).sort({ createdAt: 1, _id: 1 }).lean();
  const questions = await Question.find({ categoryId: { $in: categories.map((c) => c._id) } }).sort({ createdAt: 1, _id: 1 }).lean();
  const options = await QuestionOption.find({ questionId: { $in: questions.map((q) => q._id) } }).sort({ _id: 1 }).lean();
  return categories.map((c) => ({
    id: c._id,
    name: plainText(c.name),
    description: plainText(c.description),
    questions: questions
      .filter((q) => String(q.categoryId) === String(c._id))
      .map((q) => ({
        id: q._id,
        text: plainText(q.text),
        hint: plainText(q.hint),
        answerType: q.answerType,
        media: ['image', 'audio', 'video'].includes(q.type) && q.file ? { type: q.type, url: q.file } : null,
        mandatory: isTrue(q.mandatory),
        options:
          q.answerType === 'Multiple Choice'
            ? options.filter((o) => String(o.questionId) === String(q._id)).map((o) => plainText(o.option))
            : [],
      })),
  }));
}

const sitting = (r) => ({ id: r._id, status: r.status, attempts: r.attempts, startedAt: r.startedAt, deadline: r.deadline, serverNow: new Date() });

/**
 * POST /api/account/evaluation/:randomId/start — legacy test($id), server-side:
 *  - running sitting (before deadline) → resume it (no attempt used)
 *  - no result yet → new sitting, attempts = MAX - 1
 *  - in_progress without a running sitting (legacy rows / expired) and attempts left → new sitting, attempts - 1
 *  - otherwise → "You have already attempted this assessment."
 */
export const startAssessment = asyncHandler(async (req, res) => {
  const a = await Assessment.findOne({ randomId: String(req.params.randomId) }).lean();
  if (!a) throw new ApiError(404, 'Assessment not found');
  const email = emailIs(req.user.email);
  await closeExpired({ email, assessmentId: a._id });
  const now = new Date();
  const deadline = new Date(now.getTime() + minutes(a) * 60 * 1000);

  let r = await AssessmentResult.findOne({ email, assessmentId: a._id }).sort({ updatedAt: -1 });
  if (r && r.status === 'in_progress' && r.deadline && r.deadline > now) {
    // resume the running sitting
  } else if (!r) {
    if (!isOffered(a)) throw new ApiError(422, 'This assessment is no longer available.');
    try {
      r = await AssessmentResult.create({
        assessmentId: a._id,
        userId: req.user._id,
        name: req.user.name,
        email: req.user.email,
        workExperience: '0',
        profileImage: req.user.profilePhotoPath,
        status: 'in_progress',
        attempts: MAX_ATTEMPTS - 1,
        startedAt: now,
        deadline,
      });
    } catch (err) {
      if (err.code !== 11000) throw err;
      // a parallel request (double click / second tab) created the sitting first → resume that one
      r = await AssessmentResult.findOne({ userId: req.user._id, assessmentId: a._id });
      if (!r || r.status !== 'in_progress') throw new ApiError(422, 'You have already attempted this assessment.');
    }
  } else if (r.status === 'in_progress' && (r.attempts ?? MAX_ATTEMPTS) > 0) {
    const left = r.attempts ?? MAX_ATTEMPTS;
    // atomic: two tabs starting at once can't both take an attempt
    const updated = await AssessmentResult.findOneAndUpdate(
      {
        _id: r._id,
        status: 'in_progress',
        ...(r.attempts == null ? { attempts: { $exists: false } } : { attempts: left }),
        $or: [{ deadline: { $exists: false } }, { deadline: null }, { deadline: { $lte: now } }],
      },
      { $set: { attempts: left - 1, startedAt: now, deadline, userId: req.user._id } },
      { new: true }
    );
    r = updated || (await AssessmentResult.findById(r._id));
    if (r.status !== 'in_progress' || !r.deadline || r.deadline <= now) throw new ApiError(409, 'Please try again.');
  } else {
    if (r.status === 'in_progress') await AssessmentResult.updateOne({ _id: r._id }, { $set: { status: 'submitted', submittedAt: now } });
    throw new ApiError(422, 'You have already attempted this assessment.');
  }

  const saved = await Answer.find({ assessmentResultId: r._id }).lean();
  res.json({
    assessment: { id: a._id, randomId: a.randomId, type: a.type, name: plainText(a.name), duration: minutes(a), generalInformation: safeHtml(a.generalInformation) },
    categories: await paper(a),
    result: sitting(r),
    answers: Object.fromEntries(saved.map((x) => [String(x.questionId), x.answer])),
  });
});

/** The caller's running sitting (deadline + grace not passed), or 4xx. */
async function runningSitting(req) {
  if (!mongoose.isValidObjectId(req.params.resultId)) throw new ApiError(404, 'Assessment not found');
  const r = await AssessmentResult.findOne({ _id: req.params.resultId, email: emailIs(req.user.email) });
  if (!r) throw new ApiError(404, 'Assessment not found');
  if (r.status !== 'in_progress') throw new ApiError(422, 'This assessment has already been submitted.');
  if (!r.deadline || r.deadline.getTime() + GRACE_MS < Date.now()) {
    await AssessmentResult.updateOne({ _id: r._id, status: 'in_progress' }, { $set: { status: 'submitted', submittedAt: r.deadline || new Date() } });
    throw new ApiError(422, 'Time is up — this assessment has been submitted.');
  }
  return r;
}

async function questionsOf(r) {
  const cats = await AssessmentCategory.find({ assessmentId: r.assessmentId }).select('_id').lean();
  return Question.find({ categoryId: { $in: cats.map((c) => c._id) } }).lean();
}

const upsertAnswer = (resultId, questionId, answer) => ({
  updateOne: {
    filter: { assessmentResultId: resultId, questionId },
    update: { $set: { answer, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
    upsert: true,
  },
});

/** Upsert text answers { questionId: value } for questions of this assessment (file questions are skipped). */
async function saveTextAnswers(r, answers) {
  if (!answers || typeof answers !== 'object') return 0;
  const questions = new Map((await questionsOf(r)).map((q) => [String(q._id), q]));
  const ops = [];
  for (const [qid, raw] of Object.entries(answers)) {
    const q = questions.get(qid);
    if (!q || FILE_ANSWER_TYPES.includes(q.answerType)) continue;
    ops.push(upsertAnswer(r._id, q._id, raw == null ? '' : String(raw).slice(0, 20000)));
  }
  if (ops.length) await Answer.bulkWrite(ops);
  return ops.length;
}

// PUT /api/account/evaluation/results/:resultId/answers { answers } — autosave
export const autosaveAnswers = asyncHandler(async (req, res) => {
  const r = await runningSitting(req);
  const saved = await saveTextAnswers(r, req.body?.answers);
  res.json({ saved, deadline: r.deadline, serverNow: new Date() });
});

const FILE_RULES = {
  'Voice Recording': (f) => /^audio\//.test(f.mimetype) || f.mimetype === 'video/webm',
  'Video Recording': (f) => /^video\//.test(f.mimetype),
  'File Upload': () => true,
};

// POST /api/account/evaluation/results/:resultId/files/:questionId (multipart "file") — voice / video / file answers
export const uploadAnswerFile = asyncHandler(async (req, res) => {
  const r = await runningSitting(req);
  if (!mongoose.isValidObjectId(req.params.questionId)) throw new ApiError(404, 'Question not found');
  const q = (await questionsOf(r)).find((x) => String(x._id) === req.params.questionId);
  if (!q || !FILE_ANSWER_TYPES.includes(q.answerType)) throw new ApiError(404, 'Question not found');
  if (!req.file) throw new ApiError(422, 'Please choose a file.', { file: ['Please choose a file.'] });
  if (!FILE_RULES[q.answerType](req.file)) {
    throw new ApiError(422, 'This file type is not allowed for this question.', { file: ['This file type is not allowed for this question.'] });
  }
  const url = await putPublicFile(storageKey(`assessments/${r._id}`, req.file.originalname), req.file.buffer, req.file.mimetype);
  await Answer.bulkWrite([upsertAnswer(r._id, q._id, url)]);
  res.json({ url });
});

// POST /api/account/evaluation/results/:resultId/submit { answers, latitude, longitude, location } — legacy saveAnswers
export const submitAssessment = asyncHandler(async (req, res) => {
  const r = await runningSitting(req);
  const { answers, latitude, longitude, location } = req.body || {};
  await saveTextAnswers(r, answers);

  // mandatory questions must be answered — unless time ran out (then whatever was given is submitted, like legacy)
  const timeUp = r.deadline.getTime() - 5000 <= Date.now();
  if (!timeUp) {
    const questions = await questionsOf(r);
    const given = new Set(
      (await Answer.find({ assessmentResultId: r._id, answer: { $nin: [null, ''] } }).select('questionId').lean()).map((x) => String(x.questionId))
    );
    const missing = questions.filter((q) => isTrue(q.mandatory) && !given.has(String(q._id))).map((q) => String(q._id));
    if (missing.length) throw new ApiError(422, 'Please answer all mandatory questions.', { missing });
  }

  const now = new Date();
  const done = await AssessmentResult.updateOne(
    { _id: r._id, status: 'in_progress' },
    {
      $set: {
        status: 'submitted',
        submittedAt: now,
        duration: Math.round(((Math.min(now, r.deadline) - r.startedAt) / 60000) * 100) / 100,
        ipAddress: req.ip,
        ...(latitude != null && latitude !== '' ? { latitude: String(latitude).slice(0, 32) } : {}),
        ...(longitude != null && longitude !== '' ? { longitude: String(longitude).slice(0, 32) } : {}),
        ...(location ? { location: String(location).slice(0, 255) } : {}),
      },
    }
  );
  if (!done.modifiedCount) throw new ApiError(422, 'This assessment has already been submitted.');
  res.json({ message: 'Assessment saved successfully' });
});
