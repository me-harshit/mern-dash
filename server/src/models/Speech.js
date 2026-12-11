import mongoose from 'mongoose';
import { CollectionImage } from './Collection.js';
import { handoutFields, handoutIndexes } from './speechFields.js';

/**
 * Speech work (was "Read Aloud": a participant records audio from a text or image prompt) — legacy text_to_speech /
 * image_to_speech, converted by scripts/convertLegacy.js. Legacy and new work live in the same collections so they show together:
 *
 *   folders          legacy: a BATCH of prompts an admin made for one worker (`assignUserId` = the worker, `userId` = the admin).
 *                    New app: ONE folder per participant + project (slot 'speech', `userId` = `assignUserId` = the participant)
 *                    that new recordings point at; it carries `lastActiveAt` and the admin's `paused` switch.
 *   textModels       a TEXT prompt (name, text). New prompts are in the project's POOL: `projectId` + `folderId: null` (+ `order`
 *                    = import order). `type: 'text_translation'` rows belong to Translation.
 *   images           an IMAGE prompt (image_to_speech): legacy rows have a folderId and a public `image` URL; new ones are pool
 *                    rows (`projectId`, `prompt: true`, `folderId: null`) with private `storage`.
 *
 * Hand-out (services/speechPool.js): a prompt is held by one participant at a time — `assignedTo` + `assignedAt` — and
 * `poolState` says where it is: unset/'pool' (waiting), 'todo', 'review', 'rejected' (held), 'accepted' (done, stays with the
 * recorder) or 'closed' (legacy: never recorded in a batch an admin closed). `excludedUsers` never get it again (they skipped
 * it or it was rejected 3 times for them); `events` keeps who skipped / lost it and why. Legacy batch prompts
 * are given `assignedTo` (= the batch's worker) the first time anyone opens the project, so they show in the same views.
 *   transcribeResults  a RECORDING: `textModelId` or `imageId`, `userId`, `fileUrl` (legacy public S3) or `storage` (new, private),
 *                    `length` (seconds). Status (legacy values): 'IN_PROGRESS' (in review; also legacy COMPLETED / FAILED) |
 *                    'active' (accepted) | 'inactive' (rejected, `comment` and/or `remarkId`).
 *
 * The legacy collections had no index on these links; the ones below are created when the app starts.
 */
const { ObjectId } = mongoose.Schema.Types;

const promptSchema = new mongoose.Schema(
  {
    legacyId: Number,
    name: String,
    text: String,
    userId: ObjectId, // who added it (legacy: the admin)
    folderId: { type: ObjectId, default: null },
    projectId: ObjectId, // new app: the project's prompt bank
    order: Number, // new app: position in the bank / batch
    status: { type: String, default: 'active' },
    type: String, // legacy: null = speech, 'text_translation' = Translation module
    ...handoutFields(),
  },
  { collection: 'textModels', timestamps: true, strict: false }
);
promptSchema.index({ folderId: 1, order: 1, _id: 1 });
promptSchema.index({ projectId: 1, folderId: 1, order: 1 }, { partialFilterExpression: { projectId: { $exists: true } } });
handoutIndexes(promptSchema);
export const TextPrompt = mongoose.model('TextPrompt', promptSchema);

/** Image prompts share the Collection `images` model (same collection); pool rows carry `prompt: true`. */
export const ImagePrompt = CollectionImage;

const recordingSchema = new mongoose.Schema(
  {
    legacyId: Number,
    userId: ObjectId,
    textModelId: ObjectId,
    imageId: ObjectId,
    folderId: ObjectId, // new app: the participant's speech folder (legacy reaches the batch through the prompt)
    projectId: ObjectId, // new app; set on legacy rows when the project's legacy batches are adopted (services/speechPool.js)
    fileUrl: String, // legacy public S3 URL
    storage: { driver: String, key: String }, // new app, private
    original: { storage: { driver: String, key: String }, length: Number }, // the worker's take, kept when a reviewer trims
    trimmedBy: ObjectId,
    trimmedAt: Date,
    mime: String,
    name: String,
    length: Number, // seconds (legacy: whole seconds from the browser; new: measured from the WAV header)
    sampleRate: Number,
    audioType: String,
    status: { type: String, default: 'IN_PROGRESS' },
    comment: String,
    remarkId: ObjectId,
    reviewedBy: ObjectId,
    reviewedAt: Date,
    mode: { type: String, default: 'live' },
    // per-minute / per-hour payments: written once when an admin pays the accepted recording
    paidAt: Date,
    paidBy: ObjectId,
    paidAmount: Number, // length × rate per second, 4 decimals (services/speechPay.js); the invoice has the rounded total
    rate: Number, // the rate per minute / hour used
    payUnit: String, // 'minute' | 'hour'
    priceSource: String, // 'worker' | 'project'
    paymentId: ObjectId,
    invoiceId: ObjectId,
  },
  { collection: 'transcribeResults', timestamps: true, strict: false }
);
recordingSchema.index({ textModelId: 1 }, { partialFilterExpression: { textModelId: { $exists: true } } });
recordingSchema.index({ imageId: 1 }, { partialFilterExpression: { imageId: { $exists: true } } });
recordingSchema.index({ folderId: 1, status: 1 }, { partialFilterExpression: { folderId: { $exists: true } } });
recordingSchema.index({ projectId: 1, userId: 1, updatedAt: -1 }, { partialFilterExpression: { projectId: { $exists: true } } });
export const Recording = mongoose.model('Recording', recordingSchema);

/** Recording status → the review state every page uses (legacy COMPLETED / FAILED were AWS transcription states: not reviewed). */
export const RECORDING_STATE = { IN_PROGRESS: 'review', COMPLETED: 'review', FAILED: 'review', active: 'accepted', inactive: 'rejected' };
export const recordingState = (status) => RECORDING_STATE[status] || 'review';
export const STATE_STATUS = { review: { $nin: ['active', 'inactive'] }, accepted: 'active', rejected: 'inactive' };
