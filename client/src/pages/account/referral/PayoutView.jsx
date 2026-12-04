import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { Button, DetailView, EmptyState, StatusPill, apiErrorMessages, formatDateTime, ucfirst, useToast } from '../../../components/ui/index.js';
import { CRUMB, ICON } from './shared.jsx';

/** /account/referral/payouts/:id/show — port of legacy payouts/show.blade.php (+ download of your own invoice PDF). */
export default function PayoutView() {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [state, setState] = useState({ id: null, payout: null, currency: null, error: null });

  useEffect(() => {
    let alive = true;
    api
      .get(`/account/referral/payouts/${encodeURIComponent(id)}`)
      .then((r) => alive && setState({ id, payout: r.data.payout, currency: r.data.currency, error: null }))
      .catch((err) => alive && setState({ id, payout: null, error: err.response?.status === 404 ? 'not-found' : 'failed' }));
    return () => {
      alive = false;
    };
  }, [id]);

  const loading = state.id !== id;
  const p = state.payout;
  const cur = state.currency || { code: 'USD', symbol: '$' };
  const tz = user?.timezone;

  const download = async () => {
    try {
      const r = await api.get(`/account/referral/payouts/${p.id}/invoice`, { responseType: 'blob' });
      const url = URL.createObjectURL(r.data);
      const a = Object.assign(document.createElement('a'), { href: url, download: `payout-${p.requestId}.pdf` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      toast.error(err.response?.status === 404 ? 'Invoice file not found' : apiErrorMessages(err)[0]);
    }
  };

  return (
    <>
      <PageHeader
        title="View Payout Request"
        icon={ICON}
        crumbs={[CRUMB, { label: 'Referral Payouts', to: '/account/referral/payouts' }, { label: 'View Payout Request' }]}
      />
      <DetailView
        loading={loading}
        error={
          state.error && (
            <EmptyState
              icon="fa-solid fa-money-check-dollar"
              title={state.error === 'not-found' ? 'Payout request not found' : 'Could not load this payout request'}
              text={state.error === 'not-found' ? '' : 'Please try again.'}
            />
          )
        }
        eyebrow="Payout request"
        id={p?.requestId}
        title={p && `${cur.symbol}${p.total} ${cur.code}`}
        status={p && <StatusPill value={p.status}>{ucfirst(p.status)}</StatusPill>}
        fields={
          p
            ? [
                { icon: 'fa-solid fa-building-columns', label: 'Payment gateway', value: p.gateway },
                { icon: 'fa-solid fa-calendar', label: 'Created date', value: formatDateTime(p.createdAt, tz) },
                { icon: 'fa-solid fa-clock-rotate-left', label: 'Last updated', value: formatDateTime(p.updatedAt, tz) },
              ]
            : []
        }
        back={{ to: '/account/referral/payouts', label: 'Back to payouts' }}
        actions={
          p?.hasInvoice && (
            <Button icon="fa-solid fa-file-pdf" onClick={download}>
              Download invoice
            </Button>
          )
        }
      />
    </>
  );
}
