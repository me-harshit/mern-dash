import mongoose from 'mongoose';
import { Support, SUPPORT_CATEGORIES, SUPPORT_PRIORITIES, SUPPORT_STATUSES } from '../models/Support.js';
import { User } from '../models/User.js';
import { Notification, GENERAL_NOTIFICATION } from '../models/Notification.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { tableQuery } from '../utils/tableQuery.js';
import { plainText } from '../utils/html.js';
import { sendMail, notificationMail } from '../utils/mailer.js';
import { env } from '../config/env.js';

/**
 * Admin → Support Requests — port of legacy Admin\SupportController (/admin/support).
 * Fixed: legacy's "is it closed?" check was always true, so every reply (even "Pending") stamped resolvedOn and emailed
 * the user. Now only Resolved / Declined close the ticket. Added: filters, an in-app notification on every reply,
 * the ticket owner's details, bulk delete.
 */
const { ObjectId } = mongoose.Types;
export const ADMIN_STATUSES = ['Pending', 'Escalated', 'Resolved', 'Declined']; // legacy response-status options
const CLOSED = ['Resolved', 'Declined'];

const row = (t, u) => ({
  id: String(t._id),
  ticketId: t.ticketId,
  category: t.category || '',
  priority: t.priority || '',
  subject: plainText(t.subject),
  status: t.status || 'Open',
  createdAt: t.createdAt,
  resolvedOn: t.resolvedOn || null,
  user: u ? { id: String(u._id), name: u.name, email: u.email, profilePhotoPath: u.profilePhotoPath || null } : null,
});

// GET /api/admin/support/options
export const options = (req, res) =>
  res.json({ categories: SUPPORT_CATEGORIES, priorities: SUPPORT_PRIORITIES, statuses: SUPPORT_STATUSES, responseStatuses: ADMIN_STATUSES });

// GET /api/admin/support — filters status, priority, category; q = ticket id / subject / user name or email
export const list = asyncHandler(async (req, res) => {
  const q = req.query;
  const t = tableQuery(q, {
    sortable: { createdAt: 'createdAt', ticketId: 'ticketId', category: 'category', priority: 'priority', subject: 'subject', status: 'status', resolvedOn: 'resolvedOn' },
    defaultSort: 'createdAt',
  });
  const filter = {};
  if (SUPPORT_STATUSES.includes(q.status)) filter.status = q.status;
  else if (q.status === 'active') filter.status = { $nin: CLOSED }; // "Needs a reply"
  if (SUPPORT_PRIORITIES.includes(q.priority)) filter.priority = q.priority;
  if (SUPPORT_CATEGORIES.some(([v]) => v === q.category)) filter.category = q.category;
  if (t.q) {
    const users = await User.distinct('_id', t.search(['name', 'email']));
    filter.$or = [...(t.search(['ticketId', 'subject']).$or || []), { userId: { $in: users } }];
  }
  const [total, docs, counts] = await Promise.all([
    Support.countDocuments(filter),
    Support.find(filter, { message: 0, response: 0 }).sort(t.sort).skip(t.skip).limit(t.limit).lean(),
    Support.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const users = await User.find({ _id: { $in: docs.map((d) => d.userId) } }, { name: 1, email: 1, profilePhotoPath: 1 }).lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  res.json({
    ...t.result(docs.map((d) => row(d, byId.get(String(d.userId)))), total),
    counts: Object.fromEntries(counts.map((c) => [c._id || 'Open', c.n])),
  });
});

async function findTicket(ticketId) {
  const t = await Support.findOne({ ticketId: String(ticketId).slice(0, 40) });
  if (!t) throw new ApiError(404, 'Support ticket not found');
  return t;
}

// GET /api/admin/support/:ticketId — legacy show()
export const show = asyncHandler(async (req, res) => {
  const t = (await findTicket(req.params.ticketId)).toObject();
  const u = await User.findById(t.userId, { name: 1, email: 1, profilePhotoPath: 1, country: 1, group: 1, createdAt: 1 }).lean();
  const others = u ? await Support.countDocuments({ userId: u._id, _id: { $ne: t._id } }) : 0;
  res.json({
    ticket: { ...row(t, u), message: plainText(t.message), response: plainText(t.response), resolvedBy: t.resolvedBy || '', updatedAt: t.updatedAt },
    user: u ? { id: String(u._id), name: u.name, email: u.email, country: u.country || null, group: u.group || null, createdAt: u.createdAt, profilePhotoPath: u.profilePhotoPath || null, otherTickets: others } : null,
  });
});

// PUT /api/admin/support/:ticketId { status, response } — legacy update()
export const respond = asyncHandler(async (req, res) => {
  const { status, response } = req.body;
  const t = await findTicket(req.params.ticketId);
  const closing = CLOSED.includes(status);
  t.status = status;
  t.response = response; // stored plain (legacy htmlspecialchars'd it)
  t.resolvedOn = closing ? new Date() : undefined;
  t.resolvedBy = closing ? req.user.name : undefined;
  await t.save();

  const subject = plainText(t.subject);
  await Notification.create({
    type: GENERAL_NOTIFICATION,
    notifiableType: 'User',
    notifiableId: t.userId,
    data: { sender: 'Admin', subject: `Support ticket #${t.ticketId}`, message: `Your support ticket "${subject}" has a new response (status: ${status}).`, type: 'support', action: 'Info' },
  });
  // legacy AppMailer::sendSupportTicketStatusNotification — only when the ticket is closed, behind SUPPORT_EMAIL
  if (closing && env.supportEmail) {
    const owner = await User.findById(t.userId, { name: 1, email: 1 }).lean();
    if (owner) {
      const mail = notificationMail({
        subject: `RE: ${subject} (Ticket ID: ${t.ticketId})`,
        greeting: `Hello ${owner.name ? owner.name.charAt(0).toUpperCase() + owner.name.slice(1) : ''},`,
        introLines: [`Your support ticket with ID #${t.ticketId} has been marked as ${status.toLowerCase()} and closed.`],
        action: { text: 'View ticket', url: `${env.appUrl}/account/support/${t.ticketId}/show` },
      });
      sendMail({ to: owner.email, ...mail }).catch((err) => console.error('[mail] support status mail failed:', err.message));
    }
  }
  res.json({ message: 'Support ticket response has been saved', status, resolvedOn: t.resolvedOn || null });
});

// POST /api/admin/support/delete { ids } — legacy delete() (one at a time) + bulk
export const remove = asyncHandler(async (req, res) => {
  const ids = [...new Set(req.body.ids)].map((id) => new ObjectId(id));
  const r = await Support.deleteMany({ _id: { $in: ids } });
  res.json({ message: `${r.deletedCount} support ticket${r.deletedCount === 1 ? '' : 's'} deleted`, deleted: r.deletedCount });
});
