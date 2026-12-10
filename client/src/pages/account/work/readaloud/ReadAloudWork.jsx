import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import PageHeader from '../../../../components/PageHeader.jsx';
import { api } from '../../../../lib/api.js';
import { Button, EmptyState, Skeleton, StatusPill, apiErrorMessages, useToast } from '../../../../components/ui/index.js';
import { SignTermsDialog } from '../../projects/common.jsx';
import { usd } from '../collection/collectionUtils.js';
import { BATCH_TONE, audioTime, batchUrl, lengthRule, raUrl } from './readAloudUtils.js';

/**
 * /account/work/read-aloud/:projectId — the Read Aloud work area (legacy /transcribe-studio): consent form, what the worker earns,
 * their batches with progress, and "Get next batch" for pool projects. "Same script" projects with one batch open it directly.
 */
export default function ReadAloudWork() {
  const { projectId } = useParams();
  const toast = useToast();
  const navigate = useNavigate();
  const [state, setState] = useState({ key: null, data: null, error: null });
  const [consentOpen, setConsentOpen] = useState(false);
  const [taking, setTaking] = useState(false);

  const load = useCallback(
    () =>
      api
        .get(raUrl(projectId))
        .then((r) => setState({ key: projectId, data: r.data, error: null }))
        .catch((err) => setState({ key: projectId, data: null, error: { status: err.response?.status, message: apiErrorMessages(err)[0] } })),
    [projectId]
  );
  useEffect(() => {
    load();
  }, [load]);

  const loading = state.key !== projectId;
  const d = state.data;
  const p = d?.project;
  const s = d?.settings;
  const title = p?.name || 'Project';
  const canWork = d && (!d.consent.required || d.consent.signed);

  const takeBatch = async () => {
    setTaking(true);
    try {
      const { data } = await api.post(`${raUrl(projectId)}/batches`);
      toast.success(data.message);
      navigate(batchUrl(projectId, data.id));
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
      load();
    } finally {
      setTaking(false);
    }
  };

  if (d?.single && canWork) return <Navigate to={batchUrl(projectId, d.single)} replace />;

  const nextButton =
    s?.promptMode === 'pool' && canWork ? (
      <Button icon="fa-solid fa-layer-plus" onClick={takeBatch} loading={taking} disabled={!d.next.can}>
        Get next batch
      </Button>
    ) : null;

  return (
    <>
      <PageHeader
        title={title}
        icon="fa-regular fa-microphone-lines"
        crumbs={[{ label: 'Projects', to: '/account/projects?tab=mine' }, { label: title }]}
        actions={
          p && (
            <Button variant="light" icon="fa-regular fa-circle-info" to={`/account/project-details/${p.uniqueId}`}>
              Project details
            </Button>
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
                <p>Your voice is personal data. Read the consent form and sign it once before your first recording.</p>
              </div>
              <Button icon="fa-solid fa-signature" onClick={() => setConsentOpen(true)}>
                Read and sign
              </Button>
            </div>
          )}

          <div className="dm-work-stats">
            {[
              ['Recorded', `${d.totals.recorded.toLocaleString('en-US')}${d.totals.prompts ? ` / ${d.totals.prompts.toLocaleString('en-US')}` : ''}`, 'fa-microphone', ''],
              ['In review', d.totals.review, 'fa-hourglass-half', 'amber'],
              ['Accepted', d.totals.accepted ? `${d.totals.accepted.toLocaleString('en-US')} · ${audioTime(d.totals.acceptedSeconds)}` : 0, 'fa-circle-check', 'green'],
              ['To record again', d.totals.rejected, 'fa-rotate-right', 'red'],
              ...(p.price > 0 ? [[`You earn per accepted ${s.payUnit === 'hour' ? 'hour' : 'minute'} of audio`, usd(p.price), 'fa-sack-dollar', 'blue']] : []),
            ].map(([label, value, icon, tone]) => (
              <div key={label} className={`dm-work-stat${tone ? ` dm-tone-${tone}` : ''}`}>
                <i className={`fa-regular ${icon}`} aria-hidden="true" />
                <span className="dm-work-stat-value">{typeof value === 'number' ? value.toLocaleString('en-US') : value}</span>
                <span className="dm-work-stat-label">{label}</span>
              </div>
            ))}
          </div>

          <p className="dm-ra-rules">
            <i className="fa-regular fa-circle-info" aria-hidden="true" /> Record in a quiet room, read each {p.kind === 'image' ? 'picture’s description' : 'prompt'} exactly once,
            {' '}{lengthRule(s)} per recording. Audio is saved as {(s.sampleRate / 1000).toLocaleString('en-US')} kHz mono WAV.
          </p>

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
              Your batches
              {s.promptMode === 'pool' && s.maxBatches > 0 && (
                <small className="dm-muted fs-13 ml-2">
                  {d.batches.length} of {s.maxBatches}
                </small>
              )}
            </h2>
            {nextButton}
          </div>
          {s.promptMode === 'pool' && canWork && !d.next.can && d.next.reason && d.batches.length > 0 && <p className="dm-muted fs-13 dm-ra-next-note">{d.next.reason}</p>}

          {d.batches.length === 0 ? (
            <div className="card border-0">
              <div className="card-body">
                <EmptyState
                  icon="fa-regular fa-microphone-lines"
                  title={s.promptMode === 'pool' ? 'Take your first batch' : 'No prompts yet'}
                  text={
                    !canWork
                      ? 'Sign the consent form first, then start recording.'
                      : s.promptMode === 'pool'
                        ? d.next.can
                          ? `A batch is ${s.batchSize} prompts. Record them all, then take the next one.`
                          : d.next.reason
                        : 'The project’s script isn’t ready yet. Check back later.'
                  }
                  action={nextButton}
                />
              </div>
            </div>
          ) : (
            <div className="dm-folder-grid">
              {d.batches.map((b, i) => {
                const pct = b.counts.prompts ? Math.round((b.counts.recorded / b.counts.prompts) * 100) : 0;
                return (
                  <article key={b.id} className={`dm-folder-card${b.locked ? ' is-locked' : ''}`} style={{ '--i': i }}>
                    <Link className="dm-folder-card-link" to={batchUrl(p.uniqueId, b.id)} aria-label={`Open ${b.name}`} />
                    <div className="dm-folder-card-top">
                      <span className="dm-tile" aria-hidden="true">
                        <i className={`fa-regular ${b.locked ? 'fa-folder-closed' : b.finished ? 'fa-list-check' : 'fa-microphone-lines'}`} />
                      </span>
                      <div className="dm-folder-card-title">
                        <h3>{b.name}</h3>
                        <small>
                          {b.counts.prompts.toLocaleString('en-US')} prompt{b.counts.prompts === 1 ? '' : 's'}
                          {b.counts.acceptedSeconds > 0 && ` · ${audioTime(b.counts.acceptedSeconds)} accepted`}
                        </small>
                      </div>
                    </div>
                    <div className="dm-folder-card-progress">
                      <div className="dm-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${b.name} recorded`}>
                        <span style={{ width: `${pct}%` }} />
                      </div>
                      <span>
                        {b.counts.recorded.toLocaleString('en-US')} of {b.counts.prompts.toLocaleString('en-US')} recorded
                      </span>
                    </div>
                    <div className="dm-folder-card-foot">
                      <StatusPill tone={BATCH_TONE[b.status] || 'blue'}>{b.statusLabel}</StatusPill>
                      {b.counts.review > 0 && <span className="dm-count dm-tone-amber">{b.counts.review} in review</span>}
                      {b.counts.accepted > 0 && <span className="dm-count dm-tone-green">{b.counts.accepted} accepted</span>}
                      {b.counts.rejected > 0 && <span className="dm-count dm-tone-red">{b.counts.rejected} to record again</span>}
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
    </>
  );
}
