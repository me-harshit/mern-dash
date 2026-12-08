import mongoose from 'mongoose';
import { NEW_COLLECTION_TYPES } from '../data/workTypes.js';

/**
 * Projects — legacy `projects`, `project_applications`, `project_questions`, `project_registration_answers`,
 * `project_remarks`, converted by scripts/convertLegacy.js (camelCase, ObjectId refs, `legacyId` = MySQL id).
 * strict: false keeps every converted column (consentForm, email, phoneNumber, …) on save.
 *
 * Legacy column formats that are kept as-is:
 *   project.status      'active' | 'test' | 'inactive'  (test = visible only to `testUsers`)
 *   project.testUsers   comma list of LEGACY user ids ("256,604")
 *   project.country     comma list of country names from config/countries.php ("all,Afganistan,…"); empty = everyone
 *   project.data        PHP serialize() of { audioKHZ, auto_approve_project, video_size }
 *   user.projectPermission  JSON string { "<legacy project id | new project ObjectId>": true|false } — true = may work on the project
 *   project.testUsers   new app also writes ObjectIds for test users without a legacy id
 *   application.status  'pending' | 'Approved' (also 'approved', 'Applied', 'Failed' in old rows)
 */
const { ObjectId, Mixed } = mongoose.Schema.Types;

const projectSchema = new mongoose.Schema(
  {
    legacyId: Number,
    userId: ObjectId,
    name: String,
    uniqueId: { type: String, index: true },
    type: String,
    status: String,
    shortDescription: String,
    description: String,
    termAndCondition: String,
    country: String,
    testUsers: String,
    price: Number,
    assessmentId: ObjectId,
    phoneVerification: Number,
    data: Mixed,
    consentForm: String,
    // new app (data/workTypes.js); converted projects derive these from `type` (workTypeOf)
    workType: String,
    media: { type: [String], default: undefined },
    options: Mixed,
    qcTeamIds: { type: [ObjectId], default: undefined }, // new app: QC teams that review this project's work (models/QcTeam.js)
  },
  { collection: 'projects', timestamps: true, strict: false }
);
export const Project = mongoose.model('Project', projectSchema);

const applicationSchema = new mongoose.Schema(
  {
    legacyId: Number,
    userId: { type: ObjectId, required: true },
    projectId: { type: ObjectId, required: true },
    status: { type: String, default: 'pending' },
    contractForm: String, // signed T&C (HTML with the signature image)
    appliedForm: String, // signed consent form (new app: signed together with the contract when applying)
    consentSignedAt: Date,
    readAt: Date,
    rejectReason: String, // new app: written by the admin, shown to the applicant
    rejectedBy: ObjectId,
    // negotiated rate per folder for this worker (a vendor brought in at an agreed price); beats the project price
    rate: Number,
    rateNote: String,
    rateSetBy: ObjectId,
    rateSetAt: Date,
    rateHistory: [{ _id: false, rate: Number, note: String, by: ObjectId, at: Date }],
  },
  { collection: 'projectApplications', timestamps: true, strict: false }
);
applicationSchema.index({ userId: 1, projectId: 1 });
export const ProjectApplication = mongoose.model('ProjectApplication', applicationSchema);

const questionSchema = new mongoose.Schema(
  { legacyId: Number, projectId: ObjectId, question: String, questionType: String },
  { collection: 'projectQuestions', timestamps: true, strict: false }
);
export const ProjectQuestion = mongoose.model('ProjectQuestion', questionSchema);

// legacy answers had no user column (one answer per question for everyone) — new answers carry userId
const answerSchema = new mongoose.Schema(
  { legacyId: Number, projectId: ObjectId, questionId: ObjectId, userId: ObjectId, answer: String },
  { collection: 'projectRegistrationAnswers', timestamps: true, strict: false }
);
answerSchema.index({ userId: 1, projectId: 1 });
export const ProjectRegistrationAnswer = mongoose.model('ProjectRegistrationAnswer', answerSchema);

const remarkSchema = new mongoose.Schema(
  { legacyId: Number, projectId: ObjectId, remark: String },
  { collection: 'projectRemarks', timestamps: true, strict: false }
);
export const ProjectRemark = mongoose.model('ProjectRemark', remarkSchema);

export const LIVE_STATUSES = ['active', 'test'];
export const isApproved = (status) => String(status || '').toLowerCase() === 'approved';

/**
 * Project categories — legacy CategoryService, one entry per URL slug (/account/:category/projects).
 * Deviations: legacy listed "audio_to_text" twice and had no category for document projects; annotation
 * counted only the plain `annotation` type while its page matched every *annotation* type. Each category
 * now names exactly the project types it holds.
 */
export const PROJECT_CATEGORIES = [
  { value: 'text_to_speech', name: 'Text to Speech', description: 'Convert your text into natural-sounding audio.', icon: 'fa-waveform-lines', types: ['text_to_speech'] },
  { value: 'text_to_text', name: 'Text Data Collection', description: 'Transform text input into refined text output.', icon: 'fa-text', types: ['text_to_text'] },
  { value: 'image', name: 'Image', description: 'Collection of images according to the project details', icon: 'fa-image', types: ['image'] },
  { value: 'image_to_speech', name: 'Image to Speech', description: 'Collection of audio of images according to the project details', icon: 'fa-image-polaroid', types: ['image_to_speech'] },
  {
    value: 'annotation',
    name: 'Annotation',
    description: 'Annotation Projects',
    icon: 'fa-draw-square',
    types: ['annotation', 'annotation_task', 'annotation_text_question', 'annotation_question_answer', 'qa_annotation'],
  },
  { value: 'video', name: 'Video', description: 'Collection of videos according to the projects', icon: 'fa-video', types: ['video'] },
  { value: 'audio_to_text', name: 'Speech to Text', description: 'Collection of audio of text according to the project details', icon: 'fa-microphone-lines', types: ['audio_to_text'] },
  { value: 'podcast', name: 'Podcast Collection', description: 'Collection of audio of text according to the project details', icon: 'fa-podcast', types: ['podcast'] },
  { value: 'video_image', name: 'Image/Video', description: 'Collection of image/video according to the project details', icon: 'fa-photo-film', types: ['video_image'] },
  { value: 'document', name: 'Documents', description: 'Collection of documents according to the project details', icon: 'fa-file-lines', types: ['document'] },
  // new app: Collection projects with no legacy type (audio, image + document, …) — data/workTypes.js legacyTypeFor()
  { value: 'collection', name: 'Data Collection', description: 'Collection of files according to the project details', icon: 'fa-folder-arrow-up', types: NEW_COLLECTION_TYPES },
];
// legacy URL alias: /account/videos/projects
export const CATEGORY_ALIASES = { videos: 'video' };

/** "image_to_speech" → "Image To Speech" (legacy ucwords(str_replace('_', ' ', type))). */
export const typeLabel = (type) => String(type || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
