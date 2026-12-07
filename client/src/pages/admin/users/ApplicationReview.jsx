import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../lib/api.js';
import { Avatar, Button, EmptyState, FormField, Modal, SkeletonText, StatusPill, Textarea, apiErrorMessages, formatDateTime, useToast } from '../../../components/ui/index.js';
import { useAuth } from '../../../context/AuthContext.jsx';

/**
 * One project application, everything the applicant submitted: registration answers, the signed contract and the signed
 * consent form, with Approve / Reject. Reject needs a written reason; the applicant gets it in Dash and by email.
 * Used by the project page's applicants table and by Project Permissions.
 *   <ApplicationReview key={applicationId} id={applicationId} onClose={…} onDecided={reload} startReject />  (key: fresh state per application)
 */
const STATUS_LABEL = { pending: 'Pending', applied: 'Applied', approved: 'Approved', failed: 'Rejected' };

export default function ApplicationReview({ id, onClose, onDecided, startReject = false }) {
  const { user: me } = useAuth();
  const toast = useToast();
  const [res, setRes] = useState(null); // { id, data } | { id, error }
  const [tab, setTab] = useState('answers');
  const [reject, setReject] = useState(startReject ? '' : null); // reason text while the reject form is open
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const state = res && res.id === id ? res : null;
  const a = state?.data;

  useEffect(() => {
    if (!id) return undefined;
    let alive = true;
    api
      .get(`/admin/project-permissions/${id}/review`)
      .then((r) => alive && setRes({ id, data: r.data }))
      .catch((err) => alive && setRes({ id, error: apiErrorMessages(err)[0] || 'This application can’t be opened.' }));
    return () => {
      alive = false;
    };
  }, [id]);

  const decide = async (kind) => {
    if (kind === 'reject' && (reject || '').trim().length < 3) {
      setError('Write why the application is rejected. The applicant will see it.');
      return;
    }
    setBusy(true);
    try {
      const r = await api.post(`/admin/project-permissions/${id}/${kind}`, kind === 'reject' ? { reason: reject.trim() } : {});
      toast.success(r.data.message);
      onDecided?.();
      onClose();
    } catch (err) {
      setError(err.response?.data?.errors?.reason?.[0] || apiErrorMessages(err)[0]);
    } finally {
      setBusy(false);
    }
  };

  const s = String(a?.status || '').toLowerCase();
  const answered = a ? a.answers.filter((x) => x.answer).length : 0;
  const tabs = a
    ? [
        ['answers', 'Answers', a.answers.length ? `${answered}/${a.answers.length}` : null],
        ['contract', 'Contract', a.contract ? 'Signed' : null],
        ['consent', 'Consent form', a.consent ? 'Signed' : null],
      ]
    : [];

  return (
    <Modal
      open={Boolean(id)}
      onClose={busy ? () => {} : onClose}
      title="Application"
      size="lg"
      footer={
        a && (
          <div className="dm-app-foot">
            {reject !== null ? (
              <>
                <Button variant="light" disabled={busy} onClick={() => (setReject(null), setError(''))}>
                  Back
                </Button>
                <Button variant="danger" loading={busy} onClick={() => decide('reject')}>
                  Reject application
                </Button>
              </>
            ) : (
              <>
                {s !== 'failed' && (
                  <Button variant="light" className="dm-btn-danger-soft" icon="fa-solid fa-xmark" disabled={busy} onClick={() => setReject('')}>
                    Reject
                  </Button>
                )}
                {s !== 'approved' && (
                  <Button variant="success" icon="fa-solid fa-check" loading={busy} onClick={() => decide('approve')}>
                    Approve
                  </Button>
                )}
              </>
            )}
          </div>
        )
      }
    >
      {state?.error ? (
        <EmptyState icon="fa-regular fa-file-circle-xmark" title="Not available" text={state.error} />
      ) : !a ? (
        <SkeletonText lines={8} />
      ) : (
        <>
          <div className="dm-app-head">
            <Avatar user={a.user} size={48} />
            <div>
              <strong>{a.user?.name || 'Deleted user'}</strong>
              <span className="dm-muted">{[a.user?.email, a.user?.phone].filter(Boolean).join(' · ')}</span>
              <span className="dm-muted">{[a.user?.city, a.user?.country].filter(Boolean).join(' · ')}</span>
              {a.user && (
                <Link to={`/admin/accounts/${a.user.id}/show`} className="fs-13">
                  View profile
                </Link>
              )}
            </div>
            <dl className="dm-app-meta">
              <div>
                <dt>Status</dt>
                <dd>
                  <StatusPill value={s}>{STATUS_LABEL[s] || a.status}</StatusPill>
                </dd>
              </div>
              <div>
                <dt>Applied</dt>
                <dd>{formatDateTime(a.appliedAt, me?.timezone)}</dd>
              </div>
              {a.respondedAt && (
                <div>
                  <dt>Decided</dt>
                  <dd>{formatDateTime(a.respondedAt, me?.timezone)}</dd>
                </div>
              )}
            </dl>
          </div>
          {s === 'failed' && a.rejectReason && (
            <p className="dm-notice mt-3 mb-0">
              <strong>Rejected{a.rejectedBy ? ` by ${a.rejectedBy}` : ''}:</strong> {a.rejectReason}
            </p>
          )}

          {reject !== null ? (
            <div className="dm-app-reject">
              <FormField label="Why is this application rejected?" required error={error} hint="The applicant sees this in their notification and email.">
                <Textarea rows={4} maxLength={1000} value={reject} autoFocus onChange={(e) => (setReject(e.target.value), setError(''))} placeholder="e.g. The project needs native speakers of Spanish." />
              </FormField>
            </div>
          ) : (
            <>
              <div className="dm-quick dm-quick-scroll mt-4 mb-3" role="tablist" aria-label="Submitted">
                {tabs.map(([k, label, note]) => (
                  <button key={k} type="button" role="tab" aria-selected={tab === k} className={`dm-quick-btn${tab === k ? ' active' : ''}`} onClick={() => setTab(k)}>
                    {label}
                    {note && <span className="dm-quick-count muted">{note}</span>}
                  </button>
                ))}
              </div>
              {tab === 'answers' &&
                (a.answers.length ? (
                  <dl className="dm-app-answers">
                    {a.answers.map((x, i) => (
                      <div key={i}>
                        <dt>{x.question}</dt>
                        <dd>{x.answer || <span className="text-muted">Not answered</span>}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <EmptyState icon="fa-regular fa-list-check" title="No registration questions" text="This project doesn’t ask registration questions." />
                ))}
              {tab === 'contract' &&
                (a.contract ? (
                  <div className="dm-terms ui-admin-html" dangerouslySetInnerHTML={{ __html: a.contract }} />
                ) : (
                  <EmptyState icon="fa-regular fa-file-signature" title="No signed contract" text="The project had no terms when this person applied, or they haven’t signed yet." />
                ))}
              {tab === 'consent' &&
                (a.consent ? (
                  <div className="dm-terms ui-admin-html" dangerouslySetInnerHTML={{ __html: a.consent }} />
                ) : (
                  <EmptyState icon="fa-regular fa-file-signature" title="No signed consent form" text="The project has no consent form, or this person applied before it was signed at apply time." />
                ))}
              {error && <p className="text-danger mt-3 mb-0">{error}</p>}
            </>
          )}
        </>
      )}
    </Modal>
  );
}
