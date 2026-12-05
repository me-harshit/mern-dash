import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import {
  Avatar,
  Button,
  Card,
  CopyInput,
  EmptyState,
  FormField,
  Input,
  Modal,
  SkeletonText,
  StatusPill,
  Textarea,
  apiErrorMessages,
  formatDateTime,
  useToast,
} from '../../../components/ui/index.js';
import { FINANCE_CRUMB, GATEWAY_LABELS, PAYOUT_LABELS, usd } from './shared.js';

/**
 * /admin/referral/payouts/:id/show — legacy admin/finance/referrals/payouts/show.blade.php.
 * Shows where to send the money (the user's saved gateway details) and their invoice PDF; the decision is one of
 * Mark as paid (after paying outside Dash, optional transaction reference) · Decline · Cancel — the last two return
 * the amount to the user's balance. A decided request can't be changed again.
 */
const ACTIONS = {
  completed: {
    title: 'Mark as paid',
    intro: 'Pay the user first (PayPal, Payoneer or bank), then record it here. Dash does not send the money.',
    confirm: 'Mark as paid',
    icon: 'fa-solid fa-circle-check',
    reference: true,
  },
  declined: {
    title: 'Decline payout',
    intro: 'The amount goes back to the user’s balance. Tell them why — they see this note.',
    confirm: 'Decline',
    icon: 'fa-solid fa-ban',
    danger: true,
  },
  cancelled: {
    title: 'Cancel payout',
    intro: 'For requests that shouldn’t be processed (duplicates, user asked to cancel). The amount goes back to the user’s balance.',
    confirm: 'Cancel request',
    icon: 'fa-solid fa-rotate-left',
    danger: true,
  },
};

