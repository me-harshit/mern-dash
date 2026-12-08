import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import UserCell from '../UserCell.jsx';
import { apiErrorMessages, Avatar, Button, Card, DataTable, EmptyState, formatDateTime, SegmentedControl, StatCard, StatusPill, useServerTable } from '../../../components/ui/index.js';
import { AREAS, contributorUrl } from '../../review/collection/reviewUtils.js';
import { usd } from '../../account/work/collection/collectionUtils.js';
import { DateRange, ExportButton, ReviewBar, ReviewLegend } from './ReportParts.jsx';
import { cleanParams, fmtHours, fmtNum, fmtPct } from './reportUtils.js';

/**
 * /admin/projects/:id/report — one project's report: applicant funnel + upload / review figures, then three tables:
 * Workers (files and acceptance per worker), QC users (folders, decisions, average time from upload to decision) and
 * Folders (legacy Admin\ReportController folder report, every media type; "reviewed %" instead of legacy's mislabelled
 * "QA %"). The date range lives in the URL (?from&to) so every tab and export uses the same one.
 */
const TABS = [
  ['workers', 'Workers'],
  ['qc', 'QC users'],
  ['folders', 'Folders'],
];

export default function ProjectReportDetail() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const range = cleanParams({ from: params.get('from') || '', to: params.get('to') || '' });
  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'workers';
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const rangeKey = `${range.from || ''}|${range.to || ''}`;

  useEffect(() => {
    let alive = true;
    const [from, to] = rangeKey.split('|');
    api.get(`/admin/reports/projects/${id}`, { params: cleanParams({ from, to }) }).then(
      (r) => alive && setData(r.data.project),
      (err) => alive && setError(apiErrorMessages(err)[0] || 'This report can’t be opened.')
    );
    return () => {
      alive = false;
    };
  }, [id, rangeKey]);

  const setQuery = (patch) => setParams(cleanParams({ tab: tab === 'workers' ? '' : tab, ...range, ...patch }), { replace: true });
  const p = data;

  if (error) {
    return (
      <>
        <PageHeader title="Project report" crumbs={[{ label: 'Projects', to: '/admin/projects' }, { label: 'Report', to: '/admin/projects/report' }]} />
        <Card>
          <EmptyState icon="fa-regular fa-chart-column" title="Not available" text={error} />
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={p ? p.name : 'Project report'}
        icon="fa-solid fa-chart-column"
        crumbs={[{ label: 'Projects', to: '/admin/projects' }, { label: 'Report', to: '/admin/projects/report' }, { label: p?.name || '…' }]}
        actions={
          <span className="dm-head-actions">
            <Button variant="light" to={`/admin/projects/${id}`} icon="fa-regular fa-circle-info">
              Project page
            </Button>
            {p?.hasWork && (
              <Button variant="light" to={`/admin/work/collection/${p.uniqueId || id}`} icon="fa-regular fa-list-check">
                Review uploads
              </Button>
            )}
          </span>
        }
      />
      {p && (
        <p className="dm-muted fs-13 mt-n2 mb-3">
          {p.typeLabel} · <StatusPill value={p.status}>{p.status}</StatusPill>
        </p>
      )}

      <Card bodyClassName="pt-3">
        <div className="dm-filter-row" role="group" aria-label="Dates">
          <DateRange from={range.from} to={range.to} onChange={setQuery} />
          {(range.from || range.to) && (
            <Button variant="light" size="sm" className="dm-filter-clear" onClick={() => setQuery({ from: '', to: '' })}>
              All time
            </Button>
          )}
        </div>
      </Card>

      <div className="row">
        <StatCard col="col-lg-3 col-6" icon="fa-regular fa-user-plus" title="Applicants" value={p?.applied} loading={!p} note={p ? `${p.approved} approved · ${p.rejected} rejected · ${p.waiting} waiting` : null} index={0} />
        <StatCard col="col-lg-3 col-6" tone="green" icon="fa-regular fa-user-check" title="Workers uploading" value={p?.workers ?? 0} format={(n) => (p?.hasWork ? fmtNum(Math.round(n)) : '—')} loading={!p} note={p?.hasWork ? `of ${fmtNum(p.approved)} approved applicant${p.approved === 1 ? '' : 's'}` : 'not tracked for this work type yet'} index={1} />
        <StatCard col="col-lg-3 col-6" tone="amber" icon="fa-regular fa-files" title="Files" value={p?.files ?? 0} format={(n) => (p?.hasWork ? fmtNum(Math.round(n)) : '—')} loading={!p} note={p?.hasWork ? `${fmtNum(p.review)} in review · ${p.foldersDone}/${p.folders} folders complete` : null} index={2} />
        <StatCard col="col-lg-3 col-6" tone="pink" icon="fa-regular fa-badge-check" title="Accepted" value={p?.acceptance ?? 0} format={(n) => (p?.acceptance == null ? '—' : `${Math.round(n * 10) / 10}%`)} loading={!p} note={p?.hasWork ? `${fmtNum(p.accepted)} accepted · ${fmtNum(p.rejectedFiles)} rejected` : null} index={3} />
      </div>

      {p?.money && (
        <div className="dm-money-strip" role="group" aria-label="Payments">
          <span>
            <i className="fa-regular fa-sack-dollar" aria-hidden="true" /> Paid <strong>{usd(p.money.paid)}</strong>
          </span>
          <span>
            Owed <strong>{usd(p.money.unpaid)}</strong> <small>complete, not paid yet</small>
          </span>
          {p.money.unpriced > 0 && (
            <span className="dm-tone-text-amber">
              {p.money.unpriced} complete folder{p.money.unpriced === 1 ? '' : 's'} without a price
            </span>
          )}
          {p.money.legacyPaid > 0 && (
            <span>
              <small>
                {p.money.legacyPaid} folder{p.money.legacyPaid === 1 ? '' : 's'} paid in legacy Dash (amount not recorded)
              </small>
            </span>
          )}
        </div>
      )}

      {p && !p.hasWork ? (
        <Card>
          <EmptyState icon="fa-regular fa-hourglass-half" title="Work figures come with this module" text={`${p.typeLabel} work isn’t built in the new Dash yet, so this report shows applicants only.`} />
        </Card>
      ) : (
        <Card>
          {p && <ReviewBar accepted={p.accepted} rejected={p.rejectedFiles} discarded={p.discarded} review={p.review} />}
          <ReviewLegend />
          <div className="dm-report-tabs">
            <SegmentedControl label="Report" scroll value={tab} onChange={(key) => setQuery({ tab: key === 'workers' ? '' : key })} options={TABS} />
          </div>
          <TabTable key={`${tab}|${rangeKey}`} id={id} tab={tab} range={range} projectId={p?.uniqueId || id} />
        </Card>
      )}
    </>
  );
}

