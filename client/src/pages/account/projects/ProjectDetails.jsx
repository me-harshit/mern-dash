import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { Button, ConfirmDialog, EmptyState, SkeletonText, StatusPill, apiErrorMessages, useToast } from '../../../components/ui/index.js';
import { AssessmentPrompt, SignTermsDialog } from './common.jsx';
import { categoryIcon, price } from './projectUtils.js';

/**
 * /account/project-details/:uniqueId — port of legacy user/project/show.blade.php.
 * Apply: projects with terms open the contract to sign (signature pad), others ask for a confirmation.
 * After applying the server says where to go next (registration questions, the qualification test, or the
 * steps page); a qualification test is offered in a "Start now / Try later" prompt like legacy.
 * Arriving with state { apply: true } (the Apply button on the category page) opens the apply flow directly.
 */
export default function ProjectDetails() {
  const { uniqueId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const [state, setState] = useState({ key: null, data: null, error: null });
  const [dialog, setDialog] = useState(null); // 'terms' | 'confirm' | { assessment, to }
  const [busy, setBusy] = useState(false);
  const autoOpened = useRef(false);

  useEffect(() => {
    let alive = true;
    api
      .get(`/account/projects/${encodeURIComponent(uniqueId)}`)
      .then((r) => alive && setState({ key: uniqueId, data: r.data, error: null }))
      .catch((err) => alive && setState({ key: uniqueId, data: null, error: apiErrorMessages(err)[0] }));
    return () => {
      alive = false;
    };
  }, [uniqueId]);

  const loading = state.key !== uniqueId;
  const { data, error } = state;
  const p = data?.project;
  const stepsUrl = `/account/application-steps/${uniqueId}`;

  const signs = Boolean(p?.hasTerms || p?.hasConsent); // contract and / or consent form to sign when applying
  const startApply = useCallback(() => setDialog(signs ? 'terms' : 'confirm'), [signs]);

  useEffect(() => {
    if (!autoOpened.current && location.state?.apply && data?.canApply) {
      autoOpened.current = true;
      startApply();
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, data?.canApply, startApply, navigate]);

  const afterApply = (res) => {
    if (res?.approved) toast.success(res.message);
    else if (res?.message) toast.success(res.message);
    else if (res?.error) toast.error(res.error);
    const next = res?.next;
    if (next?.assessment) setDialog({ assessment: next.assessment, to: next.to });
    else navigate(next?.to || stepsUrl);
  };

  const applyWithoutTerms = async () => {
    setBusy(true);
    try {
      const { data: res } = await api.post(`/account/projects/${encodeURIComponent(uniqueId)}/apply`, {});
      afterApply(res);
    } catch (err) {
      if (err.response?.status === 409) afterApply(err.response.data);
      else toast.error(apiErrorMessages(err)[0]);
      setDialog(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Project"
        icon="fa-regular fa-layer-group"
        crumbs={[{ label: 'Projects', to: '/account/projects' }, ...(p?.category ? [{ label: p.typeLabel, to: `/account/${p.category}/projects` }] : []), { label: p?.name || 'Details' }]}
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
              title="Project not available"
              text={error}
              action={
                <Button size="sm" to="/account/projects">
                  Back to projects
                </Button>
              }
            />
          </div>
        </div>
      )}

      {!loading && p && (
        <div className="row">
          <div className="col-xl-8 col-lg-7">
            <div className="card border-0 dm-detail-card ui-fade">
              <header className="dm-project-hero">
                <span className="dm-project-icon dm-project-icon-lg" aria-hidden="true">
                  <i className={categoryIcon(p.category)} />
                </span>
                <div className="dm-project-hero-text">
                  <div className="dm-detail-eyebrow">
                    {p.typeLabel}
                    {p.status === 'test' && <StatusPill tone="amber">Test</StatusPill>}
                  </div>
                  <h2 className="dm-detail-title">{p.name}</h2>
                  {p.shortDescription && <p className="dm-muted mb-0">{p.shortDescription}</p>}
                </div>
              </header>
              <div className="dm-detail-section">
                <h3>
                  <i className="fa-regular fa-file-lines mr-2" aria-hidden="true" />
                  Details
                </h3>
                {p.description ? (
                  <div className="dm-detail-body ui-admin-html" dangerouslySetInnerHTML={{ __html: p.description }} />
                ) : (
                  <p className="dm-muted mb-0">No further details for this project.</p>
                )}
              </div>
              {data.remarks.length > 0 && (
                <div className="dm-detail-section">
                  <h3>
                    <i className="fa-regular fa-lightbulb mr-2" aria-hidden="true" />
                    Good to know
                  </h3>
                  <ul className="dm-remarks dm-detail-body">
                    {data.remarks.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <div className="col-xl-4 col-lg-5">
            <aside className="card border-0 dm-apply-card ui-fade">
              <div className="dm-apply-price">
                {p.price > 0 ? (
                  <>
                    <strong>{price(p.price)}</strong>
                    <span>per task</span>
                  </>
                ) : (
                  <span>Paid per task</span>
                )}
              </div>
              <ol className="dm-apply-steps">
                <li>
                  <i className="fa-regular fa-paper-plane" aria-hidden="true" />
                  <span>Apply{p.hasTerms && p.hasConsent ? ' and sign the contract and consent form' : p.hasTerms ? ' and sign the contract' : p.hasConsent ? ' and sign the consent form' : ''}</span>
                </li>
                {data.assessment && (
                  <li>
                    <i className="fa-regular fa-list-check" aria-hidden="true" />
                    <span>
                      Pass the <strong>{data.assessment.name}</strong> test
                    </span>
                  </li>
                )}
                <li>
                  <i className="fa-regular fa-user-check" aria-hidden="true" />
                  Get approved by the team
                </li>
                <li>
                  <i className="fa-regular fa-rocket-launch" aria-hidden="true" />
                  Start working, paid per task
                </li>
              </ol>

              {data.application ? (
                <div className="dm-apply-status">
                  <StatusPill value={data.application.approved ? 'approved' : data.application.status} dot>
                    {data.application.approved ? 'Approved' : data.application.status === 'pending' ? 'Application pending' : data.application.status}
                  </StatusPill>
                  <Button to={stepsUrl} icon="fa-solid fa-list-check" className="w-100 mt-3">
                    View your steps
                  </Button>
                </div>
              ) : data.canApply ? (
                <Button onClick={startApply} icon={signs ? 'fa-solid fa-signature' : 'fa-solid fa-paper-plane'} className="w-100">
                  Apply
                </Button>
              ) : (
                <p className="dm-muted mb-0">This project isn't open for applications right now.</p>
              )}
              <Button variant="cancel" to={p.category ? `/account/${p.category}/projects` : '/account/projects'} icon="fa-solid fa-arrow-left" className="w-100 mt-2">
                Return
              </Button>
            </aside>
          </div>
        </div>
      )}

      <SignTermsDialog open={dialog === 'terms'} project={p} onClose={() => setDialog(null)} onDone={afterApply} />
      <ConfirmDialog
        open={dialog === 'confirm'}
        title="Apply to this project?"
        message={`You're applying to ${p?.name || 'this project'}. You can follow your application on the project's steps page.`}
        confirmText="Apply"
        loading={busy}
        onConfirm={applyWithoutTerms}
        onCancel={() => setDialog(null)}
      />
      <AssessmentPrompt
        open={Boolean(dialog?.assessment)}
        name={dialog?.assessment}
        to={dialog?.to}
        laterTo={stepsUrl}
        onClose={() => navigate(stepsUrl)}
      />
    </>
  );
}
