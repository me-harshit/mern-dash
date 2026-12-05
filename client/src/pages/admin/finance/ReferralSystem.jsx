import { useEffect, useState } from 'react';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import {
  Button,
  Card,
  DataTable,
  FormField,
  Input,
  SegmentedControl,
  SkeletonText,
  StatCard,
  Textarea,
  UnsavedChangesPrompt,
  apiErrorMessages,
  formatDateTime,
  useServerTable,
  useToast,
} from '../../../components/ui/index.js';
import UserCell from '../UserCell.jsx';
import { FINANCE_CRUMB, usd } from './shared.js';

/**
 * /admin/referral/settings — legacy admin/finance/referrals/index.blade.php: KPIs (referred users, income, commission),
 * the commission list, top referrers and the referral settings (commission %, payout threshold, headline, guideline).
 * Settings now live in the `settings` collection and apply at once (legacy rewrote .env). Dropped: "enable" + payment
 * policy (they only drove the TTS subscription commission).
 */
const fetchReferrals = (params) => api.get('/admin/finance/referrals', { params }).then((r) => r.data);
const fetchTop = (params) => api.get('/admin/finance/referrals/top', { params }).then((r) => r.data);

export default function ReferralSystem() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [overview, setOverview] = useState(null);
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('referrals');
  const cur = overview?.currency;

  useEffect(() => {
    api.get('/admin/finance/referrals/overview').then((r) => {
      setOverview(r.data);
      const s = r.data.settings;
      const f = { commission: String(s.commission), payoutThreshold: String(s.payoutThreshold), headline: s.headline || '', guideline: s.guideline || '' };
      setForm(f);
      setSaved(f);
    });
  }, []);

  const dirty = form && saved && JSON.stringify(form) !== JSON.stringify(saved);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const r = await api.put('/admin/finance/referrals/settings', form);
      toast.success(r.data.message);
      setSaved(form);
      setOverview((o) => ({ ...o, settings: r.data.settings }));
    } catch (err) {
      setErrors(Object.fromEntries(Object.entries(err.response?.data?.errors || {}).map(([k, v]) => [k, v[0]])));
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setBusy(false);
    }
  };

  const k = overview?.kpis;
  return (
    <>
      <PageHeader title="Referral System" icon="fa-solid fa-share-nodes" crumbs={[FINANCE_CRUMB, { label: 'Referral System' }]} />
      <div className="row dm-eq">
        <StatCard col="col-6 col-xl-3" index={0} icon="fa-regular fa-user-plus" title="Referred users" value={k?.referred} note="earned a commission at least once" loading={!k} />
        <StatCard col="col-6 col-xl-3" index={1} tone="green" icon="fa-regular fa-sack-dollar" title="Referred users’ earnings" value={k?.income} format={(n) => usd(n, cur)} note="what the commission was based on" loading={!k} />
        <StatCard col="col-6 col-xl-3" index={2} tone="pink" icon="fa-regular fa-hand-holding-dollar" title="Commission paid" value={k?.commission} format={(n) => usd(n, cur)} note={k && `${usd(k.balances, cur)} in user balances`} loading={!k} />
        <StatCard
          col="col-6 col-xl-3"
          index={3}
          tone="amber"
          icon="fa-regular fa-money-bill-transfer"
          title="Paid out"
          value={k?.paid} format={(n) => usd(n, cur)}
          note={k && `${usd(k.pending, cur)} waiting`}
          to="/admin/referral/payouts"
          loading={!k}
        />
      </div>

      <form onSubmit={save} noValidate>
        <Card
          title="Settings"
          actions={
            <Button type="submit" size="sm" icon="fa-solid fa-floppy-disk" loading={busy} disabled={!dirty}>
              Save settings
            </Button>
          }
        >
          {!form ? (
            <SkeletonText lines={5} />
          ) : (
            <div className="row">
              <div className="col-lg-5">
                <div className="row">
                  <FormField col="col-6" label="Commission (%)" required error={errors.commission}>
                    <Input type="number" min="0" max="100" step="0.01" inputMode="decimal" value={form.commission} onChange={set('commission')} />
                  </FormField>
                  <FormField col="col-6" label={`Payout threshold (${cur?.code || 'USD'})`} required error={errors.payoutThreshold}>
                    <Input type="number" min="0" step="0.01" inputMode="decimal" value={form.payoutThreshold} onChange={set('payoutThreshold')} />
                  </FormField>
                </div>
                <p className="fs-12 text-muted">
                  A referrer earns {Number(form.commission) || 0}% of what their referred users earn (unless an invoice upload sets the amount). Users can request a payout once
                  their balance reaches {usd(form.payoutThreshold, cur)}. Changes apply at once.
                </p>
                <FormField label="Headline" required error={errors.headline} hint="on the user’s Affiliate Program page">
                  <Input value={form.headline} onChange={set('headline')} maxLength={500} />
                </FormField>
              </div>
              <div className="col-lg-7">
                <FormField label="Guideline" required error={errors.guideline}>
                  <Textarea rows={8} value={form.guideline} onChange={set('guideline')} maxLength={10000} />
                </FormField>
              </div>
            </div>
          )}
        </Card>
      </form>

      <Card
        className="overflow-hidden"
        bodyClassName="pt-3"
        title={tab === 'referrals' ? 'Commissions' : 'Top referrers'}
        actions={
          <SegmentedControl
            value={tab}
            onChange={setTab}
            label="List"
            options={[
              { value: 'referrals', label: 'Commissions' },
              { value: 'top', label: 'Top referrers' },
            ]}
          />
        }
      >
        {tab === 'referrals' ? <Commissions tz={me?.timezone} cur={cur} /> : <TopReferrers cur={cur} />}
      </Card>
      <UnsavedChangesPrompt when={Boolean(dirty) && !busy} />
    </>
  );
}

