import mongoose from 'mongoose';
import { CollectionImage } from './Collection.js';

/**
 * Read Aloud work (worker records audio from a text or image prompt) — legacy text_to_speech / image_to_speech, converted by
 * scripts/convertLegacy.js. Legacy and new work live in the same collections so they show together:
 *
 *   folders          a BATCH of prompts for one worker. Legacy: an admin made it and set `assignUserId` (the worker; `userId` was
 *                    the admin). New batches set both to the worker. Statuses as Collection ('active' / 'In QC' / 'complete' / 'paid').
 *   textModels       a TEXT prompt (name, text). Legacy rows always have a folderId. New prompts start in the project's bank:
 *                    `projectId` + `folderId: null` (+ `order`) — "same script" projects copy the bank into each worker's batch,
 *                    "pool" projects move the next N bank rows into a batch. `type: 'text_translation'` rows belong to Translation.
 *   images           an IMAGE prompt (image_to_speech): legacy rows have a folderId and a public `image` URL; new ones are bank
 *                    rows (`projectId`, `prompt: true`, `folderId: null`) with private `storage`.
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
    sourceId: ObjectId, // "same script" copy: the bank prompt it was copied from
    status: { type: String, default: 'active' },
    type: String, // legacy: null = read aloud, 'text_translation' = Translation module
  },
  { collection: 'textModels', timestamps: true, strict: false }
);
promptSchema.index({ folderId: 1, order: 1, _id: 1 });
promptSchema.index({ projectId: 1, folderId: 1, order: 1 }, { partialFilterExpression: { projectId: { $exists: true } } });
export const TextPrompt = mongoose.model('TextPrompt', promptSchema);

/** Image prompts share the Collection `images` model (same collection); bank rows carry `prompt: true`. */
export const ImagePrompt = CollectionImage;

const recordingSchema = new mongoose.Schema(
  {
    legacyId: Number,
    userId: ObjectId,
    textModelId: ObjectId,
    imageId: ObjectId,
    folderId: ObjectId, // new app (legacy reaches the batch through the prompt)
    projectId: ObjectId, // new app (legacy: `project` on a few rows)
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
    paidAmount: Number,
    paymentId: ObjectId,
    invoiceId: ObjectId,
  },
  { collection: 'transcribeResults', timestamps: true, strict: false }
);
recordingSchema.index({ textModelId: 1 }, { partialFilterExpression: { textModelId: { $exists: true } } });
recordingSchema.index({ imageId: 1 }, { partialFilterExpression: { imageId: { $exists: true } } });
recordingSchema.index({ folderId: 1, status: 1 }, { partialFilterExpression: { folderId: { $exists: true } } });
export const Recording = mongoose.model('Recording', recordingSchema);

/** Recording status → the review state every page uses (legacy COMPLETED / FAILED were AWS transcription states: not reviewed). */
export const RECORDING_STATE = { IN_PROGRESS: 'review', COMPLETED: 'review', FAILED: 'review', active: 'accepted', inactive: 'rejected' };
export const recordingState = (status) => RECORDING_STATE[status] || 'review';
export const STATE_STATUS = { review: { $nin: ['active', 'inactive'] }, accepted: 'active', rejected: 'inactive' };
