import mongoose from 'mongoose';

// One document per issued refresh token. Enables rotation + revocation (logout).
const refreshTokenSchema = new mongoose.Schema(
  {
    jti: { type: String, required: true, unique: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    revokedAt: { type: Date, default: null },
    // set when revoked by rotation (not logout/reset) — allows a short grace for concurrent refreshes
    rotatedAt: { type: Date, default: null },
    // Mongo TTL index: document auto-deletes at expiresAt
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'refreshTokens' }
);

refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken = mongoose.model('RefreshToken', refreshTokenSchema);
