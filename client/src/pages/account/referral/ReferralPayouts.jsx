import { useState } from 'react';
import { Link } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { Button, Card, ConfirmDialog, DataTable, Dropdown, apiErrorMessages, formatDateTime, ucfirst, useServerTable, useToast, StatusPill } from '../../../components/ui/index.js';
import { CRUMB, ICON } from './shared.jsx';

/** /account/referral/payouts — port of legacy user/referrals/payouts/index.blade.php. */
const fetchPayouts = (params) => api.get('/account/referral/payouts', { params }).then((r) => r.data);

export default function ReferralPayouts() {
  const { user } = useAuth();
  const toast = useToast();
  const table = useServerTable(fetchPayouts, { sort: 'createdAt', dir: 'desc' });
  const [cancelling, setCancelling] = useState(null);
  const [busy, setBusy] = useState(false);
  const cur = table.data?.currency || { code: 'USD', symbol: '$' };

  const cancel = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/account/referral/payouts/${cancelling.id}/cancel`);
      toast.success(r.data.message);
      table.reload();
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setBusy(false);
      setCancelling(null);
    }
  };

  const columns = [
    { key: 'createdAt', label: 'Requested Date', width: '10%', sortable: true, render: (p) => <span>{formatDateTime(p.createdAt, user?.timezone)}</span> },
    { key: 'requestId', label: 'Request ID', width: '10%', sortable: true, render: (p) => <Link to={`/account/referral/payouts/${p.id}/show`}>{p.requestId}</Link> },
    { key: 'total', label: `Total Amount (${cur.code})`, width: '7%', sortable: true, render: (p) => `${cur.symbol}${p.total}` },
    { key: 'gateway', label: 'Preferred Payment Gateway', width: '10%', sortable: true },
    { key: 'status', label: 'Status', width: '10%', sortable: true, render: (p) => <StatusPill value={p.status} dot>{ucfirst(p.status)}</StatusPill> },
    {
      key: 'actions',
      label: 'Actions',
      width: '5%',
      render: (p) => (
        <Dropdown
          menuClassName="table-actions-dropdown dropdown-menu-right"
          trigger={({ toggle, open }) => (
            <button className="btn table-actions" type="button" onClick={toggle} aria-expanded={open} aria-label="Actions">
              <i className="fa fa-ellipsis-v" />
            </button>
          )}
        >
          {({ close }) => (
            <>
              <Link className="dropdown-item" to={`/account/referral/payouts/${p.id}/show`} onClick={close}>
                <i className="fa fa-file-text" /> View
              </Link>
              {p.status === 'processing' && (
                <a
                  className="dropdown-item"
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    close();
                    setCancelling(p);
                  }}
                >
                  <i className="fa fa-close" /> Cancel
                </a>
              )}
            </>
          )}
        </Dropdown>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="My Payouts"
        icon={ICON}
        crumbs={[CRUMB, { label: 'My Payouts' }]}
        actions={
          <Button to="/account/referral/payouts/create" className="mt-1">
            Create New Payout Request
          </Button>
        }
      />
      <div className="row">
        <div className="col-lg-12 col-md-12 col-xm-12">
          <Card
            className="overflow-hidden"
            bodyClassName="pt-2"
            title={
              <>
                My Referral Commission Payout Requests <span className="text-muted">(All Time)</span>
              </>
            }
          >
            <DataTable {...table.tableProps} columns={columns} empty={{ text: 'You have not requested any payouts yet' }} />
          </Card>
        </div>
      </div>
      <ConfirmDialog
        open={Boolean(cancelling)}
        title="Confirm Payout Request Cancellation"
        message={cancelling ? `Do you want to cancel this payout request (#${cancelling.requestId})? ${cur.symbol}${cancelling.total} will be returned to your balance.` : ''}
        confirmText="Confirm"
        cancelText="Cancel"
        loading={busy}
        onConfirm={cancel}
        onCancel={() => !busy && setCancelling(null)}
      />
    </>
  );
}
