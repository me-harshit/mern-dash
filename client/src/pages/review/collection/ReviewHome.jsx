import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { Avatar, Button, Card, DataTable, EmptyState, Skeleton, StatCard, apiErrorMessages, formatDateTime, useServerTable, useToast } from '../../../components/ui/index.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import FolderTable from './FolderTable.jsx';
import DownloadDialog from './DownloadDialog.jsx';
import { apiUrl, contributorUrl } from './reviewUtils.js';

/**
 * Review home of one Collection project — admin /admin/work/collection/:projectId, QC /quality-assurance/collection/:projectId.
 * Totals, then two views: Contributors (workers with their files to review; legacy admin.coco.user / qa coco-users) and
 * Folders (every folder in scope with bulk actions; legacy user-folder list / qa coco-folders). QC only sees folders an admin
 * assigned to them.
 */
const TABS = [
  ['contributors', 'Contributors'],
  ['folders', 'Folders'],
];

export default function ReviewHome({ area }) {
  const { projectId } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'folders' ? 'folders' : 'contributors';
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [folders, setFolders] = useState(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    api.get(apiUrl(area, projectId)).then(
      (r) => alive && setData(r.data),
      (err) => alive && setError(apiErrorMessages(err)[0] || 'This project can’t be opened.')
    );
    return () => {
      alive = false;
    };
  }, [area, projectId, version]);

  useEffect(() => {
    if (tab !== 'folders') return undefined;
    let alive = true;
    api.get(apiUrl(area, projectId, '/folders')).then((r) => alive && setFolders(r.data.folders));
    return () => {
      alive = false;
    };
  }, [area, projectId, tab, version]);

  const reload = () => setVersion((v) => v + 1);
  const p = data?.project;
  const t = data?.totals;

  if (error) {
    return (
      <>
        <PageHeader title="Review" crumbs={[area.home, { label: 'Review' }]} />
        <Card>
          <EmptyState icon="fa-regular fa-folder-xmark" title="Not available" text={error} />
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={p ? p.name : 'Review'}
        icon="fa-regular fa-list-check"
        crumbs={[area.home, { label: p?.name || '…' }]}
        actions={
          area.admin && p ? (
            <Link className="btn btn-light" to={`/admin/projects/${p.id}/edit`}>
              <i className="fa-regular fa-pen mr-1" /> Edit project
            </Link>
          ) : null
        }
      />
      {p && (
        <p className="dm-muted fs-13 mt-n2 mb-3">
          {p.typeLabel} · {area.admin ? `${data.contributors} contributor${data.contributors === 1 ? '' : 's'} · ` : ''}
          {data.folders.total} folder{data.folders.total === 1 ? '' : 's'}
          {area.admin ? '' : ' assigned to you'}
        </p>
      )}

      {area.admin && data && <QcTeamsBar data={data} projectId={projectId} onChanged={reload} />}

      <div className="row">
        <StatCard col="col-lg-3 col-sm-6" tone="amber" icon="fa-regular fa-hourglass-half" title="To review" value={t?.review} loading={!t} note={data ? `in ${data.folders.needsReview} folder${data.folders.needsReview === 1 ? '' : 's'}` : null} index={0} />
        <StatCard col="col-lg-3 col-sm-6" tone="green" icon="fa-regular fa-circle-check" title="Accepted" value={t?.accepted} loading={!t} index={1} />
        <StatCard col="col-lg-3 col-sm-6" tone="pink" icon="fa-regular fa-circle-xmark" title="Rejected" value={t?.rejected} loading={!t} index={2} />
        <StatCard col="col-lg-3 col-sm-6" icon="fa-regular fa-files" title="All files" value={t?.total} loading={!t} note={t?.discarded ? `${t.discarded} discarded` : null} index={3} />
      </div>

      <Card>
        <div className="dm-quick dm-quick-scroll mb-3" role="tablist" aria-label="View">
          {TABS.map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} className={`dm-quick-btn${tab === key ? ' active' : ''}`} onClick={() => setParams(key === 'contributors' ? {} : { tab: key }, { replace: true })}>
              {label}
            </button>
          ))}
        </div>
        {tab === 'contributors' ? (
          <Contributors area={area} projectId={projectId} />
        ) : folders ? (
          <FolderTable area={area} projectId={projectId} rows={folders} qcUsers={data?.qcUsers} onChanged={reload} />
        ) : (
          <Skeleton height={240} />
        )}
      </Card>
    </>
  );
}

