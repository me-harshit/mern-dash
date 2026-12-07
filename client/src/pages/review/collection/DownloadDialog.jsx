import { useState } from 'react';
import { api } from '../../../lib/api.js';
import { Button, ChoiceCards, Modal, apiErrorMessages } from '../../../components/ui/index.js';
import { apiUrl } from './reviewUtils.js';

const CHOICES = [
  { value: 'accepted', label: 'Accepted files only' },
  { value: 'all', label: 'All files' },
];
const META = {
  accepted: { icon: 'fa-regular fa-circle-check', text: 'What QC accepted — ready to deliver.' },
  all: { icon: 'fa-regular fa-files', text: 'Every upload, also in review, rejected and discarded. The manifest lists each file’s status.' },
};

/**
 * Zip download of the selected workers' or folders' uploads (admin). The server checks the selection and returns a
 * short-lived link; the browser downloads it itself, so big zips stream straight to disk.
 * selection = { userIds } | { folderIds }; `what` is the human description ("3 workers", "2 folders").
 */
export default function DownloadDialog({ area, projectId, selection, what, onClose }) {
  const [status, setStatus] = useState('accepted');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  const start = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(apiUrl(area, projectId, '/download'), { ...selection, status });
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
              {done.files.toLocaleString()} file{done.files === 1 ? '' : 's'} from {done.folders} folder{done.folders === 1 ? '' : 's'} of {done.workers} worker{done.workers === 1 ? '' : 's'}.
              Big zips take a while — your browser shows the progress.
            </p>
            <p className="dm-download-file mb-0">
              <i className="fa-regular fa-file-zipper" aria-hidden="true" /> {done.filename}
            </p>
          </div>
        </div>
      ) : (
        <>
          <ChoiceCards label="Files" value={status} onChange={setStatus} options={CHOICES} meta={META} />
          <p className="dm-muted fs-13 mt-3 mb-0">
            The zip has one folder per worker, then their folders, plus <code>manifest.csv</code> with every file and its status.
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
