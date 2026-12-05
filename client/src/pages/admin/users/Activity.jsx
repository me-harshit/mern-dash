import { useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { Avatar, Button, Card, DataTable, StatusPill, formatDateTime, useServerTable } from '../../../components/ui/index.js';
import { device, groupLabel } from './shared.js';

/**
 * /admin/accounts/activity — legacy admin/users/activity.blade.php: each user's latest activity (login / IP / device).
 * /admin/accounts/activity/:email — legacy activityByEmail: that user's full history.
 * "Login as user" sessions are logged on the admin's row (action impersonate + the user's email).
 */
export default function Activity() {
  const { email } = useParams();
  return email ? <UserActivity email={email} /> : <AllActivity />;
}

const fetchAll = (params) => api.get('/admin/users/activity', { params }).then((r) => r.data);

const actionCell = (a) =>
  a.action === 'impersonate' ? (
    <StatusPill tone="pink">
      Login as {a.targetEmail || 'user'}
    </StatusPill>
  ) : (
    <StatusPill tone="blue">Login</StatusPill>
  );

function AllActivity() {
  const { user: me } = useAuth();
  const table = useServerTable(fetchAll, { sort: 'createdAt', dir: 'desc' });
  const columns = [
    {
      key: 'name',
      label: 'User',
      sortable: true,
      render: (a) => (
        <Link to={`/admin/accounts/${a.user.id}/show`} className="dm-user-cell">
          <Avatar user={a.user} size={34} />
          <span>
            <strong>{a.user.name || '—'}</strong>
            <small>{a.user.email}</small>
          </span>
        </Link>
      ),
    },
    { key: 'group', label: 'Group', sortable: true, render: (a) => groupLabel(a.user.group) },
    { key: 'action', label: 'Last action', render: actionCell },
    { key: 'ipAddress', label: 'IP Address', sortable: true, render: (a) => a.ipAddress || '—' },
    { key: 'device', label: 'Device', render: (a) => <span title={a.userAgent || ''}>{device(a.userAgent)}</span> },
    { key: 'createdAt', label: 'Last Activity', sortable: true, render: (a) => formatDateTime(a.createdAt, me?.timezone) },
    {
      key: 'logins',
      label: 'History',
      render: (a) => (
        <Link to={`/admin/accounts/activity/${encodeURIComponent(a.user.email)}`} className="text-nowrap">
          {a.logins} event{a.logins === 1 ? '' : 's'} <i className="fa-solid fa-arrow-right fs-11" aria-hidden="true" />
        </Link>
      ),
    },
  ];
  return (
    <>
      <PageHeader title="Activity Monitoring" icon="fa-solid fa-chart-network" crumbs={[{ label: 'User Management' }, { label: 'Activity Monitoring' }]} />
      <Card title="Latest activity per user" className="overflow-hidden" bodyClassName="pt-2">
        <DataTable {...table.tableProps} columns={columns} empty={{ icon: 'fa-regular fa-clock', text: 'No activity recorded yet' }} />
      </Card>
    </>
  );
}

function UserActivity({ email }) {
  const { user: me } = useAuth();
  const fetcher = useCallback((params) => api.get(`/admin/users/activity/${encodeURIComponent(email)}`, { params }).then((r) => r.data), [email]);
  const table = useServerTable(fetcher, { sort: 'createdAt', dir: 'desc' });
  const u = table.data?.user;
  const notFound = table.error?.response?.status === 404;
  const columns = [
    { key: 'createdAt', label: 'Date', sortable: true, render: (a) => formatDateTime(a.createdAt, me?.timezone) },
    { key: 'action', label: 'Action', render: actionCell },
    { key: 'ipAddress', label: 'IP Address', sortable: true, render: (a) => a.ipAddress || '—' },
    { key: 'userAgent', label: 'Device', sortable: true, render: (a) => <span title={a.userAgent || ''}>{device(a.userAgent)}</span> },
  ];
  return (
    <>
      <PageHeader
        title={u ? `Activity — ${u.name || u.email}` : 'User Activity'}
        icon="fa-solid fa-clock-rotate-left"
        crumbs={[{ label: 'User Management' }, { label: 'Activity Monitoring', to: '/admin/accounts/activity' }, { label: u?.name || email }]}
        actions={
          u && (
            <Button variant="light" to={`/admin/accounts/${u.id}/show`} icon="fa-solid fa-user">
              View profile
            </Button>
          )
        }
      />
      <Card title={u ? `${u.email} · ${groupLabel(u.group)}` : email} className="overflow-hidden" bodyClassName="pt-2">
        {notFound ? (
          <p className="text-muted mb-0">There is no user with this email address.</p>
        ) : (
          <DataTable {...table.tableProps} columns={columns} empty={{ icon: 'fa-regular fa-clock', text: 'No activity recorded for this user' }} />
        )}
      </Card>
    </>
  );
}
