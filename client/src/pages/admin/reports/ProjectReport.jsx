import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { Button, Card, DataTable, SegmentedControl, Select, StatCard, StatusPill, useServerTable } from '../../../components/ui/index.js';
import { DateRange, ExportButton, Funnel, ReviewBar, ReviewLegend } from './ReportParts.jsx';
import { fmtNum, fmtPct } from './reportUtils.js';
import { audioTime } from '../../account/work/speech/speechUtils.js';

/**
 * /admin/projects/report — legacy "Projects Report Data" (applied / approved per active + test project), organised:
 * date range that really filters (applications by apply date, files by upload date), status + work type filters, totals,
 * one row per project with the applicant funnel, workers uploading, files and review progress, acceptance rate, folders.
 * Project name → the project's own report (workers, QC users, folders). Export = CSV of every matching row.
 */
const fetchReport = (params) => api.get('/admin/reports/projects', { params }).then((r) => r.data);
const STATUS_LABEL = { active: 'Active', test: 'Test', inactive: 'Inactive' };
const QUICK = [
  ['live', 'Live'],
  ['active', 'Active'],
  ['test', 'Test'],
  ['inactive', 'Inactive'],
  ['', 'All'],
];

export default function ProjectReport() {
  const [params] = useSearchParams();
  const table = useServerTable(fetchReport, { sort: 'applied', dir: 'desc', status: params.get('status') ?? 'live', workType: params.get('workType') || '', from: '', to: '' });
  const [workTypes, setWorkTypes] = useState([]);
  const q = table.query;
  const filter = table.tableProps.onQueryChange;
  const t = table.data?.totals;
  const loading = !table.data;

  useEffect(() => {
    api.get('/admin/projects/options').then((r) => setWorkTypes(r.data.workTypes || []));
  }, []);

  const dated = q.from || q.to;
  const columns = [
    {
      key: 'name',
      label: 'Project',
      sortable: true,
      render: (p) => (
        <Link to={`/admin/projects/${p.id}/report`} className="dm-team-cell">
          <strong title={p.name}>{p.name || '(no name)'}</strong>
          <small>
            {p.typeLabel} · <StatusPill value={p.status}>{STATUS_LABEL[p.status] || p.status}</StatusPill>
          </small>
        </Link>
      ),
    },
    { key: 'applied', label: 'Applicants', sortable: true, render: (p) => <Funnel {...p} /> },
    { key: 'approvalRate', label: 'Approval', sortable: true, className: 'dm-num', render: (p) => fmtPct(p.approvalRate) },
    { key: 'workers', label: 'Working', sortable: true, className: 'dm-num', render: (p) => (p.hasWork ? fmtNum(p.workers) : <span className="text-muted">—</span>) },
    {
      key: 'files',
      label: 'Files',
      sortable: true,
      className: 'dm-num',
      render: (p) => (p.hasWork ? <span title={p.workType === 'speech' ? 'Recordings' : 'Uploaded files'}>{fmtNum(p.files)}</span> : <span className="text-muted">—</span>),
    },
    {
      key: 'reviewed',
      label: 'Review progress',
      sortable: true,
      render: (p) => (p.hasWork ? <ReviewBar compact accepted={p.accepted} rejected={p.rejectedFiles} discarded={p.discarded} review={p.review} /> : <span className="text-muted" title="Uploads and reviews come with this work type’s module">Not tracked yet</span>),
    },
    { key: 'acceptance', label: 'Accepted', sortable: true, className: 'dm-num', render: (p) => (p.hasWork ? fmtPct(p.acceptance) : <span className="text-muted">—</span>) },
    {
      key: 'folders',
      label: 'Folders / audio',
      className: 'dm-num',
      render: (p) =>
        p.workType === 'speech' ? (
          <span className="text-nowrap" title="Accepted audio">
            {audioTime(p.acceptedSeconds)}
          </span>
        ) : p.hasWork ? (
          <span title={`${p.foldersDone} complete (${p.foldersPaid} paid) of ${p.folders}`}>
            {p.foldersDone}/{p.folders}
          </span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Project Report"
        icon="fa-solid fa-chart-column"
        crumbs={[{ label: 'Projects', to: '/admin/projects' }, { label: 'Report' }]}
        actions={<ExportButton url="/admin/reports/projects" params={q} name="project-report" size="md" />}
      />

      <Card className="dm-report-filters" bodyClassName="pt-3">
        <div className="dm-filter-row" role="group" aria-label="Filters">
          <SegmentedControl label="Status" value={q.status || ''} onChange={(v) => filter({ status: v })} options={QUICK} />
          <div className="dm-filter dm-filter-wide">
            <label htmlFor="rep-worktype">Work type</label>
            <Select id="rep-worktype" value={q.workType || ''} onChange={(v) => filter({ workType: v })} options={workTypes.map((w) => ({ value: w.value, label: w.label }))} placeholder="Any work type" />
          </div>
          <DateRange from={q.from} to={q.to} onChange={filter} />
          {(dated || q.workType) && (
            <Button variant="light" size="sm" className="dm-filter-clear" onClick={() => filter({ from: '', to: '', workType: '' })}>
              Clear
            </Button>
          )}
        </div>
        <p className="dm-hint-line mb-0">
          {dated ? 'Applicants who applied and files uploaded in these dates.' : 'All time.'} Folder counts are all time. Upload and review figures
          cover Collection projects; other work types show applicants until their modules are built.
        </p>
      </Card>

      <div className="row">
        <StatCard col="col-lg-3 col-6" icon="fa-regular fa-user-plus" title="Applicants" value={t?.applied} loading={loading} note={t ? `${fmtNum(t.approved)} approved · ${fmtNum(t.waiting)} waiting` : null} index={0} />
        <StatCard col="col-lg-3 col-6" tone="green" icon="fa-regular fa-user-check" title="Workers uploading" value={t?.workers} loading={loading} note={t ? `in ${fmtNum(t.projects)} project${t.projects === 1 ? '' : 's'}` : null} index={1} />
        <StatCard col="col-lg-3 col-6" tone="amber" icon="fa-regular fa-files" title="Files" value={t?.files} loading={loading} note={t ? `${fmtNum(t.review)} still in review` : null} index={2} />
        <StatCard
          col="col-lg-3 col-6"
          tone="pink"
          icon="fa-regular fa-badge-check"
          title="Accepted"
          value={t?.acceptance ?? 0}
          format={(n) => (t?.acceptance == null ? '—' : `${Math.round(n * 10) / 10}%`)}
          loading={loading}
          note={t ? `${fmtNum(t.accepted)} accepted · ${fmtNum(t.rejectedFiles)} rejected` : null}
          index={3}
        />
      </div>

      <Card className="overflow-hidden" bodyClassName="pt-3">
        <DataTable {...table.tableProps} columns={columns} toolbar={<ReviewLegend />} empty={{ icon: 'fa-regular fa-chart-column', text: 'No projects match these filters' }} />
      </Card>
    </>
  );
}
