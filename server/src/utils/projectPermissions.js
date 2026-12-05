/**
 * Legacy `users.project_permission`: a JSON string keyed by the LEGACY (MySQL) project id,
 * e.g. '{"image":false,"text":false,"14":true}'. true = the user may work on that project.
 * Kept in the same format so the live site and the converter stay in sync.
 */
export function parsePermissions(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

/** Legacy project ids the user has been granted (numeric keys set to true). */
export function grantedProjectIds(raw) {
  return Object.entries(parsePermissions(raw))
    .filter(([k, v]) => v === true && /^\d+$/.test(k))
    .map(([k]) => Number(k));
}

/** New permission string with `legacyId` granted (other keys untouched). */
export function withGrant(raw, legacyId) {
  return JSON.stringify({ ...parsePermissions(raw), [String(legacyId)]: true });
}
