import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useNavData } from '../../../layouts/AppLayout.jsx';
import { DetailView, EmptyState, StatusPill, formatDateTime, ucfirst } from '../../../components/ui/index.js';

/**
 * /account/notification/:id — port of legacy user/notification/show.blade.php. Opening it marks it read.
 * The message is HTML written by an admin; the server sanitizes it before sending.
 */
export default function NotificationView() {
  const { id } = useParams();
  const { user } = useAuth();
  const { reloadNav } = useNavData();
  const [state, setState] = useState({ id: null, notification: null, error: null });

  useEffect(() => {
    let alive = true;
    api
      .get(`/account/notifications/${id}`)
      .then((r) => {
        if (!alive) return;
        setState({ id, notification: r.data.notification, error: null });
        reloadNav(); // it was just marked read → badge / dropdown count
      })
      .catch((err) => alive && setState({ id, notification: null, error: err.response?.status === 404 ? 'not-found' : 'failed' }));
    return () => {
      alive = false;
    };
  }, [id, reloadNav]);

  const loading = state.id !== id;
  const n = state.notification;
  const tz = user?.timezone;

  return (
    <>
      <PageHeader
        title="View Notification"
        icon="fa-solid fa-message-exclamation"
        crumbs={[{ label: 'Notifications', to: '/account/notification' }, { label: 'View Notification' }]}
      />

      <DetailView
        loading={loading}
        error={
          state.error && (
            <EmptyState
              icon="fa-solid fa-bell-slash"
              title={state.error === 'not-found' ? 'Notification not found' : 'Could not load this notification'}
              text={state.error === 'not-found' ? 'It may have been deleted.' : 'Please try again.'}
            />
          )
        }
        eyebrow="Notification"
        id={n ? n.legacyId || n.id : null}
        title={n?.subject}
        status={n && <StatusPill value={n.type} />}
        fields={
          n
            ? [
                { icon: 'fa-solid fa-hand-pointer', label: 'User action', value: n.action },
                { icon: 'fa-solid fa-user-shield', label: 'Sender', value: ucfirst(n.sender) },
                { icon: 'fa-solid fa-calendar', label: 'Received on', value: formatDateTime(n.createdAt, tz) },
                { icon: 'fa-solid fa-envelope-open', label: 'Read on', value: formatDateTime(n.readAt, tz) },
              ]
            : []
        }
        sections={
          n
            ? [
                // sanitized server-side (sanitize-html allowlist)
                { label: 'Message', body: <div className="dm-richtext" dangerouslySetInnerHTML={{ __html: n.message }} /> },
              ]
            : []
        }
        back={{ to: '/account/notification', label: 'Back to notifications' }}
      />
    </>
  );
}

