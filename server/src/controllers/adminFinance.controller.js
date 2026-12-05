import path from 'node:path';
import fs from 'node:fs';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { Referral, Payout, Invoice, PAYOUT_STATUSES, PAYMENT_METHODS } from '../models/Referral.js';
import { Notification, GENERAL_NOTIFICATION } from '../models/Notification.js';
import { ApiError, asyncHandler, fieldError } from '../utils/ApiError.js';
import { tableQuery } from '../utils/tableQuery.js';
import { referralConfig, setSettings } from '../utils/settings.js';
import { sendMail, notificationMail } from '../utils/mailer.js';
import { creditEarning, money } from '../services/earnings.js';
import { STORAGE_ROOT } from '../config/uploads.js';
import { env } from '../config/env.js';

/**
 * Admin → Finance — port of legacy Admin\ReferralSystemController (/admin/referral/*) and
 * Admin\InvoiceController (/admin/invoices, CSV upload).
 * Deviations (money safety):
 *  - "Completed" records a payout made outside Dash (optional transaction reference); it does NOT call PayPal / Payoneer
 *    (legacy did, and treated every response as success).
 *  - Status changes only leave "processing" once (atomic); Declined / Cancelled always refund the balance
 *    (legacy refunded only through the separate Decline button).
 *  - Invoice CSV: preview first (unknown users / referrers and duplicates are reported, legacy skipped them silently),
 *    commission defaults to the configured % when the column is empty, every import gets a batch id.
 *  - Referral settings live in the `settings` collection (legacy rewrote its .env at runtime).
 * Dropped: legacy invoice settings (vendor details for the TTS SaaS billing).
 */
const { ObjectId } = mongoose.Types;
const sumOf = async (Model, match, field) => (await Model.aggregate([{ $match: match }, { $group: { _id: null, s: { $sum: `$${field}` } } }]))[0]?.s || 0;
const userCard = (u) => (u ? { id: String(u._id), name: u.name, email: u.email, profilePhotoPath: u.profilePhotoPath || null } : null);
async function usersById(ids) {
  const users = await User.find({ _id: { $in: ids.filter(Boolean) } }, { name: 1, email: 1, profilePhotoPath: 1 }).lean();
  return new Map(users.map((u) => [String(u._id), u]));
}
const day = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? new Date(`${s}T00:00:00.000Z`) : null);
function dateRange(q, field = 'createdAt') {
  const from = day(q.from);
  const to = day(q.to);
  if (!from && !to) return {};
  return { [field]: { ...(from && { $gte: from }), ...(to && { $lt: new Date(to.getTime() + 86_400_000) }) } };
}

// ───────────────────────────── payouts ─────────────────────────────

const payoutRow = (p, u) => ({
  id: String(p._id),
  requestId: p.requestId,
  total: money(p.total),
  gateway: p.gateway || '',
  status: p.status || 'processing',
  createdAt: p.createdAt,
  processedAt: p.processedAt || null,
  hasInvoice: Boolean(p.invoice),
  user: userCard(u),
});

// GET /api/admin/finance/payouts — legacy payouts(); filters status, gateway, from/to; q = request id / user
export const listPayouts = asyncHandler(async (req, res) => {
  const q = req.query;
  const t = tableQuery(q, { sortable: { createdAt: 'createdAt', requestId: 'requestId', total: 'total', gateway: 'gateway', status: 'status' }, defaultSort: 'createdAt' });
  const filter = { ...dateRange(q) };
  if (PAYOUT_STATUSES.includes(q.status)) filter.status = q.status;
  if (PAYMENT_METHODS.some(([v]) => v === q.gateway)) filter.gateway = q.gateway;
  if (t.q) {
    const users = await User.distinct('_id', t.search(['name', 'email']));
    filter.$or = [...t.search(['requestId']).$or, { userId: { $in: users } }];
  }
  const [total, docs, summary] = await Promise.all([
    Payout.countDocuments(filter),
    Payout.find(filter, { invoice: 1, requestId: 1, userId: 1, total: 1, gateway: 1, status: 1, createdAt: 1, processedAt: 1 }).sort(t.sort).skip(t.skip).limit(t.limit).lean(),
    Payout.aggregate([{ $group: { _id: '$status', n: { $sum: 1 }, total: { $sum: '$total' } } }]),
  ]);
  const users = await usersById(docs.map((d) => d.userId));
  res.json({
    ...t.result(docs.map((p) => payoutRow(p, users.get(String(p.userId)))), total),
    summary: Object.fromEntries(summary.map((s) => [s._id || 'processing', { count: s.n, total: money(s.total) }])),
    currency: env.currency,
    statuses: PAYOUT_STATUSES,
    gateways: PAYMENT_METHODS,
  });
});

