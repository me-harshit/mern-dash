import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import {
  Avatar,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Input,
  Select,
  StatusPill,
  apiErrorMessages,
  formatDateTime,
  useServerTable,
  useToast,
} from '../../../components/ui/index.js';
import DocumentModal, { DocButtons } from './DocumentModal.jsx';
import ApplicationReview from './ApplicationReview.jsx';

/**
 * /admin/user-projects-permission-request — legacy admin/users/permission/index.blade.php.
 * Filters (status, project, applied between) + search by user; Approve (grant + email + notification) /
 * Disagree (revoke + notification); signed contract and consent form open in a viewer (legacy: PDF download).
 */
const fetchRequests = (params) => api.get('/admin/project-permissions', { params }).then((r) => r.data);
const STATUS_LABEL = { pending: 'Pending', applied: 'Applied', approved: 'Approved', failed: 'Failed' };
const label = (s) => STATUS_LABEL[String(s || '').toLowerCase()] || s || '—';

export default function PermissionRequests() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [params] = useSearchParams(); // ?projectId= / ?status= (links from Admin → Projects)
  const table = useServerTable(fetchRequests, { sort: 'createdAt', dir: 'desc', projectId: params.get('projectId') || '', status: params.get('status') || '' });
  const [options, setOptions] = useState(null);
  const [doc, setDoc] = useState(null);
  const [confirm, setConfirm] = useState(null); // { kind: 'approve', row }
  const [review, setReview] = useState(null); // { id, reject }
  const [busy, setBusy] = useState(false);
  const filter = table.tableProps.onQueryChange;
  const q = table.query;

  useEffect(() => {
    api.get('/admin/project-permissions/options').then((r) => setOptions(r.data));
  }, []);

  const decide = async () => {
    const { kind, row } = confirm;
    setBusy(true);
    try {
      const res = await api.post(`/admin/project-permissions/${row.id}/${kind}`);
      toast.success(res.data.message);
      table.reload();
      setConfirm(null);
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    {
      key: 'user',
      label: 'User',
      render: (a) =>
        a.user ? (
          <Link to={`/admin/accounts/${a.user.id}/show`} className="dm-user-cell">
            <Avatar user={a.user} size={34} />
            <span>
              <strong>{a.user.name || '—'}</strong>
              <small>{a.user.email}</small>
            </span>
          </Link>
        ) : (
          <span className="text-muted">Deleted user</span>
        ),
    },
    {
      key: 'project',
      label: 'Project',
      render: (a) =>
        a.project ? (
          <span>
            <strong className="d-block">{a.project.name}</strong>
            <small className="text-muted">{a.project.type}</small>
          </span>
        ) : (
          <span className="text-muted">Deleted project</span>
        ),
    },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      render: (a) => (
        <span title={a.rejectReason ? `Reason: ${a.rejectReason}` : undefined}>
          <StatusPill value={String(a.status).toLowerCase()}>{label(a.status)}</StatusPill>
        </span>
      ),
    },
    { key: 'createdAt', label: 'Applied On', sortable: true, render: (a) => formatDateTime(a.createdAt, me?.timezone) },
    { key: 'readAt', label: 'Responded', sortable: true, render: (a) => (a.respondedAt ? formatDateTime(a.respondedAt, me?.timezone) : '—') },
    { key: 'documents', label: 'Documents', render: (a) => <DocButtons row={a} onOpen={setDoc} /> },
    {
      key: 'actions',
      label: 'Decision',
      render: (a) => {
        const s = String(a.status).toLowerCase();
        const can = a.user && a.project;
        return (
          <span className="d-inline-flex text-nowrap" style={{ gap: 6 }}>
            <button type="button" className="dm-decide" onClick={() => setReview({ id: a.id, reject: false })} aria-label={`View the application of ${a.user?.name || ''}`}>
              <i className="fa-regular fa-eye" aria-hidden="true" /> View
            </button>
            {s !== 'approved' && (
              <button type="button" className="dm-decide ok" disabled={!can} onClick={() => setConfirm({ kind: 'approve', row: a })} aria-label={`Approve ${a.user?.name || ''}`}>
                <i className="fa-solid fa-check" aria-hidden="true" /> Approve
              </button>
            )}
            {s !== 'failed' && (
              <button type="button" className="dm-decide no" disabled={!can} onClick={() => setReview({ id: a.id, reject: true })} aria-label={`Reject ${a.user?.name || ''}`}>
                <i className="fa-solid fa-xmark" aria-hidden="true" /> Reject
              </button>
            )}
          </span>
        );
      },
    },
  ];

  const anyFilter = q.status || q.projectId || q.from || q.to;
  const row = confirm?.row;

  return (
    <>
      <PageHeader title="Project Permission Requests" icon="fa-solid fa-user-lock" crumbs={[{ label: 'User Management' }, { label: 'Project Permissions' }]} />
      <Card title="Permission requests" className="overflow-hidden" bodyClassName="pt-2">
        <div className="dm-filter-row" role="group" aria-label="Filters">
          <div className="dm-filter">
            <label htmlFor="perm-status">Status</label>
            <Select id="perm-status" value={q.status || ''} onChange={(v) => filter({ status: v })} options={(options?.statuses || []).map((s) => ({ value: s, label: label(s) }))} placeholder="Any status" />
          </div>
          <div className="dm-filter dm-filter-wide">
            <label htmlFor="perm-project">Project</label>
            <Select id="perm-project" value={q.projectId || ''} onChange={(v) => filter({ projectId: v })} options={options?.projects || []} placeholder="Any project" searchable />
          </div>
          <div className="dm-filter">
            <label htmlFor="perm-from">Applied from</label>
            <Input id="perm-from" type="date" value={q.from || ''} max={q.to || undefined} onChange={(e) => filter({ from: e.target.value })} />
          </div>
          <div className="dm-filter">
            <label htmlFor="perm-to">to</label>
            <Input id="perm-to" type="date" value={q.to || ''} min={q.from || undefined} onChange={(e) => filter({ to: e.target.value })} />
          </div>
          {anyFilter && (
            <Button variant="light" size="sm" className="dm-filter-clear" onClick={() => filter({ status: '', projectId: '', from: '', to: '' })}>
              Clear
            </Button>
          )}
        </div>
        <DataTable {...table.tableProps} columns={columns} empty={{ icon: 'fa-regular fa-user-lock', text: anyFilter || q.q ? 'No requests match these filters' : 'No permission requests yet' }} />
      </Card>

      <DocumentModal doc={doc} onClose={() => setDoc(null)} />

      <ApplicationReview key={review ? `${review.id}-${review.reject}` : 'none'} id={review?.id} startReject={Boolean(review?.reject)} onClose={() => setReview(null)} onDecided={table.reload} />
      <ConfirmDialog
        open={Boolean(confirm)}
        {...(confirm
          ? {
              title: 'Approve permission',
              message: `${row.user?.name || row.user?.email} gets access to “${row.project?.name}”. They’re notified in Dash and by email.`,
              confirmText: 'Approve',
            }
          : {})}
        loading={busy}
        onConfirm={decide}
        onCancel={() => !busy && setConfirm(null)}
      />
    </>
  );
}
