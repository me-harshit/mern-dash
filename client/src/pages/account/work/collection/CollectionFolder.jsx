import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import PageHeader from '../../../../components/PageHeader.jsx';
import { api } from '../../../../lib/api.js';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Modal,
  Skeleton,
  StatusPill,
  UploadDropzone,
  apiErrorMessages,
  formatBytes,
  formatDateTime,
  useToast,
} from '../../../../components/ui/index.js';
import { useAuth } from '../../../../context/AuthContext.jsx';
import { FILE_TONE, FOLDER_TONE, MEDIA_ICON, folderProgress, liveCount, rulesLine, workUrl } from './collectionUtils.js';

/**
 * /account/work/collection/:projectId/folders/:folderId — one folder: rules + instructions, drag-and-drop upload queue
 * (one file per request, two at a time, with progress), the files with their review status and feedback, replace a
 * rejected file, delete while in review. Legacy: user/Images/folder/edit, images_videos/edit + video, document/edit,
 * and the separate accepted / rejected pages (now filter tabs).
 */
const FILTERS = [
  ['all', 'All'],
  ['review', 'In review'],
  ['accepted', 'Accepted'],
  ['rejected', 'Rejected'],
];
const PARALLEL = 2;
let seq = 0;

export default function CollectionFolder() {
  const { projectId, folderId } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const base = `/account/work/collection/${encodeURIComponent(projectId)}`;
  const [filter, setFilter] = useState('all');
  const [state, setState] = useState({ key: null, data: null, files: [], page: 1, hasMore: false, error: null });
  const [more, setMore] = useState(false);
  const [queue, setQueue] = useState([]); // { id, file, name, size, progress, status: waiting|uploading|done|error, error, replaces }
  const [preview, setPreview] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const replaceInput = useRef(null);
  const replaceTarget = useRef(null);
  const key = `${projectId}/${folderId}/${filter}`;

  const load = useCallback(
    (page = 1) =>
      api
        .get(`${base}/folders/${folderId}`, { params: { status: filter, page } })
        .then((r) =>
          setState((s) => ({
            key,
            data: r.data,
            files: page === 1 ? r.data.files : [...s.files, ...r.data.files],
            page,
            hasMore: r.data.hasMore,
            error: null,
          }))
        )
        .catch((err) => setState({ key, data: null, files: [], page: 1, hasMore: false, error: { status: err.response?.status, message: apiErrorMessages(err)[0] } })),
    [base, folderId, filter, key]
  );

  useEffect(() => {
    load(1);
  }, [load]);

  const loading = state.key !== key && !state.data;
  const d = state.data;
  const f = d?.folder;
  const blocked = d && d.consent.required && !d.consent.signed;
  const canUpload = f && !f.locked && !blocked;

  // ---- upload queue ----
  const running = useRef(0);
  const pending = useRef([]);
  const reloadSoon = useRef(null);

  const patch = (id, p) => setQueue((q) => q.map((x) => (x.id === id ? { ...x, ...p } : x)));

  function pump() {
    while (running.current < PARALLEL && pending.current.length) {
      const item = pending.current.shift();
      running.current += 1;
      patch(item.id, { status: 'uploading', progress: 0 });
      const fd = new FormData();
      if (item.replaces) fd.append('replaces', item.replaces);
      fd.append('file', item.file);
      api
        .post(`${base}/folders/${folderId}/files`, fd, {
          onUploadProgress: (e) => e.total && patch(item.id, { progress: Math.round((e.loaded / e.total) * 100) }),
        })
        .then(() => patch(item.id, { status: 'done', progress: 100 }))
        // a refused file (type, size, folder full) can't succeed again; a dropped connection or server error can
        .catch((err) =>
          patch(item.id, { status: 'error', retryable: !err.response || err.response.status >= 500, error: err.response?.data?.errors?.file?.[0] || apiErrorMessages(err)[0] })
        )
        .finally(() => {
          running.current -= 1;
          clearTimeout(reloadSoon.current);
          reloadSoon.current = setTimeout(() => load(1), 400);
          pump();
        });
    }
  }

  const enqueue = (files, replaces) => {
    if (!f) return;
    const maxBytes = f.rules.maxSizeMb * 1024 * 1024;
    let room = f.rules.maxFiles - liveCount(f.counts) - pending.current.length - running.current;
    const items = files.map((file) => {
      const item = { id: ++seq, file, name: file.name, size: file.size, progress: 0, status: 'waiting', error: null, replaces };
      if (file.size > maxBytes) return { ...item, status: 'error', error: `Larger than ${f.rules.maxSizeMb} MB.` };
      if (!replaces && room <= 0) return { ...item, status: 'error', error: 'The folder is full.' };
      if (!replaces) room -= 1;
      return item;
    });
    setQueue((q) => [...q.filter((x) => x.status !== 'done'), ...items]);
    pending.current.push(...items.filter((x) => x.status === 'waiting'));
    pump();
  };

  const retry = (item) => {
    const again = { ...item, status: 'waiting', error: null, progress: 0 };
    patch(item.id, again);
    pending.current.push(again);
    pump();
  };

  const uploading = queue.some((x) => x.status === 'uploading' || x.status === 'waiting');
  useEffect(() => {
    if (!uploading) return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [uploading]);

  const removeFile = async () => {
    setBusy(true);
    try {
      await api.delete(`${base}/files/${deleting.id}`);
      toast.success('File deleted');
      setDeleting(null);
      setPreview(null);
      await load(1);
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setBusy(false);
    }
  };

  const title = f?.name || 'Folder';
  const prog = f && folderProgress(f);
  const doneCount = queue.filter((x) => x.status === 'done').length;

  return (
    <>
      <PageHeader
        title={title}
        icon="fa-regular fa-folder-open"
        crumbs={[{ label: 'Projects', to: '/account/projects?tab=mine' }, { label: d?.project.name || 'Project', to: workUrl(projectId) }, { label: title }]}
        actions={
          <Button variant="light" icon="fa-solid fa-arrow-left" to={workUrl(projectId)}>
            All folders
          </Button>
        }
      />

      {loading && (
        <div className="dm-work">
          <Skeleton height={140} radius={16} />
          <div className="dm-file-grid">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} height={210} radius={14} />
            ))}
          </div>
        </div>
      )}

      {!loading && state.error && (
        <div className="card border-0">
          <div className="card-body">
            <EmptyState
              icon={state.error.status === 403 ? 'fa-regular fa-lock' : 'fa-regular fa-folder-xmark'}
              title={state.error.status === 403 ? 'You don’t have access to this project' : 'Folder not found'}
              text={state.error.message}
              action={
                <Button size="sm" to={workUrl(projectId)}>
                  Back to the project
                </Button>
              }
            />
          </div>
        </div>
      )}

      {!loading && f && (
        <div className="dm-work">
          <section className="card border-0 dm-folder-info">
            <div className="card-body">
              <div className="dm-folder-info-top">
                <span className="dm-tile" aria-hidden="true">
                  <i className={`fa-regular ${f.rules.media.length === 1 ? MEDIA_ICON[f.rules.media[0]] : 'fa-folder-open'}`} />
                </span>
                <div>
                  <p className="dm-folder-rules">{rulesLine(f.rules)}</p>
                  <StatusPill tone={FOLDER_TONE[f.status] || 'blue'}>{f.statusLabel}</StatusPill>
                </div>
                <div className="dm-folder-info-progress">
                  <div className="dm-bar" role="progressbar" aria-valuenow={prog.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Folder progress">
                    <span style={{ width: `${prog.pct}%` }} />
                  </div>
                  <span>
                    {prog.target ? `${prog.done} of ${prog.target}${f.rules.minFiles ? ' needed' : ''}` : `${prog.done} file${prog.done === 1 ? '' : 's'}`}
                  </span>
                </div>
              </div>
              {f.rules.instructions && <p className="dm-folder-instructions">{f.rules.instructions}</p>}
            </div>
          </section>

          {blocked && (
            <div className="dm-work-consent" role="status">
              <span className="dm-tile dm-tile-pink" aria-hidden="true">
                <i className="fa-regular fa-file-signature" />
              </span>
              <div>
                <strong>Sign the consent form first</strong>
                <p>You can upload once you’ve signed the project’s consent form.</p>
              </div>
              <Button to={workUrl(projectId)}>Go to the project</Button>
            </div>
          )}
          {f.locked && (
            <p className="dm-notice" role="status">
              <i className="fa-regular fa-lock" aria-hidden="true" /> This folder is closed ({f.statusLabel.toLowerCase()}), so it takes no more files.
            </p>
          )}

          {canUpload && (
            <UploadDropzone
              accept={f.rules.accept}
              onFiles={(files) => enqueue(files)}
              title={`Drop ${f.rules.media.length === 1 && f.rules.media[0] === 'image' ? 'photos' : 'files'} here`}
              hint={rulesLine(f.rules)}
            />
          )}

          {queue.length > 0 && (
            <section className="card border-0 dm-upload-queue" aria-label="Uploads" aria-live="polite">
              <div className="dm-upload-queue-head">
                <strong>{uploading ? 'Uploading…' : `${doneCount} uploaded`}</strong>
                {!uploading && (
                  <button type="button" className="btn btn-link btn-sm" onClick={() => setQueue([])}>
                    Clear
                  </button>
                )}
              </div>
              <ul>
                {queue.map((x) => (
                  <li key={x.id} className={`is-${x.status}`}>
                    <i
                      className={`fa-regular ${x.status === 'done' ? 'fa-circle-check' : x.status === 'error' ? 'fa-circle-exclamation' : 'fa-arrow-up-from-bracket'}`}
                      aria-hidden="true"
                    />
                    <div className="dm-upload-name">
                      <span title={x.name}>{x.name}</span>
                      <small>{x.status === 'error' ? x.error : `${formatBytes(x.size)}${x.replaces ? ' · replaces a rejected file' : ''}`}</small>
                      {(x.status === 'uploading' || x.status === 'waiting') && (
                        <div className="dm-bar dm-bar-sm" aria-hidden="true">
                          <span style={{ width: `${x.progress}%` }} />
                        </div>
                      )}
                    </div>
                    <span className="dm-upload-state">
                      {x.status === 'uploading' ? `${x.progress}%` : x.status === 'waiting' ? 'Waiting' : x.status === 'done' ? 'Done' : ''}
                    </span>
                    {x.status === 'error' && canUpload && x.retryable && (
                      <button type="button" className="btn btn-link btn-sm" onClick={() => retry(x)}>
                        Retry
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="dm-work-head">
            <div className="dm-quick" role="tablist" aria-label="Filter files">
              {FILTERS.map(([value, label]) => {
                const n = value === 'all' ? f.counts.total : f.counts[value];
                return (
                  <button key={value} type="button" role="tab" aria-selected={filter === value} className={`dm-quick-btn${filter === value ? ' active' : ''}`} onClick={() => setFilter(value)}>
                    {label}
                    {n > 0 && <span className="dm-quick-count muted">{n}</span>}
                  </button>
                );
              })}
            </div>
          </div>

          {state.files.length === 0 ? (
            <div className="card border-0">
              <div className="card-body">
                <EmptyState
                  icon="fa-regular fa-images"
                  title={filter === 'all' ? 'No files yet' : 'Nothing here'}
                  text={filter === 'all' ? (canUpload ? 'Drop your files above to upload them.' : 'This folder has no files.') : 'No files with this status.'}
                />
              </div>
            </div>
          ) : (
            <ul className="dm-file-grid" aria-label="Files">
              {state.files.map((x, i) => (
                <li key={x.id} className={`dm-file-card is-${x.status}`} style={{ '--i': i % 24 }}>
                  <button type="button" className="dm-file-thumb" onClick={() => setPreview(x)} aria-label={`Preview ${x.name}`}>
                    <Thumb file={x} />
                  </button>
                  <div className="dm-file-body">
                    <span className="dm-file-name" title={x.name}>
                      {x.name}
                    </span>
                    <span className="dm-file-meta">
                      {[x.size && formatBytes(x.size), formatDateTime(x.createdAt, user?.timezone).slice(0, 11)].filter(Boolean).join(' · ')}
                    </span>
                    <div className="dm-file-status">
                      <StatusPill tone={FILE_TONE[x.status]}>{x.statusLabel}</StatusPill>
                    </div>
                    {x.feedback && (
                      <p className="dm-file-feedback">
                        <i className="fa-regular fa-message-exclamation" aria-hidden="true" /> {x.feedback}
                      </p>
                    )}
                    {(x.canReplace || x.canDelete) && (
                      <div className="dm-file-actions">
                        {x.canReplace && (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => {
                              replaceTarget.current = x;
                              replaceInput.current?.click();
                            }}
                          >
                            <i className="fa-regular fa-arrows-rotate mr-1" /> Replace
                          </button>
                        )}
                        {x.canDelete && (
                          <button type="button" className="dm-icon-btn dm-danger" aria-label={`Delete ${x.name}`} onClick={() => setDeleting(x)}>
                            <i className="fa-regular fa-trash" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {state.hasMore && (
            <div className="text-center">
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

          <input
            ref={replaceInput}
            type="file"
            hidden
            accept={f.rules.accept}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file && replaceTarget.current) enqueue([file], replaceTarget.current.id);
            }}
          />
        </div>
      )}

      <Modal
        open={Boolean(preview)}
        onClose={() => setPreview(null)}
        title={preview?.name}
        size="lg"
        footer={
          preview && (
            <>
              {preview.canDelete && (
                <Button variant="cancel" icon="fa-regular fa-trash" onClick={() => setDeleting(preview)}>
                  Delete
                </Button>
              )}
              <a className="btn btn-primary" href={preview.download} target="_blank" rel="noreferrer" download>
                <i className="fa-regular fa-download mr-1" /> Download
              </a>
            </>
          )
        }
      >
        {preview && (
          <div className="dm-preview">
            {preview.media === 'image' && <img src={preview.src} alt={preview.name} />}
            {preview.media === 'video' && <video src={preview.src} controls autoPlay playsInline />}
            {preview.media === 'audio' && <audio src={preview.src} controls autoPlay />}
            {preview.media === 'document' && (
              <EmptyState icon="fa-regular fa-file-lines" title={preview.name} text="Download the document to open it." />
            )}
            <dl className="dm-preview-meta">
              <div>
                <dt>Status</dt>
                <dd>
                  <StatusPill tone={FILE_TONE[preview.status]}>{preview.statusLabel}</StatusPill>
                </dd>
              </div>
              {preview.feedback && (
                <div>
                  <dt>Feedback</dt>
                  <dd>{preview.feedback}</dd>
                </div>
              )}
              <div>
                <dt>Uploaded</dt>
                <dd>{formatDateTime(preview.createdAt, user?.timezone)}</dd>
              </div>
              {preview.takenAt && (
                <div>
                  <dt>Taken</dt>
                  <dd>{preview.takenAt}</dd>
                </div>
              )}
              {preview.camera && (
                <div>
                  <dt>Camera</dt>
                  <dd>{preview.camera}</dd>
                </div>
              )}
              {preview.width && (
                <div>
                  <dt>Size</dt>
                  <dd>
                    {preview.width} × {preview.height} px{preview.size ? ` · ${formatBytes(preview.size)}` : ''}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete this file?"
        message={deleting ? `“${deleting.name}” will be deleted. This can’t be undone.` : ''}
        confirmText="Delete file"
        danger
        loading={busy}
        onConfirm={removeFile}
        onCancel={() => setDeleting(null)}
      />
      {f && (
        <p className="dm-muted fs-13 mt-3 mb-0">
          <Link to={workUrl(projectId)}>
            <i className="fa-solid fa-arrow-left mr-1" /> Back to all folders
          </Link>
        </p>
      )}
    </>
  );
}

function Thumb({ file }) {
  const [broken, setBroken] = useState(false);
  if (broken || !file.src || file.media === 'document' || file.media === 'audio') {
    return (
      <span className="dm-file-icon">
        <i className={`fa-regular ${MEDIA_ICON[file.media] || 'fa-file'}`} aria-hidden="true" />
        {file.media === 'image' && <small>No preview</small>}
      </span>
    );
  }
  if (file.media === 'video') {
    return (
      <>
        <video src={`${file.src}#t=0.5`} preload="metadata" muted playsInline onError={() => setBroken(true)} />
        <span className="dm-file-play" aria-hidden="true">
          <i className="fa-solid fa-play" />
        </span>
      </>
    );
  }
  return <img src={file.src} alt="" loading="lazy" onError={() => setBroken(true)} />;
}
