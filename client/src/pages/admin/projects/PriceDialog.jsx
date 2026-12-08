import { useState } from 'react';
import { Button, FormField, Input, Modal, apiErrorMessages, formatDateTime, useToast } from '../../../components/ui/index.js';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { usd } from '../../account/work/collection/collectionUtils.js';

/**
 * Set or remove a negotiated price (USD) with a note — used for a worker's rate in a project and for one folder's price.
 * target = { title, intro, url, field: 'rate' | 'price', current: number | null, note, history?: [{ rate|price, note, at, by }] }
 */
export default function PriceDialog(props) {
  if (!props.target) return null;
  return <PriceDialogBody key={props.target.url} {...props} />;
}

function PriceDialogBody({ target, onClose, onSaved }) {
  const { user: me } = useAuth();
  const toast = useToast();
  const [amount, setAmount] = useState(target.current != null ? String(target.current) : '');
  const [note, setNote] = useState(target.note || '');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const save = async (remove = false) => {
    setBusy(true);
    setErrors({});
    try {
      const { data } = await api.put(target.url, { [target.field]: remove ? null : amount, note });
      toast.success(data.message);
      onSaved?.(data);
      onClose();
    } catch (err) {
      const e = err.response?.data?.errors || {};
      setErrors({ amount: e[target.field]?.[0], note: e.note?.[0], other: e[target.field] || e.note ? null : apiErrorMessages(err)[0] });
    } finally {
      setBusy(false);
    }
  };

  const history = target?.history || [];
  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={target?.title}
      footer={
        <>
          {target?.current != null && (
            <Button variant="cancel" disabled={busy} onClick={() => save(true)}>
              Remove
            </Button>
          )}
          <Button loading={busy} onClick={() => save(false)}>
            Save
          </Button>
        </>
      }
    >
      {target?.intro && <p className="dm-muted fs-13">{target.intro}</p>}
      <div className="row">
        <FormField label="Amount (USD)" required error={errors.amount} col="col-sm-5">
          <Input type="number" min="0.01" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} invalid={Boolean(errors.amount)} placeholder="0.00" />
        </FormField>
        <FormField label="Note" required hint="Why this price — e.g. “Vendor deal, Dec 2026”." error={errors.note} col="col-sm-7">
          <Input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} invalid={Boolean(errors.note)} />
        </FormField>
      </div>
      {errors.other && <div className="alert alert-danger mb-0">{errors.other}</div>}
      {history.length > 0 && (
        <details className="mt-2">
          <summary className="fs-13">History ({history.length})</summary>
          <ul className="dm-rate-history mt-2">
            {history.map((h, i) => {
              const v = h.rate ?? h.price;
              return (
                <li key={i}>
                  <strong>{v == null ? 'Removed' : usd(v)}</strong> · {formatDateTime(h.at, me?.timezone).slice(0, 11)}
                  {h.by && ` · ${h.by}`}
                  {h.note && <span className="d-block dm-muted">{h.note}</span>}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </Modal>
  );
}
