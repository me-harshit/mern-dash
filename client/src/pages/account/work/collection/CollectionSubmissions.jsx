import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import PageHeader from '../../../../components/PageHeader.jsx';
import { api } from '../../../../lib/api.js';
import { Button, Card, DataTable, Modal, StatusPill, formatBytes, formatDateTime, useServerTable } from '../../../../components/ui/index.js';
import { useAuth } from '../../../../context/AuthContext.jsx';
import { FILE_TONE, folderUrl, workUrl } from './collectionUtils.js';
import FileThumb from './FileThumb.jsx';

/**
 * /account/work/collection/:projectId/submissions — every file the worker sent in this project, newest first, with its
 * review status and QC feedback; rejected files link to their folder to be replaced.
 */
const FILTERS = [
  ['', 'All'],
  ['review', 'In review'],
  ['accepted', 'Accepted'],
  ['rejected', 'Rejected'],
];

export default function CollectionSubmissions() {
  const { projectId } = useParams();
  const { user } = useAuth();
  const [preview, setPreview] = useState(null);
  const fetcher = useCallback((params) => api.get(`${workUrl(projectId)}/submissions`, { params }).then((r) => r.data), [projectId]);
  const table = useServerTable(fetcher, { sort: 'createdAt', dir: 'desc', status: '' });
  const status = table.query.status || '';

  const columns = [
    {
      key: 'name',
      label: 'File',
      sortable: true,
      render: (x) => (
        <button type="button" className="dm-sub-file" onClick={() => setPreview(x)}>
          <span className="dm-sub-thumb">
            <FileThumb file={x} />
          </span>
          <span>
            <strong title={x.name}>{x.name}</strong>
            <small>{x.size ? formatBytes(x.size) : x.media}</small>
          </span>
        </button>
      ),
    },
    { key: 'folder', label: 'Folder', render: (x) => <Link to={folderUrl(projectId, x.folder.id)}>{x.folder.name}</Link> },
    { key: 'status', label: 'Status', sortable: true, render: (x) => <StatusPill tone={FILE_TONE[x.status]}>{x.statusLabel}</StatusPill> },
    { key: 'feedback', label: 'Feedback', render: (x) => (x.feedback ? <span className="dm-sub-feedback">{x.feedback}</span> : <span className="text-muted">—</span>) },
    { key: 'createdAt', label: 'Uploaded', sortable: true, render: (x) => formatDateTime(x.createdAt, user?.timezone) },
    {
      key: 'actions',
      label: <span className="sr-only">Actions</span>,
      render: (x) =>
        x.canReplace ? (
          <Button size="sm" to={folderUrl(projectId, x.folder.id)}>
            Replace
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader title="My submissions" icon="fa-regular fa-inbox-out" crumbs={[{ label: 'Projects', to: '/account/projects?tab=mine' }, { label: 'Project', to: workUrl(projectId) }, { label: 'My submissions' }]} />
      <Card>
        <DataTable
          {...table.tableProps}
          columns={columns}
          toolbar={
            <div className="dm-quick" role="tablist" aria-label="Status">
              {FILTERS.map(([v, label]) => (
                <button key={label} type="button" role="tab" aria-selected={status === v} className={`dm-quick-btn${status === v ? ' active' : ''}`} onClick={() => table.tableProps.onQueryChange({ status: v })}>
                  {label}
                </button>
              ))}
            </div>
          }
          empty={{ icon: 'fa-regular fa-cloud-arrow-up', text: status || table.query.q ? 'No files match' : 'You haven’t uploaded anything yet' }}
        />
      </Card>
      <p className="dm-muted fs-13 mt-3 mb-0">
        <Link to={workUrl(projectId)}>
          <i className="fa-solid fa-arrow-left mr-1" /> Back to the project
        </Link>
      </p>

      <Modal open={Boolean(preview)} onClose={() => setPreview(null)} title={preview?.name} size="lg">
        {preview && (
          <div className="dm-preview">
            {preview.media === 'image' && <img src={preview.src} alt={preview.name} />}
            {preview.media === 'video' && <video src={preview.src} controls playsInline />}
            {preview.media === 'audio' && <audio src={preview.src} controls />}
            <dl className="dm-preview-meta">
              <div>
                <dt>Status</dt>
                <dd>
                  <StatusPill tone={FILE_TONE[preview.status]}>{preview.statusLabel}</StatusPill>
                </dd>
              </div>
              {preview.feedback && (
                <div>
                  <dt>Feedback</dt>
                  <dd>{preview.feedback}</dd>
                </div>
              )}
              <div>
                <dt>Folder</dt>
                <dd>{preview.folder.name}</dd>
              </div>
            </dl>
          </div>
        )}
      </Modal>
    </>
  );
}
