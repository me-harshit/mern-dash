import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import PageHeader from '../../../../components/PageHeader.jsx';
import { api } from '../../../../lib/api.js';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  LiveWave,
  SegmentedControl,
  Skeleton,
  StatusPill,
  Switch,
  Waveform,
  apiErrorMessages,
  formatDuration,
  useToast,
  useWavRecorder,
} from '../../../../components/ui/index.js';
import { SignTermsDialog } from '../../projects/common.jsx';
import { BATCH_TONE, STATE_LABEL, STATE_TONE, lengthRule, raUrl } from './readAloudUtils.js';

/**
 * /account/work/read-aloud/:projectId/batches/:batchId — the recording studio (legacy transcribe-studio live recorder).
 * Prompt list on the left, the prompt + recorder on the right. Keys: R record / stop · Space play · Enter save · ← → previous / next.
 * Takes are recorded as WAV at the project's sample rate (useWavRecorder) and checked on the server.
 */
const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'todo', label: 'To do' },
  { value: 'rejected', label: 'Redo', tone: 'red' },
  { value: 'review', label: 'Review', tone: 'amber' },
  { value: 'accepted', label: 'Accepted', tone: 'green' },
];
const stateOf = (x) => x.recording?.state || 'todo';
const needsWork = (x) => x.canRecord && (!x.recording || x.recording.state === 'rejected');
const typing = (el) => el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.getAttribute?.('role') === 'slider');

