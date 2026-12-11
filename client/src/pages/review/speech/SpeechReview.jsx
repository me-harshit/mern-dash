import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import {
  apiErrorMessages,
  Avatar,
  Button,
  Card,
  DataTable,
  EmptyState,
  formatDateTime,
  FormField,
  Modal,
  SegmentedControl,
  Select,
  Skeleton,
  StatCard,
  StatusPill,
  Textarea,
  useServerTable,
  useToast,
  Waveform,
} from '../../../components/ui/index.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { audioTime } from '../../account/work/speech/speechUtils.js';
import { speechApi } from './speechReviewUtils.js';
import { usd } from '../../account/work/collection/collectionUtils.js';
import SpeechPayDialog from './SpeechPayDialog.jsx';
import SpeechDownloadDialog from './SpeechDownloadDialog.jsx';

/**
 * Speech review — admin /admin/work/speech/:projectId, QC /quality-assurance/speech/:projectId (plan: artifact "Speech module
 * plan" → Quality check). Recordings oldest first; open one to hear it, trim the ends, then Accept (A) or Reject (R, a reason
 * and/or a comment). The next recording opens after a decision. Accept frees the participant's slot (a new prompt arrives);
 * reject sends the prompt back to them; the 3rd rejection gives it to someone else. QC decisions are final; admins can change
 * them until paid. Participants view: who recorded what, and (admin) who reviews them.
 */
const STATES = [
  ['review', 'To review', 'amber'],
  ['accepted', 'Accepted', 'muted'],
  ['rejected', 'Rejected', 'muted'],
  ['all', 'All', 'muted'],
];
const TONE = { review: 'amber', accepted: 'green', rejected: 'red' };
const LABEL = { review: 'In review', accepted: 'Accepted', rejected: 'Rejected' };
const typing = (el) => el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.closest?.('.ui-select'));
const sec = (n) => `${(Number(n) || 0).toFixed(1)} s`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function SpeechReview({ area }) {
  const { projectId } = useParams();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'participants' ? 'participants' : 'recordings';
  const userId = params.get('userId') || '';
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [zip, setZip] = useState(null); // { selection, what } while the download dialog is open
  const toast = useToast();

  const loadOverview = useCallback(
    () =>
      api.get(speechApi(area, projectId)).then(
        (r) => setData(r.data),
        (err) => setError(apiErrorMessages(err)[0] || 'This project can’t be opened.')
      ),
    [area, projectId]
  );
  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const setView = (v) => {
    const next = new URLSearchParams(params);
    if (v === 'participants') next.set('view', 'participants');
    else next.delete('view');
    setParams(next, { replace: true });
  };
  const showPerson = (id) => {
    const next = new URLSearchParams();
    if (id) next.set('userId', id);
    setParams(next);
  };

  // a decision moves one recording from one state to another
  const moved = (from, to) =>
    setData((d) => {
      if (!d || from === to) return d;
      const t = { ...d.totals };
      t[from] = Math.max(0, (t[from] || 0) - 1);
      t[to] = (t[to] || 0) + 1;
      return { ...d, totals: t };
    });

  const p = data?.project;
  const t = data?.totals;
  return (
    <>
      <PageHeader
        title={p ? `Review: ${p.name}` : 'Review recordings'}
        icon="fa-regular fa-waveform-lines"
        crumbs={[area.home, { label: p?.name || '…', ...(area.admin && p ? { to: `/admin/projects/${p.id}` } : {}) }, { label: 'Review recordings' }]}
        actions={
          p ? (
            <>
              <Button variant="light" icon="fa-regular fa-file-zipper" onClick={() => setZip({ selection: { all: true }, what: area.admin ? 'all recordings' : 'your participants’ recordings' })}>
                Download
              </Button>
              {area.admin && (
                <Button variant="light" to={`/admin/projects/${p.id}/prompts`} icon="fa-regular fa-list-ol">
                  Prompt pool
                </Button>
              )}
            </>
          ) : null
        }
      />
      {error && !data ? (
        <Card>
          <EmptyState icon="fa-regular fa-circle-exclamation" title="Not available" text={error} />
        </Card>
      ) : !data ? (
        <Skeleton height={360} />
      ) : (
        <>
          <div className="row">
            <StatCard col="col-xl-3 col-6" tone="amber" icon="fa-regular fa-hourglass-half" title="To review" value={t.review} index={0} />
            <StatCard col="col-xl-3 col-6" tone="green" icon="fa-regular fa-circle-check" title={`Accepted · ${audioTime(t.acceptedSeconds)} of audio`} value={t.accepted} index={1} />
            <StatCard col="col-xl-3 col-6" tone="pink" icon="fa-regular fa-rotate-right" title="Rejected" value={t.rejected} index={2} />
            <StatCard col="col-xl-3 col-6" icon="fa-regular fa-users" title={area.admin ? 'Participants with recordings' : 'Participants you review'} value={data.participants} index={3} />
          </div>
          {area.admin && data.money && <MoneyStrip money={data.money} />}
          {area.admin && <QcBar data={data} projectId={projectId} area={area} onDone={loadOverview} toast={toast} />}
          <div className="mb-3">
            <SegmentedControl
              label="View"
              value={view}
              onChange={setView}
              options={[
                { value: 'recordings', label: 'Recordings', icon: 'fa-regular fa-waveform-lines', count: t.review, tone: 'amber' },
                { value: 'participants', label: 'Participants', icon: 'fa-regular fa-users', count: data.participants },
              ]}
            />
          </div>
          {view === 'recordings' ? (
            <Recordings key={userId} area={area} projectId={projectId} data={data} userId={userId} onPerson={showPerson} onMoved={moved} onClosed={loadOverview} />
          ) : (
            <Participants area={area} projectId={projectId} data={data} onOpen={showPerson} onChanged={loadOverview} onDownload={setZip} />
          )}
        </>
      )}
      <SpeechDownloadDialog area={area} projectId={projectId} selection={zip?.selection} what={zip?.what || ''} onClose={() => setZip(null)} />
    </>
  );
}

