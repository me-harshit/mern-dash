import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import {
  Avatar,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  FormField,
  SegmentedControl,
  SkeletonText,
  StatusPill,
  Textarea,
  UnsavedChangesPrompt,
  apiErrorMessages,
  formatDateTime,
  ucfirst,
  useToast,
} from '../../../components/ui/index.js';

/**
 * /admin/support/:ticketId/show — legacy admin/support/show.blade.php: the ticket + "Response" form
 * (status Pending / Escalated / Resolved / Declined + response text). A ticket has one response (legacy model);
 * replying again replaces it, so the form starts with the current response.
 */
const STATUSES = ['Pending', 'Escalated', 'Resolved', 'Declined'];
const HINT = {
  Pending: 'Keeps the ticket open — waiting on you or the user.',
  Escalated: 'Keeps the ticket open and flags it for a senior team member.',
  Resolved: 'Closes the ticket as solved. The user is notified.',
  Declined: 'Closes the ticket without a fix. The user is notified.',
};

export default function SupportShow() {
  const { ticketId } = useParams();
  const { user: me } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [res, setRes] = useState({ ticketId: null, data: null, error: null });
  const [form, setForm] = useState({ status: 'Resolved', response: '' });
  const [saved, setSaved] = useState(null);
  const [error, setError] = useState({});
  const [busy, setBusy] = useState(null); // 'save' | 'delete'
  const [confirmDelete, setConfirmDelete] = useState(false);
  const tz = me?.timezone;

  useEffect(() => {
    let alive = true;
    api
      .get(`/admin/support/${encodeURIComponent(ticketId)}`)
      .then((r) => {
        if (!alive) return;
        setRes({ ticketId, data: r.data, error: null });
        const t = r.data.ticket;
        const initial = { status: STATUSES.includes(t.status) ? t.status : 'Resolved', response: t.response || '' };
        setForm(initial);
        setSaved(initial);
      })
      .catch((err) => alive && setRes({ ticketId, data: null, error: err.response?.status === 404 ? 'This support ticket doesn’t exist or was deleted.' : apiErrorMessages(err)[0] }));
    return () => {
      alive = false;
    };
  }, [ticketId]);

  const loading = res.ticketId !== ticketId;
  const data = loading ? null : res.data;
  const t = data?.ticket;
  const u = data?.user;
  const dirty = saved && JSON.stringify(form) !== JSON.stringify(saved);

  const save = async (e) => {
    e.preventDefault();
    setBusy('save');
    setError({});
    try {
      const r = await api.put(`/admin/support/${t.ticketId}`, form);
      toast.success(r.data.message);
      setSaved(form);
      setRes((s) => ({
        ...s,
        data: { ...s.data, ticket: { ...s.data.ticket, status: form.status, response: form.response, resolvedOn: r.data.resolvedOn, resolvedBy: r.data.resolvedOn ? me.name : '' } },
      }));
    } catch (err) {
      setError(Object.fromEntries(Object.entries(err.response?.data?.errors || {}).map(([k, v]) => [k, v[0]])));
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy('delete');
    try {
      const r = await api.post('/admin/support/delete', { ids: [t.id] });
      toast.success(r.data.message);
      setSaved(form); // nothing to keep
      navigate('/admin/support', { replace: true });
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
      setBusy(null);
    }
  };

  const crumbs = [{ label: 'Support Requests', to: '/admin/support' }, { label: t ? `#${t.ticketId}` : 'Ticket' }];

  if (res.error && !loading) {
    return (
      <>
        <PageHeader title="Support Ticket" icon="fa-solid fa-headset" crumbs={crumbs} />
        <Card>
          <EmptyState icon="fa-regular fa-headset" text={res.error} action={<Button to="/admin/support">Back to support requests</Button>} />
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={t ? t.subject || 'Support Ticket' : 'Support Ticket'}
        icon="fa-solid fa-headset"
        crumbs={crumbs}
        actions={
          t && (
            <Button variant="light" icon="fa-solid fa-trash-can" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          )
        }
      />
      <div className="row">
        <div className="col-xl-8 col-lg-7">
          <Card title="Conversation">
            {!t ? (
              <SkeletonText lines={8} />
            ) : (
              <div className="dm-thread">
                <Message who={u?.name || 'User'} user={u} when={formatDateTime(t.createdAt, tz)} text={t.message} />
                {t.response ? (
                  <Message
                    staff
                    who={t.resolvedBy ? ucfirst(t.resolvedBy) : 'Support team'}
                    when={t.resolvedOn ? formatDateTime(t.resolvedOn, tz) : formatDateTime(t.updatedAt, tz)}
                    text={t.response}
                  />
                ) : (
                  <p className="dm-thread-empty">
                    <i className="fa-regular fa-clock" aria-hidden="true" /> No response yet.
                  </p>
                )}
              </div>
            )}
          </Card>

          <form onSubmit={save} noValidate>
            <Card title={t?.response ? 'Update response' : 'Respond'}>
              <div className="mb-3">
                <span className="form-label d-block" id="sup-status-label">
                  Status
                </span>
                <div className="dm-tabs-scroll">
                  <SegmentedControl value={form.status} onChange={(v) => setForm((f) => ({ ...f, status: v }))} options={STATUSES} label="Response status" />
                </div>
                <p className="fs-12 text-muted mt-2 mb-0">{HINT[form.status]}</p>
                {error.status && <p className="text-danger fs-12 mb-0">{error.status}</p>}
              </div>
              <FormField label="Response" required error={error.response} hint={t?.response ? 'replaces the current response' : undefined}>
                <Textarea rows={7} value={form.response} onChange={(e) => setForm((f) => ({ ...f, response: e.target.value }))} placeholder="Write your reply to the user…" maxLength={10000} />
              </FormField>
              <div className="d-flex align-items-center flex-wrap" style={{ gap: 10 }}>
                <Button type="submit" icon="fa-solid fa-paper-plane" loading={busy === 'save'} disabled={!t || !form.response.trim() || !dirty}>
                  Save response
                </Button>
                <span className="fs-12 text-muted">The user sees it on their ticket page and gets a notification.</span>
              </div>
            </Card>
          </form>
        </div>

        <div className="col-xl-4 col-lg-5">
          <Card title="Ticket">
            {!t ? (
              <SkeletonText lines={6} />
            ) : (
              <dl className="dm-person-info dm-side-info">
                <div>
                  <dt>Ticket ID</dt>
                  <dd>#{t.ticketId}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>
                    <StatusPill value={t.status} dot />
                  </dd>
                </div>
                <div>
                  <dt>Priority</dt>
                  <dd>{t.priority ? <StatusPill value={t.priority} /> : '—'}</dd>
                </div>
                <div>
                  <dt>Category</dt>
                  <dd>{t.category || '—'}</dd>
                </div>
                <div>
                  <dt>Created</dt>
                  <dd>{formatDateTime(t.createdAt, tz)}</dd>
                </div>
                {t.resolvedOn && (
                  <div>
                    <dt>Closed</dt>
                    <dd>
                      {formatDateTime(t.resolvedOn, tz)}
                      {t.resolvedBy ? ` by ${ucfirst(t.resolvedBy)}` : ''}
                    </dd>
                  </div>
                )}
              </dl>
            )}
          </Card>
          <Card title="Opened by">
            {!data ? (
              <SkeletonText lines={4} />
            ) : !u ? (
              <p className="text-muted fs-13 mb-0">This user no longer exists.</p>
            ) : (
              <>
                <div className="dm-side-user">
                  <Avatar user={u} size={44} />
                  <span>
                    <strong>{u.name}</strong>
                    <small>{u.email}</small>
                  </span>
                </div>
                <dl className="dm-person-info dm-side-info">
                  <div>
                    <dt>Country</dt>
                    <dd>{u.country || '—'}</dd>
                  </div>
                  <div>
                    <dt>Member since</dt>
                    <dd>{formatDateTime(u.createdAt, tz).slice(0, 11)}</dd>
                  </div>
                  <div>
                    <dt>Other tickets</dt>
                    <dd>{u.otherTickets ? <Link to={`/admin/support?status=&q=${encodeURIComponent(u.email)}`}>{u.otherTickets}</Link> : 'None'}</dd>
                  </div>
                </dl>
                <Button variant="light" size="sm" to={`/admin/accounts/${u.id}/show`} icon="fa-solid fa-user">
                  View profile
                </Button>
              </>
            )}
          </Card>
        </div>
      </div>

      <UnsavedChangesPrompt when={Boolean(dirty) && !busy} />
      <ConfirmDialog
        open={confirmDelete}
        title="Delete support ticket"
        message="Delete this ticket permanently? The user won’t see it any more. This can’t be undone."
        confirmText="Delete"
        danger
        loading={busy === 'delete'}
        onConfirm={remove}
        onCancel={() => busy !== 'delete' && setConfirmDelete(false)}
      />
    </>
  );
}

function Message({ who, user, when, text, staff }) {
  return (
    <div className={`dm-msg${staff ? ' is-staff' : ''}`}>
      <span className="dm-msg-avatar">
        {staff ? (
          <span className="dm-msg-staff" aria-hidden="true">
            <i className="fa-solid fa-headset" />
          </span>
        ) : (
          <Avatar user={user} size={36} />
        )}
      </span>
      <div className="dm-msg-body">
        <div className="dm-msg-head">
          <strong>{who}</strong>
          <span>{when}</span>
        </div>
        <div className="dm-msg-text ui-pre-line">{text || '—'}</div>
      </div>
    </div>
  );
}
