import mongoose from 'mongoose';
import { env } from '../config/env.js';

/**
 * Legacy `settings` table (converted 1:1: { name, value }). Admin-editable values live here instead of .env
 * (legacy wrote REFERRAL_* into its .env file at runtime).
 */
const col = () => mongoose.connection.db.collection('settings');

export async function getSettings(names) {
  const rows = await col().find({ name: { $in: names } }).toArray();
  return Object.fromEntries(rows.map((r) => [r.name, r.value]));
}

export async function setSettings(values) {
  const now = new Date();
  await col().bulkWrite(
    Object.entries(values).map(([name, value]) => ({
      updateOne: { filter: { name }, update: { $set: { value, updatedAt: now }, $setOnInsert: { createdAt: now } }, upsert: true },
    }))
  );
}

const num = (v, fallback) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? fallback : Number(v));

/** Referral program settings (Admin → Finance → Referral System). .env values are only the first-run defaults. */
export async function referralConfig() {
  const s = await getSettings(['referral_commission', 'referral_payout_threshold', 'referral_headline', 'referral_guideline']);
  return {
    commission: num(s.referral_commission, env.referral.commission), // % of the referred user's earning
    payoutThreshold: num(s.referral_payout_threshold, env.referral.payoutThreshold),
    headline: s.referral_headline || '',
    guideline: s.referral_guideline || '',
  };
}