/** Admin: what was paid in Dash, what accepted audio is still owed, and legacy recordings (paid outside Dash). */
function MoneyStrip({ money }) {
  return (
    <div className="dm-money-strip" role="group" aria-label="Payments">
      <span>
        <i className="fa-regular fa-sack-dollar" aria-hidden="true" /> Paid <strong>{usd(money.paid)}</strong> <small>{audioTime(money.paidSeconds)}</small>
      </span>
      <span>
        Owed <strong>{usd(money.owed)}</strong> <small>{audioTime(money.owedSeconds)} accepted, not paid yet · per {money.unit}</small>
      </span>
      {money.unpriced > 0 && (
        <span className="dm-tone-text-amber">
          {money.unpriced} accepted recording{money.unpriced === 1 ? '' : 's'} without a price
        </span>
      )}
      {money.legacyAccepted > 0 && (
        <span>
          <small>{money.legacyAccepted.toLocaleString()} accepted in legacy Dash (paid outside Dash, not counted)</small>
        </span>
      )}
    </div>
  );
}

/** Admin: the project's QC teams, and "Share out" for participants waiting without a reviewer. */
function QcBar({ data, projectId, area, onDone, toast }) {
  const [busy, setBusy] = useState(false);
  const teams = data.qcTeams || [];
  const shareOut = async () => {
    setBusy(true);
    try {
      const { data: r } = await api.post(speechApi(area, projectId, '/share-out'));
      toast.success(r.message);
      onDone();
    } catch (err) {
      toast.error(apiErrorMessages(err)[0] || 'That didn’t work. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="dm-qc-bar" role="status">
      <span className="dm-tile dm-tone-blue" aria-hidden="true">
        <i className="fa-regular fa-user-shield" />
      </span>
      <div className="dm-qc-bar-text">
        {teams.length ? (
          <>
            <strong>
              Reviewed by{' '}
              {teams.map((x, i) => (
                <span key={x.id}>
                  {i > 0 && ', '}
                  <Link to={`/admin/qc-teams/${x.id}/edit`}>{x.name}</Link>
                </span>
              ))}
            </strong>
            <small>
              {plural(data.qcMembers, 'active member')} · a participant gets a reviewer with their first recording and keeps them
            </small>
          </>
        ) : (
          <>
            <strong>No QC team</strong>
            <small>
              Pick reviewers in the Participants view, or <Link to={`/admin/projects/${data.project.id}/edit`}>add a QC team</Link> to share them out
              automatically.
            </small>
          </>
        )}
      </div>
      {data.waiting > 0 && (
        <div className="dm-qc-bar-act">
          <small>{plural(data.waiting, 'participant')} with recordings to review and no reviewer</small>
          {teams.length > 0 && data.qcMembers > 0 && (
            <Button size="sm" loading={busy} icon="fa-solid fa-share-nodes" onClick={shareOut}>
              Share out
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function PromptCell({ prompt }) {
  if (!prompt) return <span className="dm-muted">Prompt deleted</span>;
  return (
    <span className="dm-sr-prompt">
      {prompt.image ? <img src={prompt.image} alt="" loading="lazy" /> : null}
      <span>
        <strong>{prompt.name}</strong>
        {prompt.text && <small>{prompt.text}</small>}
      </span>
    </span>
  );
}

function Recordings({ area, projectId, data, userId, onPerson, onMoved, onClosed }) {
  const { user: me } = useAuth();
  const toast = useToast();
  const fetcher = useCallback((params) => api.get(speechApi(area, projectId, '/recordings'), { params: { ...params, ...(userId ? { userId } : {}) } }).then((r) => r.data), [area, projectId, userId]);
  const table = useServerTable(fetcher, { state: 'review' });
  const state = table.query.state;
  // local changes on top of the last page the server sent (a decided recording leaves "To review" right away)
  const [patch, setPatch] = useState({ of: null, rows: {} });
  const rows = useMemo(() => {
    const changes = patch.of === table.data ? patch.rows : {};
    return (table.data?.rows || []).map((r) => changes[r.id] || r).filter((r) => !r.gone);
  }, [table.data, patch]);
  const putRow = (row, gone = false) => setPatch((x) => ({ of: table.data, rows: { ...(x.of === table.data ? x.rows : {}), [row.id]: gone ? { ...row, gone: true } : row } }));
  const [openId, setOpenId] = useState(null);
  const person = userId ? (table.data?.rows || []).find((r) => r.user?.id === userId)?.user : null;

  const columns = [
    { key: 'prompt', label: 'Prompt', render: (r) => <PromptCell prompt={r.prompt} /> },
    ...(userId
      ? []
      : [
          {
            key: 'user',
            label: 'Participant',
            render: (r) =>
              r.user ? (
                <button type="button" className="dm-link-btn text-left" onClick={() => onPerson(r.user.id)}>
                  {r.user.name || r.user.email}
                </button>
              ) : (
                '—'
              ),
          },
        ]),
    {
      key: 'length',
      label: 'Length',
      sortable: true,
      render: (r) => (
        <span className="text-nowrap">
          {sec(r.seconds)}
          {r.trimmed && (
            <small className="d-block dm-muted">
              <i className="fa-regular fa-scissors mr-1" aria-hidden="true" />
              trimmed
            </small>
          )}
        </span>
      ),
    },
    {
      key: 'state',
      label: 'Status',
      render: (r) => (
        <>
          <StatusPill tone={TONE[r.state]}>{LABEL[r.state]}</StatusPill>
          {r.prompt?.rejections > 0 && r.state !== 'accepted' && <small className="d-block dm-muted mt-1">Rejected {plural(r.prompt.rejections, 'time')}</small>}
          {r.paid && <small className="d-block dm-muted mt-1">Paid</small>}
          {r.moved && <small className="d-block dm-muted mt-1">Prompt moved on</small>}
        </>
      ),
    },
    { key: 'reviewedBy', label: 'Reviewed by', render: (r) => r.reviewedBy || <span className="dm-muted">—</span> },
    { key: 'createdAt', label: 'Recorded', sortable: true, render: (r) => <span className="text-nowrap">{formatDateTime(r.createdAt, me?.timezone).slice(0, 11)}</span> },
    {
      key: 'actions',
      label: '',
      render: (r) => (
        <Button size="sm" variant={r.canDecide && r.state === 'review' ? 'primary' : 'light'} className="text-nowrap" icon="fa-regular fa-headphones" onClick={() => setOpenId(r.id)}>
          {r.canDecide && r.state === 'review' ? 'Review' : 'Listen'}
        </Button>
      ),
    },
  ];

  return (
    <Card>
      {userId && (
        <div className="dm-sr-person">
          <span>
            Recordings of <strong>{person?.name || person?.email || 'this participant'}</strong>
          </span>
          <button type="button" className="dm-chip active" onClick={() => onPerson('')} aria-label="Show every participant">
            {person?.name || 'Participant'} <i className="fa-solid fa-xmark ml-1" aria-hidden="true" />
          </button>
        </div>
      )}
      <div className="mb-3">
        <SegmentedControl
          label="Status"
          scroll
          value={state}
          onChange={(v) => table.tableProps.onQueryChange({ state: v, sort: undefined, dir: undefined })}
          options={STATES.map(([v, label, tone]) => ({ value: v, label, tone, count: userId ? undefined : v === 'all' ? data.totals.total : data.totals[v] }))}
        />
      </div>
      <DataTable
        {...table.tableProps}
        rows={rows}
        columns={columns}
        empty={{
          icon: state === 'review' ? 'fa-regular fa-circle-check' : 'fa-regular fa-waveform-lines',
          text: state === 'review' ? 'Nothing left to review. New recordings show up here.' : 'No recordings here',
        }}
      />
      <ReviewDialog
        area={area}
        projectId={projectId}
        data={data}
        rows={rows}
        openId={openId}
        setOpenId={(id) => {
          setOpenId(id);
          if (!id) onClosed();
        }}
        hasMore={(table.data?.total || 0) > rows.length}
        onSaved={(before, row) => {
          onMoved(before.state, row.state);
          putRow(row, state !== 'all' && row.state !== state);
        }}
        onEmpty={() => {
          table.reload();
          if (state === 'review') toast.success('That was the last recording on this page.');
        }}
      />
    </Card>
  );
}

function ReviewDialog({ area, projectId, data, rows, openId, setOpenId, hasMore, onSaved, onEmpty }) {
  const { user: me } = useAuth();
  const toast = useToast();
  const index = rows.findIndex((r) => r.id === openId);
  const current = index >= 0 ? rows[index] : null;
  const [reject, setReject] = useState(null); // { remarkId, comment } while the reject form is open
  const [busy, setBusy] = useState(false);
  const [trim, setTrim] = useState(null); // { id, src, start, end } for the open recording
  const [showOriginal, setShowOriginal] = useState(false);
  const player = useRef(null);
  const rejectRef = useRef(null);
  const sameTake = current && trim?.id === current.id && trim.src === current.src;
  const range = sameTake ? trim : current ? { start: 0, end: current.seconds } : null;
  const cut = Boolean(current && range && (range.start > 0.01 || range.end < current.seconds - 0.01));

  const open = (id) => {
    setOpenId(id);
    setReject(null);
    setShowOriginal(false);
  };
  const go = (step) => {
    const next = rows[index + step];
    if (next) open(next.id);
  };
  const close = () => {
    player.current?.pause?.();
    setOpenId(null);
    setReject(null);
  };

  const call = async (path, body, after) => {
    if (busy) return;
    setBusy(true);
    try {
      const { data: r } = await api.post(speechApi(area, projectId, `/recordings/${current.id}/${path}`), body);
      after(r);
    } catch (err) {
      toast.error(apiErrorMessages(err)[0] || 'That didn’t save. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const decide = (decision, extra = {}) =>
    call('review', { decision, ...extra }, (r) => {
      const before = current;
      const pos = index;
      onSaved(before, r.recording);
      setReject(null);
      if (r.outcome === 'released') toast.info(r.message);
      // the next recording: when this one left the list, the next one moved into its place
      const leaves = r.recording.state !== before.state;
      const rest = rows.filter((x) => x.id !== before.id);
      const next = leaves ? rest[pos] || null : rows[pos + 1] || null;
      if (next && (leaves || decision !== 'reset')) open(next.id);
      else if (!next) {
        close();
        if (hasMore || !rest.length) onEmpty();
      }
    });

  const saveTrim = () =>
    call('trim', { start: range.start, end: range.end }, (r) => {
      onSaved(current, r.recording);
      setTrim(null);
      toast.success(r.message);
    });
  const restore = () =>
    call('restore', {}, (r) => {
      onSaved(current, r.recording);
      setTrim(null);
      toast.success(r.message);
    });

  const submitReject = () => {
    if (!reject.remarkId && !reject.comment.trim()) {
      toast.error('Choose a reason or write a comment so the participant knows what to fix.');
      return;
    }
    decide('reject', { remarkId: reject.remarkId || undefined, comment: reject.comment.trim() || undefined });
  };

  // keys: ← → move, Space play, A accept, R reject (not while typing, not when a handle or the waveform used the key)
  const keys = useRef();
  const onKey = (e) => {
    if (!current || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    const k = e.key.toLowerCase();
    if (e.key === 'ArrowRight') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === ' ' && !e.target.closest?.('button')) player.current?.toggle();
    else if (!current.canDecide || reject || busy) return;
    else if (k === 'a' && current.state !== 'accepted') decide('accept');
    else if (k === 'r') setReject({ remarkId: '', comment: '' });
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    keys.current = onKey;
  });
  useEffect(() => {
    if (!current) return undefined;
    const h = (e) => keys.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [current]);
  const rejectOpen = Boolean(reject);
  useEffect(() => {
    if (rejectOpen) rejectRef.current?.querySelector('button, textarea')?.focus();
  }, [rejectOpen]);

  return (
    <Modal
      open={Boolean(current)}
      onClose={close}
      title={current ? current.prompt?.name || 'Recording' : ''}
      size="xl"
      footer={
        current && (
          <div className="dm-review-foot">
            <div className="dm-review-nav">
              <button type="button" className="dm-icon-btn" disabled={index <= 0} aria-label="Previous recording" onClick={() => go(-1)}>
                <i className="fa-regular fa-arrow-left" />
              </button>
              <span>
                {index + 1} of {rows.length}
                {hasMore ? '+' : ''}
              </span>
              <button type="button" className="dm-icon-btn" disabled={index >= rows.length - 1} aria-label="Next recording" onClick={() => go(1)}>
                <i className="fa-regular fa-arrow-right" />
              </button>
            </div>
            {current.canDecide && !reject && (
              <div className="dm-review-decide">
                {current.state !== 'review' && area.admin && (
                  <Button variant="light" disabled={busy} onClick={() => decide('reset')}>
                    Back to review
                  </Button>
                )}
                <Button variant="light" className="dm-btn-danger-soft" disabled={busy} onClick={() => setReject({ remarkId: current.remarkId || '', comment: current.comment || '' })} title="R">
                  <i className="fa-solid fa-xmark mr-1" /> Reject
                </Button>
                <Button variant="success" disabled={busy || current.state === 'accepted' || cut} onClick={() => decide('accept')} title={cut ? 'Save or reset the trim first' : 'A'}>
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
          <div className="dm-sr-main">
            {current.prompt?.image ? (
              <figure className="dm-ra-image">
                <img src={current.prompt.image} alt={`Prompt ${current.prompt.name}`} />
              </figure>
            ) : (
              <p className="dm-ra-text dm-sr-text">{current.prompt?.text || 'This prompt was deleted.'}</p>
            )}
            <div className="dm-sr-audio">
              {current.src ? (
                <Waveform
                  key={`${current.id}|${current.src}`}
                  src={current.src}
                  seconds={current.seconds}
                  label="Recording"
                  controlRef={player}
                  trim={current.canTrim ? range : null}
                  onTrimChange={(x) => setTrim({ id: current.id, src: current.src, ...x })}
                />
              ) : (
                <p className="dm-muted mb-0">The audio file is missing.</p>
              )}
              <div className="dm-sr-trimbar">
                <span className="dm-muted fs-13">
                  {cut ? (
                    <>
                      {sec(current.seconds)} → <strong>{sec(range.end - range.start)}</strong> kept
                    </>
                  ) : (
                    <>
                      {sec(current.seconds)}
                      {current.original ? ` · trimmed from ${sec(current.original.seconds)}` : ''}
                      {current.canTrim ? ' · drag the pink handles to cut the ends' : ''}
                    </>
                  )}
                </span>
                {current.canTrim && (
                  <span className="dm-sr-trim-actions">
                    {cut && (
                      <>
                        <Button size="sm" variant="light" disabled={busy} onClick={() => setTrim(null)}>
                          Reset
                        </Button>
                        <Button size="sm" icon="fa-regular fa-scissors" loading={busy} onClick={saveTrim}>
                          Save trim
                        </Button>
                      </>
                    )}
                    {!cut && current.original && (
                      <Button size="sm" variant="light" icon="fa-regular fa-arrow-rotate-left" disabled={busy} onClick={restore}>
                        Restore original
                      </Button>
                    )}
                  </span>
                )}
              </div>
              {current.original && (
                <div className="mt-2">
                  <button type="button" className="dm-link-btn fs-13" aria-expanded={showOriginal} onClick={() => setShowOriginal((x) => !x)}>
                    <i className={`fa-regular ${showOriginal ? 'fa-chevron-up' : 'fa-chevron-down'} mr-1`} aria-hidden="true" />
                    The participant’s original take ({sec(current.original.seconds)})
                  </button>
                  {showOriginal && <Waveform key={current.original.src} className="mt-2" src={current.original.src} seconds={current.original.seconds} label="Original take" />}
                </div>
              )}
            </div>
          </div>
          <div className="dm-review-side">
            <StatusPill tone={TONE[current.state]}>{LABEL[current.state]}</StatusPill>
            {current.feedback && <p className="dm-file-feedback mt-2">{current.feedback}</p>}
            <dl className="dm-preview-meta">
              <div>
                <dt>Participant</dt>
                <dd>{current.user?.name || current.user?.email || 'Deleted user'}</dd>
              </div>
              <div>
                <dt>Recorded</dt>
                <dd>{formatDateTime(current.createdAt, me?.timezone)}</dd>
              </div>
              {current.prompt && (
                <div>
                  <dt>Rejections</dt>
                  <dd>
                    {current.prompt.rejections} of {data.maxRejections}
                  </dd>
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
            {current.paid && <p className="dm-notice mb-0">This recording has been paid, so it can no longer change.</p>}
            {!current.paid && current.moved && <p className="dm-notice mb-0">This prompt has moved on to someone else, so this recording can no longer change.</p>}
            {!current.paid && !current.moved && !current.canDecide && <p className="dm-notice mb-0">This recording already has a decision. An admin can still change it.</p>}
            {current.prompt && current.canDecide && current.prompt.rejections === data.maxRejections - 1 && current.state !== 'rejected' && (
              <p className="dm-notice mb-0">
                <i className="fa-regular fa-circle-info mr-1" /> One more rejection and this prompt goes to someone else.
              </p>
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
                  <Textarea rows={3} maxLength={1000} value={reject.comment} onChange={(e) => setReject((x) => ({ ...x, comment: e.target.value }))} placeholder="What should the participant do differently?" />
                </FormField>
                <div className="dm-review-reject-actions">
                  <Button variant="light" disabled={busy} onClick={() => setReject(null)}>
                    Cancel
                  </Button>
                  <Button variant="danger" loading={busy} onClick={submitReject}>
                    Reject recording
                  </Button>
                </div>
              </div>
            )}
            {current.canDecide && !reject && (
              <p className="dm-muted fs-12 mt-auto mb-0 d-none d-md-block">
                Keys: <kbd>Space</kbd> play · <kbd>A</kbd> accept · <kbd>R</kbd> reject · <kbd>←</kbd> <kbd>→</kbd> move
              </p>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

const NEEDS = [
  ['review', 'Waiting for review'],
  ['', 'Everyone'],
];

function Participants({ area, projectId, data, onOpen, onChanged, onDownload }) {
  const { user: me } = useAuth();
  const toast = useToast();
  const fetcher = useCallback((params) => api.get(speechApi(area, projectId, '/participants'), { params }).then((r) => r.data), [area, projectId]);
  const table = useServerTable(fetcher, { sort: 'review', dir: 'desc', needs: 'review' });
  const [selected, setSelected] = useState([]);
  const [assign, setAssign] = useState(null); // ids while the reviewer dialog is open
  const [paying, setPaying] = useState(null); // ids while the pay dialog is open
  const filter = table.query.reviewer === 'none' ? 'none' : table.query.needs || '';
  const setFilter = (v) => {
    setSelected([]);
    table.tableProps.onQueryChange(v === 'none' ? { needs: undefined, reviewer: 'none' } : { needs: v || undefined, reviewer: undefined });
  };

  const columns = [
    {
      key: 'name',
      label: 'Participant',
      sortable: true,
      render: (r) => (
        <span className="dm-sr-who">
          <Avatar user={r} size={32} />
          <span className="dm-pool-holder">
            <strong>{r.name || r.email}</strong>
            <small>{r.email}</small>
          </span>
        </span>
      ),
    },
    { key: 'review', label: 'To review', sortable: true, render: (r) => (r.review ? <StatusPill tone="amber">{r.review}</StatusPill> : <span className="dm-muted">0</span>) },
    { key: 'accepted', label: 'Accepted', sortable: true, render: (r) => r.accepted },
    { key: 'rejected', label: 'Rejected', sortable: true, render: (r) => r.rejected },
    { key: 'acceptedSeconds', label: 'Audio', sortable: true, render: (r) => <span className="text-nowrap">{audioTime(r.acceptedSeconds)}</span> },
    ...(area.admin
      ? [
          {
            key: 'owed',
            label: 'Owed',
            sortable: true,
            className: 'dm-num',
            render: (r) =>
              r.owedCount ? (
                r.rate == null ? (
                  <span className="dm-tone-text-amber" title="No worker rate and no project price">
                    No price
                  </span>
                ) : (
                  <span className="dm-pool-holder">
                    <strong className="dm-money">{usd(r.owed)}</strong>
                    <small>{audioTime(r.owedSeconds)}</small>
                  </span>
                )
              ) : (
                <span className="dm-muted">—</span>
              ),
          },
          {
            key: 'paid',
            label: 'Paid',
            sortable: true,
            className: 'dm-num',
            render: (r) => (
              <span className="dm-pool-holder" title={r.legacyAccepted ? `${r.legacyAccepted} accepted in legacy Dash, paid outside Dash` : undefined}>
                {r.paid ? <span className="dm-money">{usd(r.paid)}</span> : <span className="dm-muted">—</span>}
                {r.legacyAccepted > 0 && <small>+{r.legacyAccepted} legacy</small>}
              </span>
            ),
          },
          {
            key: 'reviewerName',
            label: 'Reviewer',
            sortable: true,
            render: (r) => (
              <span className="dm-pool-holder">
                {r.reviewer ? <span>{r.reviewer.name}</span> : <span className="dm-muted">None</span>}
                <small>
                  {r.reviewerAuto ? 'QC team · ' : ''}
                  <button type="button" className="dm-link-btn" onClick={() => setAssign([r.id])}>
                    {r.reviewer ? 'Change' : 'Pick'}
                  </button>
                </small>
              </span>
            ),
          },
        ]
      : []),
    { key: 'last', label: 'Last recording', sortable: true, render: (r) => <span className="text-nowrap">{r.last ? formatDateTime(r.last, me?.timezone).slice(0, 11) : '—'}</span> },
    {
      key: 'actions',
      label: '',
      render: (r) => (
        <Button size="sm" variant="light" className="text-nowrap" icon="fa-regular fa-waveform-lines" onClick={() => onOpen(r.id)}>
          Recordings
        </Button>
      ),
    },
  ];

  return (
    <Card>
      <div className="mb-3">
        <SegmentedControl
          label="Participants"
          scroll
          value={filter}
          onChange={setFilter}
          options={[...NEEDS.map(([v, label]) => ({ value: v, label })), ...(area.admin ? [{ value: 'owed', label: 'To pay' }, { value: 'none', label: 'No reviewer' }] : [])]}
        />
      </div>
      <DataTable
        {...table.tableProps}
        columns={columns}
        selectable
        selected={selected}
        onSelectedChange={setSelected}
        bulkActions={
          <>
            <Button size="sm" variant="light" icon="fa-regular fa-file-zipper" onClick={() => onDownload({ selection: { userIds: selected }, what: `${selected.length} participant${selected.length === 1 ? '' : 's'}` })}>
              Download
            </Button>
            {area.admin && (
              <>
                <Button size="sm" variant="light" icon="fa-regular fa-user-shield" onClick={() => setAssign(selected)}>
                  Set reviewer
                </Button>
                <Button size="sm" icon="fa-regular fa-sack-dollar" onClick={() => setPaying(selected)}>
                  Pay
                </Button>
              </>
            )}
          </>
        }
        empty={{ icon: 'fa-regular fa-users', text: filter === 'review' ? 'Nobody is waiting for a review' : filter === 'owed' ? 'Nobody is owed anything' : 'Nobody here yet' }}
      />
      {area.admin && (
        <SpeechPayDialog
          area={area}
          projectId={projectId}
          userIds={paying}
          onClose={() => setPaying(null)}
          onPaid={() => {
            setSelected([]);
            table.reload();
            onChanged();
          }}
        />
      )}
      {assign && (
        <ReviewerDialog
          ids={assign}
          options={data.qcUsers || []}
          area={area}
          projectId={projectId}
          onClose={() => setAssign(null)}
          onDone={(msg) => {
            toast.success(msg);
            setAssign(null);
            setSelected([]);
            table.reload();
            onChanged();
          }}
        />
      )}
    </Card>
  );
}

function ReviewerDialog({ ids, options, area, projectId, onClose, onDone }) {
  const toast = useToast();
  const [qcId, setQcId] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (value) => {
    setBusy(true);
    try {
      const { data: r } = await api.post(speechApi(area, projectId, '/participants/reviewer'), { userIds: ids, qcId: value || null });
      onDone(r.message);
    } catch (err) {
      toast.error(apiErrorMessages(err)[0] || 'That didn’t save. Try again.');
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={ids.length === 1 ? 'Reviewer' : `Reviewer for ${plural(ids.length, 'participant')}`}
      footer={
        <>
          <Button variant="light" className="mr-auto" disabled={busy} onClick={() => save(null)}>
            Remove reviewer
          </Button>
          <Button variant="light" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={!qcId} onClick={() => save(qcId)}>
            Save
          </Button>
        </>
      }
    >
      <p className="dm-muted fs-13">
        Every recording of {ids.length === 1 ? 'this participant' : 'these participants'} in this project goes to this QC user, also the ones already waiting. A
        reviewer you pick here isn’t moved when QC teams change.
      </p>
      <FormField label="QC user">
        <Select value={qcId} onChange={setQcId} placeholder="Choose a QC user" searchable options={options} />
      </FormField>
    </Modal>
  );
}
