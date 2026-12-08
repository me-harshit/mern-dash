import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../lib/api.js';
import { Avatar, Button, DataTable, FormField, Modal, Select, StatusPill, apiErrorMessages, formatDateTime, useToast } from '../../../components/ui/index.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { FOLDER_TONE } from '../../account/work/collection/collectionUtils.js';
import { SOURCE_LABEL, apiUrl, contributorUrl, reviewFolderUrl } from './reviewUtils.js';
import DownloadDialog from './DownloadDialog.jsx';
import PayDialog from './PayDialog.jsx';
import PriceDialog from '../../admin/projects/PriceDialog.jsx';
import { usd } from '../../account/work/collection/collectionUtils.js';

/**
 * Folders of a Collection project for reviewers (legacy admin user-folder list / qa coco-folders): status, files by
 * review state, QC user, with bulk actions — admin: assign QC, complete, reopen, freeze / unfreeze; QC: complete.
 * The rows are already loaded, so search / sort / paging happen here.
 */
const SORT = {
  name: (r) => r.name.toLowerCase(),
  user: (r) => (r.user?.name || '').toLowerCase(),
  review: (r) => r.counts.review,
  total: (r) => r.counts.total,
  price: (r) => (r.price?.unit === 'file' ? r.price.owed + r.price.paidAmount : (r.price?.amount ?? -1)),
  updatedAt: (r) => new Date(r.updatedAt || r.createdAt || 0).getTime(),
};

/** Price of a folder (admin): amount + where it comes from; paid folders show what was paid. Unpaid ones can be priced by hand. */
function PriceCell({ f, onEdit }) {
  const p = f.price || {};
  // per-file projects: money owed for accepted, unpaid files + what was paid so far (prices live on the sub-folders)
  if (p.unit === 'file')
    return (
      <span title={`${p.owedFiles} accepted file${p.owedFiles === 1 ? '' : 's'} not paid yet, ${p.paidFiles} paid`}>
        <span className="dm-money">{p.owedFiles ? usd(p.owed) : p.paidFiles ? usd(p.paidAmount) : '—'}</span>
        <small className="dm-price-src">
          {p.owedFiles ? `${p.owedFiles} file${p.owedFiles === 1 ? '' : 's'} owed` : p.paidFiles ? `${p.paidFiles} file${p.paidFiles === 1 ? '' : 's'} paid` : 'Nothing accepted'}
          {p.unpriced > 0 && ' · some without a price'}
        </small>
      </span>
    );
  if (p.paid)
    return (
      <span>
        <span className="dm-money">{p.amount != null ? usd(p.amount) : 'Paid'}</span>
        <small className="dm-price-src">{p.legacy ? 'Paid in legacy' : 'Paid'}</small>
      </span>
    );
  return (
    <button type="button" className="btn btn-link p-0 text-right" onClick={onEdit} title="Set a price for this folder">
      <span className="dm-money">{p.amount != null ? usd(p.amount) : 'Set price'}</span>
      {p.amount != null && <small className="dm-price-src">{SOURCE_LABEL[p.source]}</small>}
    </button>
  );
}

