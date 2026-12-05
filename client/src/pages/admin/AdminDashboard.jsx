import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import PageHeader from '../../components/PageHeader.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { api } from '../../lib/api.js';
import { diffForHumans, money, ucfirst } from '../../lib/user.js';
import {
  Avatar,
  BarChart,
  Button,
  Select,
  SegmentedControl,
  Skeleton,
  SkeletonText,
  StatCard,
  StatusPill,
  apiErrorMessages,
  formatDateTime,
} from '../../components/ui/index.js';

/**
 * /admin/dashboard — 2026 redesign of legacy admin/dashboard/index.blade.php (route admin.dashboard).
 * Same figures as legacy: new users (month / last month / year), project permission requests, registrations
 * per month (year picker) and per day of this month, latest registrations / permission requests / support
 * requests. Open support tickets and payout requests replace legacy income/spending/transactions (no payments
 * in the live data; spending was the dropped text-to-speech SaaS). Per-project charts come with the project modules.
 */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const n = (v) => Number(v || 0).toLocaleString('en-US');

export default function AdminDashboard() {
  const { user } = useAuth();
  const [year, setYear] = useState(null);
  const [state, setState] = useState({ key: undefined, data: null, error: null });
  const [range, setRange] = useState('year');

  useEffect(() => {
    let alive = true;
    api
      .get('/admin/dashboard', { params: year ? { year } : {} })
      .then((r) => alive && setState({ key: year, data: r.data, error: null }))
      .catch((err) => alive && setState((s) => ({ ...s, key: year, error: apiErrorMessages(err)[0] })));
    return () => {
      alive = false;
    };
  }, [year]);

  const { data, error } = state;
  const loading = !data;
  const chartLoading = state.key !== year;
  const k = data?.kpis;

  const chart = useMemo(() => {
    if (!data) return [];
    if (range === 'month') {
      const m = MONTHS[data.today.month - 1];
      return data.charts.daily.map((v, i) => ({ key: i + 1, label: String(i + 1), title: `${i + 1} ${m} ${data.today.year}`, value: v }));
    }
    return data.charts.monthly.map((v, i) => ({ key: i + 1, label: MONTHS[i].slice(0, 3), title: `${MONTHS[i]} ${data.year}`, value: v }));
  }, [data, range]);
  const chartTotal = chart.reduce((s, d) => s + d.value, 0);
  const chartCaption = data
    ? range === 'month'
      ? `${n(chartTotal)} in ${MONTHS[data.today.month - 1]} ${data.today.year}`
      : `${n(chartTotal)} in ${data.year}`
    : '';

  // "248 last month (−96%)"
  const vsLast = (cur, prev) => {
    if (!prev) return `${n(prev)} last month`;
    const pct = Math.round(((cur - prev) / prev) * 100);
    return `${n(prev)} last month (${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%)`;
  };

  return (
    <>
      <PageHeader
        title="Admin Dashboard"
        crumbs={[{ label: 'Dashboard' }]}
        actions={
          <Button variant="cancel" to="/account/dashboard" icon="fa-regular fa-user">
            My account
          </Button>
        }
      />

      {error && !data && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="row dm-eq">
        <StatCard
          col="col-6 col-xl-3"
          index={0}
          icon="fa-regular fa-user-plus"
          title="New users this month"
          value={k?.users.thisMonth}
          note={k && vsLast(k.users.thisMonth, k.users.lastMonth)}
          to="/admin/accounts/list"
          loading={loading}
        />
        <StatCard
          col="col-6 col-xl-3"
          index={1}
          tone="pink"
          icon="fa-regular fa-shield-check"
          title="Pending project permissions"
          value={k?.permissions.pending}
          note={k && `${n(k.permissions.thisMonth)} new this month · ${n(k.permissions.lastMonth)} last month`}
          to="/admin/user-projects-permission-request"
          loading={loading}
        />
        <StatCard
          col="col-6 col-xl-3"
          index={2}
          tone="amber"
          icon="fa-regular fa-headset"
          title="Open support tickets"
          value={k?.support.open}
          note={k && `${n(k.support.thisMonth)} new this month`}
          to="/admin/support"
          loading={loading}
        />
        <StatCard
          col="col-6 col-xl-3"
          index={3}
          tone="green"
          icon="fa-regular fa-money-bill-transfer"
          title="Payout requests to process"
          value={k?.payouts.pending}
          note={k && `${money(k.payouts.amount)} requested`}
          to="/admin/referral/payouts"
          loading={loading}
        />
      </div>

      <div className="row dm-eq">
        <div className="col-xl-8">
          <section className="card dm-rise" style={{ '--i': 4 }}>
            <div className="card-body">
              <div className="dm-chart-head">
                <div>
                  <h2 className="card-title mb-1">New registrations</h2>
                  <p className="dm-muted mb-0">{loading ? <Skeleton width={140} height={14} /> : chartCaption}</p>
                </div>
                <div className="dm-chart-controls">
                  <SegmentedControl
                    label="Chart range"
                    value={range}
                    onChange={setRange}
                    options={[
                      { value: 'year', label: 'By month' },
                      { value: 'month', label: 'This month' },
                    ]}
                  />
                  {range === 'year' && data && (
                    <div className="dm-chart-year">
                      <Select id="dash-year" value={data.year} onChange={(v) => setYear(Number(v))} options={data.years.map((y) => ({ value: y, label: String(y) }))} />
                    </div>
                  )}
                </div>
              </div>
              <div className={`dm-chart-body${chartLoading ? ' is-loading' : ''}`}>
                {loading ? (
                  <Skeleton height={240} />
                ) : (
                  <BarChart
                    key={range}
                    data={chart}
                    unit="users"
                    label={`New registrations ${range === 'month' ? 'per day' : 'per month'}, ${chartCaption}`}
                  />
                )}
              </div>
            </div>
          </section>
        </div>
        <div className="col-xl-4">
          <section className="card dm-rise" style={{ '--i': 5 }}>
            <div className="card-body">
              <h2 className="card-title">Users at a glance</h2>
              {loading ? (
                <SkeletonText lines={4} />
              ) : (
                <dl className="dm-glance">
                  <div>
                    <dt>All users</dt>
                    <dd>{n(k.users.total)}</dd>
                  </div>
                  <div>
                    <dt>Joined in {data.today.year}</dt>
                    <dd>{n(k.users.thisYear)}</dd>
                  </div>
                  <div>
                    <dt>Joined this month</dt>
                    <dd>{n(k.users.thisMonth)}</dd>
                  </div>
                  <div>
                    <dt>Joined last month</dt>
                    <dd>{n(k.users.lastMonth)}</dd>
                  </div>
                </dl>
              )}
              <p className="dm-muted mb-0 mt-3" style={{ fontSize: 12 }}>
                Months and days follow your timezone{data ? ` (${data.timezone})` : ''}.
              </p>
            </div>
          </section>
        </div>
      </div>

      <div className="row dm-eq">
        <Feed
          index={6}
          title="Latest registrations"
          icon="fa-regular fa-user-plus"
          to="/admin/accounts/list"
          allLabel="All users"
          loading={loading}
          items={data?.latest.users}
          empty="No users yet."
          render={(u) => (
            <>
              <Avatar user={u} size={36} />
              <div className="dm-feed-main">
                <span className="dm-feed-title">{u.name || u.email}</span>
                <span className="dm-feed-sub">{u.email}</span>
              </div>
              <div className="dm-feed-side">
                <span className="dm-feed-pills">
                  {u.group && <StatusPill tone="blue">{ucfirst(u.group.replace('_', ' '))}</StatusPill>}
                  <StatusPill value={u.status || 'pending'} dot>
                    {ucfirst(u.status || 'pending')}
                  </StatusPill>
                </span>
                <Time value={u.createdAt} tz={user?.timezone} />
              </div>
            </>
          )}
        />
        <Feed
          index={7}
          title="Recent project permission requests"
          icon="fa-regular fa-shield-check"
          to="/admin/user-projects-permission-request"
          allLabel="All requests"
          loading={loading}
          items={data?.latest.permissions}
          empty="No permission requests."
          render={(a) => (
            <>
              <Avatar user={a.user || {}} size={36} />
              <div className="dm-feed-main">
                <span className="dm-feed-title">{a.user?.name || 'Deleted user'}</span>
                <span className="dm-feed-sub">{a.project?.name || 'Deleted project'}</span>
              </div>
              <div className="dm-feed-side">
                <StatusPill value={a.status} dot>
                  {ucfirst(String(a.status).toLowerCase())}
                </StatusPill>
                <Time value={a.createdAt} tz={user?.timezone} />
              </div>
            </>
          )}
        />
        <Feed
          index={8}
          title="Latest support requests"
          icon="fa-regular fa-headset"
          to="/admin/support"
          allLabel="All requests"
          loading={loading}
          items={data?.latest.support}
          empty="No support requests."
          render={(t) => (
            <>
              <span className="dm-tile dm-tone-amber dm-feed-tile" aria-hidden="true">
                <i className="fa-regular fa-ticket" />
              </span>
              <div className="dm-feed-main">
                <span className="dm-feed-title">{t.subject || t.category || 'Support request'}</span>
                <span className="dm-feed-sub">
                  #{t.ticketId} · {t.user?.name || 'Deleted user'}
                  {t.category ? ` · ${t.category}` : ''}
                </span>
              </div>
              <div className="dm-feed-side">
                <span className="dm-feed-pills">
                  {t.priority && <StatusPill value={t.priority}>{t.priority}</StatusPill>}
                  <StatusPill value={t.status} dot>
                    {t.status}
                  </StatusPill>
                </span>
                <Time value={t.createdAt} tz={user?.timezone} />
              </div>
            </>
          )}
        />
        <Feed
          index={9}
          title="Latest payout requests"
          icon="fa-regular fa-money-bill-transfer"
          to="/admin/referral/payouts"
          allLabel="All payouts"
          loading={loading}
          items={data?.latest.payouts}
          empty="No payout requests."
          render={(p) => (
            <>
              <Avatar user={p.user || {}} size={36} />
              <div className="dm-feed-main">
                <span className="dm-feed-title">
                  {money(p.total)} <span className="dm-feed-muted">via {p.gateway || '—'}</span>
                </span>
                <span className="dm-feed-sub">
                  {p.user?.name || 'Deleted user'} · #{p.requestId}
                </span>
              </div>
              <div className="dm-feed-side">
                <StatusPill value={p.status} dot>
                  {ucfirst(p.status)}
                </StatusPill>
                <Time value={p.createdAt} tz={user?.timezone} />
              </div>
            </>
          )}
        />
      </div>
    </>
  );
}

function Time({ value, tz }) {
  return (
    <time className="dm-feed-time" dateTime={value} title={formatDateTime(value, tz)}>
      {diffForHumans(value)}
    </time>
  );
}

/** Card with the 5 latest records of one kind + a "View all" link (legacy dashboard tables). */
function Feed({ title, icon, to, allLabel, items, loading, empty, render, index }) {
  return (
    <div className="col-xl-6">
      <section className="card dm-rise dm-feed-card" style={{ '--i': index }}>
        <div className="card-header">
          <h2 className="card-title">
            <i className={`${icon} dm-feed-icon`} aria-hidden="true" />
            {title}
          </h2>
          <Link className="dm-feed-all" to={to}>
            {allLabel} <i className="fa-solid fa-arrow-right" aria-hidden="true" />
          </Link>
        </div>
        <div className="card-body pt-0 pb-2">
          {loading ? (
            <div className="py-3">
              <SkeletonText lines={5} />
            </div>
          ) : items?.length ? (
            <ul className="dm-feed">
              {items.map((it) => (
                <li key={it.id}>{render(it)}</li>
              ))}
            </ul>
          ) : (
            <div className="dm-empty" style={{ padding: '28px 16px' }}>
              <span className="dm-empty-icon">
                <i className={icon} aria-hidden="true" />
              </span>
              <strong>{empty}</strong>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
