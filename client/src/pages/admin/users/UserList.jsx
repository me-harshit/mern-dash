import { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import {
  Avatar,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Dropdown,
  FormField,
  Input,
  Modal,
  Select,
  StatusPill,
  apiErrorMessages,
  formatDateTime,
  useServerTable,
  useToast,
} from '../../../components/ui/index.js';
import { STATUS_LABELS, groupLabel, useUserOptions } from './shared.js';

/**
 * /admin/accounts/list — legacy admin/users/index.blade.php (DataTables + filter modal).
 * Filters: group, status, country, language, registered / last seen between, age range and family members
 * (from the profile questionnaire). Row actions: view, edit, login as user, enable / disable.
 * Bulk: delete (admins are skipped server-side) and assign an assessment.
 */
const fetchUsers = (params) => api.get('/admin/users', { params }).then((r) => r.data);

const EMPTY_FILTERS = { group: '', status: '', country: '', language: '', dateField: 'createdAt', from: '', to: '', ageMin: '', ageMax: '', family: '' };
const FILTER_KEYS = Object.keys(EMPTY_FILTERS).filter((k) => k !== 'dateField');

export default function UserList() {
  const { user: me, impersonate } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const options = useUserOptions();
  const [params] = useSearchParams();
  const table = useServerTable(fetchUsers, {
    sort: 'createdAt',
    dir: 'desc',
    ...Object.fromEntries(FILTER_KEYS.filter((k) => params.get(k)).map((k) => [k, params.get(k)])),
  });
  const [selected, setSelected] = useState([]);
  const [showFilters, setShowFilters] = useState(false);
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [confirm, setConfirm] = useState(null); // { kind: 'delete' | 'status' | 'impersonate', row? }
  const [assignOpen, setAssignOpen] = useState(false);
  const [assessmentId, setAssessmentId] = useState('');
  const [busy, setBusy] = useState(false);

  const { reload } = table;
  const applyFilters = table.tableProps.onQueryChange;
  const active = FILTER_KEYS.filter((k) => table.query[k]);

  const countryOptions = useMemo(() => [{ value: 'unknown', label: 'Unknown (not set / Google sign-up)' }, ...(options?.countries || []).map((c) => ({ value: c, label: c }))], [options]);
  const groupOptions = useMemo(() => (options?.groups || []).map((g) => ({ value: g, label: groupLabel(g) })), [options]);
  const statusOptions = useMemo(() => (options?.statuses || []).map((s) => ({ value: s, label: STATUS_LABELS[s] || s })), [options]);

  const setF = (k) => (v) => setDraft((d) => ({ ...d, [k]: v?.target ? v.target.value : v }));
  const submitFilters = (e) => {
    e.preventDefault();
    applyFilters({ ...draft });
    setSelected([]);
    setShowFilters(false);
  };
  const clearFilters = () => {
    setDraft(EMPTY_FILTERS);
    applyFilters({ ...EMPTY_FILTERS });
    setSelected([]);
  };

  const run = useCallback(
    async (fn) => {
      setBusy(true);
      try {
        const res = await fn();
        if (res?.data?.message) toast.success(res.data.message);
        return res;
      } catch (err) {
        toast.error(apiErrorMessages(err)[0]);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [toast]
  );

  const onConfirm = async () => {
    const { kind, row } = confirm;
    if (kind === 'delete') {
      const res = await run(() => api.post('/admin/users/delete', { ids: selected }));
      if (res) setSelected([]);
    } else if (kind === 'status') {
      await run(() => api.post(`/admin/users/${row.id}/status`, { status: row.status === 'active' ? 'deactivated' : 'active' }));
    } else if (kind === 'impersonate') {
      setBusy(true);
      try {
        await impersonate(row.id, '/admin/accounts/list');
        navigate('/account/dashboard', { replace: true });
        return;
      } catch (err) {
        toast.error(apiErrorMessages(err)[0]);
      } finally {
        setBusy(false);
      }
    }
    setConfirm(null);
    reload();
  };

  const onAssign = async () => {
    const res = await run(() => api.post('/admin/users/assign-assessment', { assessmentId, ids: selected }));
    if (res) {
      setAssignOpen(false);
      setAssessmentId('');
      setSelected([]);
    }
  };

  const columns = [
    {
      key: 'name',
      label: 'User',
      sortable: true,
      render: (u) => (
        <Link to={`/admin/accounts/${u.id}/show`} className="dm-user-cell">
          <Avatar user={u} size={34} />
          <span>
            <strong>{u.name || '—'}</strong>
            <small>{u.email}</small>
          </span>
        </Link>
      ),
    },
    { key: 'group', label: 'Group', sortable: true, render: (u) => groupLabel(u.group) },
    { key: 'country', label: 'Country', sortable: true, render: (u) => u.country || <span className="text-muted">Unknown</span> },
    { key: 'status', label: 'Status', sortable: true, render: (u) => <StatusPill value={u.status}>{STATUS_LABELS[u.status] || u.status || '—'}</StatusPill> },
    { key: 'createdAt', label: 'Registered On', sortable: true, render: (u) => formatDateTime(u.createdAt, me?.timezone) },
    { key: 'lastSeen', label: 'Last Seen', sortable: true, render: (u) => (u.lastSeen ? formatDateTime(u.lastSeen, me?.timezone) : 'Never') },
    {
      key: 'actions',
      label: <span className="sr-only">Actions</span>,
      width: '56px',
      render: (u) => {
        const isAdmin = u.roles?.includes('admin');
        const blocked = u.status === 'suspended' || u.status === 'deactivated';
        return (
          <Dropdown
            menuClassName="dm-menu dropdown-menu-right"
            trigger={({ open, toggle }) => (
              <button type="button" className="dm-icon-btn dm-row-menu" aria-expanded={open} aria-label={`Actions for ${u.name || u.email}`} onClick={toggle}>
                <i className="fa-solid fa-ellipsis-vertical" aria-hidden="true" />
              </button>
            )}
          >
            {({ close }) => (
              <>
                <Link className="dm-menu-item" to={`/admin/accounts/${u.id}/show`} onClick={close}>
                  <i className="fa-solid fa-eye" aria-hidden="true" /> View profile
                </Link>
                <Link className="dm-menu-item" to={`/admin/accounts/${u.id}/edit`} onClick={close}>
                  <i className="fa-solid fa-pen" aria-hidden="true" /> Edit user
                </Link>
                <Link className="dm-menu-item" to={`/admin/accounts/activity/${encodeURIComponent(u.email)}`} onClick={close}>
                  <i className="fa-solid fa-clock-rotate-left" aria-hidden="true" /> Activity
                </Link>
                {!isAdmin && !blocked && (
                  <button type="button" className="dm-menu-item" onClick={() => (close(), setConfirm({ kind: 'impersonate', row: u }))}>
                    <i className="fa-solid fa-user-secret" aria-hidden="true" /> Login as user
                  </button>
                )}
                {!isAdmin && (
                  <button type="button" className={`dm-menu-item${u.status === 'active' ? ' danger' : ''}`} onClick={() => (close(), setConfirm({ kind: 'status', row: u }))}>
                    <i className={`fa-solid ${u.status === 'active' ? 'fa-user-slash' : 'fa-user-check'}`} aria-hidden="true" />{' '}
                    {u.status === 'active' ? 'Disable user' : 'Enable user'}
                  </button>
                )}
              </>
            )}
          </Dropdown>
        );
      },
    },
  ];

  const confirmProps = !confirm
    ? {}
    : confirm.kind === 'delete'
      ? {
          title: 'Delete users',
          message: `Delete ${selected.length} selected user${selected.length === 1 ? '' : 's'} permanently? Admin accounts are skipped. This can’t be undone.`,
          confirmText: 'Delete',
          danger: true,
        }
      : confirm.kind === 'status'
        ? confirm.row.status === 'active'
          ? { title: 'Disable user', message: `${confirm.row.name || confirm.row.email} will be signed out and can’t log in until enabled again.`, confirmText: 'Disable', danger: true }
          : { title: 'Enable user', message: `${confirm.row.name || confirm.row.email} will be able to log in again.`, confirmText: 'Enable' }
        : {
            title: 'Login as user',
            message: `You’ll see Dash as ${confirm.row.name || confirm.row.email}. Anything you change is saved to their account. Use “Return to admin” in the banner to come back.`,
            confirmText: 'Continue',
          };

  return (
    <>
      <PageHeader
        title="User List"
        icon="fa-solid fa-users"
        crumbs={[{ label: 'User Management' }, { label: 'User List' }]}
        actions={
          <Button to="/admin/accounts/create" icon="fa-solid fa-user-plus">
            Create New User
          </Button>
        }
      />

      {showFilters && (
        <Card title="Filter users" className="ui-fade" actions={<button type="button" className="btn-close" aria-label="Close filters" onClick={() => setShowFilters(false)} />}>
          <form onSubmit={submitFilters} noValidate>
            <div className="row">
              <FormField col="col-sm-6 col-lg-3" label="User Group">
                <Select value={draft.group} onChange={setF('group')} options={groupOptions} placeholder="Any group" />
              </FormField>
              <FormField col="col-sm-6 col-lg-3" label="Status">
                <Select value={draft.status} onChange={setF('status')} options={statusOptions} placeholder="Any status" />
              </FormField>
              <FormField col="col-sm-6 col-lg-3" label="Country">
                <Select value={draft.country} onChange={setF('country')} options={countryOptions} placeholder="Any country" searchable />
              </FormField>
              <FormField col="col-sm-6 col-lg-3" label="Known language">
                <Select value={draft.language} onChange={setF('language')} options={options?.languages || []} placeholder="Any language" searchable />
              </FormField>
              <FormField col="col-sm-6 col-lg-3" label="Date">
                <Select
                  value={draft.dateField}
                  onChange={setF('dateField')}
                  options={[
                    { value: 'createdAt', label: 'Registered On' },
                    { value: 'lastSeen', label: 'Last Seen' },
                  ]}
                />
              </FormField>
              <FormField col="col-sm-6 col-lg-3" label="From">
                <Input type="date" value={draft.from} onChange={setF('from')} max={draft.to || undefined} />
              </FormField>
              <FormField col="col-sm-6 col-lg-3" label="To">
                <Input type="date" value={draft.to} onChange={setF('to')} min={draft.from || undefined} />
              </FormField>
              <FormField col="col-sm-6 col-lg-3" label="Family members" hint="profile">
                <Input type="number" min="0" max="50" value={draft.family} onChange={setF('family')} placeholder="Any" />
              </FormField>
              <FormField col="col-6 col-lg-3" label="Age from" hint="profile">
                <Input type="number" min="0" max="120" value={draft.ageMin} onChange={setF('ageMin')} placeholder="Any" />
              </FormField>
              <FormField col="col-6 col-lg-3" label="Age to">
                <Input type="number" min="0" max="120" value={draft.ageMax} onChange={setF('ageMax')} placeholder="Any" />
              </FormField>
            </div>
            <div className="d-flex flex-wrap" style={{ gap: 8 }}>
              <Button type="submit" icon="fa-solid fa-filter">
                Apply filters
              </Button>
              <Button variant="cancel" onClick={clearFilters} disabled={!active.length}>
                Clear all
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card title="All Users" className="overflow-hidden" bodyClassName="pt-2">
        <DataTable
          {...table.tableProps}
          columns={columns}
          selectable
          selected={selected}
          onSelectedChange={setSelected}
          toolbar={
            <Button
              variant="light"
              size="sm"
              icon="fa-solid fa-sliders"
              aria-expanded={showFilters}
              onClick={() => {
                setDraft({ ...EMPTY_FILTERS, ...Object.fromEntries(Object.keys(EMPTY_FILTERS).filter((k) => table.query[k]).map((k) => [k, table.query[k]])) });
                setShowFilters((s) => !s);
              }}
            >
              Filters{active.length ? ` (${active.length})` : ''}
            </Button>
          }
          bulkActions={
            <>
              <Button icon="fa-solid fa-clipboard-check" onClick={() => setAssignOpen(true)}>
                Assign assessment
              </Button>
              <Button className="pinkbtn" icon="fa-solid fa-trash-can" onClick={() => setConfirm({ kind: 'delete' })}>
                Delete
              </Button>
            </>
          }
          empty={{ icon: 'fa-regular fa-user', text: active.length || table.query.q ? 'No users match these filters' : 'No users yet' }}
        />
      </Card>

      <ConfirmDialog open={Boolean(confirm)} {...confirmProps} loading={busy} onConfirm={onConfirm} onCancel={() => !busy && setConfirm(null)} />

      <Modal
        open={assignOpen}
        onClose={() => !busy && setAssignOpen(false)}
        title="Assign assessment"
        footer={
          <>
            <Button variant="cancel" onClick={() => setAssignOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={onAssign} loading={busy} disabled={!assessmentId}>
              Assign to {selected.length} user{selected.length === 1 ? '' : 's'}
            </Button>
          </>
        }
      >
        <p className="fs-13 mb-3">The assessment appears in the selected users’ Evaluation page. Users who already have it are skipped.</p>
        <FormField label="Assessment" required>
          <Select
            value={assessmentId}
            onChange={setAssessmentId}
            options={(options?.assessments || []).map((a) => ({ value: a.value, label: `${a.label}${a.type ? ` (${a.type})` : ''}` }))}
            placeholder="Select an assessment"
            searchable
          />
        </FormField>
      </Modal>
    </>
  );
}
