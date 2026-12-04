import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { UserInformation, completionPercentage } from '../models/UserInformation.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { COUNTRIES } from '../data/countries.js';
import { env } from '../config/env.js';

const db = () => mongoose.connection.db;

// Same list as legacy user/dashboard/edit.blade.php
export const TIMEZONES = [
  'UTC', 'Africa/Cairo', 'America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York',
  'Asia/Tokyo', 'Asia/Dubai', 'Asia/Kolkata', 'Europe/London', 'Europe/Berlin', 'Europe/Moscow', 'Australia/Sydney',
];

/**
 * Current-month bounds. Legacy dates were stored in the app timezone (Europe/Madrid) and imported
 * as-is, so the month is taken in that timezone and compared against the stored wall-clock values.
 */
function currentMonthRange() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit' })
    .formatToParts(new Date());
  const y = Number(parts.find((p) => p.type === 'year').value);
  const m = Number(parts.find((p) => p.type === 'month').value) - 1;
  return { start: new Date(Date.UTC(y, m, 1)), end: new Date(Date.UTC(y, m + 1, 1)) };
}

// legacy `project_permission` is a JSON string: { "<projectId>": true|false, "image": false, … }
function parsePermissions(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

// GET /api/account/dashboard — legacy UserDashboardController::index (the parts the view still shows)
export const dashboard = asyncHandler(async (req, res) => {
  const user = req.user;
  const { start, end } = currentMonthRange();

  // "On going Project": permissions set to true for projects that aren't inactive
  const perms = parsePermissions(user.projectPermission);
  const grantedIds = Object.entries(perms)
    .filter(([k, v]) => v === true && /^\d+$/.test(k))
    .map(([k]) => Number(k));
  const ongoingProjects = grantedIds.length
    ? await db().collection('projects').countDocuments({ legacyId: { $in: grantedIds }, status: { $ne: 'inactive' } })
    : 0;

  const [referrals, earningAgg, tasksCompleted, info] = await Promise.all([
    // "Number of Referral" (all-time, as legacy getTotalTranscribeInputs)
    User.countDocuments({ referredBy: user._id }),
    // "Earning (Current Month)": sum of invoices.earning
    db().collection('invoices').aggregate([
      { $match: { userId: user._id, createdAt: { $gte: start, $lt: end } } },
      { $group: { _id: null, total: { $sum: '$earning' } } },
    ]).toArray(),
    // "Total Task Completed (Current Month)": paid folders owned or assigned
    db().collection('folders').countDocuments({
      status: 'paid',
      createdAt: { $gte: start, $lt: end },
      $or: [{ userId: user._id }, { assignUserId: user._id }],
    }),
    UserInformation.findOne({ userId: user._id }).lean(),
  ]);

  res.json({
    stats: {
      ongoingProjects,
      referrals,
      earningThisMonth: earningAgg[0]?.total || 0,
      tasksCompletedThisMonth: tasksCompleted,
    },
    completionPercentage: completionPercentage(info),
    currency: env.currency,
  });
});

// GET /api/account/profile/options — selects for the edit-profile form
export const profileOptions = asyncHandler(async (req, res) => {
  const languages = await db()
    .collection('transcribeLanguages')
    .find({}, { projection: { _id: 0, legacyId: 1, language: 1, languageCode: 1, languageFlag: 1 } })
    .sort({ legacyId: 1 })
    .toArray();
  res.json({
    languages: languages.map((l) => ({ id: String(l.legacyId), language: l.language, code: l.languageCode, flag: l.languageFlag })),
    countries: COUNTRIES,
    timezones: TIMEZONES,
  });
});

/** legacy `users.language` holds a JSON array of transcribe-language ids, or the old default 'en-US'. */
export function parseKnownLanguages(raw) {
  if (!raw || raw === 'en-US') return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

// PUT /api/account/profile (multipart) — legacy UserDashboardController::update
export const updateProfile = asyncHandler(async (req, res) => {
  const b = req.body;
  const errors = {};
  const str = (k) => (typeof b[k] === 'string' ? b[k].trim() : '');
  const need = (k, label, max = 255) => {
    const v = str(k);
    if (!v) errors[k] = [`The ${label} field is required.`];
    else if (v.length > max) errors[k] = [`The ${label} must not be greater than ${max} characters.`];
    return v;
  };

  const name = need('name', 'name');
  const phoneNumber = str('phoneNumber');
  if (!phoneNumber) errors.phoneNumber = ['The phone number field is required.'];
  else if (phoneNumber.length < 8) errors.phoneNumber = ['The phone number must be at least 8 characters.'];
  else if (phoneNumber.length > 20) errors.phoneNumber = ['The phone number must not be greater than 20 characters.'];
  const address = need('address', 'address');
  const city = need('city', 'city');
  const postalCode = need('postalCode', 'postal code');
  const country = need('country', 'country');
  if (country && !COUNTRIES.includes(country)) errors.country = ['The selected country is invalid.'];
  const timezone = need('timezone', 'timezone');

  let languages = b.language;
  if (typeof languages === 'string') {
    try {
      languages = JSON.parse(languages);
    } catch {
      languages = [languages];
    }
  }
  languages = Array.isArray(languages) ? languages.map(String).filter(Boolean) : [];
  if (!languages.length) errors.language = ['The language field is required.'];

  if (Object.keys(errors).length) {
    if (req.file) await fs.unlink(req.file.path).catch(() => {});
    throw new ApiError(422, Object.values(errors)[0][0], errors);
  }

  const user = await User.findById(req.user._id);
  // legacy: changing the phone number clears its verification
  if (user.phoneNumber !== phoneNumber) {
    user.phoneNumberVerifiedAt = null;
    user.verificationCode = null;
  }
  Object.assign(user, {
    name,
    phoneNumber,
    address,
    city,
    postalCode,
    country,
    timezone,
    language: JSON.stringify(languages),
  });

  if (req.file) {
    // legacy path format: /uploads/img/users/<random20>.<ext>
    user.profilePhotoPath = `/uploads/img/users/${path.basename(req.file.path)}`;
  }

  await user.save();
  res.json({ message: 'Profile was successfully updated', user });
});

// PUT /api/account/password — legacy UserPasswordController::update
export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword = '', newPassword = '', newConfirmPassword = '' } = req.body || {};
  const errors = {};
  if (!currentPassword) errors.currentPassword = ['The current password field is required.'];
  if (!newPassword) errors.newPassword = ['The new password field is required.'];
  else if (newPassword.length < 8) errors.newPassword = ['The new password must be at least 8 characters.'];
  if (!newConfirmPassword) errors.newConfirmPassword = ['The new confirm password field is required.'];
  else if (newConfirmPassword !== newPassword) errors.newConfirmPassword = ['The new confirm password and new password must match.'];

  const user = await User.findById(req.user._id).select('+password');
  if (currentPassword && !(await user.comparePassword(currentPassword))) {
    errors.currentPassword = ['Current password does not match'];
  }
  if (Object.keys(errors).length) throw new ApiError(422, Object.values(errors)[0][0], errors);

  user.password = newPassword;
  await user.save();
  res.json({ message: 'Password Successfully Updated' });
});

