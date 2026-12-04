import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useNavData } from '../../../layouts/AppLayout.jsx';
import { Button, Card, EmptyState, SkeletonText, formatDateTime, ucfirst } from '../../../components/ui/index.js';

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

      <div className="row">
        <div className="col-lg-6 col-md-6 col-xm-12">
          <Card
            className="overflow-hidden border-0"
            bodyClassName="pt-5"
            title={
              <>
                Notification ID: <span className="text-info">{n ? n.legacyId || n.id : ''}</span>
              </>
            }
          >
            {loading && <SkeletonText lines={6} />}

            {!loading && state.error && (
              <EmptyState
                image="/img/files/no-notification.png"
                title={state.error === 'not-found' ? 'Notification not found' : 'Could not load this notification'}
                text={state.error === 'not-found' ? 'It may have been deleted.' : 'Please try again.'}
              />
            )}

            {!loading && n && (
              <div className="ui-fade">
                <div className="row">
                  <Field label="Type" col="col-lg-4 col-md-4 col-12" value={n.type} />
                  <Field label="User Action" col="col-lg-4 col-md-4 col-12" value={n.action} />
                  <Field label="Created On" col="col-lg-4 col-md-4 col-12" value={formatDateTime(n.createdAt, tz)} />
                </div>
                <div className="row pt-5">
                  <Field label="Sender" col="col-lg-4 col-md-4 col-12" value={ucfirst(n.sender)} />
                  <Field label="Read On" col="col-lg-4 col-md-4 col-12" value={formatDateTime(n.readAt, tz)} />
                </div>
                <div className="row pt-7">
                  <div className="col-12">
                    <h6 className="font-weight-bold mb-1">Subject: </h6>
                    <p className="fs-14 font-italic text-muted">{n.subject}</p>
                  </div>
                  <div className="col-12 mt-2">
                    <h6 className="font-weight-bold mb-1">Message: </h6>
                    {/* sanitized server-side (sanitize-html allowlist) */}
                    <div className="fs-14 font-italic text-muted" dangerouslySetInnerHTML={{ __html: n.message }} />
                  </div>
                </div>
              </div>
            )}

            <div className="border-0 text-right mb-2 mt-8">
              <Button to="/account/notification">Return</Button>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

function Field({ label, value, col }) {
  return (
    <div className={col}>
      <h6 className="font-weight-bold mb-1">{label}: </h6>
      <span className="fs-14">{value}</span>
    </div>
  );
}
