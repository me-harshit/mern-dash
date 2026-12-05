import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Select,
  StatusPill,
  apiErrorMessages,
  formatDateTime,
  useServerTable,
  useToast,
} from '../../../components/ui/index.js';
import UserCell from '../UserCell.jsx';

/**
 * /admin/support — legacy admin/support/index.blade.php (all tickets, newest first).
 * Added: status quick filters with counts ("Needs a reply" = not Resolved / Declined), priority and category
 * filters, search by ticket id / subject / user, bulk delete.
 */
const fetchTickets = (params) => api.get('/admin/support', { params }).then((r) => r.data);
const QUICK = [
  { value: 'active', label: 'Needs a reply' },
  { value: '', label: 'All' },
  { value: 'Resolved', label: 'Resolved' },
  { value: 'Declined', label: 'Declined' },
];

export default function SupportList() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [params] = useSearchParams();
  const table = useServerTable(fetchTickets, { sort: 'createdAt', dir: 'desc', status: params.get('status') ?? 'active', q: params.get('q') || '' });
  const [options, setOptions] = useState(null);
  const [selected, setSelected] = useState([]);
  const [confirm, setConfirm] = useState(null); // { ids }
  const [busy, setBusy] = useState(false);
  const q = table.query;
  const filter = table.tableProps.onQueryChange;
  const counts = table.data?.counts || {};
  const open = Object.entries(counts)
    .filter(([s]) => s !== 'Resolved' && s !== 'Declined')
    .reduce((n, [, c]) => n + c, 0);

  useEffect(() => {
    api.get('/admin/support/options').then((r) => setOptions(r.data));
  }, []);

  const remove = async () => {
    setBusy(true);
    try {
      const res = await api.post('/admin/support/delete', { ids: confirm.ids });
      toast.success(res.data.message);
      setSelected((s) => s.filter((id) => !confirm.ids.includes(id)));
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
      key: 'ticketId',
      label: 'Ticket',
      sortable: true,
      render: (t) => (
        <Link to={`/admin/support/${t.ticketId}/show`} className="dm-ticket-cell">
          <strong>{t.subject || '(no subject)'}</strong>
          <small>
            #{t.ticketId} · {t.category || '—'}
          </small>
        </Link>
      ),
    },
    { key: 'user', label: 'User', render: (t) => <UserCell user={t.user} /> },
    { key: 'priority', label: 'Priority', sortable: true, render: (t) => (t.priority ? <StatusPill value={t.priority} /> : '—') },
    { key: 'status', label: 'Status', sortable: true, render: (t) => <StatusPill value={t.status} dot /> },
    { key: 'createdAt', label: 'Created On', sortable: true, render: (t) => formatDateTime(t.createdAt, me?.timezone) },
    { key: 'resolvedOn', label: 'Resolved On', sortable: true, render: (t) => (t.resolvedOn ? formatDateTime(t.resolvedOn, me?.timezone) : '—') },
    {
      key: 'actions',
      label: <span className="sr-only">Actions</span>,
      width: '52px',
      render: (t) => (
        <button type="button" className="dm-icon-btn dm-row-menu" aria-label={`Delete ticket ${t.ticketId}`} title="Delete" onClick={() => setConfirm({ ids: [t.id] })}>
          <i className="fa-regular fa-trash-can" aria-hidden="true" />
        </button>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Support Requests" icon="fa-solid fa-headset" crumbs={[{ label: 'Support Requests' }]} />
      <Card className="overflow-hidden" bodyClassName="pt-3">
        <div className="dm-filter-row" role="group" aria-label="Filters">
          <div className="dm-quick" role="tablist" aria-label="Status">
            {QUICK.map((o) => (
              <button
                key={o.value || 'all'}
                type="button"
                role="tab"
                aria-selected={(q.status || '') === o.value}
                className={`dm-quick-btn${(q.status || '') === o.value ? ' active' : ''}`}
                onClick={() => filter({ status: o.value })}
              >
                {o.label}
                {o.value === 'active' && open > 0 && <span className="dm-quick-count">{open}</span>}
                {(o.value === 'Resolved' || o.value === 'Declined') && counts[o.value] > 0 && <span className="dm-quick-count muted">{counts[o.value]}</span>}
              </button>
            ))}
          </div>
          <div className="dm-filter">
            <label htmlFor="sup-priority">Priority</label>
            <Select id="sup-priority" value={q.priority || ''} onChange={(v) => filter({ priority: v })} options={options?.priorities || []} placeholder="Any priority" />
          </div>
          <div className="dm-filter dm-filter-wide">
            <label htmlFor="sup-category">Category</label>
            <Select id="sup-category" value={q.category || ''} onChange={(v) => filter({ category: v })} options={(options?.categories || []).map(([value, label]) => ({ value, label }))} placeholder="Any category" />
          </div>
          {(q.priority || q.category) && (
            <Button variant="light" size="sm" className="dm-filter-clear" onClick={() => filter({ priority: '', category: '' })}>
              Clear
            </Button>
          )}
        </div>
        <DataTable
          {...table.tableProps}
          columns={columns}
          selectable
          selected={selected}
          onSelectedChange={setSelected}
          bulkActions={
            <Button className="pinkbtn" icon="fa-solid fa-trash-can" onClick={() => setConfirm({ ids: selected })}>
              Delete
            </Button>
          }
          empty={{ icon: 'fa-regular fa-headset', text: q.status === 'active' ? 'No tickets waiting for a reply' : 'No support tickets match' }}
        />
      </Card>
      <ConfirmDialog
        open={Boolean(confirm)}
        title="Delete support tickets"
        message={`Delete ${confirm?.ids.length === 1 ? 'this ticket' : `${confirm?.ids.length} tickets`} permanently? The user won’t see ${confirm?.ids.length === 1 ? 'it' : 'them'} any more. This can’t be undone.`}
        confirmText="Delete"
        danger
        loading={busy}
        onConfirm={remove}
        onCancel={() => !busy && setConfirm(null)}
      />
    </>
  );
}
