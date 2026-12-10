import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../lib/api.js';
import { categoryIcon, price } from './projectUtils.js';
import { Button, Check, Modal, SignaturePad, SkeletonText, StatusPill, apiErrorMessages } from '../../../components/ui/index.js';

/** Shared pieces of the project pages (legacy user/project/*.blade.php). */

/**
 * Project card (legacy projects.blade.php / index.blade.php cards): type, name, short description,
 * price per task, flags, and the actions passed in.
 */
export function ProjectCard({ project: p, status, actions, index = 0 }) {
  return (
    <article className="dm-project dm-rise" style={{ '--i': index }}>
      <header className="dm-project-head">
        <span className="dm-project-icon" aria-hidden="true">
          <i className={categoryIcon(p.category)} />
        </span>
        <span className="dm-project-type">{p.typeLabel}</span>
        {p.status === 'test' && <StatusPill tone="amber">Test</StatusPill>}
        {status}
      </header>
      <h3 className="dm-project-name">{p.name}</h3>
      {p.shortDescription && <p className="dm-project-desc">{p.shortDescription}</p>}
      <ul className="dm-project-meta">
        {p.price > 0 && (
          <li className="dm-project-price">
            <i className="fa-regular fa-circle-dollar" aria-hidden="true" />
            {price(p.price)} <span>/ per task</span>
          </li>
        )}
        <li>
          <i className="fa-regular fa-clock" aria-hidden="true" />
          Long term
        </li>
        {p.hasAssessment && (
          <li>
            <i className="fa-regular fa-list-check" aria-hidden="true" />
            Qualification test
          </li>
        )}
        {p.hasTerms && (
          <li>
            <i className="fa-regular fa-file-signature" aria-hidden="true" />
            Contract
          </li>
        )}
      </ul>
      {actions && <footer className="dm-project-actions">{actions}</footer>}
    </article>
  );
}

export function ProjectGrid({ children }) {
  return <div className="dm-project-grid">{children}</div>;
}

/**
 * Terms & conditions + drawn signature + "I accept" (legacy termAndConditionModal).
 * mode 'apply' posts to /apply, 'sign' to /sign (the "Sign e-docs" step), 'consent' to the work area's consent form.
 * apply / sign show the contract and the project's consent form together (one signature, a tick box for each); the
 * work-area 'consent' mode is the fallback for people who applied before consent moved to apply time.
 * onDone(responseData).
 */
const MODES = {
  apply: { title: 'Terms and Conditions', submit: 'Sign and apply', accept: 'I accept the terms and conditions.', read: 'agreement' },
  sign: { title: 'Sign e-docs', submit: 'Sign documents', accept: 'I accept the terms and conditions.', read: 'agreement' },
  consent: { title: 'Consent form', submit: 'Sign consent form', accept: 'I have read and agree to the consent form.', read: 'consent form' },
};
// the consent form lives in the module's work area (Collection, Read Aloud)
const consentUrl = (project) => `/account/work/${project.workType === 'read-aloud' ? 'read-aloud' : 'collection'}/${encodeURIComponent(project.uniqueId)}/consent`;
const docUrl = (mode, uniqueId, project) =>
  mode === 'consent'
    ? consentUrl(project)
    : `/account/projects/${encodeURIComponent(uniqueId)}/terms${mode === 'sign' ? '?for=sign' : ''}`;
const postUrl = (mode, uniqueId, project) =>
  mode === 'consent' ? consentUrl(project) : `/account/projects/${encodeURIComponent(uniqueId)}/${mode === 'sign' ? 'sign' : 'apply'}`;

