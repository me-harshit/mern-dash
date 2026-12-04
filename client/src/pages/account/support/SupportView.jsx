import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { DetailView, EmptyState, StatusPill, formatDateTime, ucfirst } from '../../../components/ui/index.js';

/** /account/support/:ticketId/show — port of legacy user/support/show.blade.php (legacy URL kept for email links). */
export default function SupportView() {
  const { ticketId } = useParams();
  const { user } = useAuth();
  const [state, setState] = useState({ ticketId: null, ticket: null, error: null });

  useEffect(() => {
    let alive = true;
    api
      .get(`/account/support/${encodeURIComponent(ticketId)}`)
      .then((r) => alive && setState({ ticketId, ticket: r.data.ticket, error: null }))
      .catch((err) => alive && setState({ ticketId, ticket: null, error: err.response?.status === 404 ? 'not-found' : 'failed' }));
    return () => {
      alive = false;
    };
  }, [ticketId]);

  const loading = state.ticketId !== ticketId;
  const t = state.ticket;
  const tz = user?.timezone;

  return (
    <>
      <PageHeader
        title="Support Request"
        icon="fa-solid fa-messages-question"
        crumbs={[{ label: 'Support Request', to: '/account/support' }, { label: 'Support Request Details' }]}
      />

      <DetailView
        loading={loading}
        error={
          state.error && (
            <EmptyState
              image="/img/files/no-support.png"
              title={state.error === 'not-found' ? 'Support ticket not found' : 'Could not load this support ticket'}
              text={state.error === 'not-found' ? 'It may have been deleted.' : 'Please try again.'}
            />
          )
        }
        eyebrow="Support request"
        id={t?.ticketId}
        title={t?.subject}
        status={t && <StatusPill value={t.status} dot />}
        fields={
          t
            ? [
                { icon: 'fa-solid fa-tag', label: 'Category', value: t.category },
                { icon: 'fa-solid fa-flag', label: 'Priority', value: <StatusPill value={t.priority} /> },
                { icon: 'fa-solid fa-calendar', label: 'Created on', value: formatDateTime(t.createdAt, tz) },
                { icon: 'fa-solid fa-user-check', label: 'Resolved by', value: ucfirst(t.resolvedBy) },
                { icon: 'fa-solid fa-calendar-check', label: 'Resolved on', value: formatDateTime(t.resolvedOn, tz) },
              ]
            : []
        }
        sections={
          t
            ? [
                { label: 'Message', icon: 'fa-solid fa-message', body: t.message, pre: true },
                {
                  label: 'Response',
                  icon: 'fa-solid fa-headset',
                  tone: t.response ? 'reply' : 'waiting',
                  meta: t.response && t.resolvedBy ? `from ${ucfirst(t.resolvedBy)}` : null,
                  body: t.response || (t.status === 'Open' ? 'No response yet. We usually reply within one working day.' : '—'),
                  pre: true,
                },
              ]
            : []
        }
        back={{ to: '/account/support', label: 'Back to support requests' }}
      />
    </>
  );
}
