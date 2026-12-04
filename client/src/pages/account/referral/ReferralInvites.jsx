import { useState } from 'react';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { Button, Card, DataTable, apiErrorMessages, formatDateTime, useServerTable, useToast } from '../../../components/ui/index.js';
import { ICON } from './shared.jsx';

/** /account/referral/invite — port of legacy user/referrals/invite/index.blade.php ("Invited Users"). */
const fetchInvites = (params) => api.get('/account/referral/invites', { params }).then((r) => r.data);

export default function ReferralInvites() {
  const { user } = useAuth();
  const toast = useToast();
  const table = useServerTable(fetchInvites, { sort: 'createdAt', dir: 'desc' });
  const [sending, setSending] = useState(null);
  const tz = user?.timezone;

  const resend = async (row) => {
    setSending(row.id);
    try {
      const r = await api.post(`/account/referral/invites/${row.id}/resend`);
      toast.success(r.data.message);
    } catch (err) {
      toast.error(apiErrorMessages(err, 'Sending email failed, please try again.')[0]);
    } finally {
      setSending(null);
    }
  };

  const columns = [
    { key: 'email', label: 'Email', width: '5%', sortable: true },
    { key: 'createdAt', label: 'Send Date', width: '7%', sortable: true, render: (r) => <span>{formatDateTime(r.createdAt, tz).slice(0, 11)}</span> },
    { key: 'status', label: 'Status', width: '7%', render: (r) => <span className={`cell-box transcribe-${r.status.toLowerCase()}`}>{r.status}</span> },
    {
      key: 'registeredAt',
      label: 'Registration Date/Time',
      width: '7%',
      render: (r) => {
        const d = formatDateTime(r.registeredAt, tz);
        return (
          <span>
            Date: {d ? d.slice(0, 11) : 'N/A'}
            <br />
            Time: {d ? d.slice(12) : 'N/A'}
          </span>
        );
      },
    },
    {
      key: 'actions',
      label: 'Action',
      width: '8%',
      render: (r) => (
        <Button loading={sending === r.id} disabled={Boolean(sending)} onClick={() => resend(r)}>
          Resend Invite
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Invites"
        icon={ICON}
        crumbs={[{ label: 'Invite' }]}
        actions={
          <Button to="/account/referral" className="mt-1">
            Invite a Friend
          </Button>
        }
      />
      <div className="row">
        <div className="col-lg-12 col-md-12 col-xm-12">
          <Card title="Invited Users" bodyClassName="pt-2">
            <div className="box-content">
              <DataTable {...table.tableProps} columns={columns} empty={{ text: 'You have not invited anyone yet' }} />
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
