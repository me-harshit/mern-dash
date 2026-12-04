import mongoose from 'mongoose';

/**
 * `notifications` collection — Laravel's database notifications table, converted by scripts/convertLegacy.js.
 * Polymorphic owner: notifiableType 'User' + notifiableId (ObjectId). `data` is the notification payload:
 *   GeneralNotification (admin → user):  { sender, subject, message (HTML), type, action }
 *   system types (to admins):            ProjectComplete / Registration / PayoutRequest / ZipReady …
 * `readAt` is absent while unread (the converter omits nulls) or null (new docs): query unread with
 * `{ readAt: null }`, which matches both.
 */
export const GENERAL_NOTIFICATION = 'App\\Notifications\\GeneralNotification';

const notificationSchema = new mongoose.Schema(
  {
    legacyId: String, // Laravel uuid
    type: { type: String, required: true },
    notifiableType: { type: String, default: 'User' },
    notifiableId: { type: mongoose.Schema.Types.ObjectId, required: true },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    readAt: { type: Date, default: null },
  },
  { collection: 'notifications', timestamps: true, strict: false }
);

// user notification list / unread badge
notificationSchema.index({ notifiableId: 1, type: 1, createdAt: -1 });

export const Notification = mongoose.model('Notification', notificationSchema);
