import mongoose from 'mongoose';

/**
 * Assessments (evaluation tests + certifications) — converted from legacy assessments / categories / questions /
 * question_options / assessment_results / answers / assessment_user. Legacy stored booleans as "true"/"false" strings
 * (status, mandatory, copyPaste …) and duration as minutes in a string; kept as-is so re-sync stays simple.
 */
const { ObjectId, Mixed } = mongoose.Schema.Types;
const opts = (collection) => ({ collection, timestamps: true, strict: false });

export const ASSESSMENT_TYPES = ['test', 'certification'];
export const RESULT_STATUSES = ['in_progress', 'submitted', 'passed', 'failed'];
export const FINISHED = ['submitted', 'passed', 'failed'];
export const MAX_ATTEMPTS = 3; // legacy list shows "Remaining attempts: … ?? 3"
export const ANSWER_TYPES = ['Short Text', 'Text Area', 'Numerical', 'Boolean', 'Multiple Choice', 'Voice Recording', 'Video Recording', 'File Upload'];
export const FILE_ANSWER_TYPES = ['Voice Recording', 'Video Recording', 'File Upload'];

const assessmentSchema = new mongoose.Schema(
  {
    legacyId: Number,
    name: String,
    randomId: { type: String, index: true },
    type: String, // test | certification
    duration: String, // minutes
    expiryDate: Date,
    generalInformation: String, // admin HTML
    description: String, // admin HTML
    status: String, // "true" | "false"
    percentage: Number, // pass mark
    createdBy: ObjectId,
  },
  opts('assessments')
);
export const Assessment = mongoose.model('Assessment', assessmentSchema);

const categorySchema = new mongoose.Schema(
  { legacyId: Number, assessmentId: { type: ObjectId, index: true }, name: String, description: String },
  opts('categories')
);
export const AssessmentCategory = mongoose.model('AssessmentCategory', categorySchema);

const questionSchema = new mongoose.Schema(
  {
    legacyId: Number,
    categoryId: { type: ObjectId, index: true },
    text: String,
    hint: String,
    answerType: String,
    type: String, // image | audio | video media attached to the question
    file: String, // media URL
    mandatory: String, // "true" | "false"
    mark: String,
  },
  opts('questions')
);
export const Question = mongoose.model('Question', questionSchema);

const optionSchema = new mongoose.Schema({ legacyId: Number, questionId: { type: ObjectId, index: true }, option: String }, opts('questionOptions'));
export const QuestionOption = mongoose.model('QuestionOption', optionSchema);

const resultSchema = new mongoose.Schema(
  {
    legacyId: Number,
    assessmentId: ObjectId,
    userId: ObjectId, // new; legacy matched results by email
    name: String,
    email: String,
    status: String,
    attempts: Number, // remaining attempts
    duration: Mixed, // minutes taken
    startedAt: Date, // new: server-side timer
    deadline: Date,
    submittedAt: Date,
    location: String,
    latitude: String,
    longitude: String,
    ipAddress: String,
    profileImage: String,
  },
  opts('assessmentResults')
);
resultSchema.index({ email: 1, assessmentId: 1 });
// one result per user + assessment for rows created by the new app (legacy rows have no userId) — stops two
// simultaneous "start" requests from creating two sittings
resultSchema.index({ userId: 1, assessmentId: 1 }, { unique: true, partialFilterExpression: { userId: { $exists: true } } });
export const AssessmentResult = mongoose.model('AssessmentResult', resultSchema);

const answerSchema = new mongoose.Schema(
  { legacyId: Number, assessmentResultId: { type: ObjectId, index: true }, questionId: ObjectId, answer: String },
  opts('answers')
);
answerSchema.index({ assessmentResultId: 1, questionId: 1 });
export const Answer = mongoose.model('Answer', answerSchema);

const assessmentUserSchema = new mongoose.Schema({ legacyId: Number, userId: { type: ObjectId, index: true }, assessmentId: ObjectId }, opts('assessmentUsers'));
export const AssessmentUser = mongoose.model('AssessmentUser', assessmentUserSchema);
