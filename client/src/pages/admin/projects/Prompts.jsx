import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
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
  Select,
  Skeleton,
  StatCard,
  StatusPill,
  Textarea,
  UploadDropzone,
  apiErrorMessages,
  formatDateTime,
  useServerTable,
  useToast,
} from '../../../components/ui/index.js';

/**
 * /admin/projects/:id/prompts — the Speech prompt pool (legacy: Admin\ImagesFolderController + Adnin\CSVController, one folder per
 * worker). Prompts go into one shared pool (a CSV of name,text or a .txt, one per line, with a preview; or images) and are handed
 * out in import order, N per participant (server: services/speechPool.js). The page shows where every prompt is and who holds it,
 * the participants with their prompts, and lets the admin take prompts back (one, or all of a participant's = paused), give pool
 * prompts to someone and resume a paused participant. Only prompts nobody holds or recorded can be edited or deleted.
 */
const STATE = {
  pool: ['In pool', 'gray'],
  todo: ['To record', 'blue'],
  review: ['In review', 'amber'],
  rejected: ['Record again', 'red'],
  accepted: ['Accepted', 'green'],
  closed: ['Closed batch', 'gray'],
};
const SPLIT = [
  ['accepted', 'var(--dm-green)'],
  ['review', 'var(--dm-amber)'],
  ['rejected', 'var(--dm-red)'],
  ['todo', 'var(--dm-blue)'],
];
const SKIP_LABEL = { unreadable: 'can’t read it', language: 'wrong language', offensive: 'offensive', other: 'other' };
const TEMPLATE = 'name,text\nP00001,"The quick brown fox jumps over the lazy dog."\nP00002,"Please call me back after five o’clock."\n';
const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`;
const who = (u) => (u ? u.name || u.email : 'someone');

/** "Skipped by Anita: can’t read it — blurry", "Taken back from Ravi", … */
function eventText(e) {
  if (!e) return null;
  const name = who(e.user);
  if (e.event === 'skipped') return `Skipped by ${name}: ${SKIP_LABEL[e.reason] || e.reason}${e.note ? ` — ${e.note}` : ''}`;
  if (e.event === 'rejected') return `${e.reason || 'Rejected 3 times'} for ${name}`;
  if (e.event === 'idle') return `Back from ${name}: no activity`;
  if (e.event === 'taken-back') return `Taken back from ${name}`;
  if (e.event === 'access-removed') return `Back from ${name}: access removed`;
  return e.event;
}

export default function Prompts() {
  const { id } = useParams();
  const toast = useToast();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'participants' ? 'participants' : 'prompts';
  const [project, setProject] = useState(null);
  const [summary, setSummary] = useState(null);
  const [state, setState] = useState('all');
  const [holder, setHolder] = useState(null); // { id, name } — prompts of one participant
  const [selected, setSelected] = useState([]);
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState(null);
  const [confirm, setConfirm] = useState(null); // { kind: 'delete' | 'delete-all' | 'take-back' | 'take-back-all' | 'resume', ids?, person? }
  const [giving, setGiving] = useState(null); // ids
  const [busy, setBusy] = useState(false);
  const [uploads, setUploads] = useState(null); // { done, total, failed }

  const fetchRows = useCallback((q) => api.get(`/admin/projects/${id}/prompts`, { params: q }).then((r) => r.data), [id]);
  const table = useServerTable(fetchRows, { sort: 'order', dir: 'asc' });
  const fetchPeople = useCallback((q) => api.get(`/admin/projects/${id}/prompts/participants`, { params: q }).then((r) => r.data), [id]);
  const people = useServerTable(fetchPeople, { sort: 'held', dir: 'desc' });
  const loadSummary = useCallback(() => api.get(`/admin/projects/${id}/prompts/summary`).then((r) => setSummary(r.data)), [id]);

  useEffect(() => {
    api.get(`/admin/projects/${id}`).then((r) => setProject(r.data));
    loadSummary().catch((err) => toast.error(apiErrorMessages(err)[0]));
  }, [id, loadSummary, toast]);

  const refresh = () => {
    table.reload();
    people.reload();
    loadSummary();
  };
  const kind = summary?.kind;
  const name = project?.project.name || 'Project';
  const s = summary;
  const setView = (v) => setParams(v === 'participants' ? { view: v } : {}, { replace: true });
  const showHolder = (person) => {
    setHolder(person);
    setState('all');
    setSelected([]);
    table.tableProps.onQueryChange({ userId: person?.id || '', state: 'all' });
    setView('prompts');
  };

  const run = async () => {
    const c = confirm;
    setBusy(true);
    try {
      let res;
      if (c.kind === 'delete' || c.kind === 'delete-all') res = await api.delete(`/admin/projects/${id}/prompts`, { data: c.kind === 'delete-all' ? { all: true } : { ids: c.ids } });
      else if (c.kind === 'take-back') res = await api.post(`/admin/projects/${id}/prompts/take-back`, { ids: c.ids });
      else if (c.kind === 'take-back-all') res = await api.post(`/admin/projects/${id}/prompts/take-back`, { userId: c.person.id });
      else if (c.kind === 'resume') res = await api.post(`/admin/projects/${id}/prompts/resume`, { userId: c.person.id });
      toast.success(res.data.message);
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
      key: 'state',
      label: 'Status',
      render: (r) => (
        <span className="dm-ticket-cell">
          <StatusPill tone={STATE[r.state][1]}>{STATE[r.state][0]}</StatusPill>
          {r.rejections > 0 && <small>Rejected {plural(r.rejections, 'time')}</small>}
          {r.seconds != null && <small>{r.seconds.toFixed(1)} s</small>}
        </span>
      ),
    },
    {
      key: 'assignedAt',
      label: 'Held by',
      sortable: true,
      render: (r) =>
        r.holder ? (
          <span className="dm-pool-holder">
            <button type="button" className="dm-link-btn text-left" onClick={() => showHolder(r.holder)}>
              {r.holder.name || r.holder.email}
            </button>
            {r.assignedAt && <small>since {formatDateTime(r.assignedAt, user?.timezone).slice(0, 11)}</small>}
          </span>
        ) : (
          <span className="text-muted">Nobody</span>
        ),
    },
    { key: 'event', label: 'Last change', render: (r) => (r.lastEvent ? <small className="dm-muted">{eventText(r.lastEvent)}</small> : <span className="text-muted">—</span>) },
    {
      key: 'actions',
      label: '',
      render: (r) =>
        r.editable ? (
          <Button size="sm" variant="light" className="text-nowrap" icon="fa-regular fa-pen" onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`}>
            Edit
          </Button>
        ) : r.canTakeBack ? (
          <Button size="sm" variant="light" className="text-nowrap" icon="fa-regular fa-arrow-rotate-left" onClick={() => setConfirm({ kind: 'take-back', ids: [r.id], prompt: r })} aria-label={`Take back ${r.name}`}>
            Take back
          </Button>
        ) : null,
    },
  ];

  const per = people.data?.perParticipant || s?.settings.perParticipant || 5;
  const personColumns = [
    {
      key: 'name',
      label: 'Participant',
      sortable: true,
      render: (r) => (
        <span className="dm-pool-holder">
          <strong>{r.name || r.email}</strong>
          <small>{r.email}</small>
        </span>
      ),
    },
    {
      key: 'held',
      label: 'Holding now',
      sortable: true,
      render: (r) => (
        <span className="dm-ticket-cell">
          <span className="dm-pool-slots" aria-label={`${r.todo} to record, ${r.review} in review, ${r.rejected} to record again`}>
            {[...Array(r.todo).fill('todo'), ...Array(r.review).fill('review'), ...Array(r.rejected).fill('rejected')]
              .slice(0, 40)
              .concat(Array(Math.max(0, per - r.held)).fill('empty'))
              .map((st, i) => (
                <span key={i} className={`is-${st}`} />
              ))}
          </span>
          <small>
            {r.held} of {per}
            {r.paused && ' · paused'}
            {!r.access && ' · no access'}
          </small>
        </span>
      ),
    },
    { key: 'accepted', label: 'Accepted', sortable: true, render: (r) => r.accepted.toLocaleString('en-US') },
    { key: 'rejected', label: 'Record again', sortable: true, render: (r) => r.rejected.toLocaleString('en-US') },
    { key: 'acceptedSeconds', label: 'Accepted audio', sortable: true, render: (r) => <span className="text-nowrap">{formatSeconds(r.acceptedSeconds)}</span> },
    { key: 'lastActiveAt', label: 'Last active', sortable: true, render: (r) => (r.lastActiveAt ? <span className="text-nowrap fs-13">{formatDateTime(r.lastActiveAt, user?.timezone)}</span> : <span className="text-muted">—</span>) },
    {
      key: 'actions',
      label: '',
      render: (r) => (
        <span className="d-inline-flex text-nowrap" style={{ gap: 6 }}>
          <Button size="sm" variant="light" className="text-nowrap" onClick={() => showHolder({ id: r.id, name: r.name, email: r.email })}>
            Prompts
          </Button>
          {r.paused ? (
            <Button size="sm" variant="light" className="text-nowrap" icon="fa-regular fa-play" onClick={() => setConfirm({ kind: 'resume', person: r })} disabled={!r.access}>
              Resume
            </Button>
          ) : (
            <Button size="sm" variant="light" className="text-danger text-nowrap" icon="fa-regular fa-arrow-rotate-left" onClick={() => setConfirm({ kind: 'take-back-all', person: r })}>
              Take back all
            </Button>
          )}
        </span>
      ),
    },
  ];

  const confirmText = useMemo(() => {
    const c = confirm;
    if (!c) return {};
    if (c.kind === 'delete-all') return { title: 'Delete every prompt in the pool?', message: `${plural(s?.pool || 0, 'prompt')} that nobody holds will be deleted (prompts someone recorded stay).`, button: 'Delete', danger: true };
    if (c.kind === 'delete') return { title: 'Delete the selected prompts?', message: 'Only prompts in the pool that nobody has recorded are deleted; the others stay.', button: 'Delete', danger: true };
    if (c.kind === 'take-back')
      return {
        title: c.prompt ? `Take back ${c.prompt.name}?` : `Take back ${plural(c.ids.length, 'prompt')}?`,
        message: 'Prompts still to record (or to record again) go back to the pool for someone else; the holder gets a new one and won’t get these again. Prompts in review or accepted stay.',
        button: 'Take back',
      };
    if (c.kind === 'take-back-all')
      return {
        title: `Take back all of ${who(c.person)}’s prompts?`,
        message: 'Their prompts still to record go back to the pool, and they get no new prompts until you resume them. Recordings in review stay and are reviewed as usual.',
        button: 'Take back all',
        danger: true,
      };
    if (c.kind === 'resume') return { title: `Resume ${who(c.person)}?`, message: `They get up to ${plural(per, 'prompt')} from the pool again.`, button: 'Resume' };
    return {};
  }, [confirm, s?.pool, per]);

  const counts = s ? { all: s.total, pool: s.pool, todo: s.todo, review: s.review, rejected: s.rejected, accepted: s.accepted, closed: s.closed } : {};

  return (
    <>
      <PageHeader
        title="Prompt pool"
        icon="fa-regular fa-list-ol"
        crumbs={[{ label: 'Projects', to: '/admin/projects' }, { label: name, to: `/admin/projects/${id}` }, { label: 'Prompt pool' }]}
        actions={
          <>
            <Button variant="light" to={`/admin/work/speech/${id}`} icon="fa-regular fa-waveform-lines">
              Review recordings
            </Button>
            {kind === 'text' && (
              <Button icon="fa-solid fa-file-import" onClick={() => setImporting(true)}>
                Import prompts
              </Button>
            )}
          </>
        }
      />

      {!s ? (
        <Skeleton height={110} />
      ) : (
        <>
          <div className="row">
            <StatCard col="col-xl-2 col-md-4 col-6" icon="fa-regular fa-list-ol" title="Prompts" value={s.total} index={0} />
            <StatCard col="col-xl-2 col-md-4 col-6" tone="pink" icon="fa-regular fa-inbox" title="In the pool" value={s.pool} index={1} />
            <StatCard col="col-xl-2 col-md-4 col-6" icon="fa-regular fa-microphone" title={`To record · ${plural(s.holding, 'person', 'people')}`} value={s.todo} index={2} />
            <StatCard col="col-xl-2 col-md-4 col-6" tone="amber" icon="fa-regular fa-hourglass-half" title="In review" value={s.review} index={3} />
            <StatCard col="col-xl-2 col-md-4 col-6" tone="pink" icon="fa-regular fa-rotate-right" title="To record again" value={s.rejected} index={4} />
            <StatCard col="col-xl-2 col-md-4 col-6" tone="green" icon="fa-regular fa-circle-check" title="Accepted" value={s.accepted} index={5} />
          </div>
          {s.total > 0 && (
            <>
              <div className="dm-pool-split" role="img" aria-label={`${s.accepted} accepted, ${s.review} in review, ${s.rejected} to record again, ${s.todo} to record, ${s.pool} in the pool`}>
                {SPLIT.map(([k, c]) => (s[k] ? <span key={k} style={{ width: `${(s[k] / s.total) * 100}%`, background: c }} /> : null))}
              </div>
              <div className="dm-pool-legend" aria-hidden="true">
                {SPLIT.map(([k, c]) => (
                  <span key={k}>
                    <i style={{ background: c }} />
                    {STATE[k][0]}
                  </span>
                ))}
                <span>
                  <i style={{ background: 'var(--dm-surface-2)', boxShadow: 'inset 0 0 0 1px var(--dm-line)' }} />
                  In the pool
                </span>
              </div>
            </>
          )}
          <p className="dm-muted fs-13">
            {plural(s.settings.perParticipant, 'prompt')} per participant at a time, handed out in import order
            {s.settings.maxAccepted ? `, at most ${plural(s.settings.maxAccepted, 'accepted prompt')} each` : ''}.{s.skipped > 0 && ` ${plural(s.skipped, 'prompt was', 'prompts were')} skipped by someone.`}{' '}
            <Link to={`/admin/projects/${id}/edit`}>Change in Work settings</Link>
          </p>
        </>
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

      <div className="mb-3">
        <SegmentedControl
          label="View"
          value={view}
          onChange={setView}
          options={[
            { value: 'prompts', label: 'Prompts', count: s?.total },
            { value: 'participants', label: 'Participants', count: people.data?.total },
          ]}
        />
      </div>

      {view === 'prompts' ? (
        <Card className="overflow-hidden" bodyClassName="pt-2">
          <div className="mb-3 d-flex flex-wrap align-items-center" style={{ gap: 8 }}>
            <SegmentedControl
              size="sm"
              scroll
              label="Status"
              value={state}
              onChange={(v) => {
                setState(v);
                setSelected([]);
                table.tableProps.onQueryChange({ state: v });
              }}
              options={[
                { value: 'all', label: 'All' },
                { value: 'pool', label: 'In pool' },
                { value: 'todo', label: 'To record', tone: 'blue' },
                { value: 'review', label: 'In review', tone: 'amber' },
                { value: 'rejected', label: 'Again', tone: 'red' },
                { value: 'accepted', label: 'Accepted', tone: 'green' },
                ...(s?.closed ? [{ value: 'closed', label: 'Closed batches' }] : []),
              ].map((o) => (holder ? o : { ...o, count: counts[o.value] }))}
            />
            {holder && (
              <span className="dm-chip d-inline-flex align-items-center mb-0" style={{ gap: 6 }}>
                Held by {who(holder)}
                <button type="button" onClick={() => showHolder(null)} aria-label="Show everyone’s prompts">
                  <i className="fa-solid fa-xmark" aria-hidden="true" />
                </button>
              </span>
            )}
            {s?.pool > 0 && !holder && (
              <Button size="sm" variant="light" className="ml-auto text-danger" icon="fa-regular fa-trash-can" onClick={() => setConfirm({ kind: 'delete-all' })}>
                Delete all in the pool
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
                <>
                  <Button variant="light" icon="fa-regular fa-hand-holding" onClick={() => setGiving(selected)}>
                    Give to…
                  </Button>
                  <Button variant="light" icon="fa-regular fa-arrow-rotate-left" onClick={() => setConfirm({ kind: 'take-back', ids: selected })}>
                    Take back
                  </Button>
                  <Button className="pinkbtn" icon="fa-solid fa-trash-can" onClick={() => setConfirm({ kind: 'delete', ids: selected })}>
                    Delete
                  </Button>
                </>
              }
              empty={{ icon: 'fa-regular fa-list-ol', text: 'No prompts match' }}
            />
          )}
        </Card>
      ) : (
        <Card className="overflow-hidden" bodyClassName="pt-3">
          <DataTable {...people.tableProps} columns={personColumns} empty={{ icon: 'fa-regular fa-users', text: 'Nobody is approved on this project yet' }} />
        </Card>
      )}

      <ImportModal open={importing} projectId={id} onClose={() => setImporting(false)} onDone={() => { setImporting(false); refresh(); }} />
      <EditModal prompt={editing} kind={kind} projectId={id} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); table.reload(); }} />
      <GiveModal ids={giving} projectId={id} onClose={() => setGiving(null)} onDone={() => { setGiving(null); setSelected([]); refresh(); }} />
      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirmText.title}
        message={confirmText.message}
        confirmText={confirmText.button}
        danger={confirmText.danger}
        loading={busy}
        onConfirm={run}
        onCancel={() => !busy && setConfirm(null)}
      />
    </>
  );
}

