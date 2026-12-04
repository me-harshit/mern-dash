import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { Card, CopyInput, DataTable, StatCard, useServerTable, useToast } from '../../../components/ui/index.js';
import { CRUMB, ICON, commissionColumns, usd } from './shared.jsx';

/** /account/referral/all — port of legacy user/referrals/referrals/index.blade.php ("My Team"). */
const fetchTeam = (params) => api.get('/account/referral/team', { params }).then((r) => r.data);
export default function ReferralTeam() {
  const { user } = useAuth();
  const toast = useToast();
  const table = useServerTable(fetchTeam, { sort: 'createdAt', dir: 'desc' });
  const extra = table.data;
  const s = extra?.stats;
  const col = 'col-xl-3 col-lg-6 col-md-6 col-xm-12';

  return (
    <>
      <PageHeader title="My Team" icon={ICON} crumbs={[CRUMB, { label: 'My Referrals' }]} />

      <div className="row">
        <StatCard col={col} index={0} icon="fa fa-money-bill-alt" loading={!s} value={s?.earning || 0} format={(n) => usd(n)} title={<>Your Earning <small className="text-muted">(All Time)</small></>} />
        <StatCard col={col} index={1} pink icon="fa fa-money-bill-alt" loading={!s} value={s?.commission || 0} format={(n) => usd(n)} title="Total Earned Commission" />
        <StatCard col={col} index={2} icon="fa fa-users" loading={!s} value={s?.teamSize || 0} to="/account/referral/invite" title={<>Total Teams <small>(All Time)</small></>} />
        <div className={col}>
          <div className="dm-kpi dm-kpi-share dm-rise" style={{ '--i': 3 }}>
            <div className="dm-kpi-top">
              <span className="dm-tile dm-tone-pink">
                <i className="fa-solid fa-link" />
              </span>
            </div>
            <span className="dm-kpi-label">My Referral URL</span>
            <CopyInput value={extra?.referralUrl || ''} label="Copy Referral Link" onCopied={() => toast.success('Referral link copied')} />
          </div>
        </div>
      </div>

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
          >
            <DataTable {...table.tableProps} columns={commissionColumns(user?.timezone)} empty={{ text: 'No commissions earned yet' }} />
          </Card>
        </div>
      </div>
    </>
  );
}
