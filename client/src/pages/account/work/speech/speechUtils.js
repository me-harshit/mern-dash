/** Shared bits of the Speech work area (was Read Aloud). */
export const speechUrl = (uniqueId) => `/account/work/speech/${encodeURIComponent(uniqueId)}`;
export const STATE_TONE = { todo: 'blue', review: 'amber', accepted: 'green', rejected: 'red' };
export const STATE_LABEL = { todo: 'To record', review: 'In review', accepted: 'Accepted', rejected: 'Record again' };
export const STATE_ICON = { todo: 'fa-circle', review: 'fa-hourglass-half', accepted: 'fa-check', rejected: 'fa-rotate-right' };

/** "2–30 seconds", "at least 2 seconds", "any length" */
export function lengthRule(s) {
  if (s.minSeconds && s.maxSeconds) return `${s.minSeconds}–${s.maxSeconds} seconds`;
  if (s.maxSeconds) return `up to ${s.maxSeconds} seconds`;
  if (s.minSeconds) return `at least ${s.minSeconds} second${s.minSeconds === 1 ? '' : 's'}`;
  return 'any length';
}

/** "1 h 05 min", "12 min 30 s", "45 s" — accepted audio time */
export function audioTime(sec) {
  const t = Math.round(Number(sec) || 0);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  if (h) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m) return `${m} min ${String(s).padStart(2, '0')} s`;
  return `${s} s`;
}
