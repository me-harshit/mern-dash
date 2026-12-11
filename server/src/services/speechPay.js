import mongoose from 'mongoose';
import { Recording } from '../models/Speech.js';
import { User } from '../models/User.js';
import { plainText } from '../utils/html.js';
import { creditEarning, money } from './earnings.js';
import { workerRates } from './folderPricing.js';
import { speechOf } from './speechSettings.js';

/**
 * Speech payments (plan: artifact "Speech module plan" → Payments). A participant is paid for ACCEPTED audio time: seconds ÷ 60
 * (or 3600) × their rate per minute (or hour) — their negotiated rate (application.rate, same unit) or the project price. The
 * length comes from the WAV on the server, after any trim. Admins pay in batches: every accepted, unpaid recording of the selected
 * participants, ONE invoice per participant per payment (+ balance + referrer commission, services/earnings.js). Each paid
 * recording keeps paidAt / paidBy / paidAmount / rate / priceSource / paymentId / invoiceId and can't change any more.
 *
 * Only recordings made in THIS app are paid here (they have private `storage`). Legacy recordings (public `fileUrl`) were paid
 * outside Dash — legacy kept no record of it — so they are counted as "legacy accepted" and never offered for payment, which
 * keeps anyone from being paid twice.
 */
const UNIT_SECONDS = { minute: 60, hour: 3600 };
export const PAYABLE = { status: 'active', paidAt: null, 'storage.key': { $exists: true } };
export const LEGACY = { 'storage.key': { $exists: false } };

/** Map userId → { rate, source } (rate null = no price anywhere). */
export async function ratesOf(p, userIds) {
  const r = await workerRates(p._id, userIds);
  const project = Number(p.price) > 0 ? money(p.price) : null;
  return new Map(
    userIds.map((id) => {
      const own = Number(r.get(String(id))?.rate);
      return [String(id), own > 0 ? { rate: money(own), source: 'worker' } : { rate: project, source: project ? 'project' : null }];
    })
  );
}

const blank = () => ({ paidCount: 0, paidSeconds: 0, paid: 0, owedCount: 0, owedSeconds: 0, owed: 0, legacyAccepted: 0, legacySeconds: 0, rate: null, source: null });

/**
 * Map userId → money figures for the project's participants (all, or `userIds`): paid (amounts written at payment), owed
 * (accepted, unpaid, new-app recordings at today's rate) and legacy accepted recordings (not paid here).
 */
export async function moneyByUser(p, userIds = null) {
  const s = speechOf(p);
  const match = { projectId: p._id, ...(userIds ? { userId: { $in: userIds } } : {}), $or: [{ paidAt: { $ne: null } }, { status: 'active' }] };
  const rows = await Recording.aggregate([
    { $match: match },
    {
      $group: {
        _id: { u: '$userId', paid: { $ne: [{ $ifNull: ['$paidAt', null] }, null] }, legacy: { $eq: [{ $ifNull: ['$storage.key', null] }, null] } },
        n: { $sum: 1 },
        sec: { $sum: { $ifNull: ['$length', 0] } },
        amount: { $sum: { $ifNull: ['$paidAmount', 0] } },
      },
    },
  ]);
  const ids = [...new Set([...(userIds || []).map(String), ...rows.map((r) => String(r._id.u))])];
  const rates = await ratesOf(p, ids);
  const out = new Map(ids.map((id) => [id, { ...blank(), ...rates.get(id) }]));
  for (const r of rows) {
    const m = out.get(String(r._id.u));
    if (r._id.paid) {
      m.paidCount += r.n;
      m.paidSeconds += r.sec;
      m.paid = money(m.paid + r.amount);
    } else if (r._id.legacy) {
      m.legacyAccepted += r.n;
      m.legacySeconds += r.sec;
    } else {
      m.owedCount += r.n;
      m.owedSeconds += r.sec;
    }
  }
  for (const m of out.values()) {
    m.owed = m.rate == null ? 0 : money((m.owedSeconds / UNIT_SECONDS[s.payUnit]) * m.rate);
    m.paidSeconds = Math.round(m.paidSeconds * 10) / 10;
    m.owedSeconds = Math.round(m.owedSeconds * 10) / 10;
  }
  return out;
}

