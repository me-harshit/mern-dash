import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import PageHeader from '../../../../components/PageHeader.jsx';
import { api } from '../../../../lib/api.js';
import { useAuth } from '../../../../context/AuthContext.jsx';
import {
  Button,
  ChoiceCards,
  ConfirmDialog,
  DataTable,
  EmptyState,
  FormField,
  LiveWave,
  Modal,
  SegmentedControl,
  Skeleton,
  StatusPill,
  Switch,
  Textarea,
  Waveform,
  apiErrorMessages,
  formatDateTime,
  formatDuration,
  useServerTable,
  useToast,
  useWavRecorder,
} from '../../../../components/ui/index.js';
import { SignTermsDialog } from '../../projects/common.jsx';
import { usd } from '../collection/collectionUtils.js';
import { STATE_ICON, STATE_LABEL, STATE_TONE, audioTime, lengthRule, speechUrl } from './speechUtils.js';

/**
 * /account/work/speech/:projectId — the Speech work area (was Read Aloud; legacy /transcribe-studio live recorder).
 * The participant holds N prompts from the project's shared pool (server: services/speechPool.js). "Your prompts" = those N
 * in the studio: list on the left, the prompt + recorder on the right. Keys: R record / stop · Space play · Enter save ·
 * ← → previous / next. Accepted recordings free a slot for a new prompt; rejected ones come back here to record again.
 * "History" = every recording made in the project. Takes are WAV at the project's sample rate, checked on the server.
 */
const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'todo', label: 'To record' },
  { value: 'rejected', label: 'Again', tone: 'red' },
  { value: 'review', label: 'In review', tone: 'amber' },
];
const stateOf = (x) => x.recording?.state || 'todo';
const needsWork = (x) => x.canRecord && (!x.recording || x.recording.state === 'rejected');
const typing = (el) => el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.getAttribute?.('role') === 'slider');
const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** /account/work/read-aloud/:projectId[/…] → the renamed page. */
export function OldReadAloudLink() {
  const { projectId } = useParams();
  return <Navigate to={speechUrl(projectId)} replace />;
}

