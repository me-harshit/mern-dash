import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Dropdown,
  Select,
  StatusPill,
  apiErrorMessages,
  formatDateTime,
  useServerTable,
  useToast,
} from '../../../components/ui/index.js';

/**
 * /admin/projects — one list for the three legacy menus: "Project" (admin/project-instruction: list, activate /
 * deactivate, share, delete), "Projects Report Data" (users applied / approved) and the way into "Add Projects"
 * (folders and work material move into each work-type module).
 * Added: status quick filters with counts, work type + media filters, search by name / unique id / legacy id,
 * pending applications linking to Project Permissions, Test status from the menu.
 * Fixed: the share link's Copy button copied "yourwebsite.com/…"; it now copies the real details URL.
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
const shareUrl = (p) => `${window.location.origin}/account/project-details/${p.uniqueId}`;

export default function ProjectList() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [params] = useSearchParams();
  const table = useServerTable(fetchProjects, {
    sort: 'createdAt',
    dir: 'desc',
    status: params.get('status') ?? 'live',
    workType: params.get('workType') || '',
    media: params.get('media') || '',
  });
  const [options, setOptions] = useState(null);
  const [confirm, setConfirm] = useState(null); // { kind: 'status' | 'delete', row, status? }
  const [busy, setBusy] = useState(false);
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

  const copyLink = useCallback(
    async (p) => {
      try {
        await navigator.clipboard.writeText(shareUrl(p));
        toast.success('Project link copied');
      } catch {
        toast.error('Couldn’t copy. The link is ' + shareUrl(p));
      }
    },
    [toast]
  );

  const onConfirm = async () => {
    const { kind, row, status } = confirm;
    setBusy(true);
    try {
      const res = kind === 'delete' ? await api.delete(`/admin/projects/${row.id}`) : await api.post(`/admin/projects/${row.id}/status`, { status });
      toast.success(res.data.message);
      setConfirm(null);
      reload();
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
      if (err?.response?.status === 409) setConfirm(null);
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    {
      key: 'name',
      label: 'Project',
      sortable: true,
      render: (p) => {
        const wt = workTypes.get(p.workType);
        return (
          <Link to={`/admin/projects/${p.id}/edit`} className="dm-project-cell">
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
          <Link to={`/admin/user-projects-permission-request?projectId=${p.id}`} className="dm-apps" title="Open in Project Permissions">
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
      label: <span className="sr-only">Actions</span>,
      width: '56px',
      render: (p) => (
        <Dropdown
          menuClassName="dm-menu dropdown-menu-right"
          trigger={({ open, toggle }) => (
            <button type="button" className="dm-icon-btn dm-row-menu" aria-expanded={open} aria-label={`Actions for ${p.name}`} onClick={toggle}>
              <i className="fa-solid fa-ellipsis-vertical" aria-hidden="true" />
            </button>
          )}
        >
          {({ close }) => (
            <>
              <Link className="dm-menu-item" to={`/admin/projects/${p.id}/edit`} onClick={close}>
                <i className="fa-solid fa-pen" aria-hidden="true" /> Edit project
              </Link>
              {p.workType === 'collection' && p.folders > 0 && (
                <Link className="dm-menu-item" to={`/admin/work/collection/${p.uniqueId || p.id}`} onClick={close}>
                  <i className="fa-solid fa-list-check" aria-hidden="true" /> Review uploads
                </Link>
              )}
              {p.uniqueId && (
                <button type="button" className="dm-menu-item" onClick={() => (close(), copyLink(p))}>
                  <i className="fa-solid fa-link" aria-hidden="true" /> Copy project link
                </button>
              )}
              {p.applied > 0 && (
                <Link className="dm-menu-item" to={`/admin/user-projects-permission-request?projectId=${p.id}`} onClick={close}>
                  <i className="fa-solid fa-user-check" aria-hidden="true" /> Applications
                </Link>
              )}
              {p.status !== 'active' && (
                <button type="button" className="dm-menu-item" onClick={() => (close(), setConfirm({ kind: 'status', row: p, status: 'active' }))}>
                  <i className="fa-solid fa-toggle-on" aria-hidden="true" /> Activate
                </button>
              )}
              {p.status !== 'test' && (
                <button type="button" className="dm-menu-item" onClick={() => (close(), setConfirm({ kind: 'status', row: p, status: 'test' }))}>
                  <i className="fa-solid fa-flask" aria-hidden="true" /> Move to test
                </button>
              )}
              {p.status !== 'inactive' && (
                <button type="button" className="dm-menu-item danger" onClick={() => (close(), setConfirm({ kind: 'status', row: p, status: 'inactive' }))}>
                  <i className="fa-solid fa-toggle-off" aria-hidden="true" /> Deactivate
                </button>
              )}
              <button type="button" className="dm-menu-item danger" onClick={() => (close(), setConfirm({ kind: 'delete', row: p }))}>
                <i className="fa-solid fa-trash-can" aria-hidden="true" /> Delete
              </button>
            </>
          )}
        </Dropdown>
      ),
    },
  ];

  const confirmProps = !confirm
    ? {}
    : confirm.kind === 'delete'
      ? {
          title: 'Delete project',
          message: `Delete “${confirm.row.name}” permanently? Only projects without applications or folders can be deleted; otherwise deactivate it. This can’t be undone.`,
          confirmText: 'Delete',
          danger: true,
        }
      : confirm.status === 'active'
        ? { title: 'Activate project', message: `“${confirm.row.name}” will be listed for users in its countries, and they can apply.`, confirmText: 'Activate' }
        : confirm.status === 'test'
          ? {
              title: 'Move to test',
              message: `Only the project’s test users (${confirm.row.testUsers}) will see “${confirm.row.name}”. Everyone else stops seeing it.`,
              confirmText: 'Move to test',
            }
          : {
              title: 'Deactivate project',
              message: `“${confirm.row.name}” will be hidden from the projects list, and nobody can apply. Approved users keep their access and work.`,
              confirmText: 'Deactivate',
              danger: true,
            };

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
      <ConfirmDialog open={Boolean(confirm)} {...confirmProps} loading={busy} onConfirm={onConfirm} onCancel={() => !busy && setConfirm(null)} />
    </>
  );
}
