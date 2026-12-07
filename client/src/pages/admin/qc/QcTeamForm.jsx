import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import UserCell from '../UserCell.jsx';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  FormField,
  Input,
  MultiSelect,
  PageLoader,
  StatusPill,
  Textarea,
  UnsavedChangesPrompt,
  apiErrorMessages,
  useToast,
} from '../../../components/ui/index.js';

/** /admin/qc-teams/new and /admin/qc-teams/:id/edit — name, description, QC members; on edit also workload + projects. */
const EMPTY = { name: '', description: '', members: [] };

export default function QcTeamForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();
  const [options, setOptions] = useState(null);
  const [loaded, setLoaded] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saved, setSaved] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(null);

  useEffect(() => {
    Promise.all([api.get('/admin/qc-teams/options'), editing ? api.get(`/admin/qc-teams/${id}`) : null])
      .then(([o, t]) => {
        setOptions(o.data);
        if (t) {
          const f = { name: t.data.team.name, description: t.data.team.description, members: t.data.team.members };
          setLoaded(t.data);
          setForm(f);
          setSaved(f);
        }
      })
      .catch((err) => setFailed(apiErrorMessages(err)[0]));
  }, [id, editing]);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const { data } = editing ? await api.put(`/admin/qc-teams/${id}`, form) : await api.post('/admin/qc-teams', form);
      toast.success(data.message);
      setSaved(form);
      if (!editing) navigate('/admin/qc-teams', { replace: true });
      else {
        const t = await api.get(`/admin/qc-teams/${id}`);
        setLoaded(t.data);
      }
    } catch (err) {
      setErrors(err.response?.data?.errors || {});
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setSaving(true);
    try {
      const { data } = await api.delete(`/admin/qc-teams/${id}`);
      toast.success(data.message);
      setSaved(form);
      navigate('/admin/qc-teams', { replace: true });
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
      setSaving(false);
    }
  };

  const title = editing ? loaded?.team.name || 'Edit team' : 'Create QC Team';
  const crumbs = [{ label: 'QC Management' }, { label: 'QC Teams', to: '/admin/qc-teams' }, { label: editing ? 'Edit' : 'Create' }];
  if (failed) return <EmptyState icon="fa-regular fa-triangle-exclamation" title="Couldn’t load the team" text={failed} />;
  if (!options || (editing && !loaded)) return <PageLoader />;
  const noQc = options.qcUsers.length === 0;

  return (
    <>
      <PageHeader
        title={title}
        icon="fa-solid fa-user-shield"
        crumbs={crumbs}
        actions={
          editing && (
            <Button variant="light" className="dm-btn-danger-soft" icon="fa-solid fa-trash-can" onClick={() => setDeleting(true)}>
              Delete
            </Button>
          )
        }
      />
      <div className="row">
        <div className={editing ? 'col-lg-7' : 'col-lg-8'}>
          <form onSubmit={submit} noValidate>
            <Card title="Team">
              <div className="row">
                <FormField col="col-md-12" label="Team name" required error={errors.name}>
                  <Input value={form.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Image QC — Europe" invalid={Boolean(errors.name)} />
                </FormField>
                <FormField col="col-md-12" label="Description" hint="optional, for admins" error={errors.description}>
                  <Textarea rows={3} maxLength={500} value={form.description} onChange={(e) => set({ description: e.target.value })} invalid={Boolean(errors.description)} />
                </FormField>
                <FormField col="col-md-12" label="Members" hint="users in the Quality Assurance group" error={errors.members}>
                  {noQc ? (
                    <p className="dm-warn-line mb-0">
                      There are no QC users yet. Give users the Quality Assurance group in <Link to="/admin/accounts/list">User Management</Link> first.
                    </p>
                  ) : (
                    <MultiSelect value={form.members} onChange={(v) => set({ members: v })} options={options.qcUsers} placeholder="Type a name or email…" invalid={Boolean(errors.members)} />
                  )}
                </FormField>
              </div>
              {editing && loaded.projects.length > 0 && saved.members.some((m) => !form.members.includes(m)) && (
                <p className="dm-notice mb-0">
                  Open folders the team gave to removed members move to the other members when you save. Folders an admin assigned by
                  hand stay where they are.
                </p>
              )}
              <div className="dm-form-actions">
                <Button variant="cancel" to="/admin/qc-teams" disabled={saving}>
                  Cancel
                </Button>
                <Button type="submit" loading={saving} disabled={editing && !dirty} icon="fa-solid fa-check">
                  {editing ? 'Save changes' : 'Create team'}
                </Button>
              </div>
            </Card>
          </form>
        </div>

        {editing && (
          <div className="col-lg-5">
            <Card title={`Workload (${loaded.members.length})`}>
              {loaded.members.length ? (
                <ul className="dm-plain-list dm-team-load">
                  {loaded.members.map((m) => (
                    <li key={m.id}>
                      <UserCell user={m} />
                      {!m.active && <StatusPill tone="red">Not active</StatusPill>}
                      <span className="dm-team-load-n" title="Open folders (all projects)">
                        <strong>{m.openFolders}</strong> open
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted mb-0">No members yet.</p>
              )}
            </Card>
            <Card title={`Projects (${loaded.projects.length})`}>
              {loaded.projects.length ? (
                <ul className="dm-plain-list">
                  {loaded.projects.map((p) => (
                    <li key={p.id}>
                      <Link to={`/admin/projects/${p.id}`}>{p.name}</Link> <StatusPill value={p.status}>{p.status}</StatusPill>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted mb-0">No project uses this team yet. Add it in a project’s “Quality check” step.</p>
              )}
            </Card>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={deleting}
        title={`Delete ${loaded?.team.name || 'team'}?`}
        message={
          loaded?.projects.length
            ? `It is taken off ${loaded.projects.length} project${loaded.projects.length === 1 ? '' : 's'}. Open folders it was given move to those projects’ other QC teams, or wait for an admin if there are none.`
            : 'The team isn’t used by any project.'
        }
        confirmText="Delete team"
        danger
        loading={saving}
        onConfirm={remove}
        onCancel={() => setDeleting(false)}
      />
      <UnsavedChangesPrompt when={dirty && !saving} />
    </>
  );
}
