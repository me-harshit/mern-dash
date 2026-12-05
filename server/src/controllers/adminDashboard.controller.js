import { User } from '../models/User.js';
import { Support } from '../models/Support.js';
import { Payout } from '../models/Referral.js';
import { Project, ProjectApplication } from '../models/Project.js';
import { asyncHandler } from '../utils/ApiError.js';

/**
 * GET /api/admin/dashboard?year=YYYY — port of legacy Admin/AdminDashboardController@index.
 *
 * Kept from legacy: new users (this month / last month / this year), project permission requests,
 * registrations per month (chart, year picker) and per day of the current month, latest registrations,
 * latest permission requests, latest support requests.
 * Changed:
 *  - "last month" is the real previous month (legacy used the current year, so January compared with December
 *    of the same year — always 0);
 *  - months/days follow the admin's timezone (legacy: server time);
 *  - income / spending / transactions are left out: legacy `payments` is empty in the live data and spending
 *    was the dropped text-to-speech SaaS. Payout requests (real money owed to users) take their place;
 *  - open support tickets are a KPI;
 *  - the per-project charts (rejection remarks, top performer, top QA) wait for the project modules.
 */

const tzOf = (user) => {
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
function monthStart(year, month, tz) {
  const guess = new Date(Date.UTC(year, month - 1, 1));
  const first = new Date(guess.getTime() - tzOffset(guess, tz));
  return new Date(guess.getTime() - tzOffset(first, tz));
}

/** Current year/month in `tz`. */
function nowIn(tz) {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' }).format(new Date()).split('-');
  return { year: Number(y), month: Number(m) };
}

const range = (from, to) => ({ $gte: from, $lt: to });
const PENDING = /^pending$/i;
const OPEN_TICKETS = ['Open', 'Pending'];

const userCard = (u) =>
  u && {
    id: String(u._id),
    name: u.name,
    email: u.email,
    profilePhotoPath: u.profilePhotoPath || null,
  };

export const dashboard = asyncHandler(async (req, res) => {
  const tz = tzOf(req.user);
  const now = nowIn(tz);
  const thisMonth = monthStart(now.year, now.month, tz);
  const nextMonth = monthStart(now.year, now.month + 1, tz);
  const lastMonth = monthStart(now.year, now.month - 1, tz);
  const thisYear = monthStart(now.year, 1, tz);
  const nextYear = monthStart(now.year + 1, 1, tz);

  const first = await User.findOne({ createdAt: { $ne: null } }, { createdAt: 1 }).sort({ createdAt: 1 }).lean();
  const firstYear = first ? Number(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric' }).format(first.createdAt)) : now.year;
  const years = [];
  for (let y = now.year; y >= Math.min(firstYear, now.year); y--) years.push(y);
  const year = years.includes(Number(req.query.year)) ? Number(req.query.year) : now.year;
  const chartFrom = monthStart(year, 1, tz);
  const chartTo = monthStart(year + 1, 1, tz);

  const [
    usersThisMonth,
    usersLastMonth,
    usersThisYear,
    usersTotal,
    pendingPermissions,
    permissionsThisMonth,
    permissionsLastMonth,
    openTickets,
    ticketsThisMonth,
    payoutAgg,
    byMonth,
    byDay,
    latestUsers,
    latestApplications,
    latestTickets,
    latestPayouts,
  ] = await Promise.all([
    User.countDocuments({ createdAt: range(thisMonth, nextMonth) }),
    User.countDocuments({ createdAt: range(lastMonth, thisMonth) }),
    User.countDocuments({ createdAt: range(thisYear, nextYear) }),
    User.estimatedDocumentCount(),
    ProjectApplication.countDocuments({ status: PENDING }),
    ProjectApplication.countDocuments({ createdAt: range(thisMonth, nextMonth) }),
    ProjectApplication.countDocuments({ createdAt: range(lastMonth, thisMonth) }),
    Support.countDocuments({ status: { $in: OPEN_TICKETS } }),
    Support.countDocuments({ createdAt: range(thisMonth, nextMonth) }),
    Payout.aggregate([{ $match: { status: 'processing' } }, { $group: { _id: null, n: { $sum: 1 }, total: { $sum: '$total' } } }]),
    User.aggregate([
      { $match: { createdAt: range(chartFrom, chartTo) } },
      { $group: { _id: { $month: { date: '$createdAt', timezone: tz } }, n: { $sum: 1 } } },
    ]),
    User.aggregate([
      { $match: { createdAt: range(thisMonth, nextMonth) } },
      { $group: { _id: { $dayOfMonth: { date: '$createdAt', timezone: tz } }, n: { $sum: 1 } } },
    ]),
    User.find({}, { name: 1, email: 1, group: 1, status: 1, profilePhotoPath: 1, createdAt: 1 }).sort({ createdAt: -1 }).limit(5).lean(),
    ProjectApplication.find({}, { userId: 1, projectId: 1, status: 1, createdAt: 1 }).sort({ createdAt: -1 }).limit(5).lean(),
    Support.find({}, { userId: 1, ticketId: 1, category: 1, priority: 1, status: 1, subject: 1, createdAt: 1 }).sort({ createdAt: -1 }).limit(5).lean(),
    Payout.find({}, { userId: 1, requestId: 1, total: 1, gateway: 1, status: 1, createdAt: 1 }).sort({ createdAt: -1 }).limit(5).lean(),
  ]);

  // people + projects referenced by the latest lists
  const userIds = [...latestApplications, ...latestTickets, ...latestPayouts].map((d) => d.userId).filter(Boolean);
  const projectIds = latestApplications.map((d) => d.projectId).filter(Boolean);
  const [people, projects] = await Promise.all([
    User.find({ _id: { $in: userIds } }, { name: 1, email: 1, profilePhotoPath: 1 }).lean(),
    Project.find({ _id: { $in: projectIds } }, { name: 1, uniqueId: 1 }).lean(),
  ]);
  const person = new Map(people.map((u) => [String(u._id), userCard(u)]));
  const project = new Map(projects.map((p) => [String(p._id), { id: String(p._id), name: p.name, uniqueId: p.uniqueId }]));

  const daysInMonth = new Date(Date.UTC(now.year, now.month, 0)).getUTCDate();
  const monthly = Array.from({ length: 12 }, (_, i) => byMonth.find((r) => r._id === i + 1)?.n || 0);
  const daily = Array.from({ length: daysInMonth }, (_, i) => byDay.find((r) => r._id === i + 1)?.n || 0);

  res.json({
    timezone: tz,
    today: now,
    year,
    years,
    kpis: {
      users: { thisMonth: usersThisMonth, lastMonth: usersLastMonth, thisYear: usersThisYear, total: usersTotal },
      permissions: { pending: pendingPermissions, thisMonth: permissionsThisMonth, lastMonth: permissionsLastMonth },
      support: { open: openTickets, thisMonth: ticketsThisMonth },
      payouts: { pending: payoutAgg[0]?.n || 0, amount: payoutAgg[0]?.total || 0 },
    },
    charts: { monthly, daily },
    latest: {
      users: latestUsers.map((u) => ({ ...userCard(u), group: u.group || null, status: u.status || null, createdAt: u.createdAt })),
      permissions: latestApplications.map((a) => ({
        id: String(a._id),
        user: person.get(String(a.userId)) || null,
        project: project.get(String(a.projectId)) || null,
        status: a.status,
        createdAt: a.createdAt,
      })),
      support: latestTickets.map((t) => ({
        id: String(t._id),
        ticketId: t.ticketId,
        subject: t.subject || null,
        category: t.category || null,
        priority: t.priority || null,
        status: t.status,
        user: person.get(String(t.userId)) || null,
        createdAt: t.createdAt,
      })),
      payouts: latestPayouts.map((p) => ({
        id: String(p._id),
        requestId: p.requestId,
        total: p.total,
        gateway: p.gateway || null,
        status: p.status,
        user: person.get(String(p.userId)) || null,
        createdAt: p.createdAt,
      })),
    },
  });
});
