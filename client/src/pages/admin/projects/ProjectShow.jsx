import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { apiErrorMessages, Avatar, Card, DataTable, EmptyState, formatDateTime, SegmentedControl, Skeleton, StatCard, StatusPill, useServerTable } from '../../../components/ui/index.js';
import ProjectActions from './ProjectActions.jsx';
import ApplicationReview from '../users/ApplicationReview.jsx';
import WorkerRates from './WorkerRates.jsx';
import { usd } from '../../account/work/collection/collectionUtils.js';

/**
 * /admin/projects/:id — the project page (opened from the project name in All Projects): details, the documents and
 * questions applicants see, and everyone who applied, each with Review (answers, signed contract and consent form,
 * approve / reject with a reason). Actions as in the list: Edit (the step form), Share, Activate / Disable, Delete.
 */
const STATUS_LABEL = { active: 'Active', test: 'Test', inactive: 'Inactive' };
const APP_LABEL = { pending: 'Pending', applied: 'Applied', approved: 'Approved', failed: 'Rejected' };
const APP_FILTERS = [
  ['', 'All'],
  ['pending', 'Pending'],
  ['Approved', 'Approved'],
  ['Failed', 'Rejected'],
];

export default function ProjectShow() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    api.get(`/admin/projects/${id}`).then(
      (r) => alive && setData(r.data),
      (err) => alive && setError(apiErrorMessages(err)[0] || 'This project can’t be opened.')
    );
    return () => {
      alive = false;
    };
  }, [id, version]);

  // arriving from the list's "applied" link: jump to the applicants
  useEffect(() => {
    if (data && hash === '#applicants') document.getElementById('applicants')?.scrollIntoView({ block: 'start' });
  }, [data, hash]);

  const p = data?.project;
  const m = data?.meta;
  const reload = () => setVersion((v) => v + 1);

  if (error) {
    return (
      <>
        <PageHeader title="Project" crumbs={[{ label: 'Projects', to: '/admin/projects' }, { label: 'Project' }]} />
        <Card>
          <EmptyState icon="fa-regular fa-diagram-project" title="Not available" text={error} />
        </Card>
      </>
    );
  }

  const actionRow = m && p ? { id: m.id, uniqueId: m.uniqueId, name: p.name, status: p.status } : null;
  return (
    <>
      <PageHeader
        title={p?.name || 'Project'}
        icon="fa-solid fa-diagram-project"
        crumbs={[{ label: 'Projects', to: '/admin/projects' }, { label: p?.name || '…' }]}
        actions={actionRow && <ProjectActions project={actionRow} variant="buttons" onChanged={reload} onDeleted={() => navigate('/admin/projects')} />}
      />
      {!data ? (
        <Skeleton height={420} />
      ) : (
        <>
          <p className="dm-muted fs-13 mt-n2 mb-3 d-flex flex-wrap align-items-center" style={{ gap: 8 }}>
            <StatusPill value={p.status}>{STATUS_LABEL[p.status] || p.status}</StatusPill>
            <span>{m.typeLabel}</span>
            {m.uniqueId && <span>· ID {m.uniqueId}</span>}
            {m.legacyId != null && <span>· legacy #{m.legacyId}</span>}
            <span className="ml-auto dm-head-links">
              <Link to={`/admin/projects/${m.id}/report`}>
                <i className="fa-regular fa-chart-column mr-1" /> Report
              </Link>
              {p.workType === 'speech' && (
                <>
                  <Link to={`/admin/projects/${m.id}/prompts`}>
                    <i className="fa-regular fa-list-ol mr-1" /> Prompt pool
                  </Link>
                  <Link to={`/admin/work/speech/${m.uniqueId || m.id}`}>
                    <i className="fa-regular fa-waveform-lines mr-1" /> Review recordings
                  </Link>
                </>
              )}
              {p.workType === 'collection' && m.folders > 0 && (
                <Link to={`/admin/work/collection/${m.uniqueId || m.id}`}>
                  <i className="fa-regular fa-list-check mr-1" /> Review uploads ({m.folders} folders)
                </Link>
              )}
            </span>
          </p>

          <div className="row">
            <StatCard col="col-lg-3 col-6" icon="fa-regular fa-user-plus" title="Applied" value={m.applied || 0} index={0} />
            <StatCard col="col-lg-3 col-6" tone="amber" icon="fa-regular fa-hourglass-half" title="Waiting for a decision" value={m.pending || 0} index={1} />
            <StatCard col="col-lg-3 col-6" tone="green" icon="fa-regular fa-user-check" title="Approved" value={m.approved || 0} index={2} />
            <StatCard
              col="col-lg-3 col-6"
              tone="pink"
              icon="fa-regular fa-tag"
              title="Price"
              value={Number(p.price) || 0}
              format={(n) => (p.price === '' ? '—' : `$${(Math.round(n * 100) / 100).toLocaleString('en-US')}`)}
              note={p.price === '' ? 'not set' : 'per task'}
              index={3}
            />
          </div>

          <div className="row">
            <div className="col-lg-8">
              <Card title="Description">
                {p.shortDescription && <p className="dm-lead-text">{p.shortDescription}</p>}
                {m.html.description ? <div className="ui-admin-html" dangerouslySetInnerHTML={{ __html: m.html.description }} /> : <p className="text-muted mb-0">No description.</p>}
              </Card>
              <Card title="What applicants sign">
                <Doc title="Terms and conditions" html={m.html.terms} />
                <Doc title="Consent form" html={m.html.consent} />
              </Card>
            </div>
            <div className="col-lg-4">
              <Card title="Settings">
                <dl className="dm-settings">
                  <Fact label="Who can apply">
                    {p.allCountries ? 'Everyone' : `${p.countries.length} countr${p.countries.length === 1 ? 'y' : 'ies'}: ${p.countries.slice(0, 6).join(', ')}${p.countries.length > 6 ? '…' : ''}`}
                  </Fact>
                  {p.status === 'test' && <Fact label="Test users">{data.testUserOptions.length ? data.testUserOptions.map((u) => u.label.split(' · ')[0]).join(', ') : 'None'}</Fact>}
                  <Fact label="Qualification test">{m.assessmentName || 'None'}</Fact>
                  <Fact label="Approval">{p.autoApprove ? 'Automatic when they apply (no test)' : 'An admin approves each applicant'}</Fact>
                  <Fact label="Phone check">{p.phoneVerification ? 'Required' : 'No'}</Fact>
                  <Fact label="QC teams">
                    {m.qcTeams?.length ? (
                      m.qcTeams.map((t, i) => (
                        <span key={t.id}>
                          {i > 0 && ', '}
                          <Link to={`/admin/qc-teams/${t.id}/edit`}>{t.name}</Link> <small className="dm-muted">({t.members})</small>
                        </span>
                      ))
                    ) : (
                      <span className="text-muted">None: an admin assigns uploads by hand</span>
                    )}
                  </Fact>
                  <Fact label="Created">{formatDateTime(m.createdAt).slice(0, 11)}</Fact>
                </dl>
              </Card>
              <Card title={`Registration questions (${p.questions.length})`}>
                {p.questions.length ? (
                  <ol className="dm-plain-list">
                    {p.questions.map((q) => (
                      <li key={q.id}>{q.question}</li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-muted mb-0">None.</p>
                )}
              </Card>
              {p.workType === 'speech' && (
                <Card title="Speech">
                  <ul className="dm-plain-list mb-0">
                    <li>
                      {p.perParticipant} prompt{p.perParticipant === 1 ? '' : 's'} per participant at a time
                      <small className="dm-muted d-block">
                        One shared pool, every prompt to one person · {p.maxAccepted ? `at most ${p.maxAccepted.toLocaleString('en-US')} accepted each` : 'no limit on accepted prompts'}
                      </small>
                    </li>
                    <li>
                      Mono WAV at {(p.sampleRate / 1000).toLocaleString('en-US')} kHz
                      <small className="dm-muted d-block">
                        {p.minSeconds ? `At least ${p.minSeconds} s` : 'No minimum length'} · {p.maxSeconds ? `at most ${p.maxSeconds} s` : 'no maximum length'}
                      </small>
                    </li>
                    <li>
                      {p.price ? `${usd(p.price)} per accepted ${p.payUnit === 'hour' ? 'hour' : 'minute'}` : 'No price set'}
                      <small className="dm-muted d-block">Paid for accepted audio time</small>
                    </li>
                  </ul>
                  <span className="d-flex flex-wrap mt-3" style={{ gap: 8 }}>
                    <Link className="btn btn-light btn-sm" to={`/admin/projects/${m.id}/prompts`}>
                      <i className="fa-regular fa-list-ol mr-1" /> Prompt pool
                    </Link>
                    <Link className="btn btn-light btn-sm" to={`/admin/work/speech/${m.uniqueId || m.id}`}>
                      <i className="fa-regular fa-waveform-lines mr-1" /> Review recordings
                    </Link>
                  </span>
                </Card>
              )}
              {p.workType === 'collection' && (
                <Card title="Folders">
                  <ul className="dm-plain-list mb-3">
                    <li>
                      {p.startSets ? `Each worker starts with ${p.startSets} set${p.startSets === 1 ? '' : 's'}` : 'Workers create their own sets'}
                      <small className="dm-muted d-block">
                        {p.workerSets ? `Workers can create more${p.maxSets ? `, up to ${p.maxSets} in total` : ''}` : 'Workers can’t create more sets'} ·{' '}
                        {p.payUnit === 'file' ? 'paid per accepted file' : 'paid per set'}
                      </small>
                    </li>
                    <li>
                      {p.workerSubfolders ? 'Workers can add their own sub-folders' : 'Sub-folders are fixed'}
                      {p.workerSubfolders && p.maxSubfolders > 0 && <small className="dm-muted d-block">Up to {p.maxSubfolders} per set</small>}
                    </li>
                  </ul>
                  <h4 className="dm-form-subtitle fs-14">Sub-folders in every set ({p.folders.length})</h4>
                  {p.folders.length ? (
                    <ul className="dm-plain-list">
                      {p.folders.map((f) => (
                        <li key={f.key}>
                          {f.name}
                          <small className="dm-muted d-block">
                            {f.media.join(' + ')} · {f.minFiles || 0}–{f.maxFiles || '∞'} files
                            {p.payUnit === 'file' && ` · ${f.price != null ? usd(f.price) : 'project price'} per file`}
                          </small>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-muted mb-0">None: each set is a plain folder of files.</p>
                  )}
                </Card>
              )}
            </div>
          </div>

          <Applicants projectId={m.id} onDecided={reload} />
          <WorkerRates projectId={m.id} />
        </>
      )}
    </>
  );
}

function Fact({ label, children }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Doc({ title, html }) {
  if (!html) {
    return (
      <p className="dm-muted fs-13">
        <strong>{title}:</strong> none.
      </p>
    );
  }
  return (
    <details className="dm-doc-details">
      <summary>{title}</summary>
      <div className="dm-terms ui-admin-html" dangerouslySetInnerHTML={{ __html: html }} />
    </details>
  );
}

function Applicants({ projectId, onDecided }) {
  const { user: me } = useAuth();
  const [review, setReview] = useState(null);
  const fetcher = useCallback((params) => api.get('/admin/project-permissions', { params: { ...params, projectId } }).then((r) => r.data), [projectId]);
  const table = useServerTable(fetcher, { sort: 'createdAt', dir: 'desc', status: '' });
  const status = table.query.status || '';

  const columns = [
    {
      key: 'user',
      label: 'Applicant',
      render: (a) =>
        a.user ? (
          <button type="button" className="dm-user-cell dm-cell-btn" onClick={() => setReview(a.id)}>
            <Avatar user={a.user} size={34} />
            <span>
              <strong>{a.user.name || '—'}</strong>
              <small>{a.user.email}</small>
            </span>
          </button>
        ) : (
          <span className="text-muted">Deleted user</span>
        ),
    },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      render: (a) => {
        const s = String(a.status).toLowerCase();
        return (
          <span>
            <StatusPill value={s}>{APP_LABEL[s] || a.status}</StatusPill>
            {a.rejectReason && <small className="dm-muted d-block mt-1 dm-reason">{a.rejectReason}</small>}
          </span>
        );
      },
    },
    { key: 'createdAt', label: 'Applied On', sortable: true, render: (a) => formatDateTime(a.createdAt, me?.timezone) },
    {
      key: 'documents',
      label: 'Signed',
      render: (a) => (
        <span className="dm-signed">
          <span className={a.documents.contract ? 'on' : ''} title={a.documents.contract ? 'Contract signed' : 'No signed contract'}>
            <i className={`fa-solid ${a.documents.contract ? 'fa-circle-check' : 'fa-circle-minus'}`} aria-hidden="true" /> Contract
          </span>
          <span className={a.documents.consent ? 'on' : ''} title={a.documents.consent ? 'Consent form signed' : 'No signed consent form'}>
            <i className={`fa-solid ${a.documents.consent ? 'fa-circle-check' : 'fa-circle-minus'}`} aria-hidden="true" /> Consent
          </span>
        </span>
      ),
    },
    { key: 'readAt', label: 'Decided', sortable: true, render: (a) => (a.respondedAt ? formatDateTime(a.respondedAt, me?.timezone) : '—') },
    {
      key: 'actions',
      label: <span className="sr-only">Actions</span>,
      render: (a) =>
        a.user ? (
          <button type="button" className="dm-decide" onClick={() => setReview(a.id)}>
            <i className="fa-regular fa-eye" aria-hidden="true" /> Review
          </button>
        ) : null,
    },
  ];

  return (
    <Card title="Applicants" id="applicants" className="overflow-hidden">
      <DataTable
        {...table.tableProps}
        columns={columns}
        toolbar={
          <SegmentedControl label="Status" value={status} onChange={(v) => table.tableProps.onQueryChange({ status: v })} options={APP_FILTERS} />
        }
        empty={{ icon: 'fa-regular fa-user-plus', text: status || table.query.q ? 'No applicants match' : 'Nobody has applied yet' }}
      />
      <ApplicationReview
        key={review || 'none'}
        id={review}
        onClose={() => setReview(null)}
        onDecided={() => {
          table.reload();
          onDecided();
        }}
      />
    </Card>
  );
}