export default function PayoutShow() {
  const { id } = useParams();
  const { user: me } = useAuth();
  const toast = useToast();
  const [res, setRes] = useState({ id: null, data: null, error: null });
  const [pdf, setPdf] = useState({ id: null, url: null, error: null });
  const [action, setAction] = useState(null); // 'completed' | 'declined' | 'cancelled'
  const [form, setForm] = useState({ reference: '', note: '' });
  const [busy, setBusy] = useState(false);
  const tz = me?.timezone;

  const load = () =>
    api
      .get(`/admin/finance/payouts/${id}`)
      .then((r) => setRes({ id, data: r.data, error: null }))
      .catch((err) => setRes({ id, data: null, error: err.response?.status === 404 ? 'This payout request doesn’t exist.' : apiErrorMessages(err)[0] }));

  useEffect(() => {
    let alive = true;
    api
      .get(`/admin/finance/payouts/${id}`)
      .then((r) => alive && setRes({ id, data: r.data, error: null }))
      .catch((err) => alive && setRes({ id, data: null, error: err.response?.status === 404 ? 'This payout request doesn’t exist.' : apiErrorMessages(err)[0] }));
    let url = null;
    api
      .get(`/admin/finance/payouts/${id}/invoice`, { responseType: 'blob' })
      .then((r) => {
        url = URL.createObjectURL(r.data);
        if (alive) setPdf({ id, url, error: null });
      })
      .catch(() => alive && setPdf({ id, url: null, error: 'No invoice file' }));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);

  const data = res.id === id ? res.data : null;
  const p = data?.payout;
  const u = data?.user;
  const cur = data?.currency;
  const open = p?.status === 'processing';
  const crumbs = [FINANCE_CRUMB, { label: 'Referral Payouts', to: '/admin/referral/payouts' }, { label: p ? p.requestId : 'Request' }];

  const submit = async (status) => {
    setBusy(true);
    try {
      const r = await api.put(`/admin/finance/payouts/${id}`, { status, reference: form.reference, note: form.note });
      toast.success(r.data.message);
      setAction(null);
      await load();
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setBusy(false);
    }
  };

  if (res.error && res.id === id) {
    return (
      <>
        <PageHeader title="Payout Request" icon="fa-solid fa-money-bill-transfer" crumbs={crumbs} />
        <Card>
          <EmptyState icon="fa-regular fa-money-bill-transfer" text={res.error} action={<Button to="/admin/referral/payouts">Back to payouts</Button>} />
        </Card>
      </>
    );
  }

  const method = u?.paymentMethod || p?.gateway;
  const payTo =
    method === 'PayPal' ? [['PayPal ID', u?.paypal]] : method === 'Payoneer' ? [['Payoneer ID', u?.payoneer]] : method === 'BankTransfer' ? [['Bank details', u?.bankRequisites]] : [];

  return (
    <>
      <PageHeader title="Payout Request" icon="fa-solid fa-money-bill-transfer" crumbs={crumbs} />
      <Card>
        {!p ? (
          <SkeletonText lines={5} />
        ) : (
          <div className="dm-payout-head">
            <div>
              <span className="dm-detail-eyebrow">
                Request <span className="dm-mono">{p.requestId}</span>
              </span>
              <div className="dm-payout-amount">{usd(p.total, cur)}</div>
              <span className="fs-13 text-muted">
                Requested {formatDateTime(p.createdAt, tz)} · {GATEWAY_LABELS[p.gateway] || p.gateway || 'no gateway'}
              </span>
            </div>
            <StatusPill value={p.status} dot>
              {PAYOUT_LABELS[p.status] || p.status}
            </StatusPill>
          </div>
        )}
      </Card>
      <div className="row">
        <div className="col-xl-8 col-lg-7 order-2 order-lg-1">

          <Card
            title="User’s invoice"
            actions={
              pdf.url && (
                <a className="fs-13" href={pdf.url} download={`payout-${p?.requestId || id}.pdf`}>
                  <i className="fa-solid fa-download" aria-hidden="true" /> Download
                </a>
              )
            }
          >
            {pdf.id !== id ? (
              <SkeletonText lines={6} />
            ) : pdf.url ? (
              <iframe className="dm-pdf" src={pdf.url} title="Invoice PDF" />
            ) : (
              <EmptyState icon="fa-regular fa-file-pdf" text="No invoice file was attached to this request." />
            )}
          </Card>
        </div>

        <div className="col-xl-4 col-lg-5 order-1 order-lg-2">
          <Card title="Pay to">
            {!data ? (
              <SkeletonText lines={5} />
            ) : (
              <>
                {u && (
                  <div className="dm-side-user">
                    <Avatar user={u} size={44} />
                    <span>
                      <strong>{u.name}</strong>
                      <small>{u.email}</small>
                    </span>
                  </div>
                )}
                <p className="fs-12 text-muted mb-2">
                  Method: <strong className="text-body">{GATEWAY_LABELS[method] || method || 'Not set'}</strong>
                  {u?.paymentMethod && p?.gateway && u.paymentMethod !== p.gateway && <> (request was made with {GATEWAY_LABELS[p.gateway] || p.gateway})</>}
                </p>
                {payTo.length ? (
                  payTo.map(([label, value]) =>
                    value ? (
                      label === 'Bank details' ? (
                        <div key={label} className="dm-bank">
                          <span className="dm-person-label">{label}</span>
                          <pre>{value}</pre>
                        </div>
                      ) : (
                        <FormField key={label} label={label}>
                          <CopyInput value={value} />
                        </FormField>
                      )
                    ) : (
                      <p key={label} className="text-danger fs-13">
                        The user hasn’t saved their {label}.
                      </p>
                    )
                  )
                ) : (
                  <p className="text-danger fs-13">The user hasn’t set up a payment gateway.</p>
                )}
                {u && (
                  <dl className="dm-person-info dm-side-info">
                    <div>
                      <dt>Current balance</dt>
                      <dd>{usd(u.balance, cur)}</dd>
                    </div>
                    <div>
                      <dt>Paid out so far</dt>
                      <dd>{usd(u.paidOut, cur)}</dd>
                    </div>
                    <div>
                      <dt>Other open requests</dt>
                      <dd>{u.otherOpen || 'None'}</dd>
                    </div>
                    <div>
                      <dt>Country</dt>
                      <dd>{u.country || '—'}</dd>
                    </div>
                  </dl>
                )}
              </>
            )}
          </Card>

          <Card title={open ? 'Decision' : 'Outcome'}>
            {!p ? (
              <SkeletonText lines={4} />
            ) : open ? (
              <div className="dm-decision">
                <Button icon="fa-solid fa-circle-check" onClick={() => setAction('completed')}>
                  Mark as paid
                </Button>
                <Button variant="light" className="dm-btn-danger-soft" icon="fa-solid fa-ban" onClick={() => setAction('declined')}>
                  Decline
                </Button>
                <Button variant="light" icon="fa-solid fa-rotate-left" onClick={() => setAction('cancelled')}>
                  Cancel request
                </Button>
                {p.note && (
                  <p className="fs-12 text-muted mb-0 mt-2">
                    Note: <span className="text-body">{p.note}</span>
                  </p>
                )}
              </div>
            ) : (
              <dl className="dm-person-info dm-side-info">
                <div>
                  <dt>Status</dt>
                  <dd>
                    <StatusPill value={p.status}>{PAYOUT_LABELS[p.status]}</StatusPill>
                  </dd>
                </div>
                <div>
                  <dt>Decided</dt>
                  <dd>{p.processedAt ? formatDateTime(p.processedAt, tz) : '—'}</dd>
                </div>
                {p.processedBy && (
                  <div>
                    <dt>By</dt>
                    <dd>{p.processedBy}</dd>
                  </div>
                )}
                {p.reference && (
                  <div>
                    <dt>Reference</dt>
                    <dd className="dm-mono">{p.reference}</dd>
                  </div>
                )}
                {p.note && (
                  <div>
                    <dt>Note</dt>
                    <dd>{p.note}</dd>
                  </div>
                )}
              </dl>
            )}
          </Card>
        </div>
      </div>

      <Modal
        open={Boolean(action)}
        onClose={() => !busy && setAction(null)}
        title={action && ACTIONS[action].title}
        footer={
          action && (
            <>
              <Button variant="cancel" onClick={() => setAction(null)} disabled={busy}>
                Back
              </Button>
              <Button variant={ACTIONS[action].danger ? 'danger' : 'primary'} icon={ACTIONS[action].icon} loading={busy} onClick={() => submit(action)}>
                {ACTIONS[action].confirm}
              </Button>
            </>
          )
        }
      >
        {action && p && (
          <>
            <p className="fs-13">
              <strong>{usd(p.total, cur)}</strong> to {u?.name || 'the user'} · {ACTIONS[action].intro}
            </p>
            {ACTIONS[action].reference && (
              <FormField label="Transaction reference" hint="optional">
                <Input value={form.reference} onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))} maxLength={200} placeholder="e.g. PayPal transaction ID" />
              </FormField>
            )}
            <FormField label={action === 'completed' ? 'Note to the user' : 'Reason'} hint={action === 'completed' ? 'optional' : 'recommended'}>
              <Textarea rows={3} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} maxLength={1000} />
            </FormField>
            <div className="fs-12 text-muted">The user gets a notification and an email. This can’t be changed afterwards.</div>
          </>
        )}
      </Modal>
    </>
  );
}
