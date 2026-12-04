import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { Referral, Invite, Payout, Invoice, PAYMENT_METHODS } from '../models/Referral.js';
import { Notification } from '../models/Notification.js';
import { ApiError, asyncHandler, fieldError } from '../utils/ApiError.js';
import { tableQuery } from '../utils/tableQuery.js';
import { sendMail, notificationMail } from '../utils/mailer.js';
import { savePayoutInvoice, STORAGE_ROOT } from '../config/uploads.js';
import { env } from '../config/env.js';

/**
 * Referral program — port of legacy User\ReferralController (+ InvoiceController::invoicesUserList).
 * Deviations from legacy:
 *  - invite emails are no longer CC'd to a hard-coded personal address; resend only works for your own invites
 *  - payout requests: balance is checked + debited atomically (no double-spend), the PDF is checked for a %PDF
 *    header and saved only when the request is valid; cancelling refunds atomically and only while processing
 *  - another user's payout → 404 (legacy rendered a broken view)
 */

const settingsCol = () => mongoose.connection.db.collection('settings');
const referralUrl = (user) => `${env.appUrl}/?ref=${user.referralId || ''}`;
const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
const sumOf = async (Model, match, field) =>
  (await Model.aggregate([{ $match: match }, { $group: { _id: null, s: { $sum: `$${field}` } } }]))[0]?.s || 0;

// GET /api/account/referral — Account page (legacy index)
export const referralOverview = asyncHandler(async (req, res) => {
  const headline = await settingsCol().findOne({ name: 'referral_headline' });
  res.json({
    headline: headline?.value || '',
    balance: money(req.user.balance),
    referralUrl: referralUrl(req.user),
    commission: env.referral.commission,
    currency: env.currency,
    appName: env.appName,
  });
});

// GET /api/account/referral/statement — "Accounts Statement" table (legacy invoicesUserList)
export const referralStatement = asyncHandler(async (req, res) => {
  const t = tableQuery(req.query, {
    sortable: { createdAt: 'createdAt', projectName: 'projectName', acceptedData: 'acceptedData', rejectedData: 'rejectedData', earning: 'earning' },
    defaultSort: 'createdAt',
  });
  const filter = { userId: req.user._id, ...t.search(['projectName', 'acceptedData', 'rejectedData']) };
  const [total, docs] = await Promise.all([
    Invoice.countDocuments(filter),
    Invoice.find(filter).sort(t.sort).skip(t.skip).limit(t.limit).lean(),
  ]);
  res.json(
    t.result(
      docs.map((d) => ({
        id: d._id,
        createdAt: d.createdAt,
        projectName: d.projectName || '',
        userName: req.user.name,
        acceptedData: d.acceptedData ?? '',
        rejectedData: d.rejectedData ?? '',
        earning: money(d.earning),
      })),
      total
    )
  );
});

/** name / phone / currency of the referred users, by (lowercased) email */
async function referredUsers(emails) {
  const users = await User.find({ email: { $in: [...new Set(emails.map((e) => String(e || '').toLowerCase()))] } })
    .select('email name phoneNumber currency')
    .lean();
  return new Map(users.map((u) => [u.email, u]));
}
const commissionRow = (r, u) => ({
  id: r._id || `${r.referredEmail}|${r.orderId}`,
  referredEmail: r.referredEmail || '',
  name: u?.name || 'N/A',
  phoneNumber: u?.phoneNumber || 'N/A',
  currency: u?.currency || 'N/A',
  project: r.orderId || '',
  createdAt: r.createdAt,
  commission: money(r.commission),
});

