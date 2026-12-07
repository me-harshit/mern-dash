/** Calendar maths in a user's timezone (admin dashboards: "this month", charts by month/day). */

export const tzOf = (user) => {
  const tz = user?.timezone;
  if (!tz) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
};

/** Offset (ms) of `tz` from UTC at `date`. */
function tzOffset(date, tz) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
      .formatToParts(date)
      .filter((p) => p.type !== 'literal')
      .map((p) => [p.type, Number(p.value)]),
  );
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Midnight on the 1st of (year, month 1-12) in `tz`, as a Date. Month may overflow (13 → next January). */
export function monthStart(year, month, tz) {
  const guess = new Date(Date.UTC(year, month - 1, 1));
  const first = new Date(guess.getTime() - tzOffset(guess, tz));
  return new Date(guess.getTime() - tzOffset(first, tz));
}

/** Current year/month in `tz`. */
export function nowIn(tz) {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' }).format(new Date()).split('-');
  return { year: Number(y), month: Number(m) };
}

/** Year of `date` in `tz`. */
export const yearIn = (date, tz) => Number(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric' }).format(date));

/** Midnight today in `tz`. */
export function todayStart(tz) {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date())
    .split('-')
    .map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d));
  const first = new Date(guess.getTime() - tzOffset(guess, tz));
  return new Date(guess.getTime() - tzOffset(first, tz));
}

/** Years from now back to the first registration (for year pickers). */
export async function registrationYears(User, tz) {
  const now = nowIn(tz);
  const first = await User.findOne({ createdAt: { $ne: null } }, { createdAt: 1 }).sort({ createdAt: 1 }).lean();
  const firstYear = first ? yearIn(first.createdAt, tz) : now.year;
  const years = [];
  for (let y = now.year; y >= Math.min(firstYear, now.year); y--) years.push(y);
  return years;
}

/** Midnight of 'YYYY-MM-DD' in `tz` (null when the text isn't a date); `plusDays` 1 = the next midnight (end of an inclusive range). */
export function dayStart(text, tz, plusDays = 0) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || ''));
  if (!m) return null;
  const guess = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + plusDays));
  if (Number.isNaN(guess.getTime())) return null;
  const first = new Date(guess.getTime() - tzOffset(guess, tz));
  return new Date(guess.getTime() - tzOffset(first, tz));
}
