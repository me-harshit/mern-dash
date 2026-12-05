import { Link, useSearchParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { Button, Card, DataTable, Input, Select, StatCard, StatusPill, formatDateTime, useServerTable } from '../../../components/ui/index.js';
import UserCell from '../UserCell.jsx';
import { FINANCE_CRUMB, GATEWAY_LABELS, PAYOUT_LABELS, usd } from './shared.js';

/**
 * /admin/referral/payouts — legacy admin/finance/referrals/payouts/index.blade.php.
 * Added: totals per status, filters (status, gateway, requested between), search by request id / user.
 */
const fetchPayouts = (params) => api.get('/admin/finance/payouts', { params }).then((r) => r.data);

export default function Payouts() {
  const { user: me } = useAuth();
  const [params] = useSearchParams();
  const table = useServerTable(fetchPayouts, { sort: 'createdAt', dir: 'desc', status: params.get('status') ?? 'processing' });
  const q = table.query;
  const filter = table.tableProps.onQueryChange;
  const d = table.data;
  const sum = (s) => d?.summary?.[s] || { count: 0, total: 0 };
  const cur = d?.currency;
  const loading = !d;

  const columns = [
    {
      key: 'requestId',
      label: 'Request',
      sortable: true,
      render: (p) => (
        <Link to={`/admin/referral/payouts/${p.id}/show`} className="dm-ticket-cell">
          <strong className="dm-mono">{p.requestId}</strong>
          <small>{GATEWAY_LABELS[p.gateway] || p.gateway || 'No gateway'}</small>
        </Link>
      ),
    },
    { key: 'user', label: 'User', render: (p) => <UserCell user={p.user} /> },
    { key: 'total', label: 'Amount', sortable: true, className: 'dm-num', render: (p) => <strong>{usd(p.total, cur)}</strong> },
    { key: 'status', label: 'Status', sortable: true, render: (p) => <StatusPill value={p.status}>{PAYOUT_LABELS[p.status] || p.status}</StatusPill> },
    { key: 'createdAt', label: 'Requested', sortable: true, render: (p) => formatDateTime(p.createdAt, me?.timezone) },
    {
      key: 'actions',
      label: <span className="sr-only">Actions</span>,
      width: '110px',
      render: (p) => (
        <Button size="sm" variant={p.status === 'processing' ? 'primary' : 'light'} to={`/admin/referral/payouts/${p.id}/show`}>
          {p.status === 'processing' ? 'Review' : 'View'}
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Referral Payouts" icon="fa-solid fa-money-bill-transfer" crumbs={[FINANCE_CRUMB, { label: 'Referral Payouts' }]} />
      <div className="row dm-eq">
        <StatCard col="col-6 col-xl-3" index={0} tone="amber" icon="fa-regular fa-hourglass-half" title="Waiting to be paid" value={sum('processing').count} note={!loading && `${usd(sum('processing').total, cur)} requested`} loading={loading} />
        <StatCard col="col-6 col-xl-3" index={1} tone="green" icon="fa-regular fa-circle-check" title="Paid out" value={sum('completed').count} note={!loading && `${usd(sum('completed').total, cur)} in total`} loading={loading} />
        <StatCard col="col-6 col-xl-3" index={2} tone="pink" icon="fa-regular fa-ban" title="Declined" value={sum('declined').count} note={!loading && `${usd(sum('declined').total, cur)} returned to balances`} loading={loading} />
        <StatCard col="col-6 col-xl-3" index={3} icon="fa-regular fa-rotate-left" title="Cancelled" value={sum('cancelled').count} note={!loading && `${usd(sum('cancelled').total, cur)} returned to balances`} loading={loading} />
      </div>
      <Card className="overflow-hidden" bodyClassName="pt-3">
        <div className="dm-filter-row" role="group" aria-label="Filters">
          <div className="dm-filter">
            <label htmlFor="po-status">Status</label>
            <Select id="po-status" value={q.status || ''} onChange={(v) => filter({ status: v })} options={Object.entries(PAYOUT_LABELS).map(([value, label]) => ({ value, label }))} placeholder="Any status" />
          </div>
          <div className="dm-filter">
            <label htmlFor="po-gateway">Gateway</label>
            <Select id="po-gateway" value={q.gateway || ''} onChange={(v) => filter({ gateway: v })} options={Object.entries(GATEWAY_LABELS).map(([value, label]) => ({ value, label }))} placeholder="Any gateway" />
          </div>
          <div className="dm-filter">
            <label htmlFor="po-from">Requested from</label>
            <Input id="po-from" type="date" value={q.from || ''} max={q.to || undefined} onChange={(e) => filter({ from: e.target.value })} />
          </div>
          <div className="dm-filter">
            <label htmlFor="po-to">to</label>
            <Input id="po-to" type="date" value={q.to || ''} min={q.from || undefined} onChange={(e) => filter({ to: e.target.value })} />
          </div>
          {(q.status || q.gateway || q.from || q.to) && (
            <Button variant="light" size="sm" className="dm-filter-clear" onClick={() => filter({ status: '', gateway: '', from: '', to: '' })}>
              Clear
            </Button>
          )}
        </div>
        <DataTable {...table.tableProps} columns={columns} empty={{ icon: 'fa-regular fa-money-bill-transfer', text: q.status === 'processing' ? 'No payout requests waiting' : 'No payout requests match' }} />
      </Card>
    </>
  );
}
