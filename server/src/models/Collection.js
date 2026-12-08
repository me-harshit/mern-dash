import mongoose from 'mongoose';

/**
 * Collection work (worker uploads files into folders) — legacy `folders`, `images`, `videos`, `documents`
 * (converted by scripts/convertLegacy.js). New uploads go into the same collections so legacy and new work show together:
 *   image → images (legacy url field `image`), video → videos (`video`), document + audio → documents (`link`, `type`).
 *
 * Folder (one per worker): legacy fields name, userId, projectId, status, isFrozen, deletedAt (soft delete; 842 legacy rows).
 *   status  'in_progress' | 'In QC' | 'complete' | 'paid' | 'active' (legacy values; the worker never sets it)
 *   templateKey  the project folder it was made from (project.options.folders[].key); none on legacy folders
 *   slot         = templateKey for the fixed folders every worker gets once (unique per worker), unset on copies
 *
 * File status (legacy values): 'Pending' (in review) | 'active' (accepted) | 'inactive' (rejected) | 'discard'.
 * QC feedback: `comment` and/or `remarkId` (project rejection reason). New-app files are private: `storage` { driver, key }
 * instead of a public URL, served through short-lived signed links (utils/signedLinks.js).
 */
const { ObjectId } = mongoose.Schema.Types;
const opts = (collection) => ({ collection, timestamps: true, strict: false });

const folderSchema = new mongoose.Schema(
  {
    legacyId: Number,
    name: String,
    userId: ObjectId,
    projectId: ObjectId,
    status: { type: String, default: 'in_progress' },
    isFrozen: { type: Number, default: 0 },
    templateKey: String,
    slot: String,
    qualityAssuranceId: ObjectId, // legacy: the QC user the admin assigned the folder to (status becomes 'In QC')
    qcAuto: Boolean, // new app: given by the project's QC teams (services/qcAssign.js), not picked by an admin
    completedAt: Date,
    completedBy: ObjectId,
    deletedAt: Date,
    // pricing (services/folderPricing.js): a one-off price for this folder beats the worker's rate and the project price
    price: Number,
    priceNote: String,
    priceSetBy: ObjectId,
    priceSetAt: Date,
    priceHistory: [{ _id: false, price: Number, note: String, by: ObjectId, at: Date }],
    // payment snapshot, written once when the admin pays the folder (legacy paid folders have none of these)
    paidAt: Date,
    paidBy: ObjectId,
    paidAmount: Number,
    priceSource: String, // 'folder' | 'worker' | 'project'
    invoiceId: ObjectId,
  },
  opts('folders')
);
folderSchema.index({ projectId: 1, userId: 1 });
folderSchema.index({ qualityAssuranceId: 1, projectId: 1 });
folderSchema.index({ userId: 1, projectId: 1, slot: 1 }, { unique: true, partialFilterExpression: { slot: { $type: 'string' } } });

const fileFields = {
  legacyId: Number,
  name: String,
  userId: ObjectId,
  folderId: ObjectId,
  projectId: ObjectId, // new app only (legacy files reach the project through the folder)
  status: { type: String, default: 'Pending' },
  comment: String,
  remarkId: ObjectId,
  media: String, // new app only
  mime: String,
  size: Number,
  storage: { driver: String, key: String },
  reviewedBy: ObjectId, // new app: who accepted / rejected it, and when
  reviewedAt: Date,
  meta: mongoose.Schema.Types.Mixed, // legacy JSON string, new app object (EXIF: width, height, clicked_at, make, model)
};
const fileSchema = (collection) => {
  const s = new mongoose.Schema(fileFields, opts(collection));
  s.index({ folderId: 1, status: 1, createdAt: -1 });
  s.index({ userId: 1, createdAt: -1 });
  return s;
};

export const Folder = mongoose.model('Folder', folderSchema);

/** A prepared zip download (admin review): what to pack; the signed link points here. Removed by Mongo 1 day after expiry. */
const downloadSchema = new mongoose.Schema(
  {
    projectId: { type: mongoose.Schema.Types.ObjectId, required: true },
    folderIds: [{ type: mongoose.Schema.Types.ObjectId }],
    statuses: [String],
    files: Number,
    filename: String,
    createdBy: { type: mongoose.Schema.Types.ObjectId, required: true },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 24 * 60 * 60 } },
    startedAt: Date,
  },
  { collection: 'collectionDownloads', timestamps: true }
);
export const CollectionDownload = mongoose.model('CollectionDownload', downloadSchema);
export const CollectionImage = mongoose.model('CollectionImage', fileSchema('images'));
export const CollectionVideo = mongoose.model('CollectionVideo', fileSchema('videos'));
export const CollectionDocument = mongoose.model('CollectionDocument', fileSchema('documents'));

/** Where each media's files live, and the legacy field holding a public URL. */
export const FILE_STORES = {
  image: { model: CollectionImage, collection: 'images', urlField: 'image' },
  video: { model: CollectionVideo, collection: 'videos', urlField: 'video' },
  document: { model: CollectionDocument, collection: 'documents', urlField: 'link' },
  audio: { model: CollectionDocument, collection: 'documents', urlField: 'link' },
};
export const STORE_LIST = [
  { model: CollectionImage, collection: 'images', media: 'image', urlField: 'image' },
  { model: CollectionVideo, collection: 'videos', media: 'video', urlField: 'video' },
  { model: CollectionDocument, collection: 'documents', media: 'document', urlField: 'link' },
];

/** Legacy status → what the worker sees. */
export const FILE_STATUS = {
  Pending: { key: 'review', label: 'In review' },
  active: { key: 'accepted', label: 'Accepted' },
  inactive: { key: 'rejected', label: 'Rejected' },
  discard: { key: 'discarded', label: 'Discarded' },
};
export const STATUS_OF_KEY = { review: 'Pending', accepted: 'active', rejected: 'inactive', discarded: 'discard' };

/** Folders a worker can no longer change (legacy: frozen, or finished / paid by the admin). */
export const isLockedFolder = (f) => Number(f.isFrozen) === 1 || ['complete', 'paid'].includes(f.status);
