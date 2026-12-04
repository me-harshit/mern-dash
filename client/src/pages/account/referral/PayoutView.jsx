import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { Button, Card, DetailField, EmptyState, SkeletonText, apiErrorMessages, formatDateTime, ucfirst, useToast } from '../../../components/ui/index.js';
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
      <div className="row">
        <div className="col-lg-5 col-md-5 col-xm-12">
          <Card
            className="overflow-hidden"
            bodyClassName="pt-5"
            title={
              <>
                Payout Request ID: <span className="text-info">{p?.requestId}</span>
              </>
            }
          >
            {loading && <SkeletonText lines={4} />}
            {!loading && state.error && (
              <EmptyState
                title={state.error === 'not-found' ? 'Payout request not found' : 'Could not load this payout request'}
                text={state.error === 'not-found' ? '' : 'Please try again.'}
              />
            )}
            {!loading && p && (
              <div className="ui-fade">
                <div className="row">
                  <DetailField label="Created Date" value={formatDateTime(p.createdAt, tz)} />
                  <DetailField label="Status" value={ucfirst(p.status)} />
                  <DetailField label="Last Updated" value={formatDateTime(p.updatedAt, tz)} />
                </div>
                <div className="row mt-4">
                  <DetailField label="Payment Gateway" value={p.gateway} />
                  <DetailField label="Total Amount" value={`${cur.symbol}${p.total} ${cur.code}`} />
                  {p.hasInvoice && (
                    <DetailField label="Invoice">
                      <a
                        href="#"
                        className="fs-14"
                        onClick={(e) => {
                          e.preventDefault();
                          download();
                        }}
                      >
                        <i className="fa fa-file-pdf mr-1" />
                        Download
                      </a>
                    </DetailField>
                  )}
                </div>
              </div>
            )}
            <div className="border-0 text-right mb-2 mt-8">
              <Button to="/account/referral/payouts">Return</Button>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
