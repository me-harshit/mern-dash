import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { Button, Card, FileInput, FormField, Input, Modal, SkeletonText, StatusPill, UnsavedChangesPrompt, apiErrorMessages, useToast } from '../../../components/ui/index.js';
import { CRUMB, ICON } from './shared.jsx';

/**
 * /account/referral/payouts/create — port of legacy payouts/create.blade.php:
 * amount → "Create" opens the "Upload Invoice" modal (PDF ≤ 2 MB) → "Upload and Create".
 * Errors show on the fields instead of legacy's alert().
 */
const MAX_PDF = 2048 * 1024;

export default function PayoutCreate() {
  const navigate = useNavigate();
  const toast = useToast();
  const [opts, setOpts] = useState(null);
  const [amount, setAmount] = useState('');
  const [file, setFile] = useState(null);
  const [errors, setErrors] = useState({});
  const [modal, setModal] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/account/referral/payouts/options').then((r) => setOpts(r.data), () => setOpts({ failed: true }));
  }, []);
  const cur = opts?.currency?.code || 'USD';

  const checkAmount = () => {
    const n = Number(amount);
    if (!amount.trim()) return 'The payout field is required.';
    if (!Number.isFinite(n) || n <= 0) return 'The payout must be a number.';
    if (opts && n > opts.balance) return 'Requested amount is more than your current balance.';
    if (opts && n < opts.threshold) return 'Requested payout amount is less than minimum payout threshold.';
    if (opts && !opts.paymentMethod) return 'You will need to set payment method first.';
    return null;
  };

  const openModal = () => {
    const err = checkAmount();
    if (err) return setErrors({ payout: err });
    setModal(true);
  };

  const pickFile = (f) => {
    setFile(f);
    setErrors((e) => ({ ...e, pdfFile: undefined }));
    if (f && f.type !== 'application/pdf') setErrors((e) => ({ ...e, pdfFile: 'Please upload a PDF file.' }));
    else if (f && f.size > MAX_PDF) setErrors((e) => ({ ...e, pdfFile: 'The pdf file must not be greater than 2048 kilobytes.' }));
  };

  const submit = async () => {
    if (!file) return setErrors((e) => ({ ...e, pdfFile: 'Please upload a PDF file.' }));
    if (errors.pdfFile) return;
    setSaving(true);
    const fd = new FormData();
    fd.append('payout', amount);
    fd.append('pdfFile', file);
    try {
      const r = await api.post('/account/referral/payouts', fd);
      navigate('/account/referral/payouts', { state: { flash: { type: 'success', message: r.data.message } } });
    } catch (err) {
      const fe = err.response?.data?.errors;
      if (fe) {
        setErrors(Object.fromEntries(Object.entries(fe).map(([k, v]) => [k, v[0]])));
        if (fe.payout) setModal(false);
      } else toast.error(apiErrorMessages(err)[0]);
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader title="Create New Payout Request" icon={ICON} crumbs={[CRUMB, { label: 'My Payouts', to: '/account/referral/payouts' }, { label: 'Create New Payout Request' }]} />
      <div className="row">
        <div className="col-xl-5 col-lg-7 col-md-12">
          <Card title="Create New Payout Request" className="overflow-hidden">
            {!opts ? (
              <SkeletonText lines={5} />
            ) : (
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  openModal();
                }}
              >
                <div className="dm-summary">
                  <div className="dm-summary-item">
                    <span>Your current balance</span>
                    <strong>
                      {opts.balance} {cur}
                    </strong>
                  </div>
                  <div className="dm-summary-item">
                    <span>Minimum payout</span>
                    <strong>
                      {opts.threshold} {cur}
                    </strong>
                  </div>
                  <div className="dm-summary-item">
                    <span>Payout method</span>
                    <strong>{opts.paymentMethod || <StatusPill tone="amber">Not set</StatusPill>}</strong>
                  </div>
                </div>
                {!opts.paymentMethod && (
                  <div className="alert alert-warning fs-13">
                    <i className="fa-solid fa-triangle-exclamation mr-1" /> Please configure it under <Link to="/account/referral/gateway">My Payment Details</Link>.
                  </div>
                )}
                <div className="row">
                  <FormField label="Total request amount" error={errors.payout} col="col-lg-12 col-md-12 col-sm-12">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={amount}
                      onChange={(e) => {
                        setAmount(e.target.value);
                        setErrors((x) => ({ ...x, payout: undefined }));
                      }}
                    />
                  </FormField>
                </div>
                <div className="d-flex justify-content-end mt-1" style={{ gap: 8 }}>
                  <Button variant="cancel" to="/account/referral/payouts">
                    Cancel
                  </Button>
                  <Button type="submit">Create</Button>
                </div>
              </form>
            )}
          </Card>
        </div>
      </div>

      <Modal
        open={modal}
        onClose={() => !saving && setModal(false)}
        title="Upload Invoice"
        footer={
          <>
            <Button variant="cancel" onClick={() => setModal(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={submit} loading={saving} loadingText="Uploading…">
              Upload and Create
            </Button>
          </>
        }
      >
        <p className="fs-12 text-muted">
          Requesting <span className="font-weight-bold">{amount} {cur}</span> via {opts?.paymentMethod}. Attach your invoice as a PDF (max 2 MB).
        </p>
        <FileInput file={file} onChange={pickFile} accept="application/pdf" invalid={Boolean(errors.pdfFile)} placeholder="Choose invoice PDF" />
        {errors.pdfFile && <p className="text-danger mt-1 mb-0">{errors.pdfFile}</p>}
      </Modal>

      <UnsavedChangesPrompt when={Boolean(amount || file) && !saving} message="Your payout request hasn't been created. Leave without creating it?" />
    </>
  );
}
