import { useState } from 'react';
import { Link } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  apiErrorMessages,
  formatDateTime,
  useServerTable,
  useToast,
} from '../../../components/ui/index.js';

/**
 * /account/support — port of legacy user/support/index.blade.php.
 * Legacy column "Last Updated Date" shows resolved_on; kept as-is.
 */
const fetchTickets = (params) => api.get('/account/support', { params }).then((r) => r.data);
const showUrl = (t) => `/account/support/${t.ticketId}/show`;

export default function SupportRequests() {
  const { user } = useAuth();
  const toast = useToast();
  const table = useServerTable(fetchTickets, { sort: 'createdAt', dir: 'desc' });
  const [deleting, setDeleting] = useState(null); // ticket row
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    try {
      const r = await api.delete(`/account/support/${deleting.id}`);
      toast.success(r.data.message);
      table.reload();
    } catch (err) {
      toast.error(apiErrorMessages(err, 'There was an error while deleting this support ticket')[0]);
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  };

  const columns = [
    {
      key: 'priority',
      label: 'Priority',
      width: '10%',
      sortable: true,
      render: (t) => <span className={`cell-box priority-${t.priority.toLowerCase()}`}>{t.priority}</span>,
    },
    { key: 'createdAt', label: 'Created Date', width: '10%', sortable: true, render: (t) => <span>{formatDateTime(t.createdAt, user?.timezone)}</span> },
    {
      key: 'ticketId',
      label: 'Ticket ID',
      width: '10%',
      sortable: true,
      render: (t) => <Link to={showUrl(t)}>{t.ticketId}</Link>,
    },
    { key: 'category', label: 'Category', width: '10%', sortable: true, render: (t) => <span className="font-weight-bold">{t.category}</span> },
    { key: 'subject', label: 'Subject', width: '15%', sortable: true },
    {
      key: 'status',
      label: 'Status',
      width: '10%',
      sortable: true,
      render: (t) => <span className={`cell-box support-${t.status.toLowerCase()}`}>{t.status}</span>,
    },
    { key: 'resolvedOn', label: 'Last Updated Date', width: '10%', sortable: true, render: (t) => <span>{formatDateTime(t.resolvedOn, user?.timezone)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      width: '5%',
      render: (t) => (
        <div className="text-nowrap">
          <Link to={showUrl(t)} aria-label="View Support Ticket">
            <i className="fa-solid fa-message-question table-action-buttons view-action-button" title="View Support Ticket" />
          </Link>{' '}
          <a
            href="#"
            aria-label="Delete Support Ticket"
            onClick={(e) => {
              e.preventDefault();
              setDeleting(t);
            }}
          >
            <i className="fa-solid fa-trash-xmark table-action-buttons delete-action-button" title="Delete Support Ticket" />
          </a>
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Support Requests"
        icon="fa-solid fa-messages-question"
        crumbs={[{ label: 'Support Requests' }]}
        actions={
          <Button to="/account/support/create" className="mt-1">
            New Support Request
          </Button>
        }
      />

      <div className="row">
        <div className="col-lg-12 col-md-12 col-xm-12">
          <Card title="My Support Request List" className="overflow-hidden border-0" bodyClassName="pt-2">
            <div className="box-content">
              <DataTable
                {...table.tableProps}
                columns={columns}
                empty={{ image: '/img/files/no-support.png', text: 'You have not created any support tickets yet' }}
              />
            </div>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Confirm Ticket Deletion"
        message={deleting ? `It will permanently delete selected support ticket (#${deleting.ticketId})` : ''}
        confirmText="Delete"
        danger
        loading={busy}
        onConfirm={remove}
        onCancel={() => !busy && setDeleting(null)}
      />
    </>
  );
}
