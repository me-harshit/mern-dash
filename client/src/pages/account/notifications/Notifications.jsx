import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useNavData } from '../../../layouts/AppLayout.jsx';
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  apiErrorMessages,
  formatDateTime,
  ucfirst,
  useServerTable,
  useToast,
} from '../../../components/ui/index.js';

/**
 * /account/notification — port of legacy user/notification/index.blade.php (DataTables list).
 * Columns, labels, buttons and confirm texts follow the legacy page.
 * Added: "Delete Selected" button (legacy had the handler but no button) and bold subjects for unread rows.
 */
const fetchNotifications = (params) => api.get('/account/notifications', { params }).then((r) => r.data);

const CONFIRMS = {
  markAll: {
    title: 'Mark All as Read',
    message: 'Are you sure you want to mark all notifications as read?',
    confirmText: 'Yes',
  },
  deleteAll: {
    title: 'Confirm Notification Deletion',
    message: 'It will permanently delete All the notifications',
    confirmText: 'Delete',
    danger: true,
  },
  deleteSelected: {
    title: 'Confirm Notification Deletion',
    message: 'Warning! This action will delete the selected notifications permanently.',
    confirmText: 'Delete',
    danger: true,
  },
  deleteOne: {
    title: 'Confirm Notification Deletion',
    message: 'It will permanently delete this notification',
    confirmText: 'Delete',
    danger: true,
  },
};

export default function Notifications() {
  const { user } = useAuth();
  const { reloadNav } = useNavData();
  const toast = useToast();
  const table = useServerTable(fetchNotifications, { sort: 'createdAt', dir: 'desc' });
  const [selected, setSelected] = useState([]);
  const [confirm, setConfirm] = useState(null); // { kind, id? }
  const [busy, setBusy] = useState(false);

  const { reload } = table;
  const run = useCallback(
    async (kind, id) => {
      setBusy(true);
      try {
        let res;
        if (kind === 'markAll') res = await api.post('/account/notifications/mark-read');
        if (kind === 'deleteAll') res = await api.post('/account/notifications/delete', { all: true });
        if (kind === 'deleteSelected') res = await api.post('/account/notifications/delete', { ids: selected });
        if (kind === 'deleteOne') res = await api.delete(`/account/notifications/${id}`);
        if (kind !== 'markAll') setSelected((s) => (kind === 'deleteOne' ? s.filter((x) => x !== String(id)) : []));
        toast.success(res.data.message);
        reload();
        reloadNav();
      } catch (err) {
        toast.error(apiErrorMessages(err, 'Something went wrong!')[0]);
      } finally {
        setBusy(false);
        setConfirm(null);
      }
    },
    [selected, toast, reload, reloadNav]
  );

  const hasRows = table.tableProps.total > 0;
  const unread = table.data?.unread ?? 0;

  const columns = [
    {
      key: 'type',
      label: 'Type',
      width: '10%',
      sortable: true,
      render: (n) => <span className={`cell-box notification-${n.type.toLowerCase()}`}>{n.type}</span>,
    },
    { key: 'createdAt', label: 'Received On', width: '10%', sortable: true, render: (n) => <span>{formatDateTime(n.createdAt, user?.timezone)}</span> },
    { key: 'action', label: 'User Action', width: '10%', sortable: true, render: (n) => <span className="font-weight-bold">{n.action}</span> },
    { key: 'sender', label: 'Sender', width: '10%', sortable: true, render: (n) => <span>{ucfirst(n.sender)}</span> },
    {
      key: 'subject',
      label: 'Subject',
      width: '20%',
      sortable: true,
      render: (n) => (
        <Link to={`/account/notification/${n.id}`} className={n.readAt ? 'text-dark' : 'text-dark font-weight-bold'}>
          {n.subject}
        </Link>
      ),
    },
    { key: 'readAt', label: 'Read On', width: '10%', sortable: true, render: (n) => <span>{formatDateTime(n.readAt, user?.timezone)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      width: '5%',
      render: (n) => (
        <div className="text-nowrap">
          <Link to={`/account/notification/${n.id}`} aria-label="View Notification">
            <i className="fa-solid fa-bell-exclamation table-action-buttons view-action-button" title="View Notification" />
          </Link>{' '}
          <a
            href="#"
            aria-label="Delete Notification"
            onClick={(e) => {
              e.preventDefault();
              setConfirm({ kind: 'deleteOne', id: n.id });
            }}
          >
            <i className="fa-solid fa-trash-xmark table-action-buttons delete-action-button" title="Delete Notification" />
          </a>
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Notifications"
        icon="fa-solid fa-message-exclamation"
        crumbs={[{ label: 'Notifications' }]}
        actions={
          <>
            {selected.length > 0 && (
              <Button variant="primary" className="pinkbtn mr-1 ui-fade" onClick={() => setConfirm({ kind: 'deleteSelected' })}>
                Delete Selected ({selected.length})
              </Button>
            )}
            <Button onClick={() => setConfirm({ kind: 'markAll' })} disabled={!unread}>
              Mark All as Read
            </Button>{' '}
            <Button className="mt-1 pinkbtn" onClick={() => setConfirm({ kind: 'deleteAll' })} disabled={!hasRows}>
              Delete All Notifications
            </Button>
          </>
        }
      />

      <div className="row">
        <div className="col-lg-12 col-md-12 col-xm-12">
          <Card title="My Notifications" className="overflow-hidden border-0" bodyClassName="pt-2">
            <DataTable
              {...table.tableProps}
              columns={columns}
              selectable
              selected={selected}
              onSelectedChange={setSelected}
              empty={{ image: '/img/files/no-notification.png', text: 'There are no notifications for you yet' }}
            />
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(confirm)}
        {...(confirm ? CONFIRMS[confirm.kind] : {})}
        loading={busy}
        onConfirm={() => run(confirm.kind, confirm.id)}
        onCancel={() => !busy && setConfirm(null)}
      />
    </>
  );
}
