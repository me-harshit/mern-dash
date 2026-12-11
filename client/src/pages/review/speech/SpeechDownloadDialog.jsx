import { useState } from 'react';
import { api } from '../../../lib/api.js';
import { Button, ChoiceCards, Modal, apiErrorMessages } from '../../../components/ui/index.js';
import { speechApi } from './speechReviewUtils.js';

const CHOICES = [
  { value: 'accepted', label: 'Accepted recordings' },
  { value: 'all', label: 'All recordings' },
];
const META = {
  accepted: { icon: 'fa-regular fa-circle-check', text: 'What was accepted — ready to deliver.' },
  all: { icon: 'fa-regular fa-waveform-lines', text: 'Also in review and rejected. The manifest lists each recording’s status.' },
};

/**
 * Zip of Speech recordings (admin: any participant, QC: the ones they review). selection = { userIds } | { all: true }.
 * The server returns a short-lived link and the browser downloads it itself, so big zips stream straight to disk.
 */
export default function SpeechDownloadDialog({ area, projectId, selection, what, onClose }) {
  const [status, setStatus] = useState('accepted');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  const start = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(speechApi(area, projectId, '/download'), { ...selection, status });
      const a = document.createElement('a');
      a.href = data.url;
      a.download = data.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setDone(data);
    } catch (err) {
      setError(apiErrorMessages(err)[0] || 'The download couldn’t be prepared. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    setDone(null);
    setError('');
    onClose();
  };

  return (
    <Modal
      open={Boolean(selection)}
      onClose={close}
      title={`Download ${what}`}
      footer={
        done ? (
          <Button onClick={close}>Done</Button>
        ) : (
          <>
            <Button variant="cancel" onClick={close}>
              Cancel
            </Button>
            <Button loading={busy} onClick={start}>
              <i className="fa-regular fa-file-zipper mr-1" aria-hidden="true" /> Download zip
            </Button>
          </>
        )
      }
    >
      {done ? (
        <div className="dm-download-done" role="status">
          <i className="fa-regular fa-circle-check" aria-hidden="true" />
          <div>
            <strong>Your download has started</strong>
            <p className="dm-muted fs-13 mb-1">
              {done.files.toLocaleString()} recording{done.files === 1 ? '' : 's'} of {done.workers} participant{done.workers === 1 ? '' : 's'}. Big zips take a
              while — your browser shows the progress.
            </p>
            <p className="dm-download-file mb-0">
              <i className="fa-regular fa-file-zipper" aria-hidden="true" /> {done.filename}
            </p>
          </div>
        </div>
      ) : (
        <>
          <ChoiceCards label="Recordings" value={status} onChange={setStatus} options={CHOICES} meta={META} />
          <p className="dm-muted fs-13 mt-3 mb-0">
            One folder per participant with a file per prompt, plus <code>manifest.csv</code> with each prompt’s text, status, length and whether it
            was trimmed or paid.
          </p>
          {error && (
            <div className="alert alert-danger mt-3 mb-0" role="alert">
              {error}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
