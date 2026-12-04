import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { Button, Card, DetailField, EmptyState, SkeletonText, formatDateTime, ucfirst } from '../../../components/ui/index.js';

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

      <div className="row">
        <div className="col-lg-6 col-md-6 col-xm-12">
          <Card
            className="overflow-hidden border-0"
            bodyClassName="pt-5"
            title={
              <>
                Support Request ID: <span className="text-info">{t?.ticketId}</span>
              </>
            }
          >
            {loading && <SkeletonText lines={6} />}

            {!loading && state.error && (
              <EmptyState
                image="/img/files/no-support.png"
                title={state.error === 'not-found' ? 'Support ticket not found' : 'Could not load this support ticket'}
                text={state.error === 'not-found' ? 'It may have been deleted.' : 'Please try again.'}
              />
            )}

            {!loading && t && (
              <div className="ui-fade">
                <div className="row">
                  <DetailField label="Support Category" value={t.category} />
                  <DetailField label="Support Priority" value={t.priority} />
                  <DetailField label="Created On" value={formatDateTime(t.createdAt, tz)} />
                </div>
                <div className="row pt-5">
                  <DetailField label="Status" value={ucfirst(t.status)} />
                  <DetailField label="Resolved By" value={ucfirst(t.resolvedBy)} />
                  <DetailField label="Resolved On" value={formatDateTime(t.resolvedOn, tz)} />
                </div>
                <div className="row pt-7">
                  <DetailField label="Subject" col="col-12">
                    <p className="fs-14 font-italic text-muted">{t.subject}</p>
                  </DetailField>
                  <DetailField label="Message" col="col-12 mt-2">
                    <p className="fs-14 font-italic text-muted ui-pre-line">{t.message}</p>
                  </DetailField>
                  <DetailField label="Response" col="col-12 pt-7">
                    <p className="fs-14 font-italic text-muted ui-pre-line">{t.response || (t.status === 'Open' ? 'No response yet.' : '')}</p>
                  </DetailField>
                </div>
              </div>
            )}

            <div className="border-0 text-right mb-2 mt-8">
              <Button to="/account/support">Return</Button>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
