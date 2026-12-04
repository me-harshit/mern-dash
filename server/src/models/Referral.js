import mongoose from 'mongoose';

/**
 * Referral program collections (converted from legacy referrals / invites / payouts / invoices).
 *  - referrals: one commission row per referred user's paid work (orderId = project name)
 *  - invites:   invitation emails a user sent ("Invite Friends")
 *  - payouts:   a user's payout requests against users.balance (status processing|completed|declined|cancelled)
 *  - invoices:  per-project earnings statement shown on the Account page
 * Links to rows deleted on live are kept as *LegacyId (see convertLegacy.js).
 */
const opts = (collection) => ({ collection, timestamps: true, strict: false });
const { ObjectId } = mongoose.Schema.Types;

const referralSchema = new mongoose.Schema(
  {
    legacyId: Number,
    referrerId: { type: ObjectId, ref: 'User' },
    referrerEmail: String,
    referredId: { type: ObjectId, ref: 'User' },
    referredEmail: String,
    orderId: String,
    rate: Number,
    payment: Number,
    commission: Number,
    status: String,
    gateway: String,
    purchaseDate: Date,
  },
  opts('referrals')
);
referralSchema.index({ referrerId: 1, referredEmail: 1, orderId: 1 });
export const Referral = mongoose.model('Referral', referralSchema);

const inviteSchema = new mongoose.Schema(
  { legacyId: Number, userId: { type: ObjectId, ref: 'User', required: true }, email: { type: String, required: true }, lastSentAt: Date },
  opts('invites')
);
inviteSchema.index({ userId: 1, email: 1 });
export const Invite = mongoose.model('Invite', inviteSchema);

export const PAYOUT_STATUSES = ['processing', 'completed', 'declined', 'cancelled'];
const payoutSchema = new mongoose.Schema(
  {
    legacyId: Number,
    requestId: { type: String, required: true },
    userId: { type: ObjectId, ref: 'User', required: true },
    total: { type: Number, required: true },
    gateway: String,
    status: { type: String, default: 'processing' },
    invoice: String, // path under server/storage (private)
  },
  opts('payouts')
);
payoutSchema.index({ userId: 1, createdAt: -1 });
export const Payout = mongoose.model('Payout', payoutSchema);

const invoiceSchema = new mongoose.Schema(
  {
    legacyId: Number,
    userId: { type: ObjectId, ref: 'User' },
    projectName: String,
    acceptedData: String,
    rejectedData: String,
    earning: Number,
    commission: Number,
    referralEmail: String,
  },
  opts('invoices')
);
invoiceSchema.index({ userId: 1, createdAt: -1 });
export const Invoice = mongoose.model('Invoice', invoiceSchema);

export const PAYMENT_METHODS = [
  ['Payoneer', 'Payoneer'],
  ['PayPal', 'PayPal'],
  ['BankTransfer', 'Bank Transfer'],
];