/** Admin: who reviews this project (its QC teams) and folders still waiting for a reviewer, with "Share out". */
function QcTeamsBar({ data, projectId, onChanged }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const teams = data.qcTeams || [];
  const shareOut = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/admin/work/collection/${projectId}/share-out`);
      toast.success(r.data.message);
      onChanged();
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="dm-qc-bar" role="status">
      <span className="dm-tile dm-tone-blue" aria-hidden="true">
        <i className="fa-regular fa-user-shield" />
      </span>
      <div className="dm-qc-bar-text">
        {teams.length ? (
          <>
            <strong>
              Reviewed by{' '}
              {teams.map((t, i) => (
                <span key={t.id}>
                  {i > 0 && ', '}
                  <Link to={`/admin/qc-teams/${t.id}/edit`}>{t.name}</Link>
                </span>
              ))}
            </strong>
            <small>
              {data.qcMembers} active member{data.qcMembers === 1 ? '' : 's'} · new uploads are shared out automatically
              {data.qcMembers === 0 ? ' once a team has active members' : ''}
            </small>
          </>
        ) : (
          <>
            <strong>No QC team</strong>
            <small>
              Assign folders by hand in the Folders tab, or <Link to={`/admin/projects/${data.project.id}/edit`}>add a QC team</Link> to share
              out uploads automatically.
            </small>
          </>
        )}
      </div>
      {data.waiting > 0 && (
        <div className="dm-qc-bar-act">
          <small>
            {data.waiting} folder{data.waiting === 1 ? '' : 's'} with files to review and no reviewer
          </small>
          {teams.length > 0 && data.qcMembers > 0 && (
            <Button size="sm" loading={busy} icon="fa-solid fa-share-nodes" onClick={shareOut}>
              Share out
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function Contributors({ area, projectId }) {
  const { user: me } = useAuth();
  const fetcher = useCallback((params) => api.get(apiUrl(area, projectId, '/contributors'), { params }).then((r) => r.data), [area, projectId]);
  const table = useServerTable(fetcher, { sort: 'review', dir: 'desc', needs: 'review' });
  const needs = table.query.needs === 'review';
  const [selected, setSelected] = useState([]);
  const [download, setDownload] = useState(null);
  const columns = [
    {
      key: 'name',
      label: 'Worker',
      sortable: true,
      render: (u) => (
        <Link to={contributorUrl(area, projectId, u.id)} className="dm-user-cell">
          <Avatar user={u} size={34} />
          <span>
            <strong>{u.name || '—'}</strong>
            <small>{u.email}</small>
          </span>
        </Link>
      ),
    },
    { key: 'folders', label: 'Folders', className: 'dm-num' },
    { key: 'review', label: 'To review', sortable: true, className: 'dm-num', render: (u) => (u.review ? <strong className="dm-review-count">{u.review}</strong> : <span className="text-muted">0</span>) },
    { key: 'accepted', label: 'Accepted', sortable: true, className: 'dm-num' },
    { key: 'rejected', label: 'Rejected', className: 'dm-num' },
    { key: 'total', label: 'Files', sortable: true, className: 'dm-num' },
    { key: 'last', label: 'Last upload', sortable: true, render: (u) => (u.last ? formatDateTime(u.last, me?.timezone) : '—') },
  ];
  return (
    <>
    <DataTable
      {...table.tableProps}
      columns={columns}
      {...(area.admin
        ? {
            selectable: true,
            selected,
            onSelectedChange: setSelected,
            bulkActions: (
              <Button size="sm" icon="fa-regular fa-download" onClick={() => setDownload({ userIds: selected })}>
                Download
              </Button>
            ),
          }
        : {})}
      toolbar={
        <div className="dm-quick" role="tablist" aria-label="Show">
          {[
            [true, 'Needs review'],
            [false, 'Everyone'],
          ].map(([v, label]) => (
            <button key={label} type="button" role="tab" aria-selected={needs === v} className={`dm-quick-btn${needs === v ? ' active' : ''}`} onClick={() => table.tableProps.onQueryChange({ needs: v ? 'review' : '' })}>
              {label}
            </button>
          ))}
        </div>
      }
      empty={{ icon: 'fa-regular fa-user-check', text: needs ? 'Nothing left to review' : table.query.q ? 'No workers match your search' : 'No uploads yet' }}
    />
    <DownloadDialog area={area} projectId={projectId} selection={download} what={`${download?.userIds.length} worker${download?.userIds.length === 1 ? '' : 's'}`} onClose={() => setDownload(null)} />
    </>
  );
}
