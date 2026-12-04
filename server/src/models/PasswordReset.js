import mongoose from 'mongoose';

/**
 * Password reset tokens (replaces Laravel's `password_resets` table).
 * Only a SHA-256 hash of the token is stored; entries expire after 60 minutes
 * (Laravel default `auth.passwords.users.expire`).
 */
const passwordResetSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    tokenHash: { type: String, required: true },
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 },
  },
  { collection: 'passwordResets', versionKey: false }
);

export const PasswordReset = mongoose.model('PasswordReset', passwordResetSchema);
