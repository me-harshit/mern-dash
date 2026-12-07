import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { Button, EmptyState, Modal, SkeletonText, StatusPill, apiErrorMessages, useToast } from '../../../components/ui/index.js';
import { SignTermsDialog } from './common.jsx';
import { categoryIcon, price } from './projectUtils.js';

/**
 * /account/application-steps/:uniqueId — port of legacy user/project/steps.blade.php: the onboarding
 * checklist of one application. Each step comes from the server with a state:
 *   done · todo · review (waiting for the team) · failed · locked (finish the previous step first)
 * Steps: Register (questions) → SmartPhone verification → Qualify (test) → Sign e-docs → Start project.
 */
const ICONS = {
  register: 'fa-regular fa-clipboard-list',
  phone: 'fa-regular fa-mobile',
  qualify: 'fa-regular fa-list-check',
  sign: 'fa-regular fa-file-signature',
  start: 'fa-regular fa-rocket-launch',
};

export default function ProjectSteps() {
  const { uniqueId } = useParams();
  const toast = useToast();
  const [state, setState] = useState({ key: null, data: null, error: null });
  const [signing, setSigning] = useState(false);
  const [contract, setContract] = useState(null); // { html } | 'loading'

  const load = useCallback(() => {
    let alive = true;
    api
      .get(`/account/projects/${encodeURIComponent(uniqueId)}/steps`)
      .then((r) => alive && setState({ key: uniqueId, data: r.data, error: null }))
      .catch((err) => alive && setState({ key: uniqueId, data: null, error: apiErrorMessages(err)[0] }));
    return () => {
      alive = false;
    };
  }, [uniqueId]);
  useEffect(load, [load]);

  const loading = state.key !== uniqueId;
  const { data, error } = state;
  const p = data?.project;
  const done = data?.steps.filter((s) => s.state === 'done').length || 0;
  const total = data?.steps.length || 0;

  const openContract = async () => {
    setContract('loading');
    try {
      const { data: c } = await api.get(`/account/projects/${encodeURIComponent(uniqueId)}/contract`);
      setContract(c);
    } catch (err) {
      setContract(null);
      toast.error(apiErrorMessages(err)[0]);
    }
  };

  const action = (s) => {
    if (s.state === 'locked') return <span className="dm-onboard-note">Finish the previous step</span>;
    switch (s.key) {
      case 'register':
        return s.state === 'done' ? (
          <Button variant="cancel" size="sm" to={`/account/project-registration/${uniqueId}`} icon="fa-regular fa-pen">
            Edit answers
          </Button>
        ) : (
          <Button size="sm" to={`/account/project-registration/${uniqueId}`} icon="fa-solid fa-arrow-right">
            Continue
          </Button>
        );
      case 'qualify': {
        const a = s.assessment;
        const url = `/account/evaluation-assessment-test/${encodeURIComponent(a.randomId)}`;
        if (s.state === 'review') return <span className="dm-onboard-note">Your test is being screened</span>;
        if (s.state === 'failed') return <span className="dm-onboard-note">Not passed this time</span>;
        if (s.state === 'done') return null;
        return (
          <Button size="sm" to={url} icon="fa-solid fa-play">
            {a.status === 'in_progress' ? 'Continue test' : 'Start test'}
          </Button>
        );
      }
      case 'sign':
        return s.state === 'done' ? (
          <Button variant="cancel" size="sm" onClick={openContract} icon="fa-regular fa-file-contract" loading={contract === 'loading'}>
            View signed copy
          </Button>
        ) : (
          <Button size="sm" onClick={() => setSigning(true)} icon="fa-solid fa-signature">
            Sign e-docs
          </Button>
        );
      case 'start':
        if (s.state === 'done' && data.startUrl)
          return (
            <Button size="sm" to={data.startUrl} icon="fa-solid fa-play">
              Start project
            </Button>
          );
        if (s.state === 'failed') return <span className="dm-onboard-note">Application not approved</span>;
        return <span className="dm-onboard-note">Waiting for approval</span>;
      default:
        return null;
    }
  };

  const stateLabel = {
    done: ['green', 'Completed'],
    todo: ['blue', 'To do'],
    review: ['amber', 'In review'],
    failed: ['red', 'Failed'],
    locked: ['blue', 'Locked'],
  };

  return (
    <>
      <PageHeader
        title="Application steps"
        icon="fa-regular fa-list-check"
        crumbs={[{ label: 'Projects', to: '/account/projects?tab=applications' }, { label: p?.name || 'Steps' }]}
        actions={
          p && (
            <Button variant="cancel" to={`/account/project-details/${uniqueId}`} icon="fa-regular fa-file-lines">
              Project details
            </Button>
          )
        }
      />

      {loading && (
        <div className="card border-0">
          <div className="card-body">
            <SkeletonText lines={8} />
          </div>
        </div>
      )}
      {!loading && error && (
        <div className="card border-0">
          <div className="card-body">
            <EmptyState
              title="No application found"
              text={error}
              action={
                <Button size="sm" to={`/account/project-details/${uniqueId}`}>
                  View the project
                </Button>
              }
            />
          </div>
        </div>
      )}

      {!loading && p && (
        <>
          <div className="card border-0 dm-onboard-head ui-fade">
            <span className="dm-project-icon dm-project-icon-lg" aria-hidden="true">
              <i className={categoryIcon(p.category)} />
            </span>
            <div className="dm-onboard-head-text">
              <h2>{p.name}</h2>
              <div className="dm-onboard-tags">
                <StatusPill tone="blue">{p.typeLabel}</StatusPill>
                {p.price > 0 && <StatusPill tone="green">{price(p.price)} / per task</StatusPill>}
                <StatusPill value={data.application.approved ? 'approved' : data.application.status} dot>
                  {data.application.approved ? 'Approved' : data.application.status === 'pending' ? 'Pending' : data.application.status}
                </StatusPill>
              </div>
              {p.shortDescription && <p className="dm-muted mb-0">{p.shortDescription}</p>}
              {String(data.application.status).toLowerCase() === 'failed' && (
                <p className="dm-notice dm-notice-danger mt-2 mb-0" role="status">
                  <strong>Your application was not approved.</strong>
                  {data.application.rejectReason ? <> Reason: {data.application.rejectReason}</> : ' Contact support if you have questions.'}
                </p>
              )}
            </div>
            <div className="dm-onboard-progress" aria-label={`${done} of ${total} steps completed`}>
              <strong>
                {done}/{total}
              </strong>
              <span>steps done</span>
              <span className="dm-stepper-bar">
                <span style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
              </span>
            </div>
          </div>

          <ol className="dm-onboard">
            {data.steps.map((s, i) => {
              const [tone, label] = stateLabel[s.state] || stateLabel.todo;
              return (
                <li key={s.key} className={`dm-onboard-item dm-rise dm-onboard-${s.state}`} style={{ '--i': i }}>
                  <span className="dm-onboard-marker" aria-hidden="true">
                    {s.state === 'done' ? <i className="fa-solid fa-check" /> : s.state === 'locked' ? <i className="fa-solid fa-lock" /> : <i className={ICONS[s.key]} />}
                  </span>
                  <div className="dm-onboard-body">
                    <div className="dm-onboard-top">
                      <h3>
                        <span className="dm-onboard-no">Step {i + 1}</span>
                        {s.title}
                      </h3>
                      <StatusPill tone={tone} dot={s.state !== 'locked'}>
                        {label}
                        {s.progress && s.state !== 'done' ? ` · ${s.progress}` : ''}
                      </StatusPill>
                    </div>
                    <p>{s.text}</p>
                    {s.key === 'qualify' && <p className="dm-onboard-sub">Test: {s.assessment.name}</p>}
                    <div className="dm-onboard-action">{action(s)}</div>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}

      <SignTermsDialog
        open={signing}
        project={p}
        mode="sign"
        onClose={() => setSigning(false)}
        onDone={(res) => {
          setSigning(false);
          if (res?.message) toast.success(res.message);
          load();
        }}
      />
      <Modal open={Boolean(contract && contract !== 'loading')} onClose={() => setContract(null)} title="Your signed documents" size="lg">
        <div className="dm-terms dm-terms-tall">
          <div className="ui-admin-html" dangerouslySetInnerHTML={{ __html: contract?.html || '' }} />
        </div>
      </Modal>
    </>
  );
}
