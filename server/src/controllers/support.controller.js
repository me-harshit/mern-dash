import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Support, SUPPORT_CATEGORIES, SUPPORT_PRIORITIES } from '../models/Support.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { tableQuery } from '../utils/tableQuery.js';
import { plainText } from '../utils/html.js';
import { sendMail } from '../utils/mailer.js';
import { env } from '../config/env.js';

/**
 * User support requests — port of legacy User\UserSupportController.
 * Deviations: text is stored plain (legacy htmlspecialchars'd it and the live site shows "&#039;");
 * the list can be searched/sorted on every column; ticket ids are guaranteed unique.
 */

const row = (t) => ({
  id: t._id,
  ticketId: t.ticketId,
  priority: t.priority || '',
  category: t.category || '',
  subject: plainText(t.subject),
  status: t.status || 'Open',
  createdAt: t.createdAt,
  resolvedOn: t.resolvedOn || null,
});

// GET /api/account/support/options — the create form's selects (single source: models/Support.js)
export const supportOptions = (req, res) => {
  res.json({ categories: SUPPORT_CATEGORIES, priorities: SUPPORT_PRIORITIES });
};

// GET /api/account/support?page&perPage&q&sort&dir — legacy DataTables list (newest first)
export const listSupport = asyncHandler(async (req, res) => {
  const t = tableQuery(req.query, {
    sortable: {
      priority: 'priority',
      createdAt: 'createdAt',
      ticketId: 'ticketId',
      category: 'category',
      subject: 'subject',
      status: 'status',
      resolvedOn: 'resolvedOn',
    },
    defaultSort: 'createdAt',
  });
  const filter = {
    userId: req.user._id,
    ...t.search(['ticketId', 'subject', 'category', 'priority', 'status', 'message']),
  };
  const [total, docs] = await Promise.all([
    Support.countDocuments(filter),
    Support.find(filter).sort(t.sort).skip(t.skip).limit(t.limit).lean(),
  ]);
  res.json(t.result(docs.map(row), total));
});

// GET /api/account/support/:ticketId — legacy show($ticket_id); someone else's ticket → 404
export const showSupport = asyncHandler(async (req, res) => {
  const t = await Support.findOne({ ticketId: String(req.params.ticketId), userId: req.user._id }).lean();
  if (!t) throw new ApiError(404, 'Support ticket not found');
  res.json({
    ticket: {
      ...row(t),
      message: plainText(t.message),
      response: plainText(t.response),
      resolvedBy: t.resolvedBy || '',
    },
  });
});

async function newTicketId() {
  // legacy: strtoupper(Str::random(10)) → A-Z0-9
  const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  for (;;) {
    const id = Array.from(crypto.randomBytes(10), (b) => ABC[b % ABC.length]).join('');
    if (!(await Support.exists({ ticketId: id }))) return id;
  }
}

// POST /api/account/support { category, priority, subject, message } — legacy store()
export const createSupport = asyncHandler(async (req, res) => {
  const { category, priority, subject, message } = req.body;
  const ticket = await Support.create({
    userId: req.user._id,
    ticketId: await newTicketId(),
    category,
    priority,
    subject,
    message,
    status: 'Open',
  });

  if (env.supportEmail) {
    // legacy AppMailer::sendSupportTicketInformation (admin/emails/support_ticket_info.blade.php)
    const name = req.user.name ? req.user.name.charAt(0).toUpperCase() + req.user.name.slice(1) : '';
    const url = `${env.appUrl}/account/support/${ticket.ticketId}/show`;
    const text = [
      `Thank you ${name} for contacting our support team. A support ticket has been opened for you. You will be notified when a response is made by email. The details of your ticket are shown below:`,
      '',
      `Title: ${subject}`,
      `Priority: ${priority}`,
      `Status: ${ticket.status}`,
      '',
      `You can view the ticket at any time at ${url}`,
    ].join('\n');
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const html = text
      .split('\n')
      .filter(Boolean)
      .map((l) => `<p>${esc(l)}</p>`)
      .join('\n');
    sendMail({ to: req.user.email, subject: `[Ticket ID: ${ticket.ticketId}] ${subject}`, html, text }).catch((err) =>
      console.error('[mail] support ticket email failed:', err.message)
    );
  }

  res.status(201).json({
    ticketId: ticket.ticketId,
    message: `Support ticket with ID: #${ticket.ticketId} has been opened`,
  });
});

// DELETE /api/account/support/:id — legacy delete() (by row id, own tickets only)
export const deleteSupport = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(404, 'Support ticket not found');
  const r = await Support.deleteOne({ _id: req.params.id, userId: req.user._id });
  if (!r.deletedCount) throw new ApiError(404, 'Support ticket not found');
  res.json({ message: 'Support ticket has been successfully deleted' });
});