/** "1 h 05 min", "12 min 30 s", "45 s" */
function formatSeconds(sec) {
  const t = Math.round(Number(sec) || 0);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  if (h) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m) return `${m} min ${String(t % 60).padStart(2, '0')} s`;
  return `${t} s`;
}

/** Give selected pool prompts to a participant (approved ones with access). */
function GiveModal({ ids, projectId, onClose, onDone }) {
  if (!ids) return null;
  return <GiveBody ids={ids} projectId={projectId} onClose={onClose} onDone={onDone} />;
}

function GiveBody({ ids, projectId, onClose, onDone }) {
  const toast = useToast();
  const [people, setPeople] = useState(null);
  const [userId, setUserId] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api
      .get(`/admin/projects/${projectId}/prompts/participants`, { params: { perPage: 'all', sort: 'name', dir: 'asc' } })
      .then((r) => setPeople(r.data.rows.filter((p) => p.access)))
      .catch((err) => toast.error(apiErrorMessages(err)[0]));
  }, [projectId, toast]);
  const give = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/admin/projects/${projectId}/prompts/give`, { ids, userId });
      toast.success(data.message);
      onDone();
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title={`Give ${plural(ids.length, 'prompt')}`}
      footer={
        <>
          <Button variant="cancel" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button icon="fa-regular fa-hand-holding" loading={busy} disabled={!userId} onClick={give}>
            Give
          </Button>
        </>
      }
    >
      <p className="fs-13">Only selected prompts that are in the pool are given. The participant may then hold more than the usual number.</p>
      <FormField label="Participant" required>
        {people ? (
          <Select value={userId} onChange={setUserId} placeholder="Choose a participant" searchable options={people.map((p) => ({ value: p.id, label: `${p.name || p.email} (${p.email})` }))} />
        ) : (
          <Skeleton height={40} />
        )}
      </FormField>
      {people && people.length === 0 && <p className="text-muted fs-13">Nobody with access to this project yet.</p>}
    </Modal>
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