// GET /api/account/referral/team — "My Team": totals + commissions grouped per referred user & project
export const referralTeam = asyncHandler(async (req, res) => {
  const t = tableQuery(req.query, {
    sortable: { createdAt: 'createdAt', referredEmail: '_id.referredEmail', project: '_id.orderId', commission: 'commission' },
    defaultSort: 'createdAt',
  });
  const match = { referrerId: req.user._id, orderId: { $exists: true, $ne: null }, ...t.search(['referredEmail', 'orderId']) };
  const sort = Object.fromEntries(Object.entries(t.sort).map(([k, v]) => [k === '_id' ? '_id.orderId' : k, v]));
  const [stats, groups] = await Promise.all([
    Promise.all([
      User.countDocuments({ referredBy: req.user._id }),
      sumOf(Referral, { referrerId: req.user._id }, 'commission'),
      sumOf(Invoice, { userId: req.user._id }, 'earning'),
    ]),
    Referral.aggregate([
      { $match: match },
      {
        $group: {
          _id: { referredEmail: '$referredEmail', orderId: '$orderId' },
          createdAt: { $max: '$createdAt' },
          commission: { $sum: '$commission' },
        },
      },
      { $sort: sort },
      { $facet: { rows: [{ $skip: t.skip }, { $limit: t.limit }], total: [{ $count: 'n' }] } },
    ]),
  ]);
  const { rows, total } = groups[0];
  const users = await referredUsers(rows.map((g) => g._id.referredEmail));
  res.json({
    ...t.result(
      rows.map((g) =>
        commissionRow({ ...g._id, createdAt: g.createdAt, commission: g.commission }, users.get(String(g._id.referredEmail).toLowerCase()))
      ),
      total[0]?.n || 0
    ),
    stats: { teamSize: stats[0], commission: money(stats[1]), earning: money(stats[2]) },
    referralUrl: referralUrl(req.user),
  });
});

// GET /api/account/referral/team/detail?project=&email= — every commission row of one referred user + project
export const referralTeamDetail = asyncHandler(async (req, res) => {
  const t = tableQuery(req.query, {
    sortable: { createdAt: 'createdAt', commission: 'commission' },
    defaultSort: 'createdAt',
  });
  // legacy didn't scope this to the referrer — anyone could read anyone's commissions
  const filter = { referrerId: req.user._id, orderId: String(req.query.project || ''), referredEmail: String(req.query.email || '') };
  const [total, docs] = await Promise.all([
    Referral.countDocuments(filter),
    Referral.find(filter).sort(t.sort).skip(t.skip).limit(t.limit).lean(),
  ]);
  const users = await referredUsers([filter.referredEmail]);
  res.json(t.result(docs.map((r) => commissionRow(r, users.get(filter.referredEmail.toLowerCase()))), total));
});

// ---------- invites ----------

function sendInviteMail(user, email) {
  const name = user.name ? user.name.charAt(0).toUpperCase() + user.name.slice(1) : '';
  const mail = notificationMail({
    subject: `You have been referred to join ${env.appName}`,
    greeting: `You have been invited to join ${env.appName} by ${name}`,
    introLines: [`Join ${env.appName} to experience world's most secure and durable cloud archiving service.`],
    action: { text: 'Register Now', url: referralUrl(user) },
  });
  return sendMail({ to: email, ...mail });
}

// GET /api/account/referral/invites — "Invited Users"
export const listInvites = asyncHandler(async (req, res) => {
  const t = tableQuery(req.query, { sortable: { email: 'email', createdAt: 'createdAt' }, defaultSort: 'createdAt' });
  const filter = { userId: req.user._id, ...t.search(['email']) };
  const [total, docs] = await Promise.all([
    Invite.countDocuments(filter),
    Invite.find(filter).sort(t.sort).skip(t.skip).limit(t.limit).lean(),
  ]);
  const registered = await User.find({ email: { $in: docs.map((d) => String(d.email).toLowerCase()) } })
    .select('email createdAt')
    .lean();
  const byEmail = new Map(registered.map((u) => [u.email, u]));
  res.json(
    t.result(
      docs.map((d) => {
        const u = byEmail.get(String(d.email).toLowerCase());
        return { id: d._id, email: d.email, createdAt: d.createdAt, status: u ? 'Registered' : 'Pending', registeredAt: u?.createdAt || null };
      }),
      total
    )
  );
});