// POST /api/account/deactivate — legacy UserDashboardController::delete (status → deactivated, logout)
export const deactivate = asyncHandler(async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { status: 'deactivated' });
  await RefreshToken.updateMany({ user: req.user._id, revokedAt: null }, { revokedAt: new Date() });
  res.clearCookie('refreshToken', { path: '/api/auth' });
  res.json({ message: 'Account deactivated' });
});


// GET /api/account/nav — data the legacy sidebar / top bar render on every page:
// unread GeneralNotification count and the "My Projects" submenu (active/test projects the user may work on).
export const nav = asyncHandler(async (req, res) => {
  const user = req.user;
  const perms = parsePermissions(user.projectPermission);
  const grantedIds = Object.entries(perms)
    .filter(([k, v]) => v === true && /^\d+$/.test(k))
    .map(([k]) => Number(k));

  const [unreadNotifications, myProjects] = await Promise.all([
    db().collection('notifications').countDocuments({
      notifiableId: user._id,
      type: 'App\Notifications\GeneralNotification',
      readAt: { $exists: false },
    }),
    grantedIds.length
      ? db().collection('projects')
          .find({ legacyId: { $in: grantedIds }, status: { $in: ['active', 'test'] } }, { projection: { legacyId: 1, name: 1 } })
          .sort({ createdAt: -1 })
          .toArray()
      : [],
  ]);

  res.json({
    hasProjectPermissions: Object.keys(perms).length > 0,
    unreadNotifications,
    myProjects: myProjects.map((p) => ({ id: p.legacyId, name: p.name })),
  });
});

const GENERAL_NOTIFICATION = 'App\Notifications\GeneralNotification';

// GET /api/account/notifications/unread?limit=10 — top-bar dropdown (legacy nav-top, user|subscriber branch)
export const unreadNotifications = asyncHandler(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 10, 50);
  const filter = { notifiableId: req.user._id, type: GENERAL_NOTIFICATION, readAt: { $exists: false } };
  const [count, items] = await Promise.all([
    db().collection('notifications').countDocuments(filter),
    db().collection('notifications').find(filter).sort({ createdAt: -1 }).limit(limit).toArray(),
  ]);
  res.json({
    count,
    items: items.map((n) => ({
      id: n._id,
      type: n.data?.type || 'general',
      subject: n.data?.subject || '',
      createdAt: n.createdAt,
    })),
  });
});

// POST /api/account/notifications/mark-all-read — legacy UserNotificationController::markAllAsRead
export const markAllNotificationsRead = asyncHandler(async (req, res) => {
  await db()
    .collection('notifications')
    .updateMany({ notifiableId: req.user._id, readAt: { $exists: false } }, { $set: { readAt: new Date() } });
  res.json({ message: 'All notifications have been marked as read.' });
});
