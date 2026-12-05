import crypto from 'node:crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const BCRYPT_PATTERN = /^\$2[aby]\$/; // already-hashed bcrypt (Laravel uses $2y$)

/**
 * `users` collection — converted from the legacy Laravel `users` table by
 * scripts/convertLegacy.js (camelCase fields, ObjectId _id, legacyId = MySQL id).
 * Legacy columns not declared here (TTS fields like availableChars, voice, …)
 * are kept in the documents and preserved on save.
 */
const userSchema = new mongoose.Schema(
  {
    // --- identity / auth ---
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },

    // Access control: Spatie role names (user, admin, recruiter, quality_assurance, …)
    roles: { type: [String], default: ['user'], index: true },
    group: { type: String, default: 'user' },
    status: { type: String, default: 'active' }, // active | pending | deactivated

    // --- verification ---
    emailVerifiedAt: { type: Date, default: null },
    phoneNumberVerifiedAt: { type: Date, default: null },

    // --- 2FA (legacy google2fa_secret does not port; users re-enrol) ---
    twoFactorSecret: { type: String, select: false, default: null },
    twoFactorEnabled: { type: Boolean, default: false },
    rememberToken: { type: String, select: false },
    apiToken: { type: String, select: false },
    verificationCode: { type: String, select: false },

    // --- profile ---
    jobRole: String,
    company: String,
    website: String,
    phoneNumber: String,
    address: String,
    city: String,
    postalCode: String,
    country: String,
    language: String,
    timezone: String,
    profilePhotoPath: String,
    about: String,

    // --- social login ---
    oauthId: String,
    oauthType: String, // google | facebook | twitter | linkedin

    // --- referrals / balance ---
    referralId: String, // this user's own referral code
    referredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    balance: Number,
    currency: String,

    lastSeen: Date,

    // MySQL users.id — kept to match records with the live site
    legacyId: { type: Number, index: true },
  },
  { timestamps: true, strict: false }
);

userSchema.pre('save', async function beforeSave() {
  if (this.isNew && !this.referralId) {
    // legacy: strtoupper(Str::random(15))
    this.referralId = crypto.randomBytes(12).toString('base64url').slice(0, 15).toUpperCase();
  }
  if (this.isModified('password') && !BCRYPT_PATTERN.test(this.password)) {
    this.password = await bcrypt.hash(this.password, 10);
  }
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

/**
 * Legacy CheckProfileCompletion middleware: users with the `user` role must have phone,
 * language, address, city, postal code (and country, unless China) before using /account pages.
 */
userSchema.methods.isProfileComplete = function isProfileComplete() {
  if (!(this.roles || []).includes('user')) return true;
  const has = (v) => v !== undefined && v !== null && v !== '';
  const base = ['phoneNumber', 'language', 'address', 'city', 'postalCode'].every((k) => has(this[k]));
  return this.country === 'China' ? base : base && has(this.country);
};

userSchema.methods.toJSON = function toJSON() {
  const obj = this.toObject();
  for (const k of ['password', 'twoFactorSecret', 'rememberToken', 'apiToken', 'verificationCode', '__v']) {
    delete obj[k];
  }
  obj.profileComplete = this.isProfileComplete();
  return obj;
};

export const User = mongoose.model('User', userSchema);

/** Legacy admin "User Status" / "User Group" choices (admin/users/list/edit.blade.php). group = the single Spatie role. */
export const USER_STATUSES = ['pending', 'active', 'suspended', 'deactivated'];
export const USER_GROUPS = ['user', 'subscriber', 'admin', 'quality_assurance', 'accounts', 'upwork', 'recruiter'];

/** Legacy ActiveUser middleware: suspended / deactivated accounts can't sign in or keep using the app. */
export function blockedMessage(status) {
  if (status === 'suspended') return 'Your account was suspended. Please contact administrator.';
  if (status === 'deactivated') return 'Your account was deactivated. Please contact administrator.';
  return null;
}

/**
 * Legacy Google signups got country "Greenland" as a placeholder (SocialAuthController) — not a real answer.
 * Admin views treat those users (Greenland + oauthId) as "Unknown country" until they set one (decided 2026-12-05).
 */
export const PLACEHOLDER_COUNTRY = 'Greenland';
export const isPlaceholderCountry = (u) => u.country === PLACEHOLDER_COUNTRY && u.oauthId != null;
/** Mongo filter for users whose country is unknown (missing / empty / Google placeholder). */
export const UNKNOWN_COUNTRY_FILTER = {
  $or: [{ country: null }, { country: '' }, { country: PLACEHOLDER_COUNTRY, oauthId: { $ne: null } }],
};
/** Aggregation expression: the country admins see ('' = unknown). */
export const effectiveCountryExpr = {
  $cond: [
    { $and: [{ $eq: ['$country', PLACEHOLDER_COUNTRY] }, { $ne: [{ $ifNull: ['$oauthId', null] }, null] }] },
    '',
    { $ifNull: ['$country', ''] },
  ],
};
