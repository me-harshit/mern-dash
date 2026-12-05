import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { BarChart, Card, Select, SkeletonText, StatCard, apiErrorMessages } from '../../../components/ui/index.js';
import { STATUS_LABELS, groupLabel } from './shared.js';

/**
 * /admin/accounts/dashboard — legacy admin/users/dashboard.blade.php ("User Dashboard"):
 * totals, users online / seen today, registrations by month, users by group, status and country.
 * Legacy TTS characters/minutes usage widgets are dropped with the TTS SaaS.
 */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const n = (v) => Number(v || 0).toLocaleString();

export default function UserOverview() {
  const [year, setYear] = useState(null);
  const [res, setRes] = useState({ year: undefined, data: null, error: null }); // year = the request it answers
  const loading = res.year !== year;
  const { data, error } = res;

  useEffect(() => {
    let alive = true;
    api
      .get('/admin/users/overview', { params: year ? { year } : {} })
      .then((r) => alive && setRes({ year, data: r.data, error: null }))
      .catch((err) => alive && setRes((s) => ({ ...s, year, error: apiErrorMessages(err)[0] })));
    return () => {
      alive = false;
    };
  }, [year]);

  const chart = useMemo(
    () => (data ? data.monthly.map((v, i) => ({ key: i + 1, label: MONTHS[i].slice(0, 3), title: `${MONTHS[i]} ${data.year}`, value: v })) : []),
    [data]
  );
  const t = data?.totals;
  const first = loading && !data;

  return (
    <>
      <PageHeader title="User Dashboard" icon="fa-solid fa-chart-pie" crumbs={[{ label: 'User Management' }, { label: 'User Dashboard' }]} />
      {error && <div className="alert alert-danger">{error}</div>}

      <div className="row dm-eq">
        <StatCard col="col-6 col-xl-3" index={0} icon="fa-regular fa-users" title="Total users" value={t?.total} note={t && `${n(t.verified)} with a verified email`} to="/admin/accounts/list" loading={first} />
        <StatCard col="col-6 col-xl-3" index={1} tone="green" icon="fa-regular fa-signal-stream" title="Online now" value={t?.online} note="Active in the last 5 minutes" loading={first} />
        <StatCard col="col-6 col-xl-3" index={2} tone="amber" icon="fa-regular fa-calendar-day" title="Seen today" value={t?.today} note="Signed in or active today" to="/admin/accounts/activity" loading={first} />
        <StatCard col="col-6 col-xl-3" index={3} tone="pink" icon="fa-regular fa-star" title="Subscribers" value={t?.subscribers} note="Users in the Subscriber group" loading={first} />
      </div>

      <div className="row dm-eq">
        <div className="col-xl-8">
          <Card
            title="Registrations by month"
            actions={
              data?.years?.length > 0 && (
                <div className="dm-chart-year">
                  <Select id="ud-year" value={data.year} onChange={(v) => setYear(Number(v))} options={data.years.map((y) => ({ value: y, label: String(y) }))} />
                </div>
              )
            }
          >
            <div className={`dm-chart-body${loading ? ' is-loading' : ''}`}>
              {first ? <SkeletonText lines={6} /> : <BarChart key={data?.year} data={chart} unit="users" label={`New users per month in ${data?.year}`} />}
            </div>
          </Card>
        </div>
        <div className="col-xl-4">
          <Card title="Users by group">
            {first ? <SkeletonText lines={6} /> : <RankList rows={data.groups.map((g) => ({ key: g.key, label: g.key === 'none' ? 'No group' : groupLabel(g.key), value: g.count, to: g.key !== 'none' ? `/admin/accounts/list?group=${g.key}` : null }))} />}
          </Card>
        </div>
      </div>

      <div className="row dm-eq">
        <div className="col-xl-4">
          <Card title="Users by status">
            {first ? <SkeletonText lines={4} /> : <RankList rows={data.statuses.map((s) => ({ key: s.key, label: s.key === 'none' ? 'No status' : STATUS_LABELS[s.key] || s.key, value: s.count }))} />}
          </Card>
        </div>
        <div className="col-xl-8">
          <Card title="Top countries" actions={data?.noCountry ? <span className="fs-12 text-muted">{n(data.noCountry)} without a country</span> : null}>
            {first ? <SkeletonText lines={8} /> : <RankList columns rows={data.countries.map((c) => ({ key: c.country, label: c.country, value: c.count }))} />}
          </Card>
        </div>
      </div>
    </>
  );
}

/** Ranked list with an inline bar per row (single series → one hue, values always printed). */
function RankList({ rows, columns }) {
  if (!rows.length) return <p className="text-muted fs-13 mb-0">No data</p>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ol className={`dm-rank${columns ? ' dm-rank-cols' : ''}`}>
      {rows.map((r) => (
        <li key={r.key}>
          <span className="dm-rank-label">{r.to ? <Link to={r.to}>{r.label}</Link> : r.label}</span>
          <span className="dm-rank-value">{n(r.value)}</span>
          <span className="dm-rank-track" aria-hidden="true">
            <span className="dm-rank-bar" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
          </span>
        </li>
      ))}
    </ol>
  );
}
