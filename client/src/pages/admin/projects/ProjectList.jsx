import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import {
  Button,
  Card,
  DataTable,
  Select,
  StatusPill,
  formatDateTime,
  useServerTable,
} from '../../../components/ui/index.js';
import ProjectActions from './ProjectActions.jsx';

/**
 * /admin/projects — one list for the three legacy menus: "Project" (admin/project-instruction: list, activate /
 * deactivate, share, delete), "Projects Report Data" (users applied / approved) and the way into "Add Projects"
 * (folders and work material move into each work-type module).
 * Added: status quick filters with counts, work type + media filters, search by name / unique id / legacy id,
 * applications per project. Project name → the project page (/admin/projects/:id: details + applicants to review).
 * Actions column like legacy: Edit, Share, Activate / Disable, Delete (ProjectActions.jsx).
 */
const fetchProjects = (params) => api.get('/admin/projects', { params }).then((r) => r.data);
const STATUS_LABEL = { active: 'Active', test: 'Test', inactive: 'Inactive' };
const QUICK = [
  { value: 'live', label: 'Live', of: ['active', 'test'] },
  { value: 'active', label: 'Active', of: ['active'] },
  { value: 'test', label: 'Test', of: ['test'] },
  { value: 'inactive', label: 'Inactive', of: ['inactive'] },
  { value: '', label: 'All' },
];

export default function ProjectList() {
  const { user: me } = useAuth();
  const [params] = useSearchParams();
  const table = useServerTable(fetchProjects, {
    sort: 'createdAt',
    dir: 'desc',
    status: params.get('status') ?? 'live',
    workType: params.get('workType') || '',
    media: params.get('media') || '',
  });
  const [options, setOptions] = useState(null);
  const q = table.query;
  const filter = table.tableProps.onQueryChange;
  const counts = table.data?.counts || {};
  const { reload } = table;

  useEffect(() => {
    api.get('/admin/projects/options').then((r) => setOptions(r.data));
  }, []);

  const workTypes = useMemo(() => new Map((options?.workTypes || []).map((w) => [w.value, w])), [options]);
  const mediaOptions = useMemo(() => {
    const allowed = q.workType ? workTypes.get(q.workType)?.media : null;
    return (options?.media || []).filter((m) => !allowed || allowed.includes(m.value)).map((m) => ({ value: m.value, label: m.label }));
  }, [options, workTypes, q.workType]);

  const columns = [
    {
      key: 'name',
      label: 'Project',
      sortable: true,
      render: (p) => {
        const wt = workTypes.get(p.workType);
        return (
          <Link to={`/admin/projects/${p.id}`} className="dm-project-cell">
            <span className="dm-project-icon" aria-hidden="true">
              <i className={`fa-regular ${wt?.icon || 'fa-folder'}`} />
            </span>
            <span>
              <strong title={p.name}>{p.name || '(no name)'}</strong>
              <small title={p.legacyType ? `Legacy type: ${p.legacyType}` : undefined}>
                {p.typeLabel}
                {p.legacyId ? ` · #${p.legacyId}` : ''}
              </small>
            </span>
          </Link>
        );
      },
    },
    { key: 'status', label: 'Status', sortable: true, render: (p) => <StatusPill value={p.status}>{STATUS_LABEL[p.status] || p.status}</StatusPill> },
    {
      key: 'audience',
      label: 'Who can apply',
      render: (p) =>
        p.status === 'test' ? (
          `${p.testUsers} test user${p.testUsers === 1 ? '' : 's'}`
        ) : p.allCountries ? (
          'All countries'
        ) : (
          `${p.countries} countr${p.countries === 1 ? 'y' : 'ies'}`
        ),
    },
    { key: 'price', label: 'Price', sortable: true, className: 'dm-num', render: (p) => (p.price != null ? `$${p.price} / task` : '—') },
    {
      key: 'applied',
      label: 'Applications',
      render: (p) =>
        p.applied ? (
          <Link to={`/admin/projects/${p.id}#applicants`} className="dm-apps" title="Review applicants">
            <strong>{p.applied} applied</strong>
            <small>
              {p.approved} approved{p.pending ? <>{' · '}<b>{p.pending} pending</b></> : null}
            </small>
          </Link>
        ) : (
          <span className="text-muted">None yet</span>
        ),
    },
    {
      key: 'folders',
      label: 'Folders',
      className: 'dm-num',
      render: (p) =>
        p.folders && p.workType === 'collection' ? (
          <Link to={`/admin/work/collection/${p.uniqueId || p.id}`} title="Review uploads">
            {p.folders}
          </Link>
        ) : (
          p.folders || <span className="text-muted">0</span>
        ),
    },
    { key: 'createdAt', label: 'Created On', sortable: true, render: (p) => formatDateTime(p.createdAt, me?.timezone) },
    {
      key: 'actions',
      label: 'Actions',
      render: (p) => <ProjectActions project={p} onChanged={reload} onDeleted={reload} />,
    },
  ];

  const filtersSet = q.workType || q.media;

  return (
    <>
      <PageHeader
        title="Projects"
        icon="fa-solid fa-diagram-project"
        crumbs={[{ label: 'Projects' }]}
        actions={
          <Button to="/admin/projects/new" icon="fa-solid fa-plus">
            Create Project
          </Button>
        }
      />
      <Card className="overflow-hidden" bodyClassName="pt-3">
        <div className="dm-filter-row" role="group" aria-label="Filters">
          <div className="dm-quick" role="tablist" aria-label="Status">
            {QUICK.map((o) => {
              const n = o.of ? o.of.reduce((s, k) => s + (counts[k] || 0), 0) : Object.values(counts).reduce((s, c) => s + c, 0);
              const on = (q.status || '') === o.value;
              return (
                <button key={o.value || 'all'} type="button" role="tab" aria-selected={on} className={`dm-quick-btn${on ? ' active' : ''}`} onClick={() => filter({ status: o.value })}>
                  {o.label}
                  {n > 0 && <span className="dm-quick-count muted">{n}</span>}
                </button>
              );
            })}
          </div>
          <div className="dm-filter dm-filter-wide">
            <label htmlFor="prj-worktype">Work type</label>
            <Select
              id="prj-worktype"
              value={q.workType || ''}
              onChange={(v) => filter({ workType: v, media: v && q.media && !workTypes.get(v)?.media.includes(q.media) ? '' : q.media })}
              options={(options?.workTypes || []).map((w) => ({ value: w.value, label: w.label }))}
              placeholder="Any work type"
            />
          </div>
          <div className="dm-filter">
            <label htmlFor="prj-media">Media</label>
            <Select id="prj-media" value={q.media || ''} onChange={(v) => filter({ media: v })} options={mediaOptions} placeholder="Any media" />
          </div>
          {filtersSet && (
            <Button variant="light" size="sm" className="dm-filter-clear" onClick={() => filter({ workType: '', media: '' })}>
              Clear
            </Button>
          )}
        </div>
        <DataTable
          {...table.tableProps}
          columns={columns}
          empty={{ icon: 'fa-regular fa-diagram-project', text: filtersSet || q.q ? 'No projects match these filters' : 'No projects here yet' }}
        />
      </Card>
    </>
  );
}
