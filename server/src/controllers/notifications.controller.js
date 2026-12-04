import mongoose from 'mongoose';
import sanitizeHtml from 'sanitize-html';
import { Notification, GENERAL_NOTIFICATION } from '../models/Notification.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { tableQuery } from '../utils/tableQuery.js';

/**
 * User notifications — port of legacy User\UserNotificationController (+ the nav-top dropdown).
 * The user area only shows GeneralNotification (messages an admin sent); system notifications belong to admins.
 *
 * Deviations from legacy:
 *  - list sorts newest first by default (legacy defaulted to "Type desc");
 *  - delete-all / delete-selected only touch GeneralNotification (what the page shows); legacy deleted every type;
 *  - the message HTML is sanitized (legacy printed it raw with {!! !!}).
 */

const mine = (req) => ({ notifiableId: req.user._id, type: GENERAL_NOTIFICATION });

const SAFE_HTML = {
  allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img', 'span', 'u', 's', 'font'],
  allowedAttributes: { a: ['href', 'target', 'rel'], img: ['src', 'alt', 'width', 'height'], '*': ['style', 'class'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  transformTags: { a: sanitizeHtml.simpleTransform('a', { target: '_blank', rel: 'noopener noreferrer' }) },
};

const row = (n) => ({
  id: n._id,
  type: n.data?.type || 'Info',
  action: n.data?.action || '',
  sender: n.data?.sender || '',
  subject: n.data?.subject || '',
  createdAt: n.createdAt,
  readAt: n.readAt || null,
});

const objectIds = (ids) =>
  (Array.isArray(ids) ? ids : [])
    .filter((id) => typeof id === 'string' && mongoose.isValidObjectId(id))
    .slice(0, 1000)
    .map((id) => new mongoose.Types.ObjectId(id));

// GET /api/account/notifications?page&perPage&q&sort&dir — legacy DataTables list
export const listNotifications = asyncHandler(async (req, res) => {
  const t = tableQuery(req.query, {
    sortable: {
      type: 'data.type',
      createdAt: 'createdAt',
      action: 'data.action',
      sender: 'data.sender',
      subject: 'data.subject',
      readAt: 'readAt',
    },
    defaultSort: 'createdAt',
  });
  const filter = { ...mine(req), ...t.search(['data.type', 'data.action', 'data.sender', 'data.subject', 'data.message']) };
  const [total, docs, unread] = await Promise.all([
    Notification.countDocuments(filter),
    Notification.find(filter).sort(t.sort).skip(t.skip).limit(t.limit).lean(),
    Notification.countDocuments({ ...mine(req), readAt: null }),
  ]);
  res.json({ ...t.result(docs.map(row), total), unread });
});

// GET /api/account/notifications/:id — legacy show(): marks it read on open
export const showNotification = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(404, 'Notification not found');
  const n = await Notification.findOne({ _id: req.params.id, notifiableId: req.user._id }).lean();
  if (!n) throw new ApiError(404, 'Notification not found');
  if (!n.readAt) {
    n.readAt = new Date();
    await Notification.updateOne({ _id: n._id }, { $set: { readAt: n.readAt } });
  }
  res.json({
    notification: {
      ...row(n),
      legacyId: n.legacyId || null,
      message: sanitizeHtml(String(n.data?.message ?? ''), SAFE_HTML),
    },
  });
});

// GET /api/account/notifications/unread?limit=8 — top-bar dropdown (legacy nav-top, user branch)
export const unreadNotifications = asyncHandler(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 10, 50);
  const filter = { ...mine(req), readAt: null };
  const [count, items] = await Promise.all([
    Notification.countDocuments(filter),
    Notification.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
  ]);
  res.json({ count, items: items.map(row) });
});

// POST /api/account/notifications/mark-read { id? } — legacy markNotification (one, or all when no id)
export const markNotificationsRead = asyncHandler(async (req, res) => {
  const filter = { notifiableId: req.user._id, readAt: null };
  if (req.body?.id) {
    if (!mongoose.isValidObjectId(req.body.id)) throw new ApiError(404, 'Notification not found');
    filter._id = req.body.id;
  }
  await Notification.updateMany(filter, { $set: { readAt: new Date() } });
  res.json({ message: 'All notifications have been marked as read.' });
});

// DELETE /api/account/notifications/:id — legacy delete()
export const deleteNotification = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(404, 'Notification not found');
  const r = await Notification.deleteOne({ _id: req.params.id, ...mine(req) });
  if (!r.deletedCount) throw new ApiError(404, 'Notification not found');
  res.json({ message: 'Notification has been successfully deleted' });
});

// POST /api/account/notifications/delete { ids: [] } — legacy deleteSelected; no ids = all (legacy deleteAll)
export const deleteNotifications = asyncHandler(async (req, res) => {
  const all = req.body?.all === true;
  const ids = objectIds(req.body?.ids);
  if (!all && !ids.length) throw new ApiError(422, 'Please select at least one notification to delete');
  const r = await Notification.deleteMany(all ? mine(req) : { ...mine(req), _id: { $in: ids } });
  res.json({
    deleted: r.deletedCount,
    message: all ? 'All Notifications has been successfully deleted' : 'Selected notifications have been deleted',
  });
});
