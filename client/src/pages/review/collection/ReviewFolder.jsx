import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import {
  apiErrorMessages,
  Avatar,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  formatBytes,
  formatDateTime,
  FormField,
  Modal,
  SegmentedControl,
  Skeleton,
  StatusPill,
  Textarea,
  useToast,
} from '../../../components/ui/index.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { FILE_TONE, FOLDER_TONE, isPlain, setSummary } from '../../account/work/collection/collectionUtils.js';
import FileThumb from '../../account/work/collection/FileThumb.jsx';
import { apiUrl, contributorUrl, projectUrl } from './reviewUtils.js';

/**
 * Review one folder — admin /admin/work/collection/:projectId/folders/:folderId, QC /quality-assurance/collection/…
 * Files oldest first; open one to see it large and Accept / Reject (reason + comment) / Discard, with ← → and keyboard
 * shortcuts (A, R, D). After a decision the next file opens. Then "Accept the rest" and "Mark complete" (only when nothing
 * is left in review). Legacy: admin user-images + next-image + save-feedback, QA coco-images + approve-status.
 */
const FILTERS = [
  ['review', 'To review'],
  ['all', 'All'],
  ['accepted', 'Accepted'],
  ['rejected', 'Rejected'],
  ['discarded', 'Discarded'],
];
const RESULT = {
  accept: { status: 'accepted', statusLabel: 'Accepted' },
  reject: { status: 'rejected', statusLabel: 'Rejected' },
  discard: { status: 'discarded', statusLabel: 'Discarded' },
  reset: { status: 'review', statusLabel: 'In review' },
};
const typing = (el) => el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.closest?.('.ui-select'));