// POST /api/account/referral/invites { email } — legacy email()
export const sendInvite = asyncHandler(async (req, res) => {
  const { email } = req.body;
  if (email === String(req.user.email).toLowerCase()) throw fieldError('email', 'You cannot send an invitation to yourself');
  // legacy: one invites row per email (whoever invited first keeps it)
  if (!(await Invite.exists({ email }))) await Invite.create({ userId: req.user._id, email });
  try {
    await sendInviteMail(req.user, email);
  } catch (err) {
    console.error('[mail] invite failed:', err.message);
    throw new ApiError(502, 'Sending email failed, please try again.');
  }
  res.json({ message: 'Email was sent successfully' });
});

// POST /api/account/referral/invites/:id/resend — legacy inviteAgain($email), limited to your own invites
export const resendInvite = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(404, 'Invite not found');
  const invite = await Invite.findOne({ _id: req.params.id, userId: req.user._id });
  if (!invite) throw new ApiError(404, 'Invite not found');
  try {
    await sendInviteMail(req.user, invite.email);
  } catch (err) {
    console.error('[mail] invite failed:', err.message);
    throw new ApiError(502, 'Sending email failed, please try again.');
  }
  invite.lastSentAt = new Date();
  await invite.save();
  res.json({ message: 'Email was sent successfully' });
});

// ---------- payment gateway ----------

const gatewayOf = (u) => ({
  paymentMethod: u.referralPaymentMethod || '',
  paypal: u.referralPaypal || '',
  payoneer: u.payoneer || '',
  bankRequisites: u.referralBankRequisites || '',
});

// GET /api/account/referral/gateway
export const getGateway = asyncHandler(async (req, res) => {
  const u = await User.findById(req.user._id).lean();
  res.json({ gateway: gatewayOf(u), methods: PAYMENT_METHODS });
});

// PUT /api/account/referral/gateway — legacy gatewayStore
export const saveGateway = asyncHandler(async (req, res) => {
  const { paymentMethod, paypal, payoneer, bankRequisites } = req.body;
  const u = await User.findByIdAndUpdate(
    req.user._id,
    { referralPaymentMethod: paymentMethod, referralPaypal: paypal, payoneer, referralBankRequisites: bankRequisites },
    { new: true, strict: false }
  ).lean();
  res.json({ message: 'Payment Gateway settings were successfully saved', gateway: gatewayOf(u) });
});

// ---------- payouts ----------

const payoutRow = (p) => ({
  id: p._id,
  requestId: p.requestId,
  total: money(p.total),
  gateway: p.gateway || '',
  status: p.status || 'processing',
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
  hasInvoice: Boolean(p.invoice),
});

// GET /api/account/referral/payouts
export const listPayouts = asyncHandler(async (req, res) => {
  const t = tableQuery(req.query, {
    sortable: { createdAt: 'createdAt', requestId: 'requestId', total: 'total', gateway: 'gateway', status: 'status' },
    defaultSort: 'createdAt',
  });
  const filter = { userId: req.user._id, ...t.search(['requestId', 'gateway', 'status']) };
  const [total, docs] = await Promise.all([
    Payout.countDocuments(filter),
    Payout.find(filter).sort(t.sort).skip(t.skip).limit(t.limit).lean(),
  ]);
  res.json({ ...t.result(docs.map(payoutRow), total), currency: env.currency });
});

// GET /api/account/referral/payouts/options — create form info
export const payoutOptions = asyncHandler(async (req, res) => {
  const u = await User.findById(req.user._id).select('balance referralPaymentMethod').lean();
  res.json({
    balance: money(u.balance),
    threshold: env.referral.payoutThreshold,
    paymentMethod: u.referralPaymentMethod || '',
    currency: env.currency,
  });
});

const REQUEST_ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
async function newRequestId() {
  for (;;) {
    const id = Array.from(crypto.randomBytes(15), (b) => REQUEST_ABC[b % REQUEST_ABC.length]).join('');
    if (!(await Payout.exists({ requestId: id }))) return id;
  }
}

