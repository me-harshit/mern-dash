/** Shared bits of the Collection work area pages. */
export const MEDIA_ICON = { image: 'fa-image', video: 'fa-video', audio: 'fa-waveform-lines', document: 'fa-file-lines' };
export const MEDIA_PLURAL = { image: 'images', video: 'videos', audio: 'audio files', document: 'documents' };
export const FILE_TONE = { review: 'amber', accepted: 'green', rejected: 'red', discarded: 'gray' };
export const FOLDER_TONE = { in_progress: 'blue', 'In QC': 'amber', complete: 'green', paid: 'green', active: 'green', frozen: 'gray' };

/** "$12.00" — folder prices are USD. */
export const usd = (n) => `$${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * The price chip on a worker's folder: "Paid $12.00", "$12.00 per folder", or nothing when no price is set.
 * Per-file projects: "$3.00 to be paid" for accepted files not paid yet, else "Paid $5.25" (the prices are on the sub-folders).
 */
export function priceChip(price) {
  if (price?.unit === 'file') {
    if (price.owedFiles > 0 && price.owed > 0) return { text: `${usd(price.owed)} to be paid`, tone: 'blue', title: `${price.owedFiles} accepted file${price.owedFiles === 1 ? '' : 's'} waiting for payment` };
    return price.paidFiles > 0 ? { text: `Paid ${usd(price.paidAmount)}`, tone: 'green', title: `${price.paidFiles} file${price.paidFiles === 1 ? '' : 's'} paid` } : null;
  }
  if (!price || price.amount == null) return price?.paid ? { text: 'Paid', tone: 'green' } : null;
  return price.paid ? { text: `Paid ${usd(price.amount)}`, tone: 'green' } : { text: usd(price.amount), tone: 'blue' };
}

/** "$0.50 per file" or "$0.50–$2.00 per file" from the project's prices per file. */
export const filePriceText = (prices) => (!prices?.length ? null : prices.length === 1 ? usd(prices[0]) : `${usd(prices[0])}–${usd(prices[prices.length - 1])}`);

export const workUrl = (uniqueId) => `/account/work/collection/${encodeURIComponent(uniqueId)}`;
export const folderUrl = (uniqueId, folderId) => `${workUrl(uniqueId)}/folders/${folderId}`;

/** "Images or videos · 1–3 files · up to 20 MB each" */
export function rulesLine(rules) {
  const media = rules.media.map((m) => MEDIA_PLURAL[m] || m);
  const what = media.join(' or ');
  const max = rules.maxFiles >= 10000 ? null : rules.maxFiles;
  const count =
    rules.minFiles && max
      ? rules.minFiles === max
        ? `${max} file${max === 1 ? '' : 's'}`
        : `${rules.minFiles}–${max} files`
      : max
        ? `up to ${max} file${max === 1 ? '' : 's'}`
        : rules.minFiles
          ? `at least ${rules.minFiles} file${rules.minFiles === 1 ? '' : 's'}`
          : null;
  return [what.charAt(0).toUpperCase() + what.slice(1), count, `up to ${rules.maxSizeMb >= 1024 ? `${+(rules.maxSizeMb / 1024).toFixed(1)} GB` : `${rules.maxSizeMb} MB`} each`].filter(Boolean).join(' · ');
}

/** Files that count towards the folder's maximum (everything but rejected / discarded). */
export const liveCount = (c) => c.total - c.rejected - c.discarded;

/**
 * How far a set is (server: each sub-folder towards its minimum, else its maximum, summed). Per-file projects have no target:
 * a set stays open, so only the file count is shown (bar: false).
 */
export function folderProgress(f) {
  const { done, target } = f.progress;
  if (f.price?.unit === 'file') return { done, target: 0, pct: 0, bar: false };
  return { done, target, pct: target ? Math.min(100, Math.round((done / target) * 100)) : done ? 100 : 0, bar: true };
}

/** One sub-folder's progress, the same rule. */
export function partProgress(part) {
  const done = part.counts.accepted + part.counts.review;
  const target = part.rules.minFiles || (part.rules.maxFiles < 10000 ? part.rules.maxFiles : 0);
  return { done, target };
}

/** A plain set (no sub-folders) = its one implicit part. */
export const isPlain = (f) => f.parts.length === 1 && !f.parts[0].name;

/** Card line under a set's name: its rules when plain, else its sub-folders. */
export function setSummary(f) {
  if (isPlain(f)) return rulesLine(f.parts[0].rules);
  const names = f.parts.map((x) => x.name);
  return `${names.length} sub-folder${names.length === 1 ? '' : 's'}: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` +${names.length - 3}` : ''}`;
}