export default function ReviewFolder({ area }) {
  const { projectId, folderId } = useParams();
  const { user: me } = useAuth();
  const toast = useToast();
  const [filter, setFilter] = useState('review');
  const [part, setPart] = useState(''); // '' = every sub-folder of the set
  const [state, setState] = useState({ key: null, data: null, files: [], page: 1, hasMore: false, error: null });
  const [more, setMore] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [reject, setReject] = useState(null); // { remarkId, comment } while the reject form is open
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null); // 'accept-all' | 'complete'
  const rejectRef = useRef(null);
  const firstLoad = useRef(true); // a folder with nothing left to review opens on All (legacy showed every file)
  const key = `${folderId}|${filter}|${part}`;

  const load = useCallback(
    async (page = 1) => {
      try {
        const { data } = await api.get(apiUrl(area, projectId, `/folders/${folderId}/files`), { params: { status: filter === 'all' ? undefined : filter, page, ...(part ? { part } : {}) } });
        const first = firstLoad.current;
        firstLoad.current = false;
        if (first && filter === 'review' && !data.files.length && data.folder?.counts?.total > 0) {
          setFilter('all');
          return;
        }
        setState((s) => ({ key, data, files: page === 1 ? data.files : [...s.files, ...data.files], page, hasMore: data.hasMore, error: null }));
      } catch (err) {
        setState((s) => ({ ...s, key, error: apiErrorMessages(err)[0] || 'This folder can’t be opened.' }));
      }
    },
    [area, projectId, folderId, filter, part, key]
  );
  useEffect(() => {
    load(1);
  }, [load]);

  const { data, files } = state;
  const loading = state.key !== key;
  const f = data?.folder;
  const canAct = Boolean(data?.canReview) && (area.admin || f?.status !== 'complete');
  const index = files.findIndex((x) => x.id === openId);
  const current = index >= 0 ? files[index] : null;

  const open = (id, withReject = false) => {
    setOpenId(id);
    setReject(withReject ? { remarkId: '', comment: '' } : null);
  };
  const go = (step) => {
    const next = files[index + step];
    if (next) open(next.id);
  };

  const decide = async (file, decision, extra = {}) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.post(apiUrl(area, projectId, `/files/${file.id}/review`), { decision, ...extra });
      const res = RESULT[decision];
      const remark = data.remarks.find((r) => r.value === extra.remarkId)?.label;
      const feedback = decision === 'reject' || decision === 'discard' ? [remark, extra.comment].filter(Boolean).join(' — ') || null : null;
      const leaves = filter !== 'all' && filter !== res.status;
      const pos = files.findIndex((x) => x.id === file.id);
      const nextFiles = leaves ? files.filter((x) => x.id !== file.id) : files.map((x) => (x.id === file.id ? { ...x, ...res, feedback, reviewedBy: me?.name } : x));
      setState((s) => {
        const counts = { ...s.data.folder.counts };
        counts[file.status] = Math.max(0, (counts[file.status] || 0) - 1);
        counts[res.status] = (counts[res.status] || 0) + 1;
        // the sub-folder's own counts move too
        const parts = s.data.folder.parts.map((x) => {
          if (x.key !== file.part) return x;
          const pc = { ...x.counts };
          pc[file.status] = Math.max(0, (pc[file.status] || 0) - 1);
          pc[res.status] = (pc[res.status] || 0) + 1;
          return { ...x, counts: pc };
        });
        return { ...s, files: nextFiles, data: { ...s.data, folder: { ...s.data.folder, counts, parts, status: s.data.folder.status === 'complete' && decision === 'reset' ? 'In QC' : s.data.folder.status } } };
      });
      setReject(null);
      // open the next file: when this one left the list, the next one moved into its place
      if (openId) {
        const next = leaves ? nextFiles[pos] : nextFiles[pos + 1];
        if (next) setOpenId(next.id);
        else {
          setOpenId(null);
          if (state.hasMore) load(1);
          else toast.success(filter === 'review' ? 'That was the last file to review in this folder.' : 'Saved.');
        }
      }
    } catch (err) {
      toast.error(apiErrorMessages(err)[0] || 'That didn’t save. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const submitReject = () => {
    if (!reject.remarkId && !reject.comment.trim()) {
      toast.error('Choose a reason or write a comment so the worker knows what to fix.');
      return;
    }
    decide(current, 'reject', { remarkId: reject.remarkId || undefined, comment: reject.comment.trim() || undefined });
  };

  // keyboard: ← → move, A accept, R reject, D discard (not while typing in the reject form)
  const keys = useRef();
  keys.current = (e) => {
    if (!current || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    const k = e.key.toLowerCase();
    if (e.key === 'ArrowRight') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
    else if (!canAct || reject) return; // letters are for the reject form while it's open
    else if (k === 'a') decide(current, 'accept');
    else if (k === 'r') setReject({ remarkId: '', comment: '' });
    else if (k === 'd') decide(current, 'discard');
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    if (!current) return undefined;
    const h = (e) => keys.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [current]);
  // focus the reject form once, when it opens (not on every keystroke)
  const rejectOpen = Boolean(reject);
  useEffect(() => {
    if (rejectOpen) rejectRef.current?.querySelector('button, textarea')?.focus();
  }, [rejectOpen]);

  const folderAction = async (action) => {
    setBusy(true);
    try {
      if (action === 'accept-all') {
        const { data: r } = await api.post(apiUrl(area, projectId, `/folders/${folderId}/review-all`), { decision: 'accept' });
        toast.success(`${r.updated} file${r.updated === 1 ? '' : 's'} accepted.`);
      } else {
        await api.post(apiUrl(area, projectId, `/folders/${folderId}/action`), { action });
        toast.success({ complete: 'Folder marked complete.', reopen: 'Folder reopened.', freeze: 'Folder frozen. The worker can’t change it.', unfreeze: 'Folder unfrozen.' }[action]);
      }
      setConfirm(null);
      load(1);
    } catch (err) {
      toast.error(apiErrorMessages(err)[0] || 'That didn’t work. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const p = data?.project;
  const u = data?.user;
  const plain = f ? isPlain(f) : true;
  const c = !f ? null : !part ? f.counts : part === '_other' ? f.other || f.counts : f.parts.find((x) => x.key === part)?.counts || f.counts;
  const partName = (key) => f?.parts.find((x) => x.key === key)?.name || 'Other files';
  const crumbs = [area.home, { label: p?.name || '…', to: projectUrl(area, projectId) }, ...(u ? [{ label: u.name, to: contributorUrl(area, projectId, u.id) }] : []), { label: f?.name || 'Folder' }];

  return (
    <>
      <PageHeader
        title={f?.name || 'Folder'}
        icon="fa-regular fa-folder-magnifying-glass"
        crumbs={crumbs}
        actions={
          f && data.canReview ? (
            <>
              {area.admin && f.status !== 'paid' && (
                <Button variant="light" disabled={busy} onClick={() => folderAction(f.status === 'frozen' ? 'unfreeze' : 'freeze')}>
                  <i className={`fa-regular ${f.status === 'frozen' ? 'fa-lock-open' : 'fa-lock'} mr-1`} /> {f.status === 'frozen' ? 'Unfreeze' : 'Freeze'}
                </Button>
              )}
              {f.status === 'complete' ? (
                area.admin && (
                  <Button variant="light" disabled={busy} onClick={() => folderAction('reopen')}>
                    <i className="fa-regular fa-rotate-left mr-1" /> Reopen
                  </Button>
                )
              ) : (
                <>
                  {c.review > 0 && (
                    <Button variant="light" disabled={busy} onClick={() => setConfirm('accept-all')}>
                      <i className="fa-regular fa-check-double mr-1" /> Accept the rest ({c.review})
                    </Button>
                  )}
                  <Button disabled={busy || c.review > 0} title={c.review > 0 ? 'Review every file first' : undefined} onClick={() => setConfirm('complete')}>
                    <i className="fa-regular fa-flag-checkered mr-1" /> Mark complete
                  </Button>
                </>
              )}
            </>
          ) : null
        }
      />

      {state.error && !data ? (
        <Card>
          <EmptyState icon="fa-regular fa-folder-xmark" title="Not available" text={state.error} />
        </Card>
      ) : !data ? (
        <Skeleton height={360} />
      ) : (
        <>
          <Card>
            <div className="dm-review-person">
              <Avatar user={u} size={44} />
              <div>
                <strong>{u?.name || 'Deleted user'}</strong>
                <span className="dm-muted">{u?.email}</span>
              </div>
              <dl className="dm-review-person-stats">
                <div>
                  <dt>Folder</dt>
                  <dd>
                    <StatusPill tone={FOLDER_TONE[f.status] || 'gray'}>{f.statusLabel}</StatusPill>
                  </dd>
                </div>
                <div>
                  <dt>QC</dt>
                  <dd>{f.qc?.name || '—'}</dd>
                </div>
                <div>
                  <dt>{plain ? 'Rules' : 'Sub-folders'}</dt>
                  <dd className="fs-13">{setSummary(f)}</dd>
                </div>
              </dl>
            </div>
            {!data.canReview && (
              <p className="dm-notice mt-3 mb-0">
                <i className="fa-regular fa-lock mr-1" /> This folder has been paid, so its files can no longer change.
              </p>
            )}
            {data.canReview && !canAct && (
              <p className="dm-notice mt-3 mb-0">
                <i className="fa-regular fa-lock mr-1" /> This folder is complete. Ask an admin to reopen it to change a decision.
              </p>
            )}
          </Card>

          <Card>
            {!plain && (
              <div className="mb-2">
                <SegmentedControl
                  label="Sub-folder"
                  scroll
                  value={part}
                  onChange={setPart}
                  options={[
                    { value: '', label: 'All sub-folders', count: f.counts.total },
                    ...f.parts.map((x) => ({ value: x.key, label: x.name, icon: x.custom ? 'fa-regular fa-folder-user' : 'fa-regular fa-folder', count: x.counts.total, tone: x.counts.review ? 'amber' : 'muted' })),
                    ...(f.other ? [{ value: '_other', label: 'Other files', count: f.other.total }] : []),
                  ]}
                />
              </div>
            )}
            <div className="mb-3">
              <SegmentedControl
                label="Files"
                scroll
                value={filter}
                onChange={setFilter}
                options={FILTERS.map(([k, label]) => ({ value: k, label, count: k === 'all' ? c.total : c[k], tone: k === 'review' ? 'amber' : 'muted' }))}
              />
            </div>
            {loading ? (
              <Skeleton height={240} />
            ) : !files.length ? (
              <EmptyState
                icon={filter === 'review' ? 'fa-regular fa-circle-check' : 'fa-regular fa-folder-open'}
                title={filter === 'review' ? 'Nothing left to review' : 'No files here'}
                text={filter === 'review' && c.total ? (f.status === 'complete' ? 'This folder is complete.' : 'Every file in this folder has a decision. Mark the folder complete when you’re done.') : undefined}
              />
            ) : (
              <ul className="dm-file-grid dm-review-grid">
                {files.map((x) => (
                  <li key={x.id} className={`dm-file dm-file-${x.status}`}>
                    <button type="button" className="dm-file-thumb" onClick={() => open(x.id)} aria-label={`Review ${x.name}`}>
                      <FileThumb file={x} />
                    </button>
                    <div className="dm-file-body">
                      <span className="dm-file-name" title={x.name}>
                        {x.name}
                      </span>
                      <span className="dm-file-meta">{[!plain && !part ? partName(x.part) : null, x.takenAt ? `Taken ${x.takenAt}` : null, formatDateTime(x.createdAt, me?.timezone).slice(0, 11)].filter(Boolean).join(' · ')}</span>
                      <div className="dm-file-status">
                        <StatusPill tone={FILE_TONE[x.status]}>{x.statusLabel}</StatusPill>
                      </div>
                      {x.feedback && <p className="dm-file-feedback">{x.feedback}</p>}
                      {canAct && x.status === 'review' && (
                        <div className="dm-file-actions dm-review-quick">
                          <button type="button" className="dm-review-btn dm-ok" disabled={busy} aria-label={`Accept ${x.name}`} onClick={() => decide(x, 'accept')}>
                            <i className="fa-solid fa-check" aria-hidden="true" /> Accept
                          </button>
                          <button type="button" className="dm-review-btn dm-danger" disabled={busy} aria-label={`Reject ${x.name}`} onClick={() => open(x.id, true)}>
                            <i className="fa-solid fa-xmark" aria-hidden="true" /> Reject
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {state.hasMore && !loading && (
              <div className="text-center mt-3">
                <Button
                  variant="light"
                  loading={more}
                  onClick={async () => {
                    setMore(true);
                    await load(state.page + 1);
                    setMore(false);
                  }}
                >
                  Show more
                </Button>
              </div>
            )}
          </Card>
        </>
      )}

      <Modal
        open={Boolean(current)}
        onClose={() => setOpenId(null)}
        title={current ? `${current.name}` : ''}
        size="xl"
        footer={
          current && (
            <div className="dm-review-foot">
              <div className="dm-review-nav">
                <button type="button" className="dm-icon-btn" disabled={index <= 0} aria-label="Previous file" onClick={() => go(-1)}>
                  <i className="fa-regular fa-arrow-left" />
                </button>
                <span>
                  {index + 1} of {files.length}
                  {state.hasMore ? '+' : ''}
                </span>
                <button type="button" className="dm-icon-btn" disabled={index >= files.length - 1} aria-label="Next file" onClick={() => go(1)}>
                  <i className="fa-regular fa-arrow-right" />
                </button>
              </div>
              {canAct && !reject && (
                <div className="dm-review-decide">
                  {current.status !== 'review' && area.admin && (
                    <Button variant="light" disabled={busy} onClick={() => decide(current, 'reset')}>
                      Back to review
                    </Button>
                  )}
                  <Button variant="light" disabled={busy} onClick={() => decide(current, 'discard')} title="Not counted and not paid (D)">
                    Discard
                  </Button>
                  <Button variant="light" className="dm-btn-danger-soft" disabled={busy} onClick={() => setReject({ remarkId: '', comment: '' })} title="R">
                    <i className="fa-solid fa-xmark mr-1" /> Reject
                  </Button>
                  <Button variant="success" disabled={busy || current.status === 'accepted'} onClick={() => decide(current, 'accept')} title="A">
                    <i className="fa-solid fa-check mr-1" /> Accept
                  </Button>
                </div>
              )}
            </div>
          )
        }
      >
        {current && (
          <div className="dm-review-view">
            <div className="dm-review-media">
              {current.media === 'image' && current.src && <img src={current.src} alt={current.name} />}
              {current.media === 'video' && <video key={current.id} src={current.src} controls playsInline />}
              {current.media === 'audio' && <audio key={current.id} src={current.src} controls />}
              {(current.media === 'document' || !current.src) && <EmptyState icon="fa-regular fa-file-lines" title={current.name} text="Download the file to open it." />}
            </div>
            <div className="dm-review-side">
              <StatusPill tone={FILE_TONE[current.status]}>{current.statusLabel}</StatusPill>
              {current.feedback && <p className="dm-file-feedback mt-2">{current.feedback}</p>}
              <dl className="dm-preview-meta">
                <div>
                  <dt>Uploaded</dt>
                  <dd>{formatDateTime(current.createdAt, me?.timezone)}</dd>
                </div>
                {current.takenAt && (
                  <div>
                    <dt>Taken</dt>
                    <dd>{current.takenAt}</dd>
                  </div>
                )}
                {current.camera && (
                  <div>
                    <dt>Camera</dt>
                    <dd>{current.camera}</dd>
                  </div>
                )}
                {(current.width || current.size) && (
                  <div>
                    <dt>Size</dt>
                    <dd>{[current.width && `${current.width} × ${current.height} px`, current.size && formatBytes(current.size)].filter(Boolean).join(' · ')}</dd>
                  </div>
                )}
                {current.reviewedBy && (
                  <div>
                    <dt>Reviewed by</dt>
                    <dd>
                      {current.reviewedBy}
                      {current.reviewedAt ? ` · ${formatDateTime(current.reviewedAt, me?.timezone).slice(0, 11)}` : ''}
                    </dd>
                  </div>
                )}
              </dl>
              {current.download && (
                <a className="fs-13" href={current.download} target="_blank" rel="noreferrer" download>
                  <i className="fa-regular fa-download mr-1" /> Download original
                </a>
              )}
              {reject && (
                <div className="dm-review-reject" ref={rejectRef}>
                  <h3>Why is it rejected?</h3>
                  {data.remarks.length > 0 && (
                    <div className="dm-review-reasons" role="radiogroup" aria-label="Reason">
                      {data.remarks.map((r) => (
                        <button key={r.value} type="button" role="radio" aria-checked={reject.remarkId === r.value} className={`dm-chip${reject.remarkId === r.value ? ' active' : ''}`} onClick={() => setReject((x) => ({ ...x, remarkId: x.remarkId === r.value ? '' : r.value }))}>
                          {r.label}
                        </button>
                      ))}
                    </div>
                  )}
                  <FormField label={data.remarks.length ? 'Comment (optional with a reason)' : 'Comment'}>
                    <Textarea rows={3} maxLength={1000} value={reject.comment} onChange={(e) => setReject((x) => ({ ...x, comment: e.target.value }))} placeholder="What should the worker change?" />
                  </FormField>
                  <div className="dm-review-reject-actions">
                    <Button variant="light" disabled={busy} onClick={() => setReject(null)}>
                      Cancel
                    </Button>
                    <Button variant="danger" loading={busy} onClick={submitReject}>
                      Reject file
                    </Button>
                  </div>
                </div>
              )}
              {canAct && !reject && (
                <p className="dm-muted fs-12 mt-auto mb-0 d-none d-md-block">
                  Keys: <kbd>A</kbd> accept · <kbd>R</kbd> reject · <kbd>D</kbd> discard · <kbd>←</kbd> <kbd>→</kbd> move
                </p>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm === 'complete' ? 'Mark this folder complete?' : `Accept ${c?.review} file${c?.review === 1 ? '' : 's'}?`}
        message={
          confirm === 'complete'
            ? 'The worker can no longer change it, and it’s ready to be paid.'
            : 'Every file still in review in this folder is accepted. You can still reject single files afterwards.'
        }
        confirmText={confirm === 'complete' ? 'Mark complete' : 'Accept all'}
        loading={busy}
        onConfirm={() => folderAction(confirm)}
        onCancel={() => setConfirm(null)}
      />
      {u && (
        <p className="dm-muted fs-13 mt-3 mb-0">
          <Link to={contributorUrl(area, projectId, u.id)}>
            <i className="fa-solid fa-arrow-left mr-1" /> All folders of {u.name}
          </Link>
        </p>
      )}
    </>
  );
}
