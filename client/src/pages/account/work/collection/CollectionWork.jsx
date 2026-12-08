import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import PageHeader from '../../../../components/PageHeader.jsx';
import { api } from '../../../../lib/api.js';
import {
  Button,
  ConfirmDialog,
  Dropdown,
  EmptyState,
  FormField,
  Input,
  Modal,
  Skeleton,
  StatusPill,
  apiErrorMessages,
  useToast,
} from '../../../../components/ui/index.js';
import { SignTermsDialog } from '../../projects/common.jsx';
import { FOLDER_TONE, MEDIA_ICON, filePriceText, folderProgress, folderUrl, isPlain, priceChip, setSummary, usd, workUrl } from './collectionUtils.js';

/**
 * /account/work/collection/:projectId — the Collection work area (legacy /folder/{project}, /videos-folder/{project},
 * /document/folder/{project}): consent form, the worker's sets with progress, and creating sets when the project allows it.
 * A set (root folder) is one unit of work, paid as a whole; its sub-folders are inside (CollectionFolder).
 */
export default function CollectionWork() {
  const { projectId } = useParams();
  const toast = useToast();
  const [state, setState] = useState({ key: null, data: null, error: null });
  const [consentOpen, setConsentOpen] = useState(false);
  const [naming, setNaming] = useState(null); // { mode: 'create' | 'rename', folder?, name }
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [nameError, setNameError] = useState('');

  const load = useCallback(() => {
    return api
      .get(`/account/work/collection/${encodeURIComponent(projectId)}`)
      .then((r) => setState({ key: projectId, data: r.data, error: null }))
      .catch((err) => setState({ key: projectId, data: null, error: { status: err.response?.status, message: apiErrorMessages(err)[0] } }));
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  const loading = state.key !== projectId;
  const d = state.data;
  const p = d?.project;
  const title = p?.name || 'Project';
  const canWork = d && (!d.consent.required || d.consent.signed);

  const saveName = async () => {
    setBusy(true);
    setNameError('');
    try {
      if (naming.mode === 'create') {
        await api.post(`/account/work/collection/${encodeURIComponent(projectId)}/folders`, { name: naming.name });
        toast.success('Set created');
      } else {
        await api.patch(`/account/work/collection/${encodeURIComponent(projectId)}/folders/${naming.folder.id}`, { name: naming.name });
        toast.success('Set renamed');
      }
      setNaming(null);
      await load();
    } catch (err) {
      setNameError(err.response?.data?.errors?.name?.[0] || apiErrorMessages(err)[0]);
    } finally {
      setBusy(false);
    }
  };

  const removeFolder = async () => {
    setBusy(true);
    try {
      await api.delete(`/account/work/collection/${encodeURIComponent(projectId)}/folders/${deleting.id}`);
      toast.success('Set deleted');
      setDeleting(null);
      await load();
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setBusy(false);
    }
  };

  const setup = d?.setup;
  const startCreate = () => {
    setNameError('');
    setNaming({ mode: 'create', name: `Set ${(setup?.sets || 0) + 1}` });
  };
  const addButton =
    canWork && setup?.canAdd ? (
      <Button icon="fa-solid fa-folder-plus" onClick={startCreate}>
        New set
      </Button>
    ) : null;
  const limitNote =
    setup?.workerSets && setup.maxSets ? `${setup.sets} of ${setup.maxSets} sets` : null;

  // one folder and no way to add more ("just upload" projects): go straight to it once the consent form is signed
  if (d?.single && canWork) return <Navigate to={folderUrl(projectId, d.single)} replace />;

  return (
    <>
      <PageHeader
        title={title}
        icon="fa-regular fa-folder-arrow-up"
        crumbs={[{ label: 'Projects', to: '/account/projects?tab=mine' }, { label: title }]}
        actions={
          p && (
            <>
              <Button variant="light" icon="fa-regular fa-circle-info" to={`/account/project-details/${p.uniqueId}`}>
                Project details
              </Button>
              <Button variant="light" icon="fa-regular fa-inbox-out" to={`${workUrl(p.uniqueId)}/submissions`}>
                My submissions
              </Button>
            </>
          )
        }
      />

      {loading && (
        <div className="dm-work">
          <div className="dm-work-stats">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} height={84} radius={16} />
            ))}
          </div>
          <div className="dm-folder-grid">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={150} radius={16} />
            ))}
          </div>
        </div>
      )}

      {!loading && state.error && (
        <div className="card border-0">
          <div className="card-body">
            {state.error.status === 403 ? (
              <EmptyState
                icon="fa-regular fa-lock"
                title="You don’t have access to this project yet"
                text={state.error.message}
                action={
                  <Button size="sm" to="/account/projects">
                    Browse projects
                  </Button>
                }
              />
            ) : (
              <EmptyState icon="fa-regular fa-folder-xmark" title="Project not found" text={state.error.message} />
            )}
          </div>
        </div>
      )}

      {!loading && d && (
        <div className="dm-work">
          {d.consent.required && !d.consent.signed && (
            <div className="dm-work-consent" role="status">
              <span className="dm-tile dm-tile-pink" aria-hidden="true">
                <i className="fa-regular fa-file-signature" />
              </span>
              <div>
                <strong>Sign the consent form to start</strong>
                <p>This project collects personal data. Read the consent form and sign it once before your first upload.</p>
              </div>
              <Button icon="fa-solid fa-signature" onClick={() => setConsentOpen(true)}>
                Read and sign
              </Button>
            </div>
          )}

          <div className="dm-work-stats">
            {[
              ['Uploaded', d.totals.total, 'fa-cloud-arrow-up', ''],
              ['In review', d.totals.review, 'fa-hourglass-half', 'amber'],
              ['Accepted', d.totals.accepted, 'fa-circle-check', 'green'],
              ['Rejected', d.totals.rejected, 'fa-circle-xmark', 'red'],
              ...(d.project.payUnit === 'file'
                ? filePriceText(d.project.filePrices)
                  ? [['You earn per accepted file', filePriceText(d.project.filePrices), 'fa-sack-dollar', 'blue']]
                  : []
                : d.project.price > 0
                  ? [['You earn per set', usd(d.project.price), 'fa-sack-dollar', 'blue']]
                  : []),
            ].map(([label, value, icon, tone]) => (
              <div key={label} className={`dm-work-stat${tone ? ` dm-tone-${tone}` : ''}`}>
                <i className={`fa-regular ${icon}`} aria-hidden="true" />
                <span className="dm-work-stat-value">{typeof value === 'number' ? value.toLocaleString('en-US') : value}</span>
                <span className="dm-work-stat-label">{label}</span>
              </div>
            ))}
          </div>

          {p.description && (
            <details className="card border-0 dm-work-about">
              <summary>
                <i className="fa-regular fa-book-open" aria-hidden="true" /> Project instructions
                <span className="dm-muted">{p.typeLabel}</span>
                <i className="fa-solid fa-chevron-down dm-work-about-chev" aria-hidden="true" />
              </summary>
              <div className="ui-admin-html" dangerouslySetInnerHTML={{ __html: p.description }} />
            </details>
          )}

          <div className="dm-work-head">
            <h2 className="dm-form-subtitle">
              Your sets {limitNote && <small className="dm-muted fs-13 ml-2">{limitNote}</small>}
            </h2>
            {addButton}
          </div>

          {d.folders.length === 0 ? (
            <div className="card border-0">
              <div className="card-body">
                <EmptyState
                  icon="fa-regular fa-folder-plus"
                  title="No sets yet"
                  text={canWork ? 'Create a set (e.g. one per person), then upload your files into it.' : 'Sign the consent form first, then create a set.'}
                  action={addButton}
                />
              </div>
            </div>
          ) : (
            <div className="dm-folder-grid">
              {d.folders.map((f, i) => {
                const prog = folderProgress(f);
                return (
                  <article key={f.id} className={`dm-folder-card${f.locked ? ' is-locked' : ''}`} style={{ '--i': i }}>
                    <Link className="dm-folder-card-link" to={folderUrl(p.uniqueId, f.id)} aria-label={`Open folder ${f.name}`} />
                    <div className="dm-folder-card-top">
                      <span className="dm-tile" aria-hidden="true">
                        <i className={`fa-regular ${f.locked ? 'fa-folder-closed' : isPlain(f) && f.parts[0].rules.media.length === 1 ? MEDIA_ICON[f.parts[0].rules.media[0]] : 'fa-folder-open'}`} />
                      </span>
                      <div className="dm-folder-card-title">
                        <h3>{f.name}</h3>
                        <small>{setSummary(f)}</small>
                      </div>
                      {f.own && !f.locked && (
                        <Dropdown
                          className="dm-folder-card-menu"
                          trigger={({ toggle, open }) => (
                            <button type="button" className="dm-icon-btn" aria-label={`More actions for ${f.name}`} aria-expanded={open} onClick={toggle}>
                              <i className="fa-solid fa-ellipsis-vertical" />
                            </button>
                          )}
                        >
                          {({ close }) => (
                            <>
                              <button
                                type="button"
                                className="dropdown-item"
                                onClick={() => {
                                  close();
                                  setNameError('');
                                  setNaming({ mode: 'rename', folder: f, name: f.name });
                                }}
                              >
                                <i className="fa-regular fa-pen mr-2" /> Rename
                              </button>
                              <button
                                type="button"
                                className="dropdown-item text-danger"
                                onClick={() => {
                                  close();
                                  setDeleting(f);
                                }}
                              >
                                <i className="fa-regular fa-trash mr-2" /> Delete
                              </button>
                            </>
                          )}
                        </Dropdown>
                      )}
                    </div>
                    <div className="dm-folder-card-progress">
                      {prog.bar && (
                        <div className="dm-bar" role="progressbar" aria-valuenow={prog.pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${f.name} progress`}>
                          <span style={{ width: `${prog.pct}%` }} />
                        </div>
                      )}
                      <span>{prog.target ? `${prog.done} of ${prog.target}` : `${prog.done} file${prog.done === 1 ? '' : 's'}`}</span>
                    </div>
                    <div className="dm-folder-card-foot">
                      <StatusPill tone={FOLDER_TONE[f.status] || 'blue'}>{f.statusLabel}</StatusPill>
                      {f.counts.review > 0 && <span className="dm-count dm-tone-amber">{f.counts.review} in review</span>}
                      {f.counts.accepted > 0 && <span className="dm-count dm-tone-green">{f.counts.accepted} accepted</span>}
                      {f.counts.rejected > 0 && <span className="dm-count dm-tone-red">{f.counts.rejected} to replace</span>}
                      {priceChip(f.price) && (
                        <span className={`dm-count dm-tone-${priceChip(f.price).tone} dm-price-chip`} title={priceChip(f.price).title || (f.price.paid ? 'Paid for this set' : 'What you earn when this set is complete')}>
                          {priceChip(f.price).text}
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {p && (
        <SignTermsDialog
          open={consentOpen}
          project={p}
          mode="consent"
          onClose={() => setConsentOpen(false)}
          onDone={() => {
            setConsentOpen(false);
            toast.success('Consent form signed');
            load();
          }}
        />
      )}

      <Modal
        open={Boolean(naming)}
        onClose={busy ? () => {} : () => setNaming(null)}
        title={naming?.mode === 'rename' ? 'Rename set' : 'New set'}
        footer={
          <>
            <Button variant="cancel" onClick={() => setNaming(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={saveName} loading={busy} disabled={!naming?.name?.trim()}>
              {naming?.mode === 'rename' ? 'Save' : 'Create set'}
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (naming?.name?.trim()) saveName();
          }}
        >
          <FormField label="Set name" required error={nameError} hint={naming?.mode === 'create' ? 'e.g. Set 2, or the name of the person in the photos' : undefined}>
            <Input autoFocus maxLength={100} value={naming?.name || ''} invalid={Boolean(nameError)} onChange={(e) => setNaming((n) => ({ ...n, name: e.target.value }))} />
          </FormField>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete this set?"
        message={deleting ? `“${deleting.name}” and its ${deleting.counts.total} file${deleting.counts.total === 1 ? '' : 's'} will be deleted. This can’t be undone.` : ''}
        confirmText="Delete set"
        danger
        loading={busy}
        onConfirm={removeFolder}
        onCancel={() => setDeleting(null)}
      />
    </>
  );
}