async function findPayout(id) {
  if (!ObjectId.isValid(id)) throw new ApiError(404, 'Payout request not found');
  const p = await Payout.findById(id).lean();
  if (!p) throw new ApiError(404, 'Payout request not found');
  return p;
}

// GET /api/admin/finance/payouts/:id — legacy payoutsShow(): request + where to send the money
export const showPayout = asyncHandler(async (req, res) => {
  const p = await findPayout(req.params.id);
  const u = await User.findById(p.userId).lean();
  const [paidOut, otherOpen] = await Promise.all([
    u ? sumOf(Payout, { userId: u._id, status: 'completed' }, 'total') : 0,
    u ? Payout.countDocuments({ userId: u._id, status: 'processing', _id: { $ne: p._id } }) : 0,
  ]);
  res.json({
    payout: { ...payoutRow(p, u), reference: p.reference || '', note: p.note || '', processedBy: p.processedBy || '' },
    user: u && {
      ...userCard(u),
      country: u.country || null,
      balance: money(u.balance),
      paidOut: money(paidOut),
      otherOpen,
      // the user's saved payout details (Account → Payment Gateway)
      paymentMethod: u.referralPaymentMethod || '',
      paypal: u.referralPaypal || '',
      payoneer: u.payoneer || '',
      bankRequisites: u.referralBankRequisites || '',
    },
    currency: env.currency,
  });
});

