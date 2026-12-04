import { useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useFlash } from '../../layouts/AppLayout.jsx';
import { api } from '../../lib/api.js';
import { diffForHumans } from '../../lib/user.js';
import PageHeader from '../../components/PageHeader.jsx';
import {
  Avatar,
  Button,
  ConfirmDialog,
  FormField,
  PasswordInput,
  PasswordStrength,
  useToast,
  useUnsavedChanges,
} from '../../components/ui/index.js';

const EMPTY = { currentPassword: '', newPassword: '', newConfirmPassword: '' };

/** Port of legacy resources/views/user/dashboard/security/index.blade.php (route user.security). */
export default function Security() {
  const { user, refreshUser } = useAuth();
  const setFlash = useFlash();
  const toast = useToast();
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const dirty = Object.values(form).some(Boolean);
  const blocker = useUnsavedChanges(dirty && !saving);

  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setErrors((x) => ({ ...x, [k]: undefined }));
  };

  // live check of the confirmation (legacy: same:new_password)
  const mismatch =
    form.newConfirmPassword && form.newConfirmPassword !== form.newPassword
      ? 'The new confirm password and new password must match.'
      : undefined;

  const onSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const { data } = await api.put('/account/password', form);
      setForm(EMPTY);
      setFlash({ type: 'success', message: data.message });
      toast.success(data.message);
      refreshUser();
    } catch (err) {
      const errs = err.response?.data?.errors || {};
      setErrors(Object.fromEntries(Object.entries(errs).map(([k, v]) => [k, v[0]])));
      toast.error(err.response?.data?.error || 'Something went wrong');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader title="Change Password" crumbs={[{ label: 'My Dashboard', to: '/account/dashboard' }, { label: 'Change Password' }]} />

      <div className="row">
        <div className="col-lg-3 col-md-3 col-sm-12" style={{ minWidth: 320 }}>
          <div className="card border-0 ui-reveal">
            <div className="card-header">
              <h3 className="card-title">Edit Password</h3>
            </div>
            <div className="card-body">
              <div className="text-center mb-5">
                <div className="widget-user-image overflow-hidden">
                  <Avatar user={user} size={120} className="rounded-circle" />
                </div>
                <h4 className="mb-1 mt-4 font-weight-bold fs-16">{user.name}</h4>
                <h6 className="text-muted fs-12">Last Profile Update: {diffForHumans(user.updatedAt)}</h6>
              </div>
              <form onSubmit={onSubmit} noValidate>
                <FormField label="Current Password" error={errors.currentPassword}>
                  <PasswordInput value={form.currentPassword} onChange={set('currentPassword')} autoComplete="current-password" />
                </FormField>
                <FormField label="New Password" error={errors.newPassword}>
                  <PasswordInput value={form.newPassword} onChange={set('newPassword')} autoComplete="new-password" />
                </FormField>
                <PasswordStrength value={form.newPassword} />
                <FormField label="Confirm New Password" error={errors.newConfirmPassword || mismatch} className="mb-0 mt-3">
                  <PasswordInput value={form.newConfirmPassword} onChange={set('newConfirmPassword')} autoComplete="new-password" />
                </FormField>
                <div className="card-footer border-0 text-right mt-2 pr-0 pb-0 d-flex justify-content-end" style={{ gap: 8 }}>
                  <Button variant="cancel" to="/account/dashboard">
                    Cancel
                  </Button>
                  <Button type="submit" loading={saving} disabled={!dirty || Boolean(mismatch)}>
                    Change
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Discard changes?"
        message="You have started changing your password. Leave without saving?"
        confirmText="Leave page"
        cancelText="Stay"
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      />
    </>
  );
}
