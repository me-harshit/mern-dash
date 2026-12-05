import { User } from '../models/User.js';
import { Referral, Invoice } from '../models/Referral.js';
import { referralConfig } from '../utils/settings.js';

/**
 * The one place that pays people (legacy did this inline in InvoiceController::invoices_store and
 * hard-coded 20 % commissions in the annotation / COCO payouts):
 *  - creditEarning: an invoice row for the worker + their balance credited
 *  - addReferralCommission: a referrals row for whoever referred them + the referrer's balance credited
 */
export const money = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Commission for an earning: explicit amount if given, else earning × the configured %. */
export async function commissionFor(earning, explicit) {
  if (explicit !== undefined && explicit !== null && explicit !== '') return money(explicit);
  const { commission } = await referralConfig();
  return money((Number(earning) || 0) * (commission / 100));
}

export async function addReferralCommission({ referrer, referred, orderId, payment, commission, batchId }) {
  const { commission: rate } = await referralConfig();
  const amount = await commissionFor(payment, commission);
  if (amount <= 0) return null;
  const ref = await Referral.create({
    referrerId: referrer._id,
    referrerEmail: referrer.email,
    referredId: referred._id,
    referredEmail: referred.email,
    orderId: orderId || null,
    payment: money(payment),
    commission: amount,
    rate,
    status: 'Complete',
    gateway: null,
    purchaseDate: new Date(),
    batchId,
  });
  await User.updateOne({ _id: referrer._id }, { $inc: { balance: amount } });
  return ref;
}

export async function creditEarning({ user, projectName, acceptedData, rejectedData, earning, referrer, commission, batchId }) {
  const amount = money(earning);
  const referralCommission = referrer ? await commissionFor(amount, commission) : 0;
  const invoice = await Invoice.create({
    userId: user._id,
    projectName: projectName || null,
    acceptedData: String(acceptedData ?? 0),
    rejectedData: String(rejectedData ?? 0),
    earning: amount,
    commission: referralCommission,
    referralEmail: referrer?.email || null,
    batchId,
  });
  if (amount) await User.updateOne({ _id: user._id }, { $inc: { balance: amount } });
  if (referrer && referralCommission > 0) {
    await addReferralCommission({ referrer, referred: user, orderId: projectName, payment: amount, commission: referralCommission, batchId });
  }
  return invoice;
}