export default function FolderTable({ area, projectId, rows, qcUsers = [], showUser = true, onChanged }) {
  const { user: me } = useAuth();
  const toast = useToast();
  const [query, setQuery] = useState({ page: 1, perPage: 25, q: '', sort: 'review', dir: 'desc' });
  const [selected, setSelected] = useState([]);
  const [assign, setAssign] = useState(null); // { ids, qcId }
  const [busy, setBusy] = useState(false);
  const [download, setDownload] = useState(null);
  const [paying, setPaying] = useState(null);
  const [pricing, setPricing] = useState(null);

  const view = useMemo(() => {
    const q = query.q.trim().toLowerCase();
    const list = q ? rows.filter((r) => [r.name, r.user?.name, r.user?.email, r.qc?.name].some((x) => String(x || '').toLowerCase().includes(q))) : rows;
    const key = SORT[query.sort] || SORT.review;
    const dir = query.dir === 'asc' ? 1 : -1;
    const sorted = [...list].sort((a, b) => (key(a) > key(b) ? 1 : key(a) < key(b) ? -1 : 0) * dir);
    const per = query.perPage === 'all' ? sorted.length || 1 : query.perPage;
    return { total: sorted.length, rows: sorted.slice((query.page - 1) * per, query.page * per) };
  }, [rows, query]);

  const run = async (action, ids, extra = {}) => {
    setBusy(true);
    try {
      const { data } = await api.post(apiUrl(area, projectId, '/folders/bulk'), { folderIds: ids, action, ...extra });
      toast.success(
        { complete: 'Marked complete.', reopen: 'Reopened.', freeze: 'Frozen. The worker can’t change these folders.', unfreeze: 'Unfrozen.', 'assign-qc': extra.qcId ? 'QC user assigned.' : 'QC user removed.' }[action] +
          (data.skippedPaid ? ` ${data.skippedPaid} paid folder${data.skippedPaid === 1 ? ' was' : 's were'} skipped.` : '')
      );
      setSelected([]);
      setAssign(null);
      onChanged?.();
    } catch (err) {
      toast.error(apiErrorMessages(err)[0] || 'That didn’t work. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    {
      key: 'name',
      label: 'Folder',
      sortable: true,
      render: (f) => (
        <Link to={reviewFolderUrl(area, projectId, f.id)} className="dm-review-folder-link">
          {f.name}
        </Link>
      ),
    },
    ...(showUser
      ? [
          {
            key: 'user',
            label: 'Worker',
            sortable: true,
            render: (f) =>
              f.user ? (
                <Link to={contributorUrl(area, projectId, f.userId)} className="dm-user-cell">
                  <Avatar user={f.user} size={30} />
                  <span>
                    <strong>{f.user.name}</strong>
                    <small>{f.user.email}</small>
                  </span>
                </Link>
              ) : (
                '—'
              ),
          },
        ]
      : []),
    { key: 'status', label: 'Status', render: (f) => <StatusPill tone={FOLDER_TONE[f.status] || 'gray'}>{f.statusLabel}</StatusPill> },
    {
      key: 'review',
      label: 'To review',
      sortable: true,
      className: 'dm-num',
      render: (f) => (f.counts.review ? <strong className="dm-review-count">{f.counts.review}</strong> : <span className="text-muted">0</span>),
    },
    {
      key: 'total',
      label: 'Files',
      sortable: true,
      className: 'dm-num',
      render: (f) => (
        <span title={`${f.counts.accepted} accepted · ${f.counts.rejected} rejected · ${f.counts.discarded} discarded`}>
          {f.counts.total}
          {f.counts.total > 0 && (
            <small className="dm-muted d-block">
              {f.counts.accepted} ✓ · {f.counts.rejected} ✗
            </small>
          )}
        </span>
      ),
    },
    ...(area.admin
      ? [
          {
            key: 'price',
            label: rows[0]?.price?.unit === 'file' ? 'Owed' : 'Price',
            sortable: true,
            className: 'dm-num',
            render: (f) => <PriceCell f={f} onEdit={() => setPricing(f)} />,
          },
        ]
      : []),
    ...(area.admin ? [{ key: 'qc', label: 'QC', render: (f) => f.qc?.name || <span className="text-muted">Not assigned</span> }] : []),
    { key: 'updatedAt', label: 'Updated', sortable: true, render: (f) => formatDateTime(f.updatedAt || f.createdAt, me?.timezone).slice(0, 11) },
  ];

  const selectedRows = rows.filter((r) => selected.includes(r.id));
  const anyFrozen = selectedRows.some((r) => r.status === 'frozen');

  return (
    <>
      <DataTable
        rows={view.rows}
        total={view.total}
        query={query}
        onQueryChange={(patch) => setQuery((q) => ({ ...q, page: 1, ...patch }))}
        columns={columns}
        selectable
        selected={selected}
        onSelectedChange={setSelected}
        bulkActions={
          <>
            {area.admin && (
              <Button size="sm" variant="light" disabled={busy} onClick={() => setAssign({ ids: selected, qcId: '' })}>
                Assign QC
              </Button>
            )}
            <Button size="sm" disabled={busy} onClick={() => run('complete', selected)}>
              Mark complete
            </Button>
            <Button size="sm" variant="light" icon="fa-regular fa-download" disabled={busy} onClick={() => setDownload({ folderIds: selected })}>
              Download
            </Button>
            {area.admin && (
              <>
                <Button size="sm" variant="light" disabled={busy} onClick={() => run('reopen', selected)}>
                  Reopen
                </Button>
                <Button size="sm" variant="light" disabled={busy} onClick={() => run(anyFrozen ? 'unfreeze' : 'freeze', selected)}>
                  {anyFrozen ? 'Unfreeze' : 'Freeze'}
                </Button>
                <Button size="sm" icon="fa-regular fa-sack-dollar" disabled={busy} onClick={() => setPaying(selected)}>
                  Pay
                </Button>
              </>
            )}
          </>
        }
        empty={{ icon: 'fa-regular fa-folder-open', text: query.q ? 'No folders match your search' : 'No folders yet' }}
      />

      {area.admin && (
        <>
          <PayDialog
            area={area}
            projectId={projectId}
            folderIds={paying}
            onClose={() => setPaying(null)}
            onPaid={() => {
              setSelected([]);
              onChanged?.();
            }}
          />
          <PriceDialog
            target={
              pricing && {
                title: `Price for ${pricing.name}`,
                intro: 'A one-off price for this folder. It beats the worker’s rate and the project price. The worker sees it on their folder.',
                url: apiUrl(area, projectId, `/folders/${pricing.id}/price`),
                field: 'price',
                current: pricing.price?.own ?? null,
                note: pricing.price?.ownNote || '',
              }
            }
            onClose={() => setPricing(null)}
            onSaved={() => onChanged?.()}
          />
        </>
      )}

      <DownloadDialog area={area} projectId={projectId} selection={download} what={`${download?.folderIds.length} folder${download?.folderIds.length === 1 ? '' : 's'}`} onClose={() => setDownload(null)} />

      <Modal
        open={Boolean(assign)}
        onClose={() => setAssign(null)}
        title={`Assign ${assign?.ids.length === 1 ? 'this folder' : `${assign?.ids.length} folders`} to a QC user`}
        footer={
          <>
            {selectedRows.some((r) => r.qc) && (
              <Button variant="cancel" disabled={busy} onClick={() => run('assign-qc', assign.ids, { qcId: null })}>
                Remove QC user
              </Button>
            )}
            <Button loading={busy} disabled={!assign?.qcId} onClick={() => run('assign-qc', assign.ids, { qcId: assign.qcId })}>
              Assign
            </Button>
          </>
        }
      >
        <p className="dm-muted fs-13">The QC user sees these folders in their review queue. Folders still being worked on move to “In review”.</p>
        <FormField label="QC user" htmlFor="assign-qc">
          <Select id="assign-qc" value={assign?.qcId || ''} onChange={(v) => setAssign((a) => ({ ...a, qcId: v }))} options={qcUsers} placeholder="Choose a QC user" searchable />
        </FormField>
      </Modal>
    </>
  );
}
