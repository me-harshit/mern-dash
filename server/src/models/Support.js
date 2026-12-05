import mongoose from 'mongoose';

/**
 * `supports` collection (support tickets) — converted from legacy `supports` by scripts/convertLegacy.js.
 * Legacy stored subject/message/response through htmlspecialchars(), so converted text contains entities
 * (`wasn&#039;t`). New tickets store plain text; read with `plainText()` (utils/html.js) to handle both.
 */
export const SUPPORT_CATEGORIES = [
  ['General Inquiry', 'General Inquiry'],
  ['Billing Inquiry', 'Billing Inquiry'],
  ['Technical Inquiry', 'Technical Issue'], // legacy value ≠ label
  ['Improvement Idea', 'Improvement Idea'],
  ['Feedback', 'Feedback'],
];
export const SUPPORT_PRIORITIES = ['Low', 'Normal', 'High', 'Critical'];
export const SUPPORT_STATUSES = ['Open', 'Pending', 'Escalated', 'Resolved', 'Declined']; // admin sets Pending | Escalated | Resolved | Declined

const supportSchema = new mongoose.Schema(
  {
    legacyId: Number,
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    ticketId: { type: String, required: true },
    category: String,
    priority: String,
    subject: String,
    message: String,
    status: { type: String, default: 'Open' },
    response: String,
    resolvedBy: String,
    resolvedOn: Date,
  },
  { collection: 'supports', timestamps: true, strict: false }
);

supportSchema.index({ userId: 1, createdAt: -1 });
supportSchema.index({ ticketId: 1 });

export const Support = mongoose.model('Support', supportSchema);