export default function ReadAloudStudio() {
  const { projectId, batchId } = useParams();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState({ key: null, data: null, error: null });
  const [filter, setFilter] = useState('all');
  const [take, setTake] = useState(null); // { promptId, blob, samples, seconds, url }
  const [saving, setSaving] = useState(false);
  const [autoNext, setAutoNext] = useState(() => localStorage.getItem('dash.raAutoNext') !== '0');
  const [pending, setPending] = useState(null); // prompt id to open once the user discards the take
  const [deleting, setDeleting] = useState(false);
  const [consentOpen, setConsentOpen] = useState(false);
  const playRef = useRef(null);
  const listRef = useRef(null);
  const key = `${projectId}/${batchId}`;
  const base = `${raUrl(projectId)}/batches/${batchId}`;

  const load = useCallback(
    () =>
      api
        .get(base)
        .then((r) => setState({ key, data: r.data, error: null }))
        .catch((err) => setState({ key, data: null, error: { status: err.response?.status, message: apiErrorMessages(err)[0] } })),
    [base, key]
  );
  useEffect(() => {
    load();
  }, [load]);

  const d = state.data;
  const s = d?.settings;
  const rec = useWavRecorder({ sampleRate: s?.sampleRate || 44100, maxSeconds: s?.maxSeconds || 0 });
  const prompts = useMemo(() => d?.prompts || [], [d]);
  const currentId = params.get('prompt');
  const index = Math.max(0, prompts.findIndex((x) => x.id === currentId));
  const current = prompts.length ? (prompts.find((x) => x.id === currentId) ?? prompts.find(needsWork) ?? prompts[0]) : null;
  const currentIndex = current ? prompts.indexOf(current) : index;
  const canWork = d && (!d.consent.required || d.consent.signed);
  const recording = rec.state !== 'idle';
  const tooShort = take && s?.minSeconds && take.seconds < s.minSeconds;

  const counts = useMemo(() => {
    const c = { all: prompts.length, todo: 0, rejected: 0, review: 0, accepted: 0 };
    prompts.forEach((x) => (c[stateOf(x)] += 1));
    return c;
  }, [prompts]);
  const visible = filter === 'all' ? prompts : prompts.filter((x) => stateOf(x) === filter);
  const recorded = counts.all - counts.todo;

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
      toast.info(`Stopped at the ${s?.maxSeconds}-second limit.`);
      stopTake();
    });
  }, [rec, stopTake, s?.maxSeconds, toast]);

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
      const next = { ...current, recording: data.recording };
      setState((st) => ({ ...st, data: { ...st.data, prompts: st.data.prompts.map((x) => (x.id === current.id ? next : x)) } }));
      setTake(null);
      toast.success(data.message);
      if (autoNext) {
        const after = [...prompts.slice(currentIndex + 1), ...prompts.slice(0, currentIndex)].find((x) => x.id !== current.id && needsWork(x));
        if (after) setParams({ prompt: after.id }, { replace: true });
      }
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setSaving(false);
    }
  };

  const removeRecording = async () => {
    try {
      const { data } = await api.delete(`${base}/prompts/${current.id}/recording`);
      setState((st) => ({ ...st, data: { ...st.data, prompts: st.data.prompts.map((x) => (x.id === current.id ? { ...x, recording: null } : x)) } }));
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

  const loading = state.key !== key;
  const p = d?.project;
  const b = d?.batch;
  const title = b?.name || 'Batch';
  const r = current?.recording;
  const showTake = take && take.promptId === current?.id;

  return (
    <>
      <PageHeader
        title={title}
        icon="fa-regular fa-microphone-lines"
        crumbs={[{ label: 'Projects', to: '/account/projects?tab=mine' }, { label: p?.name || 'Project', to: raUrl(projectId) }, { label: title }]}
        actions={
          <Button variant="light" icon="fa-regular fa-arrow-left" to={raUrl(projectId)}>
            All batches
          </Button>
        }
      />

      {loading && (
        <div className="dm-ra-studio">
          <Skeleton height={420} radius={16} />
          <Skeleton height={420} radius={16} />
        </div>
      )}

      {!loading && state.error && (
        <div className="card border-0">
          <div className="card-body">
            <EmptyState icon={state.error.status === 403 ? 'fa-regular fa-lock' : 'fa-regular fa-folder-xmark'} title={state.error.status === 403 ? 'You can’t open this batch' : 'Batch not found'} text={state.error.message} />
          </div>
        </div>
      )}

      {!loading && d && (
        <>
          {d.consent.required && !d.consent.signed && (
            <div className="dm-work-consent mb-3" role="status">
              <span className="dm-tile dm-tile-pink" aria-hidden="true">
                <i className="fa-regular fa-file-signature" />
              </span>
              <div>
                <strong>Sign the consent form to start</strong>
                <p>Your voice is personal data. Sign the consent form once before your first recording.</p>
              </div>
              <Button icon="fa-solid fa-signature" onClick={() => setConsentOpen(true)}>
                Read and sign
              </Button>
            </div>
          )}

          <div className="dm-ra-progress">
            <span>
              <strong>{recorded.toLocaleString('en-US')}</strong> of {counts.all.toLocaleString('en-US')} recorded
            </span>
            <div className="dm-bar" role="progressbar" aria-valuenow={recorded} aria-valuemin={0} aria-valuemax={counts.all} aria-label="Prompts recorded">
              <span style={{ width: `${counts.all ? (recorded / counts.all) * 100 : 0}%` }} />
            </div>
            <StatusPill tone={BATCH_TONE[b.status] || 'blue'}>{b.statusLabel}</StatusPill>
          </div>

          {prompts.length === 0 ? (
            <div className="card border-0">
              <div className="card-body">
                <EmptyState icon="fa-regular fa-list" title="This batch has no prompts" text="Go back and take another batch." />
              </div>
            </div>
          ) : (
            <div className="dm-ra-studio">
              <section className="card border-0 dm-ra-list" aria-label="Prompts">
                <div className="dm-ra-list-head">
                  <SegmentedControl size="sm" scroll label="Show prompts" value={filter} onChange={setFilter} options={FILTERS.map((f) => ({ ...f, count: counts[f.value] }))} />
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
                          <span className={`dm-ra-dot is-${st}`} title={st === 'todo' ? 'Not recorded yet' : STATE_LABEL[st]}>
                            <i className={`fa-solid ${{ todo: 'fa-circle', review: 'fa-hourglass-half', accepted: 'fa-check', rejected: 'fa-rotate-right' }[st]}`} aria-hidden="true" />
                            <span className="sr-only">{st === 'todo' ? 'Not recorded yet' : STATE_LABEL[st]}</span>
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
                    <p className="dm-ra-text">
                      {current.text}
                    </p>
                  )}

                  {r?.state === 'rejected' && (
                    <div className="dm-ra-feedback" role="status">
                      <i className="fa-regular fa-comment-exclamation" aria-hidden="true" />
                      <div>
                        <strong>Please record this one again</strong>
                        <p>{r.feedback || 'The reviewer rejected this recording.'}</p>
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
                        <span>{canWork ? (current.canRecord ? 'Press R or click to record' : 'This batch is closed') : 'Sign the consent form to record'}</span>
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
          )}
        </>
      )}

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
