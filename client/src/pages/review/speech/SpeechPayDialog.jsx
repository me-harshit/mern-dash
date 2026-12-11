import { useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';
import { Button, Modal, Skeleton, apiErrorMessages, useToast } from '../../../components/ui/index.js';
import { usd } from '../../account/work/collection/collectionUtils.js';
import { audioTime } from '../../account/work/speech/speechUtils.js';
import { speechApi } from './speechReviewUtils.js';

const SOURCE = { worker: 'Their rate', project: 'Project price' };

/**
 * Pay Speech participants (admin): every accepted, unpaid recording made in Dash, by audio time × their rate (negotiated rate,
 * else the project price) per minute or hour. One invoice per participant; the referrer gets the configured commission.
 */
export default function SpeechPayDialog(props) {
  if (!props.userIds?.length) return null;
  return <Body key={props.userIds.join()} {...props} />;
}

function Body({ area, projectId, userIds, onClose, onPaid }) {
  const toast = useToast();
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api.post(speechApi(area, projectId, '/pay/preview'), { userIds }).then(
      (r) => alive && setPreview(r.data),
      (err) => alive && setError(apiErrorMessages(err)[0] || 'The participants couldn’t be loaded.')
    );
    return () => {
      alive = false;
    };
  }, [area, projectId, userIds]);

  const pay = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(speechApi(area, projectId, '/pay'), { userIds: preview.rows.filter((r) => !r.blocked).map((r) => r.id) });
      if (data.skipped.length) toast.error(`${data.message} ${data.skipped.length} skipped: ${data.skipped.map((s) => `${s.name} (${s.reason.toLowerCase()})`).join(', ')}.`);
      else toast.success(data.message);
      onPaid?.(data);
      onClose();
    } catch (err) {
      setError(apiErrorMessages(err)[0] || 'The payment didn’t go through. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const blocked = preview?.rows.filter((r) => r.blocked) || [];
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Pay ${userIds.length === 1 ? 'this participant' : `${userIds.length} participants`}`}
      footer={
        <>
          <Button variant="cancel" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={!preview?.payable} onClick={pay} icon="fa-regular fa-sack-dollar">
            {preview?.payable ? `Pay ${usd(preview.total)}` : 'Nothing to pay'}
          </Button>
        </>
      }
    >
      {!preview && !error && <Skeleton height={160} />}
      {preview && (
        <>
          <p className="dm-muted fs-13">
            Accepted audio is paid by length (after trims) at the rate per {preview.unit}. Each participant gets one invoice and the amount on their
            balance; their referrer gets the configured commission. Paid recordings are locked. Recordings from legacy Dash were paid there and
            aren’t included.
          </p>
          <div className="dm-pay-list">
            <table>
              <thead>
                <tr>
                  <th>Participant</th>
                  <th>Accepted, unpaid</th>
                  <th>Rate</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.id} className={r.blocked ? 'is-blocked' : ''}>
                    <td>{r.worker?.name || r.worker?.email || '—'}</td>
                    <td>{r.recordings ? `${r.recordings} · ${audioTime(r.seconds)}` : '—'}</td>
                    <td>
                      {r.blocked ? (
                        <span className="text-danger">{r.blocked}</span>
                      ) : (
                        <>
                          {usd(r.rate)} / {preview.unit} <span className="dm-muted">{SOURCE[r.source]}</span>
                        </>
                      )}
                    </td>
                    <td className="text-right dm-money">{r.amount != null ? usd(r.amount) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="dm-pay-total">
            <span>
              {preview.recordings} recording{preview.recordings === 1 ? '' : 's'} of {preview.payable} participant{preview.payable === 1 ? '' : 's'} to pay
              {blocked.length > 0 && <span className="dm-muted fs-13"> · {blocked.length} skipped</span>}
            </span>
            <strong>{usd(preview.total)}</strong>
          </div>
        </>
      )}
      {error && <div className="alert alert-danger mt-3 mb-0">{error}</div>}
    </Modal>
  );
}
