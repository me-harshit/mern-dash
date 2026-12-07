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
 * onDone(responseData).
 */
const MODES = {
  apply: { title: 'Terms and Conditions', submit: 'Sign and apply', accept: 'I accept the terms and conditions.', read: 'agreement' },
  sign: { title: 'Sign e-docs', submit: 'Sign documents', accept: 'I accept the terms and conditions.', read: 'agreement' },
  consent: { title: 'Consent form', submit: 'Sign consent form', accept: 'I have read and agree to the consent form.', read: 'consent form' },
};
const docUrl = (mode, uniqueId) =>
  mode === 'consent' ? `/account/work/collection/${encodeURIComponent(uniqueId)}/consent` : `/account/projects/${encodeURIComponent(uniqueId)}/terms`;
const postUrl = (mode, uniqueId) =>
  mode === 'consent' ? `/account/work/collection/${encodeURIComponent(uniqueId)}/consent` : `/account/projects/${encodeURIComponent(uniqueId)}/${mode === 'sign' ? 'sign' : 'apply'}`;

export function SignTermsDialog({ open, project, mode = 'apply', onClose, onDone }) {
  const text = MODES[mode] || MODES.apply;
  const [terms, setTerms] = useState({ id: null, html: '', error: '' });
  const [signature, setSignature] = useState(null);
  const [accept, setAccept] = useState(false);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const uniqueId = project?.uniqueId;
  useEffect(() => {
    if (!open || !uniqueId) return undefined;
    let alive = true;
    api
      .get(docUrl(mode, uniqueId))
      .then((r) => alive && setTerms({ id: uniqueId, html: r.data.html, error: '' }))
      .catch((err) => alive && setTerms({ id: uniqueId, html: '', error: apiErrorMessages(err)[0] }));
    return () => {
      alive = false;
    };
  }, [open, uniqueId, mode]);

  const loaded = terms.id === uniqueId;

  const submit = async () => {
    const e = {};
    if (!signature) e.signature = 'Please sign in the box.';
    if (!accept) e.accept = mode === 'consent' ? 'Please accept the consent form.' : 'Please accept the terms and conditions.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const { data } = await api.post(postUrl(mode, uniqueId), { accept, signature });
      onDone?.(data);
    } catch (err) {
      const fields = err.response?.data?.errors || {};
      setErrors({ signature: fields.signature?.[0], accept: fields.accept?.[0], form: fields.signature || fields.accept ? '' : apiErrorMessages(err)[0] });
      if (err.response?.status === 409) onDone?.(err.response.data);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={text.title}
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
        Read the {text.read} for <strong>{project?.name}</strong>, draw your signature and accept it.
      </p>
      <div className="dm-terms" tabIndex={0} aria-label={text.title}>
        {!loaded ? <SkeletonText lines={8} /> : terms.error ? <p className="text-danger mb-0">{terms.error}</p> : <div className="ui-admin-html" dangerouslySetInnerHTML={{ __html: terms.html }} />}
      </div>
      <div className="mt-4">
        <SignaturePad onChange={setSignature} invalid={Boolean(errors.signature)} />
        {errors.signature && <div className="invalid-feedback d-block">{errors.signature}</div>}
      </div>
      <div className="mt-3">
        <Check id="accept-terms" checked={accept} onChange={setAccept} label={text.accept} />
        {errors.accept && <div className="invalid-feedback d-block">{errors.accept}</div>}
      </div>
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