export default function SpeechWork() {
  const { projectId } = useParams();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState({ key: null, data: null, error: null });
  const [view, setView] = useState('prompts');
  const [consentOpen, setConsentOpen] = useState(false);
  const base = speechUrl(projectId);

  const load = useCallback(
    () =>
      api
        .get(base)
        .then((r) => setState({ key: projectId, data: r.data, error: null }))
        .catch((err) => setState({ key: projectId, data: null, error: { status: err.response?.status, message: apiErrorMessages(err)[0] } })),
    [base, projectId]
  );
  useEffect(() => {
    load();
  }, [load]);

  const loading = state.key !== projectId;
  const d = state.data;
  const p = d?.project;
  const s = d?.settings;
  const t = d?.totals;
  const title = p?.name || 'Project';
  const canWork = d && (!d.consent.required || d.consent.signed);
  const updatePrompt = (id, patch) => setState((st) => ({ ...st, data: { ...st.data, prompts: st.data.prompts.map((x) => (x.id === id ? { ...x, ...patch } : x)) } }));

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
          <div className="dm-ra-studio">
            <Skeleton height={420} radius={16} />
            <Skeleton height={420} radius={16} />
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
              ['Your prompts', `${t.held} / ${Math.max(s.perParticipant, t.held)}`, 'fa-microphone', ''],
              ['In review', t.review, 'fa-hourglass-half', 'amber'],
              ['To record again', t.rejected, 'fa-rotate-right', 'red'],
              ['Accepted', t.accepted ? `${t.accepted.toLocaleString('en-US')} · ${audioTime(t.acceptedSeconds)}` : 0, 'fa-circle-check', 'green'],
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
            <i className="fa-regular fa-circle-info" aria-hidden="true" /> You hold up to {plural(s.perParticipant, 'prompt')} at a time. Each accepted recording frees a slot and a
            new prompt arrives; a rejected one comes back to record again. Record in a quiet room, read each {p.kind === 'image' ? 'picture’s description' : 'prompt'} once, {lengthRule(s)}.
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
            <SegmentedControl
              label="Show"
              value={view}
              onChange={setView}
              options={[
                { value: 'prompts', label: 'Your prompts', count: t.held },
                { value: 'history', label: 'History' },
              ]}
            />
          </div>

          {view === 'prompts' ? (
            <Studio key={projectId} data={d} base={base} canWork={canWork} params={params} setParams={setParams} reload={load} updatePrompt={updatePrompt} />
          ) : (
            <History base={base} kind={p.kind} />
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

/** Why no new prompt arrives (shown above the studio / as the empty state). */
function waitingNote(d, prompts) {
  if (d.paused) return { icon: 'fa-regular fa-circle-pause', title: 'New prompts are paused', text: 'An admin paused new prompts for you in this project. Contact support if you think this is a mistake.' };
  if (d.capReached) return { icon: 'fa-regular fa-flag-checkered', title: 'You reached this project’s limit', text: `This project takes at most ${plural(d.settings.maxAccepted, 'accepted recording')} per person. Thank you!` };
  if (prompts.length && prompts.every((x) => stateOf(x) === 'review')) return { icon: 'fa-regular fa-hourglass-half', title: 'Waiting for review', text: 'All your prompts are recorded. New ones arrive as your recordings are accepted.' };
  if (d.poolEmpty) return { icon: 'fa-regular fa-inbox', title: 'All prompts are handed out', text: prompts.length ? 'No new prompts will arrive for now: finish the ones you have.' : 'Every prompt in this project is handed out. Check back later.' };
  return null;
}

function Studio({ data: d, base, canWork, params, setParams, reload, updatePrompt }) {
  const toast = useToast();
  const s = d.settings;
  const p = d.project;
  const prompts = d.prompts;
  const [filter, setFilter] = useState('all');
  const [take, setTake] = useState(null); // { promptId, blob, samples, seconds, url }
  const [saving, setSaving] = useState(false);
  const [autoNext, setAutoNext] = useState(() => localStorage.getItem('dash.raAutoNext') !== '0');
  const [pending, setPending] = useState(null); // prompt id to open once the user discards the take
  const [deleting, setDeleting] = useState(false);
  const [skipping, setSkipping] = useState(null);
  const playRef = useRef(null);
  const listRef = useRef(null);
  const rec = useWavRecorder({ sampleRate: s.sampleRate, maxSeconds: s.maxSeconds || 0 });

  const currentId = params.get('prompt');
  const current = prompts.length ? (prompts.find((x) => x.id === currentId) ?? prompts.find(needsWork) ?? prompts[0]) : null;
  const currentIndex = current ? prompts.indexOf(current) : 0;
  const recording = rec.state !== 'idle';
  const tooShort = take && s.minSeconds && take.seconds < s.minSeconds;
  const note = waitingNote(d, prompts);

  const counts = useMemo(() => {
    const c = { all: prompts.length, todo: 0, rejected: 0, review: 0 };
    prompts.forEach((x) => (c[stateOf(x)] = (c[stateOf(x)] || 0) + 1));
    return c;
  }, [prompts]);
  const visible = filter === 'all' ? prompts : prompts.filter((x) => stateOf(x) === filter);

  useEffect(() => () => take?.url && URL.revokeObjectURL(take.url), [take]);

  const open = useCallback(
    (id, { force = false } = {}) => {
      if (!id || recording) return;
      if (take && !force) {
        setPending(id);
        return;
      }
      setTake(null);
      setParams({ prompt: id }, { replace: true });
    },
    [recording, take, setParams]
  );

  // keep the open prompt in view inside the list (scrollIntoView would scroll the whole page on phones)
  useEffect(() => {
    const list = listRef.current;
    const el = list?.querySelector('[aria-current="true"]')?.parentElement;
    if (!el) return;
    if (el.offsetTop < list.scrollTop) list.scrollTop = el.offsetTop - 6;
    else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight + 6;
  }, [current?.id]);

  const stopTake = useCallback(async () => {
    const t = await rec.stop();
    if (!t || !current) return;
    setTake({ ...t, promptId: current.id, url: URL.createObjectURL(t.blob) });
  }, [rec, current]);

  useEffect(() => {
    rec.onLimit(() => {
      toast.info(`Stopped at the ${s.maxSeconds}-second limit.`);
      stopTake();
    });
  }, [rec, stopTake, s.maxSeconds, toast]);

  const startTake = async () => {
    if (!current?.canRecord || !canWork) return;
    playRef.current?.pause?.();
    setTake(null);
    await rec.start();
  };

  const save = async () => {
    if (!take || !current || saving || tooShort) return;
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('file', take.blob, `${current.name || 'prompt'}.wav`);
      const { data } = await api.post(`${base}/prompts/${current.id}/recording`, fd);
      updatePrompt(current.id, { recording: data.recording, canSkip: false });
      setTake(null);
      toast.success(data.message);
      if (autoNext) {
        const after = [...prompts.slice(currentIndex + 1), ...prompts.slice(0, currentIndex)].find((x) => x.id !== current.id && needsWork(x));
        if (after) setParams({ prompt: after.id }, { replace: true });
      }
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
      if (err.response?.status === 404) reload(); // the prompt moved on (taken back, released)
    } finally {
      setSaving(false);
    }
  };

  const removeRecording = async () => {
    try {
      const { data } = await api.delete(`${base}/prompts/${current.id}/recording`);
      updatePrompt(current.id, { recording: null, canSkip: true });
      toast.success(data.message);
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setDeleting(false);
    }
  };

  const step = (dir) => {
    const list = visible.length ? visible : prompts;
    const at = list.indexOf(current);
    const next = list[(at + dir + list.length) % list.length];
    if (next && next !== current) open(next.id);
  };

  // keyboard: R record / stop · Space play · Enter save · ← → move
  const keys = useRef(null);
  const onKey = (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelector('.modal.show')) return;
    const k = e.key;
    if (k === 'r' || k === 'R') {
      e.preventDefault();
      if (recording) stopTake();
      else startTake();
    } else if (k === ' ' && !recording) {
      if (e.target.tagName === 'BUTTON') return;
      e.preventDefault();
      playRef.current?.toggle();
    } else if (k === 'Enter' && take && !recording) {
      if (e.target.tagName === 'BUTTON' || e.target.tagName === 'A') return;
      e.preventDefault();
      save();
    } else if ((k === 'ArrowRight' || k === 'ArrowLeft') && !recording) {
      e.preventDefault();
      step(k === 'ArrowRight' ? 1 : -1);
    }
  };
  useEffect(() => {
    keys.current = onKey; // the latest handler, read by the one window listener below
  });
  useEffect(() => {
    const h = (e) => keys.current?.(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // leaving the page with an unsaved take or while recording
  useEffect(() => {
    if (!take && !recording) return undefined;
    const h = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [take, recording]);

  const r = current?.recording;
  const showTake = take && take.promptId === current?.id;

  if (!prompts.length) {
    const n = note || { icon: 'fa-regular fa-microphone-lines', title: 'No prompts yet', text: 'Prompts for this project aren’t ready yet. Check back later.' };
    return (
      <div className="card border-0">
        <div className="card-body">
          <EmptyState icon={n.icon} title={n.title} text={canWork ? n.text : 'Sign the consent form first, then start recording.'} />
        </div>
      </div>
    );
  }

  return (
    <>
      {note && (
        <div className="dm-ra-note" role="status">
          <i className={note.icon} aria-hidden="true" />
          <span>
            <strong>{note.title}.</strong> {note.text}
          </span>
        </div>
      )}
      <div className="dm-ra-studio">
        <section className="card border-0 dm-ra-list" aria-label="Your prompts">
          <div className="dm-ra-list-head">
            <SegmentedControl size="sm" scroll label="Show prompts" value={filter} onChange={setFilter} options={FILTERS.map((f) => ({ ...f, count: counts[f.value] || 0 }))} />
          </div>
          <ol ref={listRef} className="dm-ra-items">
            {visible.map((x) => {
              const st = stateOf(x);
              const n = prompts.indexOf(x) + 1;
              return (
                <li key={x.id}>
                  <button type="button" className="dm-ra-item" aria-current={x.id === current?.id ? 'true' : undefined} onClick={() => open(x.id)} disabled={recording}>
                    <span className="dm-ra-item-n">{n}</span>
                    <span className="dm-ra-item-body">
                      <strong>{x.name || `Prompt ${n}`}</strong>
                      {x.text && <small>{x.text}</small>}
                    </span>
                    <span className={`dm-ra-dot is-${st}`} title={STATE_LABEL[st]}>
                      <i className={`fa-solid ${STATE_ICON[st]}`} aria-hidden="true" />
                      <span className="sr-only">{STATE_LABEL[st]}</span>
                    </span>
                  </button>
                </li>
              );
            })}
            {visible.length === 0 && <li className="dm-ra-none">Nothing here.</li>}
          </ol>
        </section>

        {current && (
          <section className="card border-0 dm-ra-stage" aria-label="Recorder">
            <header className="dm-ra-stage-head">
              <div>
                <span className="dm-eyebrow">
                  Prompt {currentIndex + 1} of {prompts.length}
                </span>
                <h2>{current.name || `Prompt ${currentIndex + 1}`}</h2>
              </div>
              <div className="dm-ra-nav">
                {current.canSkip && !recording && !showTake && (
                  <Button size="sm" variant="light" icon="fa-regular fa-forward" onClick={() => setSkipping(current)} disabled={!canWork}>
                    Skip…
                  </Button>
                )}
                <button type="button" className="dm-icon-btn" onClick={() => step(-1)} disabled={recording} aria-label="Previous prompt" title="Previous (←)">
                  <i className="fa-solid fa-chevron-left" />
                </button>
                <button type="button" className="dm-icon-btn" onClick={() => step(1)} disabled={recording} aria-label="Next prompt" title="Next (→)">
                  <i className="fa-solid fa-chevron-right" />
                </button>
              </div>
            </header>

            {p.kind === 'image' ? (
              <figure className="dm-ra-image">{current.image ? <img src={current.image} alt={`Prompt ${current.name}`} /> : <span>Image not available</span>}</figure>
            ) : (
              <p className="dm-ra-text">{current.text}</p>
            )}

            {r?.state === 'rejected' && (
              <div className="dm-ra-feedback" role="status">
                <i className="fa-regular fa-comment-exclamation" aria-hidden="true" />
                <div>
                  <strong>Please record this one again</strong>
                  <p>{r.feedback || 'The reviewer rejected this recording.'}</p>
                  {current.rejections > 0 && (
                    <small className="dm-muted">
                      Rejected {plural(current.rejections, 'time')}. After {d.maxRejections} it goes to someone else.
                    </small>
                  )}
                </div>
              </div>
            )}

            <div className={`dm-ra-recorder${recording ? ' is-live' : ''}`}>
              {recording ? (
                <>
                  <LiveWave analyser={rec.analyser} />
                  <div className="dm-ra-rec-row">
                    <span className="dm-ra-timer" aria-live="off">
                      <span className="dm-ra-rec-dot" aria-hidden="true" /> {formatDuration(rec.seconds)}
                      {s.maxSeconds > 0 && <small> / {formatDuration(s.maxSeconds)}</small>}
                    </span>
                    <Button variant="danger" icon="fa-solid fa-stop" onClick={stopTake} disabled={rec.state === 'starting'}>
                      Stop <kbd>R</kbd>
                    </Button>
                  </div>
                </>
              ) : showTake ? (
                <>
                  <Waveform key={take.url} src={take.url} samples={take.samples} seconds={take.seconds} label="New take" controlRef={playRef} />
                  {tooShort ? (
                    <p className="dm-ra-warn" role="alert">
                      This take is {take.seconds.toFixed(1)} s. Recordings must be at least {s.minSeconds} s: record it again.
                    </p>
                  ) : (
                    <p className="dm-muted fs-13 mb-0">Listen back, then save. Not happy? Record it again.</p>
                  )}
                  <div className="dm-ra-actions">
                    <Button variant="light" icon="fa-solid fa-rotate-right" onClick={startTake}>
                      Record again <kbd>R</kbd>
                    </Button>
                    <Button variant="cancel" onClick={() => setTake(null)}>
                      Discard
                    </Button>
                    <Button icon="fa-solid fa-floppy-disk" onClick={save} loading={saving} disabled={Boolean(tooShort)}>
                      Save{autoNext ? ' and next' : ''} <kbd>Enter</kbd>
                    </Button>
                  </div>
                </>
              ) : r ? (
                <>
                  <div className="dm-ra-saved-head">
                    <StatusPill tone={STATE_TONE[r.state]}>{STATE_LABEL[r.state]}</StatusPill>
                    {r.trimmed && <span className="dm-muted fs-13">Trimmed by the reviewer</span>}
                    {r.paid && <span className="dm-count dm-tone-green">Paid</span>}
                  </div>
                  {r.src ? <Waveform key={r.src} src={r.src} seconds={r.seconds} label="Your recording" controlRef={playRef} /> : <p className="dm-muted">The audio file is no longer available.</p>}
                  {current.canRecord && (
                    <div className="dm-ra-actions">
                      {r.state !== 'rejected' && (
                        <Button variant="cancel" icon="fa-regular fa-trash" onClick={() => setDeleting(true)}>
                          Delete
                        </Button>
                      )}
                      <Button variant={r.state === 'rejected' ? 'primary' : 'light'} icon="fa-solid fa-microphone" onClick={startTake} disabled={!canWork}>
                        Record again <kbd>R</kbd>
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <div className="dm-ra-start">
                  <button type="button" className="dm-ra-big" onClick={startTake} disabled={!canWork || !current.canRecord || rec.state === 'starting'} aria-label="Start recording">
                    <i className="fa-solid fa-microphone" aria-hidden="true" />
                  </button>
                  <span>{canWork ? 'Press R or click to record' : 'Sign the consent form to record'}</span>
                </div>
              )}
              {rec.error && (
                <p className="dm-ra-warn" role="alert">
                  {rec.error}
                </p>
              )}
            </div>

            <footer className="dm-ra-foot">
              <span>
                <i className="fa-regular fa-waveform-lines" aria-hidden="true" /> {(s.sampleRate / 1000).toLocaleString('en-US')} kHz mono WAV · {lengthRule(s)}
              </span>
              <Switch
                checked={autoNext}
                onChange={(v) => {
                  setAutoNext(v);
                  localStorage.setItem('dash.raAutoNext', v ? '1' : '0');
                }}
                label="Go to the next prompt after saving"
              />
            </footer>
            <p className="dm-ra-keys" aria-hidden="true">
              <kbd>R</kbd> record / stop · <kbd>Space</kbd> play · <kbd>Enter</kbd> save · <kbd>←</kbd> <kbd>→</kbd> previous / next
            </p>
          </section>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(pending)}
        title="Discard this take?"
        message="You haven’t saved the new recording. Open the other prompt anyway?"
        confirmText="Discard take"
        danger
        onConfirm={() => {
          const id = pending;
          setPending(null);
          open(id, { force: true });
        }}
        onCancel={() => setPending(null)}
      />
      <ConfirmDialog
        open={deleting}
        title="Delete this recording?"
        message="The recording will be removed and the prompt goes back to “To record”."
        confirmText="Delete recording"
        danger
        onConfirm={removeRecording}
        onCancel={() => setDeleting(false)}
      />
      <SkipDialog
        prompt={skipping}
        reasons={d.skipReasons}
        base={base}
        onClose={() => setSkipping(null)}
        onDone={() => {
          setSkipping(null);
          setParams({}, { replace: true });
          reload();
        }}
      />
    </>
  );
}

const REASON_ICON = { unreadable: 'fa-regular fa-eye-slash', language: 'fa-regular fa-language', offensive: 'fa-regular fa-triangle-exclamation', other: 'fa-regular fa-comment-dots' };

function SkipDialog({ prompt, reasons, base, onClose, onDone }) {
  if (!prompt) return null;
  return <SkipBody key={prompt.id} prompt={prompt} reasons={reasons} base={base} onClose={onClose} onDone={onDone} />;
}

function SkipBody({ prompt, reasons, base, onClose, onDone }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setErrors({});
    try {
      const { data } = await api.post(`${base}/prompts/${prompt.id}/skip`, { reason, note });
      toast.success(data.message);
      onDone();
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
      title={`Skip ${prompt.name || 'this prompt'}?`}
      footer={
        <>
          <Button variant="cancel" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button icon="fa-regular fa-forward" loading={busy} disabled={!reason} onClick={submit}>
            Skip prompt
          </Button>
        </>
      }
    >
      <p className="fs-13">The prompt goes back to the pool for someone else, and you get a new one. You won’t see it again.</p>
      <FormField label="Why are you skipping it?" required error={errors.reason?.[0]}>
        <ChoiceCards
          label="Why are you skipping it?"
          value={reason}
          onChange={setReason}
          options={reasons}
          meta={Object.fromEntries(reasons.map((r) => [r.value, { icon: REASON_ICON[r.value] }]))}
          invalid={Boolean(errors.reason)}
        />
      </FormField>
      <FormField label={reason === 'other' ? 'What is wrong with it?' : 'Anything to add? (optional)'} required={reason === 'other'} error={errors.note?.[0]}>
        <Textarea rows={3} value={note} maxLength={500} invalid={Boolean(errors.note)} onChange={(e) => setNote(e.target.value)} />
      </FormField>
    </Modal>
  );
}

const HISTORY_STATES = [
  { value: 'all', label: 'All' },
  { value: 'review', label: 'In review', tone: 'amber' },
  { value: 'accepted', label: 'Accepted', tone: 'green' },
  { value: 'rejected', label: 'Rejected', tone: 'red' },
];

function History({ base, kind }) {
  const { user } = useAuth();
  const [state, setState] = useState('all');
  const fetchRows = useCallback((params) => api.get(`${base}/history`, { params }).then((r) => r.data), [base]);
  const table = useServerTable(fetchRows, { sort: 'updatedAt', dir: 'desc' });
  const columns = [
    {
      key: 'prompt',
      label: 'Prompt',
      render: (r) =>
        r.prompt ? (
          <span className="dm-ra-hist-prompt">
            {kind === 'image' && r.prompt.image && <img src={r.prompt.image} alt="" className="dm-prompt-thumb" loading="lazy" />}
            <span>
              <strong>{r.prompt.name || 'Prompt'}</strong>
              {r.prompt.text && <small>{r.prompt.text}</small>}
            </span>
          </span>
        ) : (
          <span className="text-muted">Prompt removed</span>
        ),
    },
    {
      key: 'state',
      label: 'Status',
      render: (r) => (
        <span className="dm-ticket-cell">
          <StatusPill tone={STATE_TONE[r.state]}>{r.state === 'rejected' ? 'Rejected' : STATE_LABEL[r.state]}</StatusPill>
          {r.state === 'rejected' && !r.held && <small>Moved on</small>}
          {r.paid && <small>Paid</small>}
        </span>
      ),
    },
    { key: 'length', label: 'Length', sortable: true, render: (r) => <span className="text-nowrap">{audioTime(r.seconds)}</span> },
    { key: 'feedback', label: 'Feedback', render: (r) => (r.feedback ? <span className="fs-13">{r.feedback}</span> : <span className="text-muted">—</span>) },
    { key: 'audio', label: 'Listen', render: (r) => (r.src ? <audio className="dm-ra-hist-audio" controls preload="none" src={r.src} aria-label={`Recording of ${r.prompt?.name || 'prompt'}`} /> : <span className="text-muted">—</span>) },
    { key: 'updatedAt', label: 'Recorded', sortable: true, render: (r) => <span className="text-nowrap fs-13">{formatDateTime(r.updatedAt, user?.timezone)}</span> },
  ];
  return (
    <div className="card border-0 overflow-hidden">
      <div className="card-body pt-3">
        <div className="mb-3">
          <SegmentedControl
            size="sm"
            label="Status"
            value={state}
            onChange={(v) => {
              setState(v);
              table.tableProps.onQueryChange({ state: v });
            }}
            options={HISTORY_STATES}
          />
        </div>
        <DataTable {...table.tableProps} columns={columns} empty={{ icon: 'fa-regular fa-microphone-lines', text: 'No recordings yet' }} />
      </div>
    </div>
  );
}