function Commissions({ tz, cur }) {
  const table = useServerTable(fetchReferrals, { sort: 'createdAt', dir: 'desc' });
  const columns = [
    { key: 'referrer', label: 'Referrer', render: (r) => <UserCell user={r.referrer.id ? r.referrer : null} fallback={r.referrer.email || '—'} /> },
    { key: 'referred', label: 'Referred user', render: (r) => <UserCell user={r.referred.id ? r.referred : null} fallback={r.referred.email || '—'} /> },
    {
      key: 'createdAt',
      label: 'Project / date',
      sortable: true,
      render: (r) => (
        <span className="dm-ticket-cell">
          <strong>{r.project || '—'}</strong>
          <small>{formatDateTime(r.createdAt, tz)}</small>
        </span>
      ),
    },
    {
      key: 'commission',
      label: 'Commission',
      sortable: true,
      className: 'dm-num',
      render: (r) => (
        <span className="dm-ticket-cell">
          <strong>{usd(r.commission, cur)}</strong>
          <small>
            of {usd(r.payment, cur)}
            {r.payment > 0 ? ` · ${Math.round((r.commission / r.payment) * 1000) / 10}%` : ''}
          </small>
        </span>
      ),
    },
  ];
  return <DataTable {...table.tableProps} columns={columns} empty={{ icon: 'fa-regular fa-share-nodes', text: 'No referral commissions yet' }} />;
}

function TopReferrers({ cur }) {
  const table = useServerTable(fetchTop, { sort: 'commission', dir: 'desc' });
  const start = ((table.data?.page || 1) - 1) * (Number(table.data?.perPage) || 0);
  const columns = [
    { key: 'rank', label: '#', width: '50px', render: (r) => <span className="text-muted">{start + table.data.rows.indexOf(r) + 1}</span> },
    { key: 'user', label: 'Referrer', render: (r) => <UserCell user={r.user} /> },
    { key: 'referralId', label: 'Referral ID', render: (r) => <span className="dm-mono">{r.user.referralId || '—'}</span> },
    { key: 'referred', label: 'Referred', sortable: true, className: 'dm-num' },
    { key: 'payment', label: 'Their earnings', sortable: true, className: 'dm-num', render: (r) => usd(r.payment, cur) },
    { key: 'commission', label: 'Commission', sortable: true, className: 'dm-num', render: (r) => <strong>{usd(r.commission, cur)}</strong> },
  ];
  return <DataTable {...table.tableProps} columns={columns} empty={{ icon: 'fa-regular fa-trophy', text: 'No referrers yet' }} />;
}