/** A worker in a project: name → their uploads in this project (folders → files, like legacy); the small icon → profile. */
function WorkerCell({ user, projectId }) {
  if (!user) return <span className="text-muted">Deleted user</span>;
  return (
    <span className="dm-worker-cell">
      <Link to={contributorUrl(AREAS.admin, projectId, user.id)} className="dm-user-cell" title="Open their uploads">
        <Avatar user={user} size={34} />
        <span>
          <strong>{user.name || '—'}</strong>
          <small>{user.email}</small>
        </span>
      </Link>
      <Link to={`/admin/accounts/${user.id}/show`} className="dm-act" title="Profile" aria-label={`Profile of ${user.name}`}>
        <i className="fa-regular fa-id-badge" aria-hidden="true" />
      </Link>
    </span>
  );
}

function TabTable({ id, tab, range, projectId }) {
  const { user: me } = useAuth();
  const url = `/admin/reports/projects/${id}/${tab}`;
  const fetcher = useCallback((params) => api.get(url, { params: { ...params, ...range } }).then((r) => r.data), [url, range.from, range.to]); // eslint-disable-line react-hooks/exhaustive-deps -- range is rebuilt each render
  const table = useServerTable(fetcher, { sort: tab === 'workers' ? 'files' : 'review', dir: 'desc' });
  const when = (d) => (d ? formatDateTime(d, me?.timezone) : '—');
  const files = (r) => <ReviewBar compact accepted={r.accepted} rejected={r.rejected} discarded={r.discarded} review={r.review} />;

  const COLUMNS = {
    workers: [
      { key: 'name', label: 'Worker', sortable: true, render: (r) => <WorkerCell user={r.user} projectId={projectId} /> },
      { key: 'country', label: 'Country', sortable: true, render: (r) => r.country || <span className="text-muted">Unknown</span> },
      { key: 'lastSeen', label: 'Last seen', sortable: true, render: (r) => when(r.lastSeen) },
      {
        key: 'folders',
        label: 'Folders',
        sortable: true,
        className: 'dm-num',
        render: (r) =>
          r.folders ? (
            <Link to={contributorUrl(AREAS.admin, projectId, r.id)} title={`${r.foldersDone} complete · ${r.foldersWithQc} with a QC user`}>
              {r.folders}
            </Link>
          ) : (
            <span className="text-muted" title="Approved, hasn’t started yet">0</span>
          ),
      },
      { key: 'foldersWithQc', label: 'With QC', sortable: true, className: 'dm-num', render: (r) => `${r.foldersWithQc}/${r.folders}` },
      { key: 'paid', label: 'Paid', sortable: true, className: 'dm-num', render: (r) => (r.paid ? usd(r.paid) : <span className="text-muted">—</span>) },
      { key: 'unpaid', label: 'Owed', sortable: true, className: 'dm-num', render: (r) => (r.unpaid ? <strong>{usd(r.unpaid)}</strong> : <span className="text-muted">—</span>) },
      { key: 'files', label: 'Files', sortable: true, className: 'dm-num' },
      { key: 'review', label: 'Review progress', sortable: true, render: files },
      { key: 'acceptance', label: 'Accepted', sortable: true, className: 'dm-num', render: (r) => fmtPct(r.acceptance) },
      { key: 'last', label: 'Last upload', sortable: true, render: (r) => when(r.last) },
    ],
    qc: [
      { key: 'name', label: 'QC user', sortable: true, render: (r) => <UserCell user={r.user} /> },
      { key: 'folders', label: 'Folders', sortable: true, className: 'dm-num', render: (r) => <span title={`${r.foldersDone} complete`}>{`${r.foldersDone}/${r.folders}`}</span> },
      { key: 'review', label: 'Left to review', sortable: true, className: 'dm-num', render: (r) => (r.review ? <strong className="dm-review-count">{r.review}</strong> : 0) },
      { key: 'decided', label: 'Decided', sortable: true, className: 'dm-num' },
      { key: 'acceptance', label: 'Accepted', sortable: true, className: 'dm-num', render: (r) => fmtPct(r.acceptance) },
      { key: 'avgHours', label: 'Avg. time to decide', sortable: true, render: (r) => <span title={r.reviewedHere ? `${r.reviewedHere} files reviewed in the new Dash` : 'Legacy reviews have no time'}>{fmtHours(r.avgHours)}</span> },
      { key: 'lastReview', label: 'Last review', sortable: true, render: (r) => when(r.lastReview) },
    ],
    folders: [
      {
        key: 'name',
        label: 'Folder',
        sortable: true,
        render: (r) => (
          <Link to={`/admin/work/collection/${projectId}/folders/${r.id}`} className="dm-team-cell">
            <strong>{r.name || '(no name)'}</strong>
          </Link>
        ),
      },
      { key: 'workerName', label: 'Worker', sortable: true, render: (r) => <WorkerCell user={r.worker} projectId={projectId} /> },
      { key: 'qcName', label: 'QC', sortable: true, render: (r) => r.qcName || <span className="text-muted">Not assigned</span> },
      { key: 'status', label: 'Status', sortable: true, render: (r) => <StatusPill value={r.status}>{r.statusLabel}</StatusPill> },
      { key: 'files', label: 'Files', sortable: true, className: 'dm-num' },
      { key: 'reviewed', label: 'Review progress', sortable: true, render: files },
      { key: 'acceptance', label: 'Accepted', sortable: true, className: 'dm-num', render: (r) => fmtPct(r.acceptance) },
      { key: 'last', label: 'Last upload', sortable: true, render: (r) => when(r.last) },
    ],
  };
  const EMPTY = { workers: range.from || range.to ? 'No uploads in these dates' : 'No approved workers yet', qc: 'No folders are assigned to QC users', folders: 'No folders yet' };

  return (
    <DataTable
      {...table.tableProps}
      columns={COLUMNS[tab]}
      toolbar={<ExportButton url={url} params={{ ...table.query, ...range }} name={`report-${tab}`} />}
      empty={{ icon: 'fa-regular fa-chart-column', text: table.query.q ? 'Nothing matches your search' : EMPTY[tab] }}
    />
  );
}
