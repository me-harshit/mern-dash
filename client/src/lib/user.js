// Formatting helpers matching the legacy Laravel views.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Carbon 'd F Y' → "05 March 2024". Legacy dates were stored as wall-clock values, so read them in UTC.
export function formatDateDFY(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

// Carbon diffForHumans() → "3 days ago"
export function diffForHumans(value) {
  if (!value) return '';
  const secs = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  const units = [
    ['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1],
  ];
  const abs = Math.abs(secs);
  for (const [name, size] of units) {
    if (abs >= size || name === 'second') {
      const n = Math.max(1, Math.floor(abs / size));
      return `${n} ${name}${n === 1 ? '' : 's'} ${secs >= 0 ? 'ago' : 'from now'}`;
    }
  }
  return '';
}

export const ucfirst = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');

// "1234.5" + {symbol:'$'} → "$1,235"
export const money = (n, currency) => `${currency?.symbol ?? '$'}${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
