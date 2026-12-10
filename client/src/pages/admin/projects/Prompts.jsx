import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  FileInput,
  FormField,
  Input,
  Modal,
  SegmentedControl,
  Skeleton,
  StatCard,
  StatusPill,
  Textarea,
  UploadDropzone,
  apiErrorMessages,
  useServerTable,
  useToast,
} from '../../../components/ui/index.js';

/**
 * /admin/projects/:id/prompts — Read Aloud prompts (legacy: Admin\ImagesFolderController + Adnin\CSVController, one folder per
 * worker). Prompts go into the project's bank: a CSV of name,text (or a .txt, one per line) with a preview, or images for image
 * prompts. Workers get them in batches (pool) or all of them (script). Prompts already in a batch are listed but locked.
 */
const STATES = { review: ['In review', 'amber'], accepted: ['Accepted', 'green'], rejected: ['Rejected', 'red'] };
const TEMPLATE = 'name,text\nP00001,"The quick brown fox jumps over the lazy dog."\nP00002,"Please call me back after five o’clock."\n';

export default function Prompts() {
  const { id } = useParams();
  const toast = useToast();
  const [project, setProject] = useState(null);
  const [summary, setSummary] = useState(null);
  const [state, setState] = useState('all');
  const [selected, setSelected] = useState([]);
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState(null);
  const [confirm, setConfirm] = useState(null); // 'selected' | 'all'
  const [busy, setBusy] = useState(false);
  const [uploads, setUploads] = useState(null); // { done, total, failed }

  const fetchRows = useCallback((params) => api.get(`/admin/projects/${id}/prompts`, { params }).then((r) => r.data), [id]);
  const table = useServerTable(fetchRows, { sort: 'order', dir: 'asc' });
  const loadSummary = useCallback(() => api.get(`/admin/projects/${id}/prompts/summary`).then((r) => setSummary(r.data)), [id]);

  useEffect(() => {
    api.get(`/admin/projects/${id}`).then((r) => setProject(r.data));
    loadSummary().catch((err) => toast.error(apiErrorMessages(err)[0]));
  }, [id, loadSummary, toast]);

  const refresh = () => {
    table.reload();
    loadSummary();
  };
  const kind = summary?.kind;
  const name = project?.project.name || 'Project';
  const s = summary;

  const remove = async () => {
    setBusy(true);
    try {
      const { data } = await api.delete(`/admin/projects/${id}/prompts`, { data: confirm === 'all' ? { all: true } : { ids: selected } });
      toast.success(data.message);
      setSelected([]);
      setConfirm(null);
      refresh();
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setBusy(false);
    }
  };

  // image prompts: one request per image, two at a time
  const uploadImages = async (files) => {
    const queue = [...files];
    const status = { done: 0, total: files.length, failed: [] };
    setUploads({ ...status });
    const worker = async () => {
      while (queue.length) {
        const f = queue.shift();
        const fd = new FormData();
        fd.append('file', f);
        try {
          await api.post(`/admin/projects/${id}/prompts/images`, fd);
        } catch (err) {
          status.failed.push(`${f.name}: ${apiErrorMessages(err)[0]}`);
        }
        status.done++;
        setUploads({ ...status });
      }
    };
    await Promise.all([worker(), worker()]);
    if (status.failed.length) toast.error(`${status.failed.length} image${status.failed.length === 1 ? '' : 's'} not added. ${status.failed[0]}`);
    else toast.success(`${files.length} image${files.length === 1 ? '' : 's'} added.`);
    setUploads(null);
    refresh();
  };

  const columns = [
    { key: 'order', label: 'Name', sortable: true, render: (r) => <strong className="text-nowrap">{r.name || '—'}</strong> },
    {
      key: 'prompt',
      label: 'Prompt',
      render: (r) =>
        kind === 'image' ? (
          r.image ? (
            <img src={r.image} alt={r.name} className="dm-prompt-thumb" loading="lazy" />
          ) : (
            <span className="text-muted">Image no longer available</span>
          )
        ) : (
          <span className="dm-prompt-text">{r.text}</span>
        ),
    },
    {
      key: 'batch',
      label: 'Batch',
      render: (r) =>
        r.batch ? (
          <span className="dm-ticket-cell">
            <strong>{r.batch.name}</strong>
            <small>{r.batch.worker ? r.batch.worker.name || r.batch.worker.email : 'No worker'}</small>
          </span>
        ) : (
          <span className="text-muted">Not handed out</span>
        ),
    },
    { key: 'recording', label: 'Recording', render: (r) => (r.recording ? <StatusPill tone={STATES[r.recording][1]}>{STATES[r.recording][0]}</StatusPill> : <span className="text-muted">—</span>) },
    {
      key: 'actions',
      label: '',
      render: (r) =>
        r.editable ? (
          <Button size="sm" variant="light" icon="fa-regular fa-pen" onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`}>
            Edit
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader
        title="Prompts"
        icon="fa-regular fa-list-ol"
        crumbs={[{ label: 'Projects', to: '/admin/projects' }, { label: name, to: `/admin/projects/${id}` }, { label: 'Prompts' }]}
        actions={
          kind === 'text' ? (
            <Button icon="fa-solid fa-file-import" onClick={() => setImporting(true)}>
              Import prompts
            </Button>
          ) : null
        }
      />

      {!s ? (
        <Skeleton height={110} />
      ) : (
        <div className="row">
          <StatCard col="col-lg-3 col-6" icon="fa-regular fa-list-ol" title="Prompts" value={s.total} index={0} />
          <StatCard col="col-lg-3 col-6" tone="amber" icon="fa-regular fa-inbox" title="Not handed out" value={s.bank} index={1} />
          <StatCard col="col-lg-3 col-6" tone="pink" icon="fa-regular fa-layer-group" title={`In ${s.batches} batch${s.batches === 1 ? '' : 'es'}`} value={s.inBatches} index={2} />
          <StatCard col="col-lg-3 col-6" tone="green" icon="fa-regular fa-microphone-lines" title={`Recorded · ${s.accepted.toLocaleString('en-US')} accepted`} value={s.recorded} index={3} />
        </div>
      )}

      {s && (
        <p className="dm-muted fs-13">
          {s.settings.promptMode === 'script'
            ? 'Same script for everyone: every worker gets a copy of all the prompts that aren’t handed out yet.'
            : `Pool: workers take batches of ${s.settings.batchSize} prompts${s.settings.maxBatches ? `, at most ${s.settings.maxBatches} each` : ''}.`}{' '}
          <Link to={`/admin/projects/${id}/edit`}>Change in Work settings</Link>
        </p>
      )}

      {kind === 'image' && (
        <Card title="Add image prompts">
          <UploadDropzone accept="image/*" disabled={Boolean(uploads)} onFiles={uploadImages} title="Drop images here" hint="JPG, PNG, WebP… up to 20 MB each. Each image is one prompt; its file name becomes the prompt name." />
          {uploads && (
            <p className="fs-13 mt-2" role="status">
              <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" /> Uploading {uploads.done} of {uploads.total}…
            </p>
          )}
        </Card>
      )}

      <Card className="overflow-hidden" bodyClassName="pt-2">
        <div className="mb-3 d-flex flex-wrap align-items-center" style={{ gap: 8 }}>
          <SegmentedControl
            label="Show"
            value={state}
            onChange={(v) => {
              setState(v);
              setSelected([]);
              table.tableProps.onQueryChange({ state: v });
            }}
            options={[
              { value: 'all', label: 'All', count: s?.total },
              { value: 'bank', label: 'Not handed out', count: s?.bank },
              { value: 'batches', label: 'In batches', count: s?.inBatches },
            ]}
          />
          {s?.bank > 0 && (
            <Button size="sm" variant="light" className="ml-auto text-danger" icon="fa-regular fa-trash-can" onClick={() => setConfirm('all')}>
              Delete all not handed out
            </Button>
          )}
        </div>
        {s && s.total === 0 ? (
          <EmptyState
            icon="fa-regular fa-list-ol"
            title="No prompts yet"
            text={kind === 'image' ? 'Drop images above: each one becomes a prompt.' : 'Import a CSV with name and text columns, or a .txt file with one prompt per line.'}
          />
        ) : (
          <DataTable
            {...table.tableProps}
            columns={columns}
            selectable
            selected={selected}
            onSelectedChange={setSelected}
            bulkActions={
              <Button className="pinkbtn" icon="fa-solid fa-trash-can" onClick={() => setConfirm('selected')}>
                Delete
              </Button>
            }
            empty={{ icon: 'fa-regular fa-list-ol', text: 'No prompts match' }}
          />
        )}
      </Card>

      <ImportModal open={importing} projectId={id} onClose={() => setImporting(false)} onDone={() => { setImporting(false); refresh(); }} />
      <EditModal prompt={editing} kind={kind} projectId={id} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); table.reload(); }} />
      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm === 'all' ? 'Delete every prompt not handed out?' : 'Delete the selected prompts?'}
        message={
          confirm === 'all'
            ? `${(s?.bank || 0).toLocaleString('en-US')} prompt${s?.bank === 1 ? '' : 's'} that no worker has yet will be deleted. Prompts in batches stay.`
            : 'Only prompts that aren’t handed out yet are deleted; prompts in batches stay.'
        }
        confirmText="Delete"
        danger
        loading={busy}
        onConfirm={remove}
        onCancel={() => !busy && setConfirm(null)}
      />
    </>
  );
}

function ImportModal({ open, projectId, onClose, onDone }) {
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);

  const reset = () => {
    setFile(null);
    setPreview(null);
    setError(null);
  };
  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };
  const post = (url, f) => {
    const fd = new FormData();
    fd.append('prompts', f);
    return api.post(url, fd);
  };
  const check = async (f) => {
    setFile(f);
    setPreview(null);
    setError(null);
    if (!f) return;
    setBusy('preview');
    try {
      setPreview((await post(`/admin/projects/${projectId}/prompts/preview`, f)).data);
    } catch (err) {
      setError(apiErrorMessages(err)[0]);
    } finally {
      setBusy(null);
    }
  };
  const run = async () => {
    setBusy('import');
    try {
      const { data } = await post(`/admin/projects/${projectId}/prompts/import`, file);
      toast.success(data.message);
      reset();
      onDone();
    } catch (err) {
      setError(apiErrorMessages(err)[0]);
    } finally {
      setBusy(null);
    }
  };
  const template = () => {
    const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'prompts-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="Import prompts"
      size="lg"
      footer={
        <>
          <Button variant="cancel" onClick={close} disabled={Boolean(busy)}>
            Cancel
          </Button>
          <Button icon="fa-solid fa-file-import" loading={busy === 'import'} disabled={!preview?.ready || busy === 'preview'} onClick={run}>
            {preview?.ready ? `Import ${preview.ready.toLocaleString('en-US')} prompt${preview.ready === 1 ? '' : 's'}` : 'Import'}
          </Button>
        </>
      }
    >
      <p className="fs-13">
        A CSV with <code>name</code> and <code>text</code> columns (legacy format), or a <code>.txt</code> file with one prompt per line. Prompts without a name get one
        (P00001…). Empty rows, very long ones and texts the project already has are skipped. Nothing is saved until you press Import.{' '}
        <button type="button" className="dm-link-btn" onClick={template}>
          <i className="fa-solid fa-download" aria-hidden="true" /> Template CSV
        </button>
      </p>
      <FormField label="Prompt file" error={error}>
        <FileInput id="prompt-csv" file={file} onChange={check} accept=".csv,.txt,text/csv,text/plain" invalid={Boolean(error)} placeholder="Choose a .csv or .txt file (max 10 MB)" preview={false} />
      </FormField>
      {busy === 'preview' && (
        <p className="text-muted fs-13">
          <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" /> Checking the file…
        </p>
      )}
      {preview && (
        <>
          <div className="dm-import-summary" role="status">
            <span className="ok">
              <i className="fa-solid fa-circle-check" aria-hidden="true" /> {preview.ready.toLocaleString('en-US')} ready
            </span>
            {preview.duplicates > 0 && (
              <span className="warn">
                <i className="fa-solid fa-copy" aria-hidden="true" /> {preview.duplicates.toLocaleString('en-US')} duplicate{preview.duplicates === 1 ? '' : 's'} (skipped)
              </span>
            )}
            {preview.skipped - preview.duplicates > 0 && (
              <span className="bad">
                <i className="fa-solid fa-circle-xmark" aria-hidden="true" /> {(preview.skipped - preview.duplicates).toLocaleString('en-US')} with problems (skipped)
              </span>
            )}
            {preview.namesMissing > 0 && <span className="muted">{preview.namesMissing.toLocaleString('en-US')} get a name</span>}
          </div>
          {preview.sample.length > 0 && (
            <div className="dm-import-table" tabIndex={0} role="region" aria-label="First prompts in the file">
              <table className="table">
                <thead>
                  <tr>
                    <th>Line</th>
                    <th>Name</th>
                    <th>Text</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.sample.map((r) => (
                    <tr key={r.line}>
                      <td className="text-muted">{r.line}</td>
                      <td>{r.name || <span className="text-muted">(auto)</span>}</td>
                      <td>{r.text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {preview.issues.length > 0 && (
            <>
              <h4 className="dm-form-subtitle fs-14 mt-3">Skipped rows</h4>
              <ul className="dm-plain-list fs-13 dm-import-issues">
                {preview.issues.map((x) => (
                  <li key={`${x.line}-${x.problem}`}>
                    Line {x.line}: {x.problem}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </Modal>
  );
}

function EditModal({ prompt, kind, projectId, onClose, onSaved }) {
  if (!prompt) return null;
  return <EditBody key={prompt.id} prompt={prompt} kind={kind} projectId={projectId} onClose={onClose} onSaved={onSaved} />;
}

function EditBody({ prompt, kind, projectId, onClose, onSaved }) {
  const toast = useToast();
  const [name, setName] = useState(prompt.name);
  const [text, setText] = useState(prompt.text || '');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const { data } = await api.patch(`/admin/projects/${projectId}/prompts/${prompt.id}`, { name, text });
      toast.success(data.message);
      onSaved();
    } catch (err) {
      setErrors(err.response?.data?.errors || {});
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title="Edit prompt"
      footer={
        <>
          <Button variant="cancel" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button loading={busy} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <FormField label="Name" required error={errors.name?.[0]}>
        <Input value={name} maxLength={150} invalid={Boolean(errors.name)} onChange={(e) => setName(e.target.value)} />
      </FormField>
      {kind === 'text' && (
        <FormField label="Text to read" required error={errors.text?.[0]}>
          <Textarea rows={5} value={text} maxLength={5000} invalid={Boolean(errors.text)} onChange={(e) => setText(e.target.value)} />
        </FormField>
      )}
    </Modal>
  );
}
