import mongoose from 'mongoose';

/**
 * Legacy `users.project_permission`: a JSON string keyed by project, e.g. '{"image":false,"text":false,"14":true}'.
 * true = the user may work on that project. Keys:
 *   - converted projects: the LEGACY (MySQL) id, "14" (same format as the live site, so re-sync keeps working);
 *   - projects created in the new app (no legacyId): the project's ObjectId, "6b11…".
 * Other keys (legacy "image", "text", …) are left untouched.
 */
const { ObjectId } = mongoose.Types;
const OBJECT_ID = /^[a-f\d]{24}$/i;

export function parsePermissions(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

/** The permission key of a project: legacy id when it has one, else its ObjectId. */
export const projectKey = (p) => (p.legacyId != null ? String(p.legacyId) : String(p._id));

const grantedKeys = (raw) =>
  Object.entries(parsePermissions(raw))
    .filter(([, v]) => v === true)
    .map(([k]) => k);

/** Legacy project ids the user has been granted (numeric keys set to true). */
export function grantedProjectIds(raw) {
  return grantedKeys(raw).filter((k) => /^\d+$/.test(k)).map(Number);
}

/** Mongo filter matching every granted project (legacy id or ObjectId key), or null when none. */
export function grantedProjectsFilter(raw) {
  const keys = grantedKeys(raw);
  const legacy = keys.filter((k) => /^\d+$/.test(k)).map(Number);
  const ids = keys.filter((k) => OBJECT_ID.test(k)).map((k) => new ObjectId(k));
  const or = [];
  if (legacy.length) or.push({ legacyId: { $in: legacy } });
  if (ids.length) or.push({ _id: { $in: ids }, legacyId: { $in: [null] } });
  return or.length ? { $or: or } : null;
}

/** Has the user been granted this project? */
export const isGranted = (raw, p) => parsePermissions(raw)[projectKey(p)] === true;

/** New permission string with the project granted (other keys untouched). */
export function withGrant(raw, p) {
  return JSON.stringify({ ...parsePermissions(raw), [projectKey(p)]: true });
}

/** New permission string with the project revoked (only when the user had a key for it), or null when unchanged. */
export function withRevoke(raw, p) {
  const perms = parsePermissions(raw);
  const key = projectKey(p);
  if (!Object.hasOwn(perms, key)) return null;
  return JSON.stringify({ ...perms, [key]: false });
}