export function SignTermsDialog({ open, project, mode = 'apply', onClose, onDone }) {
  const text = MODES[mode] || MODES.apply;
  const [terms, setTerms] = useState({ id: null, html: '', consentHtml: '', error: '' });
  const [signature, setSignature] = useState(null);
  const [accept, setAccept] = useState(false);
  const [acceptConsent, setAcceptConsent] = useState(false);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const uniqueId = project?.uniqueId;
  const workType = project?.workType;
  useEffect(() => {
    if (!open || !uniqueId) return undefined;
    let alive = true;
    api
      .get(docUrl(mode, uniqueId, { uniqueId, workType }))
      .then((r) => alive && setTerms({ id: uniqueId, html: r.data.html || '', consentHtml: mode === 'consent' ? '' : r.data.consentHtml || '', error: '' }))
      .catch((err) => alive && setTerms({ id: uniqueId, html: '', consentHtml: '', error: apiErrorMessages(err)[0] }));
    return () => {
      alive = false;
    };
  }, [open, uniqueId, workType, mode]);

  const loaded = terms.id === uniqueId;

  const submit = async () => {
    const e = {};
    if (!signature) e.signature = 'Please sign in the box.';
    if (terms.html && !accept) e.accept = mode === 'consent' ? 'Please accept the consent form.' : 'Please accept the terms and conditions.';
    if (terms.consentHtml && !acceptConsent) e.acceptConsent = 'Please accept the consent form.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const { data } = await api.post(postUrl(mode, uniqueId, project), { accept, acceptConsent, signature });
      onDone?.(data);
    } catch (err) {
      const fields = err.response?.data?.errors || {};
      setErrors({
        signature: fields.signature?.[0],
        accept: fields.accept?.[0],
        acceptConsent: fields.acceptConsent?.[0],
        form: fields.signature || fields.accept || fields.acceptConsent ? '' : apiErrorMessages(err)[0],
      });
      if (err.response?.status === 409) onDone?.(err.response.data);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={mode !== 'consent' && terms.html && terms.consentHtml ? 'Sign the agreement and consent form' : mode !== 'consent' && terms.consentHtml && !terms.html ? 'Consent form' : text.title}
      size="lg"
      closeOnBackdrop={false}
      footer={
        <>
          <Button variant="cancel" onClick={onClose} disabled={busy}>
            Close
          </Button>
          <Button onClick={submit} loading={busy} loadingText="Submitting…" icon="fa-solid fa-signature" disabled={!loaded || Boolean(terms.error)}>
            {text.submit}
          </Button>
        </>
      }
    >
      <p className="dm-muted mb-3">
        Read the {terms.html && terms.consentHtml ? 'agreement and the consent form' : terms.consentHtml ? 'consent form' : text.read} for <strong>{project?.name}</strong>, draw your
        signature and accept {terms.html && terms.consentHtml ? 'both' : 'it'}.
      </p>
      {!loaded ? (
        <div className="dm-terms">
          <SkeletonText lines={8} />
        </div>
      ) : terms.error ? (
        <p className="text-danger">{terms.error}</p>
      ) : (
        <>
          {terms.html && (
            <>
              {terms.consentHtml && <h3 className="dm-sign-doc-title">Terms and conditions</h3>}
              <div className="dm-terms" tabIndex={0} aria-label={text.title}>
                <div className="ui-admin-html" dangerouslySetInnerHTML={{ __html: terms.html }} />
              </div>
            </>
          )}
          {terms.consentHtml && (
            <>
              <h3 className="dm-sign-doc-title">Consent form</h3>
              <div className="dm-terms" tabIndex={0} aria-label="Consent form">
                <div className="ui-admin-html" dangerouslySetInnerHTML={{ __html: terms.consentHtml }} />
              </div>
            </>
          )}
        </>
      )}
      <div className="mt-4">
        <SignaturePad onChange={setSignature} invalid={Boolean(errors.signature)} />
        {errors.signature && <div className="invalid-feedback d-block">{errors.signature}</div>}
      </div>
      {(!loaded || terms.html) && (
        <div className="mt-3">
          <Check id="accept-terms" checked={accept} onChange={(v) => (setAccept(v), setErrors((e) => ({ ...e, accept: undefined })))} label={text.accept} />
          {errors.accept && <div className="invalid-feedback d-block">{errors.accept}</div>}
        </div>
      )}
      {terms.consentHtml && (
        <div className="mt-2">
          <Check id="accept-consent" checked={acceptConsent} onChange={(v) => (setAcceptConsent(v), setErrors((e) => ({ ...e, acceptConsent: undefined })))} label="I have read and agree to the consent form." />
          {errors.acceptConsent && <div className="invalid-feedback d-block">{errors.acceptConsent}</div>}
        </div>
      )}
      {errors.form && <div className="alert alert-danger mt-3 mb-0">{errors.form}</div>}
    </Modal>
  );
}

/** "Start the qualification test now?" (legacy exampleModal with Try Later / Start). */
export function AssessmentPrompt({ open, name, to, laterTo, onClose }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Qualification test"
      footer={
        <>
          <Button variant="cancel" to={laterTo}>
            Try later
          </Button>
          <Button to={to} icon="fa-solid fa-play">
            Start now
          </Button>
        </>
      }
    >
      <div className="dm-prompt">
        <span className="dm-prompt-icon" aria-hidden="true">
          <i className="fa-regular fa-list-check" />
        </span>
        <div>
          <h4>Your application is in</h4>
          <p className="mb-0">
            This project needs the <strong>{name}</strong> test. You can start it now, or later from the project's steps page or{' '}
            <Link to="/account/evaluation-assessment">Evaluation</Link>.
          </p>
        </div>
      </div>
    </Modal>
  );
}
