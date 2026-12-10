/** Shared bits of the Read Aloud work area pages. */
export const raUrl = (uniqueId) => `/account/work/read-aloud/${encodeURIComponent(uniqueId)}`;
export const batchUrl = (uniqueId, batchId) => `${raUrl(uniqueId)}/batches/${batchId}`;
export const STATE_TONE = { review: 'amber', accepted: 'green', rejected: 'red' };
export const STATE_LABEL = { review: 'In review', accepted: 'Accepted', rejected: 'Record again' };
export const BATCH_TONE = { active: 'blue', 'In QC': 'amber', complete: 'green', paid: 'green', frozen: 'gray' };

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
