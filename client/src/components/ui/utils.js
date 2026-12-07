// Non-component helpers of the UI kit (kept out of .jsx files so React fast-refresh works).

// legacy users.profile_photo_path — only real paths count (some legacy rows hold junk JSON)
export function photoPath(user) {
  const p = user?.profilePhotoPath;
  return typeof p === 'string' && p.startsWith('/') ? p : null;
}

export function initials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

// Same rule as the server / legacy RegisteredUserController.
export const PASSWORD_RULES = [
  { key: 'length', label: '8+ characters', test: (v) => v.length >= 8 },
  { key: 'lower', label: 'Lowercase letter', test: (v) => /[a-z]/.test(v) },
  { key: 'upper', label: 'Uppercase letter', test: (v) => /[A-Z]/.test(v) },
  { key: 'number', label: 'Number', test: (v) => /\d/.test(v) },
  { key: 'special', label: 'Special character', test: (v) => /(_|[^\w])/.test(v) },
];

/** Rough E.164 sanity check (8–15 digits). */
export function isPlausiblePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15;
}

/** Collects every message of a Laravel-style API error ({ error, errors: { field: [msg] } }). */
export function apiErrorMessages(err, fallback = 'Something went wrong') {
  const data = err?.response?.data;
  if (data?.errors) {
    const msgs = Object.entries(data.errors)
      .filter(([k]) => k !== 'code')
      .flatMap(([, v]) => v);
    if (msgs.length) return msgs;
  }
  return [data?.error || fallback];
}

/** Options as [{ value, label, image? }]. Accepts objects, plain strings, or [value, label] pairs. */
export function normalizeOptions(options = []) {
  return options.map((o) =>
    Array.isArray(o) ? { value: o[0], label: o[1] ?? String(o[0]) } : typeof o === 'object' ? o : { value: o, label: String(o) }
  );
}

/**
 * Legacy date format 'd M Y H:i:s' ("28 Feb 2024 04:34:03") in the user's timezone (users.timezone, falls back to UTC).
 * Legacy meant to convert to the user's timezone but its Carbon call didn't; this one does.
 */
export function formatDateTime(value, timeZone) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || 'UTC',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(d);
  } catch {
    return timeZone ? formatDateTime(value, 'UTC') : '';
  }
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year} ${p.hour}:${p.minute}:${p.second}`;
}

/** "sender" → "Sender" (PHP ucfirst). */
export const ucfirst = (s = '') => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');

/** Status / priority / type → tone of the pill (one place, so every list and detail page colours them the same). */
const TONES = {
  green: ['resolved', 'completed', 'registered', 'active', 'approved', 'passed', 'paid', 'success', 'low'],
  amber: ['open', 'pending', 'processing', 'in progress', 'warning', 'action required', 'inactive'],
  red: ['declined', 'cancelled', 'canceled', 'rejected', 'failed', 'critical', 'deactivated', 'suspended', 'expired'],
  pink: ['high', 'announcement', 'marketing', 'project-permission', 'escalated'],
};
export function toneOf(value) {
  const v = String(value ?? '').toLowerCase();
  return Object.keys(TONES).find((t) => TONES[t].includes(v)) || 'blue';
}

/** 1536 → "1.5 KB" */
export function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 10 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
