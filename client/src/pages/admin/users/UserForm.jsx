import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import {
  Button,
  Card,
  FormField,
  Input,
  MultiSelect,
  PageLoader,
  PasswordInput,
  PhoneInput,
  Select,
  UnsavedChangesPrompt,
  apiErrorMessages,
  useToast,
} from '../../../components/ui/index.js';
import { STATUS_LABELS, groupLabel, useUserOptions } from './shared.js';

/**
 * /admin/accounts/create — legacy admin/users/create.blade.php ("Create New User").
 * /admin/accounts/:id/edit — legacy admin/users/edit.blade.php: profile card + "Edit User Settings"
 * (status, group, new password). Legacy "Add Credits" (TTS characters / minutes) is dropped with the TTS SaaS.
 */
export default function UserForm() {
  const { id } = useParams();
  return id ? <EditUser id={id} /> : <CreateUser />;
}

const errorsOf = (err) => Object.fromEntries(Object.entries(err?.response?.data?.errors || {}).map(([k, v]) => [k, v[0]]));

function useForm(initial) {
  const [form, setForm] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [errors, setErrors] = useState({});
  const set = (k) => (v) => {
    const value = v?.target ? v.target.value : v;
    setForm((f) => ({ ...f, [k]: value }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const reset = (next) => {
    setForm(next);
    setSaved(next);
    setErrors({});
  };
  return { form, set, errors, setErrors, reset, dirty: JSON.stringify(form) !== JSON.stringify(saved) };
}

function CreateUser() {
  const navigate = useNavigate();
  const toast = useToast();
  const options = useUserOptions();
  const f = useForm({ name: '', email: '', password: '', passwordConfirmation: '', role: 'user', country: '', phoneNumber: '', address: '', city: '', postalCode: '' });
  const [saving, setSaving] = useState(false);
  const countryOptions = useMemo(() => (options?.countries || []).map((c) => ({ value: c, label: c })), [options]);

  const onSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.post('/admin/users', f.form);
      f.reset(f.form); // not dirty any more → no leave prompt
      toast.success(data.message);
      navigate(`/admin/accounts/${data.id}/show`, { replace: true });
    } catch (err) {
      f.setErrors(errorsOf(err));
      toast.error(apiErrorMessages(err)[0]);
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader title="Create New User" icon="fa-solid fa-user-plus" crumbs={[{ label: 'User Management' }, { label: 'User List', to: '/admin/accounts/list' }, { label: 'Create' }]} />
      <form onSubmit={onSubmit} noValidate>
        <Card title="Create New User" reveal footer={null}>
          <div className="row">
            <FormField col="col-md-6" label="Full Name" required error={f.errors.name}>
              <Input value={f.form.name} onChange={f.set('name')} autoComplete="off" />
            </FormField>
            <FormField col="col-md-6" label="Email Address" required error={f.errors.email}>
              <Input type="email" value={f.form.email} onChange={f.set('email')} autoComplete="off" />
            </FormField>
            <FormField col="col-md-6" label="Password" required hint="min 8 characters" error={f.errors.password}>
              <PasswordInput value={f.form.password} onChange={f.set('password')} autoComplete="new-password" />
            </FormField>
            <FormField col="col-md-6" label="Confirm Password" required error={f.errors.passwordConfirmation}>
              <PasswordInput value={f.form.passwordConfirmation} onChange={f.set('passwordConfirmation')} autoComplete="new-password" />
            </FormField>
            <FormField col="col-md-6" label="User Role" required error={f.errors.role}>
              <Select value={f.form.role} onChange={f.set('role')} options={(options?.createRoles || ['user']).map((r) => ({ value: r, label: groupLabel(r) }))} />
            </FormField>
            <FormField col="col-md-6" label="Country" required error={f.errors.country}>
              <Select value={f.form.country} onChange={f.set('country')} options={countryOptions} placeholder="Select country" searchable />
            </FormField>
            <FormField col="col-md-6" label="Phone Number" error={f.errors.phoneNumber}>
              <PhoneInput value={f.form.phoneNumber} onChange={f.set('phoneNumber')} />
            </FormField>
            <FormField col="col-md-6" label="City" error={f.errors.city}>
              <Input value={f.form.city} onChange={f.set('city')} />
            </FormField>
            <FormField col="col-md-8" label="Address" error={f.errors.address}>
              <Input value={f.form.address} onChange={f.set('address')} />
            </FormField>
            <FormField col="col-md-4" label="Postal Code" error={f.errors.postalCode}>
              <Input value={f.form.postalCode} onChange={f.set('postalCode')} />
            </FormField>
          </div>
          <p className="fs-12 text-muted mb-3">
            <i className="fa-solid fa-circle-info mr-1" aria-hidden="true" />
            The account is created active with a verified email, so the user can sign in right away with this password.
          </p>
          <div className="d-flex flex-wrap" style={{ gap: 8 }}>
            <Button type="submit" loading={saving} icon="fa-solid fa-user-plus">
              Create
            </Button>
            <Button variant="cancel" to="/admin/accounts/list">
              Cancel
            </Button>
          </div>
        </Card>
      </form>
      <UnsavedChangesPrompt when={f.dirty && !saving} />
    </>
  );
}

const profileOf = (u) => ({
  name: u.name || '',
  email: u.email || '',
  country: u.country || '',
  phoneNumber: u.phoneNumber || '',
  company: u.company || '',
  website: u.website || '',
  address: u.address || '',
  city: u.city || '',
  postalCode: u.postalCode || '',
  language: (u.languageIds || []).map(String),
});
const settingsOf = (u) => ({ status: u.status || 'pending', group: u.group || 'user', password: '', passwordConfirmation: '' });

function EditUser({ id }) {
  const toast = useToast();
  const options = useUserOptions();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const p = useForm(null);
  const s = useForm(null);
  const [saving, setSaving] = useState(null); // 'profile' | 'settings' | 'phone'
  const { reset: resetP } = p;
  const { reset: resetS } = s;

  useEffect(() => {
    let alive = true;
    api
      .get(`/admin/users/${id}`)
      .then((r) => {
        if (!alive) return;
        setData(r.data.user);
        resetP(profileOf(r.data.user));
        resetS(settingsOf(r.data.user));
      })
      .catch((err) => alive && setLoadError(apiErrorMessages(err)[0]));
    return () => {
      alive = false;
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps -- load once per user

  const countryOptions = useMemo(() => (options?.countries || []).map((c) => ({ value: c, label: c })), [options]);

  if (loadError) {
    return (
      <>
        <PageHeader title="Edit User" crumbs={[{ label: 'User Management' }, { label: 'User List', to: '/admin/accounts/list' }, { label: 'Edit' }]} />
        <div className="alert alert-danger">{loadError}</div>
      </>
    );
  }
  if (!data || !p.form || !s.form) return <PageLoader />;

  const save = async (kind, e) => {
    e.preventDefault();
    setSaving(kind);
    const f = kind === 'profile' ? p : s;
    try {
      const res = kind === 'profile' ? await api.put(`/admin/users/${id}`, p.form) : await api.put(`/admin/users/${id}/account`, s.form);
      toast.success(res.data.message);
      if (kind === 'profile') {
        p.reset(p.form);
        setData((d) => ({ ...d, name: p.form.name, email: p.form.email }));
      } else {
        s.reset({ ...s.form, password: '', passwordConfirmation: '' });
        setData((d) => ({ ...d, status: s.form.status, group: s.form.group }));
      }
    } catch (err) {
      f.setErrors(errorsOf(err));
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setSaving(null);
    }
  };

  const markPhone = async () => {
    setSaving('phone');
    try {
      const res = await api.post(`/admin/users/${id}/phone-verified`);
      setData((d) => ({ ...d, phoneNumberVerifiedAt: res.data.phoneNumberVerifiedAt }));
      toast.success(res.data.message);
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setSaving(null);
    }
  };

  return (
    <>
      <PageHeader
        title="Edit User"
        icon="fa-solid fa-user-pen"
        crumbs={[{ label: 'User Management' }, { label: 'User List', to: '/admin/accounts/list' }, { label: data.name || data.email, to: `/admin/accounts/${id}/show` }, { label: 'Edit' }]}
        actions={
          <Button variant="light" to={`/admin/accounts/${id}/show`} icon="fa-solid fa-eye">
            View profile
          </Button>
        }
      />
      <div className="row dm-eq">
        <div className="col-lg-7">
          <form onSubmit={(e) => save('profile', e)} noValidate className="d-flex flex-column flex-fill">
            <Card title="Edit Profile" className="flex-fill">
              <div className="row">
                <FormField col="col-md-6" label="Full Name" required error={p.errors.name}>
                  <Input value={p.form.name} onChange={p.set('name')} />
                </FormField>
                <FormField col="col-md-6" label="Email Address" required error={p.errors.email}>
                  <Input type="email" value={p.form.email} onChange={p.set('email')} />
                </FormField>
                <FormField col="col-md-6" label="Country" required error={p.errors.country}>
                  <Select value={p.form.country} onChange={p.set('country')} options={countryOptions} placeholder="Select country" searchable />
                </FormField>
                <FormField col="col-md-6" label="Phone Number" error={p.errors.phoneNumber}>
                  <PhoneInput value={p.form.phoneNumber} onChange={p.set('phoneNumber')} />
                </FormField>
                <FormField col="col-md-6" label="Company" error={p.errors.company}>
                  <Input value={p.form.company} onChange={p.set('company')} />
                </FormField>
                <FormField col="col-md-6" label="Website" error={p.errors.website}>
                  <Input value={p.form.website} onChange={p.set('website')} />
                </FormField>
                <FormField col="col-md-12" label="Known languages" error={p.errors.language}>
                  <MultiSelect value={p.form.language} onChange={p.set('language')} options={options?.languages || []} placeholder="Select languages" />
                </FormField>
                <FormField col="col-md-6" label="Address" error={p.errors.address}>
                  <Input value={p.form.address} onChange={p.set('address')} />
                </FormField>
                <FormField col="col-md-3 col-6" label="City" error={p.errors.city}>
                  <Input value={p.form.city} onChange={p.set('city')} />
                </FormField>
                <FormField col="col-md-3 col-6" label="Postal Code" error={p.errors.postalCode}>
                  <Input value={p.form.postalCode} onChange={p.set('postalCode')} />
                </FormField>
              </div>
              <Button type="submit" loading={saving === 'profile'} disabled={!p.dirty}>
                Update profile
              </Button>
            </Card>
          </form>
        </div>

        <div className="col-lg-5">
          <form onSubmit={(e) => save('settings', e)} noValidate className="d-flex flex-column flex-fill">
            <Card title="Edit User Settings" className="flex-fill">
              {data.isSelf && (
                <p className="fs-12 text-muted">
                  <i className="fa-solid fa-circle-info mr-1" aria-hidden="true" />
                  This is your own account: you can’t remove your admin group or change your status here.
                </p>
              )}
              <div className="row">
                <FormField col="col-sm-6" label="User Status" required error={s.errors.status}>
                  <Select
                    value={s.form.status}
                    onChange={s.set('status')}
                    options={(options?.statuses || []).map((v) => ({ value: v, label: STATUS_LABELS[v] || v }))}
                    disabled={data.isSelf}
                  />
                </FormField>
                <FormField col="col-sm-6" label="User Group" required error={s.errors.group}>
                  <Select value={s.form.group} onChange={s.set('group')} options={(options?.groups || []).map((g) => ({ value: g, label: groupLabel(g) }))} disabled={data.isSelf} />
                </FormField>
                <FormField col="col-sm-12" label="New Password" hint="leave empty to keep the current one" error={s.errors.password}>
                  <PasswordInput value={s.form.password} onChange={s.set('password')} autoComplete="new-password" />
                </FormField>
                <FormField col="col-sm-12" label="Confirm New Password" error={s.errors.passwordConfirmation}>
                  <PasswordInput value={s.form.passwordConfirmation} onChange={s.set('passwordConfirmation')} autoComplete="new-password" />
                </FormField>
              </div>
              <p className="fs-12 text-muted">Suspending, deactivating or changing the password signs the user out everywhere.</p>
              <Button type="submit" loading={saving === 'settings'} disabled={!s.dirty}>
                Save settings
              </Button>

              <hr />
              <div className="d-flex align-items-center flex-wrap" style={{ gap: 10 }}>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <strong className="d-block fs-13">Phone verification</strong>
                  <span className="fs-12 text-muted">
                    {data.phoneNumberVerifiedAt ? 'The phone number is verified.' : data.phoneNumber ? 'Not verified yet.' : 'No phone number on file.'}
                  </span>
                </div>
                {!data.phoneNumberVerifiedAt && data.phoneNumber && (
                  <Button variant="light" size="sm" icon="fa-solid fa-phone-circle-check" loading={saving === 'phone'} onClick={markPhone}>
                    Mark as verified
                  </Button>
                )}
              </div>
            </Card>
          </form>
        </div>
      </div>
      <UnsavedChangesPrompt when={(p.dirty || s.dirty) && !saving} />
    </>
  );
}
