import { useCallback } from 'react';
import { useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { Button, Card, DataTable, useServerTable } from '../../../components/ui/index.js';
import { CRUMB, ICON, commissionColumns } from './shared.jsx';

/** /account/referral/invoices/:project/:email — port of legacy referrals/details.blade.php (every commission of one referral + project). */
export default function ReferralTeamDetail() {
  const { project, email } = useParams();
  const { user } = useAuth();
  const fetcher = useCallback(
    (params) => api.get('/account/referral/team/detail', { params: { ...params, project, email } }).then((r) => r.data),
    [project, email]
  );
  const table = useServerTable(fetcher, { sort: 'createdAt', dir: 'desc' });

  return (
    <>
      <PageHeader title="My Referrals" icon={ICON} crumbs={[CRUMB, { label: 'My Referrals', to: '/account/referral/all' }, { label: project }]} />
      <div className="row">
        <div className="col-lg-12 col-md-12 col-xm-12">
          <Card
            className="overflow-hidden"
            bodyClassName="pt-2"
            title={
              <>
                Earned Commissions <span className="text-muted">(All Time)</span>
              </>
            }
            actions={<Button to="/account/referral/all" variant="cancel" size="sm">Return</Button>}
          >
            <DataTable {...table.tableProps} columns={commissionColumns(user?.timezone, { currency: false, link: false })} empty={{ text: 'No commissions found' }} />
          </Card>
        </div>
      </div>
    </>
  );
}
