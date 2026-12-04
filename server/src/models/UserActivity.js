import mongoose from 'mongoose';

/** `userActivities` — one row per login (legacy UserActivity::create in the login controller). */
const userActivitySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    ipAddress: String,
    userAgent: String,
    legacyId: Number,
  },
  { timestamps: true, collection: 'userActivities', strict: false }
);

export const UserActivity = mongoose.model('UserActivity', userActivitySchema);
