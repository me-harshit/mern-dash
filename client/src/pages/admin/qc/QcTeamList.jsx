import { useState } from 'react';
import { Link } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { Avatar, Button, Card, ConfirmDialog, DataTable, apiErrorMessages, formatDateTime, useServerTable, useToast } from '../../../components/ui/index.js';

/**
 * /admin/qc-teams — QC Management → QC Teams (new). A team = QC users who review the work of the projects that list it
 * (project form → "Quality check"). Uploads are shared out among the members automatically (server services/qcAssign.js).
 */
const fetchTeams = (params) => api.get('/admin/qc-teams', { params }).then((r) => r.data);
const MAX_FACES = 5;

export default function QcTeamList() {
  const { user: me } = useAuth();
  const toast = useToast();
  const table = useServerTable(fetchTeams, { sort: 'name', dir: 'asc' });
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    try {
      const { data } = await api.delete(`/admin/qc-teams/${deleting.id}`);
      toast.success(data.message);
      setDeleting(null);
      table.reload();
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    {
      key: 'name',
      label: 'Team',
      sortable: true,
      render: (t) => (
        <Link to={`/admin/qc-teams/${t.id}/edit`} className="dm-team-cell">
          <strong>{t.name}</strong>
          {t.description && <small title={t.description}>{t.description}</small>}
        </Link>
      ),
    },
    {
      key: 'members',
      label: 'Members',
      render: (t) =>
        t.members.length ? (
          <span className="dm-faces" title={t.members.map((m) => m.name).join(', ')}>
            {t.members.slice(0, MAX_FACES).map((m) => (
              <Avatar key={m.id} user={m} size={28} />
            ))}
            {t.members.length > MAX_FACES && <span className="dm-faces-more">+{t.members.length - MAX_FACES}</span>}
            <span className="dm-faces-count">
              {t.members.length} member{t.members.length === 1 ? '' : 's'}
            </span>
          </span>
        ) : (
          <span className="dm-warn-line">No members yet</span>
        ),
    },
    {
      key: 'toReview',
      label: 'Open folders',
      className: 'dm-num',
      render: (t) => <span title="Folders with the members that are not complete yet (all projects)">{t.toReview}</span>,
    },
    {
      key: 'projects',
      label: 'Projects',
      render: (t) =>
        t.projects.length ? (
          <span className="dm-team-projects">
            {t.projects.slice(0, 3).map((p) => (
              <Link key={p.id} to={`/admin/projects/${p.id}`}>
                {p.name}
              </Link>
            ))}
            {t.projects.length > 3 && <small>+{t.projects.length - 3} more</small>}
          </span>
        ) : (
          <span className="text-muted">Not used yet</span>
        ),
    },
    { key: 'updatedAt', label: 'Updated', sortable: true, render: (t) => formatDateTime(t.updatedAt, me?.timezone) },
    {
      key: 'actions',
      label: 'Actions',
      render: (t) => (
        <span className="dm-acts">
          <Link to={`/admin/qc-teams/${t.id}/edit`} className="dm-act" title="Edit" aria-label={`Edit ${t.name}`}>
            <i className="fa-solid fa-pen-to-square" aria-hidden="true" />
          </Link>
          <button type="button" className="dm-act dm-act-danger" title="Delete" aria-label={`Delete ${t.name}`} onClick={() => setDeleting(t)}>
            <i className="fa-solid fa-trash-can" aria-hidden="true" />
          </button>
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="QC Teams"
        icon="fa-solid fa-user-shield"
        crumbs={[{ label: 'QC Management' }, { label: 'QC Teams' }]}
        actions={
          <Button to="/admin/qc-teams/new" icon="fa-solid fa-plus">
            Create Team
          </Button>
        }
      />
      <p className="dm-lead-text">
        Add a team to a project (project form → Quality check) and every new upload goes straight to one of its members. A worker’s
        folders stay with the same person; new workers go to whoever has the fewest open folders.
      </p>
      <Card className="overflow-hidden" bodyClassName="pt-3">
        <DataTable
          {...table.tableProps}
          columns={columns}
          empty={{ icon: 'fa-regular fa-user-shield', text: table.query.q ? 'No teams match your search' : 'No QC teams yet. Create one to share out uploads automatically.' }}
        />
      </Card>
      <ConfirmDialog
        open={Boolean(deleting)}
        title={`Delete ${deleting?.name || 'team'}?`}
        message={
          deleting?.projects.length
            ? `It is taken off ${deleting.projects.length} project${deleting.projects.length === 1 ? '' : 's'}. Open folders it was given move to those projects’ other QC teams, or wait for an admin if there are none. Reviewed files keep their decisions.`
            : 'Nobody loses any work: the team isn’t used by any project.'
        }
        confirmText="Delete team"
        danger
        loading={busy}
        onConfirm={remove}
        onCancel={() => setDeleting(null)}
      />
    </>
  );
}
