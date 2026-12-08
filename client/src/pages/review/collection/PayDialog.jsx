import { useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';
import { Button, Modal, Skeleton, apiErrorMessages, useToast } from '../../../components/ui/index.js';
import { usd } from '../../account/work/collection/collectionUtils.js';
import { SOURCE_LABEL, apiUrl } from './reviewUtils.js';

/**
 * Pay complete folders (admin). Shows every selected folder with its price and where it comes from (folder price → worker rate
 * → project price), skips the ones that can't be paid (not complete, already paid, no price) and pays the rest once each.
 * Per-file projects (preview.unit 'file'): one row per worker — their accepted, unpaid files, by sub-folder price.
 */
export default function PayDialog(props) {
  if (!props.folderIds?.length) return null;
  return <PayDialogBody key={props.folderIds.join()} {...props} />;
}

function PayDialogBody({ area, projectId, folderIds, onClose, onPaid }) {
  const toast = useToast();
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const open = true;

  useEffect(() => {
    let alive = true;
    api.post(apiUrl(area, projectId, '/pay/preview'), { folderIds }).then(
      (r) => alive && setPreview(r.data),
      (err) => alive && setError(apiErrorMessages(err)[0] || 'The folders couldn’t be loaded.')
    );
    return () => {
      alive = false;
    };
  }, [area, projectId, folderIds]);

  const pay = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(apiUrl(area, projectId, '/pay'), { folderIds: perFile ? folderIds : preview.rows.filter((r) => !r.blocked).map((r) => r.id) });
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

  const perFile = preview?.unit === 'file';
  const blocked = preview?.rows.filter((r) => r.blocked) || [];
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Pay ${folderIds?.length === 1 ? 'this folder' : `${folderIds?.length} folders`}`}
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
            Each worker gets an invoice and the amount on their balance; their referrer gets the configured commission.{' '}
            {perFile ? 'Accepted files are paid once each and then locked; the folders stay open for more uploads.' : 'Paid folders are locked and can’t be paid again.'}
          </p>
          <div className="dm-pay-list">
            <table>
              <thead>
                <tr>
                  {!perFile && <th>Folder</th>}
                  <th>Worker</th>
                  <th>{perFile ? 'Accepted files' : 'Price from'}</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.id} className={r.blocked ? 'is-blocked' : ''}>
                    {!perFile && <td>{r.name}</td>}
                    <td>{r.worker?.name || '—'}</td>
                    <td>
                      {r.blocked ? (
                        <span className="text-danger">{r.blocked}</span>
                      ) : perFile ? (
                        <>
                          {r.parts.map((x) => (
                            <span key={`${x.name}|${x.price}`} className="d-block">
                              {x.files} × {usd(x.price)} <span className="dm-muted">{x.name}</span>
                            </span>
                          ))}
                          {r.unpriced > 0 && <small className="text-danger d-block">{r.unpriced} without a price (not paid)</small>}
                        </>
                      ) : (
                        SOURCE_LABEL[r.source]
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
              {perFile ? `${preview.files} file${preview.files === 1 ? '' : 's'} of ${preview.payable} worker${preview.payable === 1 ? '' : 's'} to pay` : `${preview.payable} folder${preview.payable === 1 ? '' : 's'} to pay`}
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