/** Project totals for the review page / report: { unit, paid, owed, owedSeconds, unpriced (recordings), legacyAccepted }. */
export async function projectMoney(p) {
  const by = await moneyByUser(p);
  const t = { unit: speechOf(p).payUnit, paid: 0, owed: 0, owedSeconds: 0, paidSeconds: 0, unpriced: 0, legacyAccepted: 0 };
  for (const m of by.values()) {
    t.paid = money(t.paid + m.paid);
    t.owed = money(t.owed + m.owed);
    t.paidSeconds += m.paidSeconds;
    if (m.rate == null) t.unpriced += m.owedCount;
    else t.owedSeconds += m.owedSeconds;
    t.legacyAccepted += m.legacyAccepted;
  }
  t.owedSeconds = Math.round(t.owedSeconds * 10) / 10;
  t.paidSeconds = Math.round(t.paidSeconds * 10) / 10;
  return t;
}

/** Pay dialog rows: one per participant — accepted unpaid recordings, their audio time, rate and amount. */
export async function previewPay(p, userIds) {
  const by = await moneyByUser(p, userIds);
  const users = new Map((await User.find({ _id: { $in: userIds } }, { name: 1, email: 1 }).lean()).map((u) => [String(u._id), u]));
  const rows = userIds.map((id) => {
    const m = by.get(String(id));
    const u = users.get(String(id));
    return {
      id: String(id),
      worker: u ? { id: String(id), name: plainText(u.name || ''), email: u.email } : null,
      recordings: m.owedCount,
      seconds: m.owedSeconds,
      rate: m.rate,
      source: m.source,
      amount: m.owedCount && m.rate != null ? m.owed : null,
      blocked: !m.owedCount ? 'Nothing accepted to pay' : m.rate == null ? 'No price set' : null,
    };
  });
  const payable = rows.filter((r) => !r.blocked);
  return { unit: speechOf(p).payUnit, rows, payable: payable.length, recordings: payable.reduce((n, r) => n + r.recordings, 0), total: money(payable.reduce((n, r) => n + r.amount, 0)) };
}

/**
 * Pays the selected participants. Per participant: the recordings are CLAIMED first (paidAt set only where it is missing, each
 * with its own amount = length × rate, so two clicks at once can't pay one twice), then one invoice + balance + referral; if
 * crediting fails the claim is undone. Returns { paid: [{ id, name, recordings, seconds, amount }], skipped, total }.
 */
export async function payParticipants(p, userIds, admin) {
  const s = speechOf(p);
  const rates = await ratesOf(p, userIds);
  const paid = [];
  const skipped = [];
  for (const id of userIds) {
    const user = await User.findById(id).lean();
    const label = plainText(user?.name || 'Deleted user');
    const { rate, source } = rates.get(String(id));
    const filter = { projectId: p._id, userId: id, ...PAYABLE };
    if (rate == null) {
      skipped.push({ id: String(id), name: label, reason: (await Recording.exists(filter)) ? 'No price set' : 'Nothing accepted to pay' });
      continue;
    }
    const paymentId = new mongoose.Types.ObjectId();
    const perSecond = rate / UNIT_SECONDS[s.payUnit];
    const claim = await Recording.collection.updateMany(filter, [
      { $set: { paidAt: '$$NOW', paidBy: admin._id, rate, payUnit: s.payUnit, priceSource: source, paymentId, paidAmount: { $round: [{ $multiply: [{ $ifNull: ['$length', 0] }, perSecond] }, 4] } } },
    ]);
    if (!claim.modifiedCount) {
      skipped.push({ id: String(id), name: label, reason: 'Nothing accepted to pay' });
      continue;
    }
    const [t] = await Recording.aggregate([{ $match: { paymentId } }, { $group: { _id: null, n: { $sum: 1 }, sec: { $sum: '$length' }, amount: { $sum: '$paidAmount' } } }]);
    const amount = money(t.amount);
    const minutes = Math.round((t.sec / 60) * 10) / 10;
    try {
      if (!user) throw new Error('Participant not found');
      const referrer = user.referredBy ? await User.findById(user.referredBy).lean() : null;
      const invoice = await creditEarning({
        user,
        projectName: `${plainText(p.name)} — ${t.n} recording${t.n === 1 ? '' : 's'}, ${minutes} min`,
        acceptedData: t.n,
        rejectedData: 0,
        earning: amount,
        referrer,
      });
      await Recording.collection.updateMany({ paymentId }, { $set: { invoiceId: invoice._id } });
      paid.push({ id: String(id), name: label, recordings: t.n, seconds: Math.round(t.sec * 10) / 10, amount });
    } catch (err) {
      await Recording.collection.updateMany({ paymentId }, { $unset: { paidAt: 1, paidBy: 1, paidAmount: 1, rate: 1, payUnit: 1, priceSource: 1, paymentId: 1 } });
      skipped.push({ id: String(id), name: label, reason: `Payment failed: ${err.message}` });
    }
  }
  return { paid, skipped, total: money(paid.reduce((n, r) => n + r.amount, 0)) };
}
