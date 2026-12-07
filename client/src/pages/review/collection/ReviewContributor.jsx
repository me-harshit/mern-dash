import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { Avatar, Button, Card, EmptyState, Skeleton, apiErrorMessages } from '../../../components/ui/index.js';
import FolderTable from './FolderTable.jsx';
import DownloadDialog from './DownloadDialog.jsx';
import { apiUrl, projectUrl } from './reviewUtils.js';

/** One worker's folders in a Collection project (legacy admin user-folder/{project}/{user}, qa coco-folders?user_id=). */
export default function ReviewContributor({ area }) {
  const { projectId, userId } = useParams();
  const [data, setData] = useState(null);
  const [qcUsers, setQcUsers] = useState([]);
  const [error, setError] = useState(null);
  const [version, setVersion] = useState(0);
  const [download, setDownload] = useState(null);

  useEffect(() => {
    let alive = true;
    api.get(apiUrl(area, projectId, `/contributors/${userId}`)).then(
      (r) => alive && setData(r.data),
      (err) => alive && setError(apiErrorMessages(err)[0] || 'This worker has no folders here.')
    );
    return () => {
      alive = false;
    };
  }, [area, projectId, userId, version]);

  useEffect(() => {
    if (area.admin) api.get(apiUrl(area, projectId)).then((r) => setQcUsers(r.data.qcUsers));
  }, [area, projectId]);

  const p = data?.project;
  const u = data?.user;
  const counts = (data?.folders || []).reduce((t, f) => ({ review: t.review + f.counts.review, accepted: t.accepted + f.counts.accepted, rejected: t.rejected + f.counts.rejected, total: t.total + f.counts.total }), { review: 0, accepted: 0, rejected: 0, total: 0 });

  return (
    <>
      <PageHeader
        title={u?.name || 'Worker'}
        icon="fa-regular fa-user"
        crumbs={[area.home, { label: p?.name || '…', to: projectUrl(area, projectId) }, { label: u?.name || 'Worker' }]}
        actions={
          area.admin && u && counts.total > 0 ? (
            <Button variant="light" icon="fa-regular fa-download" onClick={() => setDownload({ userIds: [userId] })}>
              Download all
            </Button>
          ) : null
        }
      />
      <DownloadDialog area={area} projectId={projectId} selection={download} what={`${u?.name || 'this worker'}’s uploads`} onClose={() => setDownload(null)} />
      {error ? (
        <Card>
          <EmptyState icon="fa-regular fa-user-xmark" title="Not available" text={error} />
        </Card>
      ) : !data ? (
        <Skeleton height={300} />
      ) : (
        <>
          <Card>
            <div className="dm-review-person">
              <Avatar user={u} size={52} />
              <div>
                <strong>{u?.name}</strong>
                <span className="dm-muted">
                  {u?.email}
                  {u?.country ? ` · ${u.country}` : ''}
                </span>
                {area.admin && u && (
                  <Link to={`/admin/accounts/${u.id}/show`} className="fs-13">
                    View profile
                  </Link>
                )}
              </div>
              <dl className="dm-review-person-stats">
                <div>
                  <dt>To review</dt>
                  <dd className={counts.review ? 'dm-review-count' : ''}>{counts.review}</dd>
                </div>
                <div>
                  <dt>Accepted</dt>
                  <dd>{counts.accepted}</dd>
                </div>
                <div>
                  <dt>Rejected</dt>
                  <dd>{counts.rejected}</dd>
                </div>
                <div>
                  <dt>Files</dt>
                  <dd>{counts.total}</dd>
                </div>
              </dl>
            </div>
          </Card>
          <Card title="Folders">
            <FolderTable area={area} projectId={projectId} rows={data.folders.map((f) => ({ ...f, user: u }))} qcUsers={qcUsers} showUser={false} onChanged={() => setVersion((v) => v + 1)} />
          </Card>
        </>
      )}
    </>
  );
}