// GET /api/admin/finance/payouts/:id/invoice — legacy downloadInvoice (private storage, admin only)
export const payoutInvoice = asyncHandler(async (req, res) => {
  const p = await findPayout(req.params.id);
  const file = p.invoice && path.resolve(STORAGE_ROOT, p.invoice);
  if (!file || !file.startsWith(STORAGE_ROOT + path.sep) || !fs.existsSync(file)) throw new ApiError(404, 'Invoice file not found');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="payout-${p.requestId}.pdf"`);
  res.type('application/pdf').sendFile(file);
});

const STATUS_TEXT = {
  completed: (amt) => `Your payout request of ${amt} has been paid.`,
  declined: (amt) => `Your payout request of ${amt} was declined. The amount has been returned to your balance.`,
  cancelled: (amt) => `Your payout request of ${amt} was cancelled. The amount has been returned to your balance.`,
};

// PUT /api/admin/finance/payouts/:id { status, reference?, note? } — legacy payoutsUpdate + payoutsDecline
export const updatePayout = asyncHandler(async (req, res) => {
  const { status, reference, note } = req.body;
  const p = await findPayout(req.params.id);
  if (status === 'processing') {
    // still open: only the admin note / reference can change
    await Payout.updateOne({ _id: p._id }, { $set: { reference: reference || undefined, note: note || undefined } });
    return res.json({ message: 'Payout request has been updated', status: p.status });
  }
  if (p.status !== 'processing') throw new ApiError(422, `This payout request is already ${p.status} and can’t be changed.`);
  // flip processing → final status exactly once (two admins clicking at the same time can't refund twice)
  const r = await Payout.updateOne(
    { _id: p._id, status: 'processing' },
    { $set: { status, reference: reference || undefined, note: note || undefined, processedAt: new Date(), processedBy: req.user.name } }
  );
  if (!r.modifiedCount) throw new ApiError(422, 'This payout request was just changed by someone else. Reload the page.');
  const amount = money(p.total);
  if (status === 'declined' || status === 'cancelled') {
    await User.updateOne({ _id: p.userId }, { $inc: { balance: amount } });
  } else if (status === 'completed') {
    // legacy records the payout as a payment (plan_type referral_payout)
    await mongoose.connection.db.collection('payments').insertOne({
      userId: p.userId,
      orderId: p.requestId,
      planType: 'referral_payout',
      frequency: 0,
      price: amount,
      currency: env.currency.code,
      gateway: p.gateway || null,
      status: 'completed',
      reference: reference || null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }
  const amt = `${env.currency.symbol}${amount.toFixed(2)}`;
  const text = STATUS_TEXT[status](amt) + (note ? ` Note: ${note}` : '');
  await Notification.create({
    type: GENERAL_NOTIFICATION,
    notifiableType: 'User',
    notifiableId: p.userId,
    data: { sender: 'Admin', subject: `Payout ${p.requestId}`, message: text, type: 'payout', action: 'Info' },
  });
  const owner = await User.findById(p.userId, { name: 1, email: 1 }).lean();
  if (owner) {
    const mail = notificationMail({
      subject: `Payout request ${p.requestId}: ${status}`,
      greeting: `Hello ${owner.name || ''}`.trim() + ',',
      introLines: [text],
      action: { text: 'View payouts', url: `${env.appUrl}/account/referral/payouts` },
    });
    sendMail({ to: owner.email, ...mail }).catch((err) => console.error('[mail] payout status mail failed:', err.message));
  }
  res.json({ message: `Payout request marked as ${status}`, status });
});

// ───────────────────────────── referral system ─────────────────────────────

// GET /api/admin/finance/referrals/overview — legacy index() KPIs + settings
export const referralOverview = asyncHandler(async (req, res) => {
  const [cfg, referred, income, commission, paid, pending, balances] = await Promise.all([
    referralConfig(),
    Referral.distinct('referredEmail').then((r) => r.length),
    sumOf(Referral, {}, 'payment'),
    sumOf(Referral, {}, 'commission'),
    sumOf(Payout, { status: 'completed' }, 'total'),
    sumOf(Payout, { status: 'processing' }, 'total'),
    sumOf(User, { balance: { $gt: 0 } }, 'balance'),
  ]);
  res.json({
    settings: cfg,
    kpis: { referred, income: money(income), commission: money(commission), paid: money(paid), pending: money(pending), balances: money(balances) },
    currency: env.currency,
  });
});

// PUT /api/admin/finance/referrals/settings — legacy store()
export const saveReferralSettings = asyncHandler(async (req, res) => {
  const { commission, payoutThreshold, headline, guideline } = req.body;
  await setSettings({ referral_commission: commission, referral_payout_threshold: payoutThreshold, referral_headline: headline, referral_guideline: guideline });
  res.json({ message: 'Referral settings were successfully updated', settings: await referralConfig() });
});

// GET /api/admin/finance/referrals — every commission row (legacy referrals table)
export const listReferrals = asyncHandler(async (req, res) => {
  const t = tableQuery(req.query, { sortable: { createdAt: 'createdAt', orderId: 'orderId', payment: 'payment', commission: 'commission', referrerEmail: 'referrerEmail', referredEmail: 'referredEmail' }, defaultSort: 'createdAt' });
  const filter = { ...t.search(['referrerEmail', 'referredEmail', 'orderId']), ...dateRange(req.query) };
  const [total, docs] = await Promise.all([Referral.countDocuments(filter), Referral.find(filter).sort(t.sort).skip(t.skip).limit(t.limit).lean()]);
  const users = await usersById(docs.flatMap((d) => [d.referrerId, d.referredId]));
  res.json(
    t.result(
      docs.map((r) => ({
        id: String(r._id),
        referrer: userCard(users.get(String(r.referrerId))) || { name: null, email: r.referrerEmail },
        referred: userCard(users.get(String(r.referredId))) || { name: null, email: r.referredEmail },
        project: r.orderId && r.orderId !== '0' ? r.orderId : null,
        payment: money(r.payment),
        commission: money(r.commission),
        rate: r.rate ?? null,
        createdAt: r.createdAt,
      })),
      total
    )
  );
});

// GET /api/admin/finance/referrals/top — legacy topReferrers()
export const topReferrers = asyncHandler(async (req, res) => {
  const t = tableQuery(req.query, { sortable: { commission: 'commission', referred: 'referred', payment: 'payment' }, defaultSort: 'commission' });
  const key = Object.keys(t.sort)[0];
  const [out] = await Referral.aggregate([
    { $match: { referrerId: { $ne: null } } },
    { $group: { _id: '$referrerId', commission: { $sum: '$commission' }, payment: { $sum: '$payment' }, referredSet: { $addToSet: '$referredEmail' } } },
    { $addFields: { referred: { $size: '$referredSet' } } },
    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user', pipeline: [{ $project: { name: 1, email: 1, group: 1, referralId: 1, profilePhotoPath: 1, balance: 1 } }] } },
    { $unwind: '$user' },
    { $match: t.search(['user.name', 'user.email', 'user.referralId']) },
    { $facet: { total: [{ $count: 'n' }], rows: [{ $sort: { [key]: t.sort[key], _id: 1 } }, { $skip: t.skip }, { $limit: t.limit }] } },
  ]);
  res.json(
    t.result(
      out.rows.map((r) => ({
        id: String(r._id),
        user: { ...userCard(r.user), referralId: r.user.referralId || null, group: r.user.group || null, balance: money(r.user.balance) },
        referred: r.referred,
        payment: money(r.payment),
        commission: money(r.commission),
      })),
      out.total[0]?.n || 0
    )
  );
});

// ───────────────────────────── invoices ─────────────────────────────

// GET /api/admin/finance/invoices — legacy invoices(); q = user / project / referrer, from/to, batch
export const listInvoices = asyncHandler(async (req, res) => {
  const q = req.query;
  const t = tableQuery(q, { sortable: { createdAt: 'createdAt', projectName: 'projectName', earning: 'earning', commission: 'commission' }, defaultSort: 'createdAt' });
  const filter = { ...dateRange(q) };
  if (typeof q.batch === 'string' && /^[a-f\d]{24}$/i.test(q.batch)) filter.batchId = q.batch;
  if (t.q) {
    const users = await User.distinct('_id', t.search(['name', 'email']));
    filter.$or = [...t.search(['projectName', 'referralEmail']).$or, { userId: { $in: users } }];
  }
  const [total, docs, earning, commission] = await Promise.all([
    Invoice.countDocuments(filter),
    Invoice.find(filter).sort(t.sort).skip(t.skip).limit(t.limit).lean(),
    sumOf(Invoice, filter, 'earning'),
    sumOf(Invoice, filter, 'commission'),
  ]);
  const users = await usersById(docs.map((d) => d.userId));
  res.json({
    ...t.result(
      docs.map((i) => ({
        id: String(i._id),
        user: userCard(users.get(String(i.userId))),
        projectName: i.projectName || '',
        acceptedData: i.acceptedData ?? '',
        rejectedData: i.rejectedData ?? '',
        earning: money(i.earning),
        commission: money(i.commission),
        referralEmail: i.referralEmail || null,
        batchId: i.batchId || null,
        createdAt: i.createdAt,
      })),
      total
    ),
    totals: { earning: money(earning), commission: money(commission) },
    currency: env.currency,
  });
});

/** RFC 4180-ish CSV → array of rows (quotes, escaped quotes, commas / newlines inside quotes, BOM). */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

// legacy column names (lower-cased); a few friendlier aliases are accepted too
const COLUMNS = {
  email: ['user_id', 'email', 'user_email'],
  projectName: ['project_name', 'project'],
  acceptedData: ['accepted_data', 'accepted'],
  rejectedData: ['rejected', 'rejected_data'],
  earning: ['earning', 'earnings', 'amount'],
  referral: ['referral', 'referral_email', 'referrer'],
  commission: ['commission'],
};
const MAX_ROWS = 5000;
const isNum = (v) => v === '' || (Number.isFinite(Number(v)) && Number(v) >= 0);

/** Parse + check an invoice CSV against the database. */
async function checkInvoiceCsv(buffer) {
  const table = parseCsv(buffer.toString('utf8'));
  if (!table.length) throw fieldError('csv', 'The CSV file is empty.');
  const header = table[0].map((h) => h.trim().toLowerCase());
  const col = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, header.findIndex((h) => names.includes(h))]));
  if (col.email < 0) throw fieldError('csv', 'The CSV needs a "user_id" column with the user’s email (see the template).');
  if (col.earning < 0) throw fieldError('csv', 'The CSV needs an "earning" column (see the template).');
  const body = table.slice(1);
  if (!body.length) throw fieldError('csv', 'The CSV has a header row but no data rows.');
  if (body.length > MAX_ROWS) throw fieldError('csv', `At most ${MAX_ROWS} rows per file.`);

  const get = (r, k) => (col[k] >= 0 ? String(r[col[k]] ?? '').trim() : '');
  const raw = body.map((r, i) => ({
    line: i + 2,
    email: get(r, 'email').toLowerCase(),
    projectName: get(r, 'projectName'),
    acceptedData: get(r, 'acceptedData') || '0',
    rejectedData: get(r, 'rejectedData') || '0',
    earning: get(r, 'earning'),
    referral: get(r, 'referral').toLowerCase(),
    commission: get(r, 'commission'),
  }));
  const emails = [...new Set(raw.flatMap((r) => [r.email, r.referral]).filter(Boolean))];
  const users = new Map((await User.find({ email: { $in: emails } }, { name: 1, email: 1 }).lean()).map((u) => [u.email, u]));
  const invoiced = new Set(
    (await Invoice.find({ userId: { $in: [...users.values()].map((u) => u._id) } }, { userId: 1, projectName: 1 }).lean()).map((i) => `${i.userId}|${(i.projectName || '').toLowerCase()}`)
  );
  const { commission: rate } = await referralConfig();
  const seen = new Set();
  const rows = raw.map((r) => {
    const errors = [];
    const warnings = [];
    const user = users.get(r.email);
    const referrer = r.referral ? users.get(r.referral) : null;
    if (!r.email) errors.push('Email is missing.');
    else if (!user) errors.push(`No user with the email ${r.email}.`);
    if (!isNum(r.earning) || r.earning === '') errors.push('Earning must be a number (0 or more).');
    if (!isNum(r.commission)) errors.push('Commission must be a number (0 or more).');
    if (r.referral && !referrer) errors.push(`No referrer with the email ${r.referral}.`);
    if (referrer && user && String(referrer._id) === String(user._id)) errors.push('A user can’t be their own referrer.');
    const key = user ? `${user._id}|${r.projectName.toLowerCase()}` : null;
    if (key && invoiced.has(key)) warnings.push('This user already has an invoice for this project.');
    if (key && seen.has(key)) warnings.push('Same user and project appear earlier in this file.');
    if (key) seen.add(key);
    const earning = errors.length ? 0 : money(r.earning);
    const commission = referrer && !errors.length ? (r.commission !== '' ? money(r.commission) : money((earning * rate) / 100)) : 0;
    return {
      ...r,
      name: user?.name || null,
      userId: user?._id || null,
      referrerId: referrer?._id || null,
      earning,
      commission,
      commissionFromRate: Boolean(referrer && r.commission === ''),
      status: errors.length ? 'error' : warnings.length ? 'duplicate' : 'ok',
      messages: [...errors, ...warnings],
    };
  });
  return { rows, rate };
}

const summarize = (rows, includeDuplicates) => {
  const willImport = rows.filter((r) => r.status === 'ok' || (includeDuplicates && r.status === 'duplicate'));
  return {
    rows: rows.length,
    ok: rows.filter((r) => r.status === 'ok').length,
    duplicates: rows.filter((r) => r.status === 'duplicate').length,
    errors: rows.filter((r) => r.status === 'error').length,
    toImport: willImport.length,
    earning: money(willImport.reduce((s, r) => s + r.earning, 0)),
    commission: money(willImport.reduce((s, r) => s + r.commission, 0)),
  };
};

// POST /api/admin/finance/invoices/preview (multipart csv) — nothing is written
export const previewInvoices = asyncHandler(async (req, res) => {
  if (!req.file) throw fieldError('csv', 'The csv field is required.');
  const { rows, rate } = await checkInvoiceCsv(req.file.buffer);
  res.json({
    rows: rows.map(({ userId, referrerId, ...r }) => r), // eslint-disable-line no-unused-vars
    summary: summarize(rows, false),
    rate,
    currency: env.currency,
  });
});

// POST /api/admin/finance/invoices/import (multipart csv, includeDuplicates) — legacy invoices_store
export const importInvoices = asyncHandler(async (req, res) => {
  if (!req.file) throw fieldError('csv', 'The csv field is required.');
  const includeDuplicates = ['1', 'true', 'on'].includes(String(req.body.includeDuplicates));
  const { rows } = await checkInvoiceCsv(req.file.buffer);
  const todo = rows.filter((r) => r.status === 'ok' || (includeDuplicates && r.status === 'duplicate'));
  if (!todo.length) throw fieldError('csv', 'There are no valid rows to import.');
  const batchId = String(new ObjectId());
  const users = new Map((await User.find({ _id: { $in: todo.flatMap((r) => [r.userId, r.referrerId]).filter(Boolean) } }).lean()).map((u) => [String(u._id), u]));
  let imported = 0;
  for (const r of todo) {
    await creditEarning({
      user: users.get(String(r.userId)),
      projectName: r.projectName,
      acceptedData: r.acceptedData,
      rejectedData: r.rejectedData,
      earning: r.earning,
      referrer: r.referrerId ? users.get(String(r.referrerId)) : null,
      commission: r.referrerId ? r.commission : undefined,
      batchId,
    });
    imported++;
  }
  const s = summarize(rows, includeDuplicates);
  res.status(201).json({
    message: `${imported} invoice${imported === 1 ? '' : 's'} imported · ${env.currency.symbol}${s.earning.toFixed(2)} credited to users${s.commission ? `, ${env.currency.symbol}${s.commission.toFixed(2)} referral commission` : ''}`,
    batchId,
    imported,
    skipped: rows.length - imported,
  });
});
