import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../lib/api.js';
import { Button, ConfirmDialog, CopyInput, FormField, Modal, apiErrorMessages, useToast } from '../../../components/ui/index.js';

/**
 * A project's actions, as in legacy admin/project-instruction (ProjectInstructionController::index "actions" column):
 * Edit, Delete, Activate / Disable (toggle), Share (unique id + link with Copy). `variant="icons"` = the list's
 * actions column, `"buttons"` = the project page header. Each action brings its own confirm / share dialog.
 * Fixed: legacy's share dialog copied "http://yourwebsite.com/account/project-details/…"; this copies the real link.
 * Delete is refused by the server while the project has applications or folders (deactivate it instead).
 */
const shareUrl = (p) => `${window.location.origin}/account/project-details/${p.uniqueId}`;

export default function ProjectActions({ project: p, variant = 'icons', onChanged, onDeleted }) {
  const toast = useToast();
  const [confirm, setConfirm] = useState(null); // 'delete' | 'active' | 'inactive'
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const live = p.status === 'active' || p.status === 'test';

  const run = async () => {
    setBusy(true);
    try {
      const res = confirm === 'delete' ? await api.delete(`/admin/projects/${p.id}`) : await api.post(`/admin/projects/${p.id}/status`, { status: confirm });
      toast.success(res.data.message);
      const kind = confirm;
      setConfirm(null);
      if (kind === 'delete') onDeleted?.();
      else onChanged?.();
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
      if (err?.response?.status === 409) setConfirm(null);
    } finally {
      setBusy(false);
    }
  };

  const toggle = live ? 'inactive' : 'active';
  const icons = variant === 'icons';
  const btn = (key, { icon, label, tone, onClick, to, disabled }) =>
    icons ? (
      to ? (
        <Link key={key} to={to} className={`dm-act ${tone || ''}`} title={label} aria-label={`${label}: ${p.name}`}>
          <i className={icon} aria-hidden="true" />
        </Link>
      ) : (
        <button key={key} type="button" className={`dm-act ${tone || ''}`} title={label} aria-label={`${label}: ${p.name}`} onClick={onClick} disabled={disabled}>
          <i className={icon} aria-hidden="true" />
        </button>
      )
    ) : (
      <Button key={key} variant="light" className={tone === 'dm-act-danger' ? 'dm-btn-danger-soft' : ''} icon={icon} to={to} onClick={onClick} disabled={disabled}>
        {label}
      </Button>
    );

  return (
    <>
      <span className={icons ? 'dm-acts' : 'dm-head-actions'}>
        {btn('edit', { icon: 'fa-solid fa-pen-to-square', label: 'Edit', to: `/admin/projects/${p.id}/edit` })}
        {btn('share', { icon: 'fa-solid fa-share', label: 'Share', onClick: () => setSharing(true), disabled: !p.uniqueId })}
        {btn('toggle', {
          icon: live ? 'fa-solid fa-toggle-on' : 'fa-solid fa-toggle-off',
          label: live ? 'Disable' : 'Activate',
          tone: live ? 'dm-act-on' : 'dm-act-off',
          onClick: () => setConfirm(toggle),
        })}
        {btn('delete', { icon: 'fa-solid fa-trash-can', label: 'Delete', tone: 'dm-act-danger', onClick: () => setConfirm('delete') })}
      </span>

      <ConfirmDialog
        open={Boolean(confirm)}
        {...(confirm === 'delete'
          ? {
              title: 'Delete project',
              message: `Delete “${p.name}” permanently? Only projects without applications or folders can be deleted; otherwise disable it. This can’t be undone.`,
              confirmText: 'Delete',
              danger: true,
            }
          : confirm === 'active'
            ? { title: 'Activate project', message: `“${p.name}” will be listed for users in its countries, and they can apply.`, confirmText: 'Activate' }
            : {
                title: 'Disable project',
                message: `“${p.name}” will be hidden from the projects list, and nobody can apply. Approved users keep their access and work.`,
                confirmText: 'Disable',
                danger: true,
              })}
        loading={busy}
        onConfirm={run}
        onCancel={() => !busy && setConfirm(null)}
      />

      <Modal
        open={sharing}
        onClose={() => setSharing(false)}
        title="Share project"
        footer={
          <Button variant="light" onClick={() => setSharing(false)}>
            Close
          </Button>
        }
      >
        {p.uniqueId && (
          <>
            <p className="dm-muted fs-13">Send this link to workers. It opens the project’s page, where they can apply.</p>
            <FormField label="Unique ID">
              <CopyInput value={p.uniqueId} />
            </FormField>
            <FormField label="Project link">
              <CopyInput value={shareUrl(p)} />
            </FormField>
          </>
        )}
      </Modal>
    </>
  );
}
