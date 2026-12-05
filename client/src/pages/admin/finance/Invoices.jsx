import { useState } from 'react';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import {
  Button,
  Card,
  DataTable,
  FileInput,
  FormField,
  Input,
  Modal,
  StatusPill,
  apiErrorMessages,
  formatDateTime,
  useServerTable,
  useToast,
} from '../../../components/ui/index.js';
import UserCell from '../UserCell.jsx';
import { FINANCE_CRUMB, usd } from './shared.js';

/**
 * /admin/invoices — legacy admin/finance/invoices: the earnings statement rows (what each user was paid per project)
 * and "Upload invoices" (CSV: user_id = email, project_name, accepted_data, rejected, earning, referral, commission).
 * Upload credits each user's balance and, with a referral email, the referrer's commission.
 * Added: a preview before anything is written (unknown emails, bad numbers and duplicates are listed — legacy skipped
 * them silently and double-credited re-uploads), a template file, totals, and a filter per upload batch.
 */
const fetchInvoices = (params) => api.get('/admin/finance/invoices', { params }).then((r) => r.data);
const TEMPLATE = 'user_id,project_name,accepted_data,rejected,earning,referral,commission\nuser@example.com,Street Photos,120,4,36.00,referrer@example.com,\n';

export default function Invoices() {
  const { user: me } = useAuth();
  const table = useServerTable(fetchInvoices, { sort: 'createdAt', dir: 'desc' });
  const [upload, setUpload] = useState(false);
  const q = table.query;
  const filter = table.tableProps.onQueryChange;
  const d = table.data;
  const cur = d?.currency;

  const columns = [
    { key: 'user', label: 'User', render: (i) => <UserCell user={i.user} /> },
    { key: 'projectName', label: 'Project', sortable: true, render: (i) => i.projectName || '—' },
    {
      key: 'data',
      label: 'Accepted / Rejected',
      render: (i) => (
        <span className="dm-num-pair">
          <span className="text-success">{i.acceptedData || 0}</span> / <span className="text-danger">{i.rejectedData || 0}</span>
        </span>
      ),
    },
    { key: 'earning', label: 'Earning', sortable: true, className: 'dm-num', render: (i) => <strong>{usd(i.earning, cur)}</strong> },
    {
      key: 'commission',
      label: 'Referral',
      sortable: true,
      render: (i) =>
        i.referralEmail ? (
          <span className="dm-ticket-cell">
            <strong>{usd(i.commission, cur)}</strong>
            <small>{i.referralEmail}</small>
          </span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      key: 'createdAt',
      label: 'Date',
      sortable: true,
      render: (i) => (
        <>
          {formatDateTime(i.createdAt, me?.timezone)}
          {i.batchId && !q.batch && (
            <button type="button" className="dm-link-btn d-block fs-12" onClick={() => filter({ batch: i.batchId })}>
              Same upload
            </button>
          )}
        </>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Invoices"
        icon="fa-solid fa-file-invoice-dollar"
        crumbs={[FINANCE_CRUMB, { label: 'Invoices' }]}
        actions={
          <Button icon="fa-solid fa-file-arrow-up" onClick={() => setUpload(true)}>
            Upload invoices
          </Button>
        }
      />
      <Card className="overflow-hidden" bodyClassName="pt-3">
        <div className="dm-filter-row" role="group" aria-label="Filters">
          <div className="dm-filter">
            <label htmlFor="inv-from">From</label>
            <Input id="inv-from" type="date" value={q.from || ''} max={q.to || undefined} onChange={(e) => filter({ from: e.target.value })} />
          </div>
          <div className="dm-filter">
            <label htmlFor="inv-to">to</label>
            <Input id="inv-to" type="date" value={q.to || ''} min={q.from || undefined} onChange={(e) => filter({ to: e.target.value })} />
          </div>
          {q.batch && (
            <span className="dm-chip">
              One upload batch
              <button type="button" aria-label="Show all uploads" onClick={() => filter({ batch: '' })}>
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </span>
          )}
          {(q.from || q.to) && (
            <Button variant="light" size="sm" className="dm-filter-clear" onClick={() => filter({ from: '', to: '' })}>
              Clear
            </Button>
          )}
          {d && (
            <div className="dm-filter-total" aria-live="polite">
              <span>
                {d.total} row{d.total === 1 ? '' : 's'}
              </span>
              <strong>{usd(d.totals.earning, cur)}</strong> earned
              {d.totals.commission > 0 && <> · {usd(d.totals.commission, cur)} commission</>}
            </div>
          )}
        </div>
        <DataTable {...table.tableProps} columns={columns} empty={{ icon: 'fa-regular fa-file-invoice-dollar', text: 'No invoices match' }} />
      </Card>
      <UploadModal
        open={upload}
        onClose={() => setUpload(false)}
        onDone={(batchId) => {
          setUpload(false);
          filter({ batch: batchId, from: '', to: '', q: '' });
        }}
      />
    </>
  );
}

function UploadModal({ open, onClose, onDone }) {
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null); // 'preview' | 'import'
  const [includeDuplicates, setIncludeDuplicates] = useState(false);

  const reset = () => {
    setFile(null);
    setPreview(null);
    setError(null);
    setIncludeDuplicates(false);
  };
  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };
  const send = (url, extra = {}) => {
    const fd = new FormData();
    fd.append('csv', file);
    for (const [k, v] of Object.entries(extra)) fd.append(k, v);
    return api.post(url, fd);
  };
  const check = async (f) => {
    setFile(f);
    setPreview(null);
    setError(null);
    if (!f) return;
    setBusy('preview');
    try {
      const fd = new FormData();
      fd.append('csv', f);
      const r = await api.post('/admin/finance/invoices/preview', fd);
      setPreview(r.data);
    } catch (err) {
      setError(apiErrorMessages(err)[0]);
    } finally {
      setBusy(null);
    }
  };
  const run = async () => {
    setBusy('import');
    try {
      const r = await send('/admin/finance/invoices/import', { includeDuplicates: includeDuplicates ? '1' : '0' });
      toast.success(r.data.message);
      reset();
      onDone(r.data.batchId);
    } catch (err) {
      setError(apiErrorMessages(err)[0]);
    } finally {
      setBusy(null);
    }
  };
  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'invoices-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const s = preview?.summary;
  const cur = preview?.currency;
  const count = s ? s.ok + (includeDuplicates ? s.duplicates : 0) : 0;
  const total = preview ? preview.rows.filter((r) => r.status === 'ok' || (includeDuplicates && r.status === 'duplicate')).reduce((n, r) => ({ e: n.e + r.earning, c: n.c + r.commission }), { e: 0, c: 0 }) : null;

  return (
    <Modal
      open={open}
      onClose={close}
      title="Upload invoices"
      size="xl"
      footer={
        <>
          <Button variant="cancel" onClick={close} disabled={Boolean(busy)}>
            Cancel
          </Button>
          <Button icon="fa-solid fa-file-import" loading={busy === 'import'} disabled={!count || busy === 'preview'} onClick={run}>
            {count ? `Import ${count} row${count === 1 ? '' : 's'} · credit ${usd(total.e + total.c, cur)}` : 'Import'}
          </Button>
        </>
      }
    >
      <p className="fs-13">
        Each row credits a user’s balance with their earning for a project. With a <code>referral</code> email, the referrer gets <code>commission</code> — or the configured % when the
        column is empty. Nothing is saved until you press Import.{' '}
        <button type="button" className="dm-link-btn" onClick={downloadTemplate}>
          <i className="fa-solid fa-download" aria-hidden="true" /> Template CSV
        </button>
      </p>
      <FormField label="CSV file" error={error}>
        <FileInput id="inv-csv" file={file} onChange={check} accept=".csv,text/csv" invalid={Boolean(error)} placeholder="Choose a .csv file (max 2 MB)" preview={false} />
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
              <i className="fa-solid fa-circle-check" aria-hidden="true" /> {s.ok} ready
            </span>
            {s.duplicates > 0 && (
              <span className="warn">
                <i className="fa-solid fa-copy" aria-hidden="true" /> {s.duplicates} possible duplicate{s.duplicates === 1 ? '' : 's'}
              </span>
            )}
            {s.errors > 0 && (
              <span className="bad">
                <i className="fa-solid fa-circle-xmark" aria-hidden="true" /> {s.errors} with errors (skipped)
              </span>
            )}
            <span className="muted">Commission rate {preview.rate}%</span>
          </div>
          {s.duplicates > 0 && (
            <label className="dm-checkline fs-13">
              <input type="checkbox" checked={includeDuplicates} onChange={(e) => setIncludeDuplicates(e.target.checked)} /> Import possible duplicates too (the user is credited again)
            </label>
          )}
          <div className="dm-import-table" tabIndex={0} role="region" aria-label="Preview of the CSV rows">
            <table className="table">
              <thead>
                <tr>
                  <th>Line</th>
                  <th>User</th>
                  <th>Project</th>
                  <th className="dm-num">Acc. / Rej.</th>
                  <th className="dm-num">Earning</th>
                  <th>Referral</th>
                  <th>Check</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.line} className={`is-${r.status}`}>
                    <td className="text-muted">{r.line}</td>
                    <td>
                      <span className="dm-ticket-cell">
                        <strong>{r.name || '—'}</strong>
                        <small>{r.email || '(no email)'}</small>
                      </span>
                    </td>
                    <td>{r.projectName || '—'}</td>
                    <td className="dm-num">
                      {r.acceptedData} / {r.rejectedData}
                    </td>
                    <td className="dm-num">{r.status === 'error' ? '—' : usd(r.earning, cur)}</td>
                    <td>
                      {r.referral ? (
                        <span className="dm-ticket-cell">
                          <strong>{r.status === 'error' ? '—' : usd(r.commission, cur)}</strong>
                          <small>
                            {r.referral}
                            {r.commissionFromRate ? ` · ${preview.rate}%` : ''}
                          </small>
                        </span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td>
                      <StatusPill tone={r.status === 'ok' ? 'green' : r.status === 'duplicate' ? 'amber' : 'red'}>{r.status === 'ok' ? 'Ready' : r.status === 'duplicate' ? 'Duplicate?' : 'Error'}</StatusPill>
                      {r.messages.map((m) => (
                        <small key={m} className="d-block dm-import-msg">
                          {m}
                        </small>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  );
}