// POST /api/account/referral/payouts (multipart: payout, pdfFile) — legacy payoutsStore
export const createPayout = asyncHandler(async (req, res) => {
  const raw = String(req.body.payout ?? '').trim();
  if (!raw) throw fieldError('payout', 'The payout field is required.');
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount <= 0) throw fieldError('payout', 'The payout must be a number.');
  const total = money(amount);
  if (!req.file) throw fieldError('pdfFile', 'The pdf file field is required.');
  if (req.file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw fieldError('pdfFile', 'The pdf file must be a file of type: pdf.');

  const user = await User.findById(req.user._id).select('balance referralPaymentMethod name email country').lean();
  if (total > (Number(user.balance) || 0)) throw fieldError('payout', 'Requested amount is more than your current balance.');
  if (total < env.referral.payoutThreshold) throw fieldError('payout', 'Requested payout amount is less than minimum payout threshold.');
  if (!user.referralPaymentMethod) throw fieldError('payout', 'You will need to set payment method first.');

  // atomic debit: only succeeds if the balance still covers the amount (no double-spend on parallel requests)
  const debited = await User.updateOne({ _id: user._id, balance: { $gte: total } }, { $inc: { balance: -total } });
  if (!debited.modifiedCount) throw fieldError('payout', 'Requested amount is more than your current balance.');

  let payout;
  try {
    payout = await Payout.create({
      requestId: await newRequestId(),
      userId: user._id,
      total,
      gateway: user.referralPaymentMethod,
      status: 'processing',
      invoice: savePayoutInvoice(req.file.buffer),
    });
  } catch (err) {
    await User.updateOne({ _id: user._id }, { $inc: { balance: total } });
    throw err;
  }

  // legacy PayoutRequested event → database notification to every admin
  const admins = await User.find({ roles: 'admin' }).select('_id').lean();
  if (admins.length) {
    await Notification.insertMany(
      admins.map((a) => ({
        type: 'App\\Notifications\\PayoutRequestNotification',
        notifiableType: 'User',
        notifiableId: a._id,
        data: { type: 'payout-request', name: user.name, email: user.email, subject: 'New Payout Request has been submitted by the User', country: user.country },
        readAt: null,
      }))
    );
  }

  res.status(201).json({ message: 'Your request for payout has been created successfully.', payout: payoutRow(payout) });
});

const ownPayout = async (req) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(404, 'Payout request not found');
  const p = await Payout.findOne({ _id: req.params.id, userId: req.user._id }).lean();
  if (!p) throw new ApiError(404, 'Payout request not found');
  return p;
};

// GET /api/account/referral/payouts/:id
export const showPayout = asyncHandler(async (req, res) => {
  res.json({ payout: payoutRow(await ownPayout(req)), currency: env.currency });
});

// GET /api/account/referral/payouts/:id/invoice — the user's own uploaded PDF
export const downloadPayoutInvoice = asyncHandler(async (req, res) => {
  const p = await ownPayout(req);
  const file = p.invoice && path.resolve(STORAGE_ROOT, p.invoice);
  if (!file || !file.startsWith(STORAGE_ROOT + path.sep) || !fs.existsSync(file)) throw new ApiError(404, 'Invoice file not found');
  res.download(file, `payout-${p.requestId}.pdf`);
});

// POST /api/account/referral/payouts/:id/cancel — legacy payoutsDecline (refunds the balance)
export const cancelPayout = asyncHandler(async (req, res) => {
  const p = await ownPayout(req);
  const MESSAGES = {
    completed: 'Requested payout has been processed and cannot be cancelled.',
    declined: 'Requested payout has been declined by admin and cannot be cancelled.',
    cancelled: 'Requested payout has already been cancelled.',
  };
  if (MESSAGES[p.status]) throw new ApiError(422, MESSAGES[p.status]);
  // only flip processing → cancelled once, then refund
  const r = await Payout.updateOne({ _id: p._id, status: 'processing' }, { $set: { status: 'cancelled' } });
  if (!r.modifiedCount) throw new ApiError(422, 'Requested payout has already been cancelled.');
  await User.updateOne({ _id: p.userId }, { $inc: { balance: money(p.total) } });
  res.json({ message: 'Selected payout request has been cancelled successfully.' });
});
