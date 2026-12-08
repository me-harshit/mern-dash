/** Shared bits of the Collection work area pages. */
export const MEDIA_ICON = { image: 'fa-image', video: 'fa-video', audio: 'fa-waveform-lines', document: 'fa-file-lines' };
export const MEDIA_PLURAL = { image: 'images', video: 'videos', audio: 'audio files', document: 'documents' };
export const FILE_TONE = { review: 'amber', accepted: 'green', rejected: 'red', discarded: 'gray' };
export const FOLDER_TONE = { in_progress: 'blue', 'In QC': 'amber', complete: 'green', paid: 'green', active: 'green', frozen: 'gray' };

/** "$12.00" — folder prices are USD. */
export const usd = (n) => `$${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The price chip on a worker's folder: "Paid $12.00", "$12.00 per folder", or nothing when no price is set. */
export function priceChip(price) {
  if (!price || price.amount == null) return price?.paid ? { text: 'Paid', tone: 'green' } : null;
  return price.paid ? { text: `Paid ${usd(price.amount)}`, tone: 'green' } : { text: usd(price.amount), tone: 'blue' };
}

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

/** How far a folder is: towards its minimum when it has one, else towards its maximum. */
export function folderProgress(f) {
  const done = f.counts.accepted + f.counts.review;
  const target = f.rules.minFiles || (f.rules.maxFiles < 10000 ? f.rules.maxFiles : 0);
  return { done, target, pct: target ? Math.min(100, Math.round((done / target) * 100)) : done ? 100 : 0 };
}
