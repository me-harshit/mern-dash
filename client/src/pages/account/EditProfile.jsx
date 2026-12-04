import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { useFlash } from '../../layouts/AppLayout.jsx';
import { api } from '../../lib/api.js';
import PageHeader from '../../components/PageHeader.jsx';
import {
  Avatar,
  Button,
  ConfirmDialog,
  FileInput,
  FormField,
  Input,
  MultiSelect,
  PhoneInput,
  Select,
  Skeleton,
  isPlausiblePhone,
  useToast,
  useUnsavedChanges,
} from '../../components/ui/index.js';

// legacy users.language: JSON array of transcribe-language ids, or the old default 'en-US'
function parseLanguages(raw) {
  if (!raw || raw === 'en-US') return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

const fromUser = (u) => ({
  name: u.name || '',
  phoneNumber: u.phoneNumber || '',
  address: u.address || '',
  city: u.city || '',
  postalCode: u.postalCode || '',
  country: u.country || '',
  timezone: u.timezone || '',
  language: parseLanguages(u.language),
});

// Same rules as the server (legacy UserDashboardController::update) — checked as the user types.
function validate(f) {
  const e = {};
  const req = (k, label) => !String(f[k] || '').trim() && (e[k] = `The ${label} field is required.`);
  req('name', 'name');
  if (!f.phoneNumber) e.phoneNumber = 'The phone number field is required.';
  else if (!isPlausiblePhone(f.phoneNumber)) e.phoneNumber = 'Please enter a valid phone number.';
  req('address', 'address');
  req('city', 'city');
  req('postalCode', 'postal code');
  req('country', 'country');
  req('timezone', 'timezone');
  if (!f.language.length) e.language = 'The language field is required.';
  return e;
}

/** Port of legacy resources/views/user/dashboard/edit.blade.php (route user.dashboard.edit). */
export default function EditProfile() {
  const { user, setUser, logout } = useAuth();
  const setFlash = useFlash();
  const toast = useToast();
  const navigate = useNavigate();

  const [options, setOptions] = useState(null);
  const [initial, setInitial] = useState(() => fromUser(user));
  const [form, setForm] = useState(initial);
  const [photo, setPhoto] = useState(null);
  const [touched, setTouched] = useState({});
  const [serverErrors, setServerErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    api.get('/account/profile/options').then((r) => setOptions(r.data));
  }, []);

  const languageOptions = useMemo(
    () => (options?.languages || []).map((l) => ({ value: l.id, label: l.language, image: l.flag })),
    [options]
  );

  const dirty = Boolean(photo) || JSON.stringify(form) !== JSON.stringify(initial);
  const blocker = useUnsavedChanges(dirty && !saving);

  const clientErrors = validate(form);
  const err = (k) => serverErrors[k] || (touched[k] ? clientErrors[k] : undefined);

  const set = (k) => (v) => {
    const value = v?.target ? v.target.value : v;
    setForm((f) => ({ ...f, [k]: value }));
    setTouched((t) => ({ ...t, [k]: true }));
    setServerErrors((s) => ({ ...s, [k]: undefined }));
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    if (Object.keys(clientErrors).length) {
      setTouched(Object.fromEntries(Object.keys(form).map((k) => [k, true])));
      toast.error('Please fix the highlighted fields.');
      return;
    }
    setSaving(true);
    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => fd.append(k, k === 'language' ? JSON.stringify(v) : v));
    if (photo) fd.append('profilePhoto', photo);
    try {
      const { data } = await api.put('/account/profile', fd);
      setUser(data.user);
      const next = fromUser(data.user);
      setInitial(next);
      setForm(next);
      setPhoto(null);
      setTouched({});
      setFlash({ type: 'success', message: data.message });
      toast.success(data.message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (ex) {
      const errs = ex.response?.data?.errors || {};
      setServerErrors(Object.fromEntries(Object.entries(errs).map(([k, v]) => [k, v[0]])));
      toast.error(ex.response?.data?.error || 'Something went wrong, please clear them first');
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async () => {
    setDeleting(true);
    try {
      await api.post('/account/deactivate');
      await logout();
      navigate('/', { replace: true });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Update Personal Information"
        crumbs={[{ label: 'My Dashboard', to: '/account/dashboard' }, { label: 'Edit Profile' }]}
      />

      <div className="row">
        <div className="col-xl-3 col-lg-4 col-sm-12">
          <div className="card border-0 ui-reveal" id="dashboard-background">
            <div className="widget-user-image overflow-hidden mx-auto mt-5">
              <Avatar user={user} size={120} className="rounded-circle" />
            </div>
            <div className="card-body text-center">
              <h4 className="mb-1 mt-1 font-weight-bold fs-16">{user.name}</h4>
              <Button to="/account/dashboard" className="mt-3 mb-2">
                View Dashboard
              </Button>
            </div>
          </div>
        </div>

        <div className="col-xl-9 col-lg-8 col-sm-12">
          <form className="w-100" onSubmit={onSubmit} noValidate>
            <div className="card border-0 ui-reveal" style={{ '--i': 1 }}>
              <div className="card-header">
                <h3 className="card-title">Edit Profile</h3>
              </div>
              <div className="card-body pb-0">
                <div className="row">
                  <FormField col="col-sm-6 col-md-6" label="Full Name" error={err('name')}>
                    <Input type="text" value={form.name} onChange={set('name')} autoComplete="name" />
                  </FormField>
                  <FormField col="col-sm-6 col-md-6" label="Email Address">
                    <Input type="email" value={user.email} disabled />
                  </FormField>
                  <FormField col="col-sm-6 col-md-6" label="Phone Number" error={err('phoneNumber')}>
                    <PhoneInput value={form.phoneNumber} onChange={set('phoneNumber')} />
                  </FormField>
                  <FormField col="col-sm-6 col-md-6" label="Profile" error={serverErrors.profilePhoto}>
                    <FileInput file={photo} onChange={setPhoto} accept="image/jpeg,image/png,image/gif" />
                  </FormField>

                  <FormField col="col-sm-12 col-md-12" label="Known languages" hint="Required" error={err('language')}>
                    {options ? (
                      <MultiSelect
                        value={form.language}
                        onChange={set('language')}
                        options={languageOptions}
                        placeholder="Select your languages"
                      />
                    ) : (
                      <Skeleton height={44} />
                    )}
                  </FormField>

                  <FormField col="col-md-12" label="Address Line" error={err('address')}>
                    <Input type="text" value={form.address} onChange={set('address')} autoComplete="street-address" />
                  </FormField>
                  <FormField col="col-sm-6 col-md-3" label="City" error={err('city')}>
                    <Input type="text" value={form.city} onChange={set('city')} autoComplete="address-level2" />
                  </FormField>
                  <FormField col="col-sm-6 col-md-3" label="Postal Code" error={err('postalCode')}>
                    <Input type="text" value={form.postalCode} onChange={set('postalCode')} autoComplete="postal-code" />
                  </FormField>
                  <FormField col="col-sm-6 col-md-3" label="Country" error={err('country')}>
                    <Select
                      value={form.country}
                      onChange={set('country')}
                      options={options?.countries || []}
                      placeholder="Select Your Country"
                    />
                  </FormField>
                  <FormField col="col-sm-6 col-md-3" label="Time Zone" error={err('timezone')}>
                    <Select
                      value={form.timezone}
                      onChange={set('timezone')}
                      options={options?.timezones || []}
                      placeholder="Select Your Time Zone"
                    />
                  </FormField>
                </div>
              </div>
              <div className="card-footer border-0 d-flex align-items-center flex-wrap" style={{ gap: 8 }}>
                <Button variant="outline-danger" size="sm" className="rounded-pill" onClick={() => setConfirmDelete(true)}>
                  <i className="fa-solid fa-user-xmark mr-1" /> Delete Account
                </Button>
                <div className="ml-auto d-flex" style={{ gap: 8 }}>
                  <Button variant="cancel" to="/account/dashboard">
                    Return
                  </Button>
                  <Button type="submit" id="update-button" loading={saving} loadingText="Updating…" disabled={!dirty}>
                    Update
                  </Button>
                </div>
              </div>
            </div>
          </form>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        danger
        title="Delete your account?"
        message="Your account will be deactivated and you will be logged out. You won't be able to log in again."
        confirmText="Delete Account"
        loading={deleting}
        onConfirm={onDelete}
        onCancel={() => setConfirmDelete(false)}
      />

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Discard changes?"
        message="You have unsaved changes on this page. Leave without saving?"
        confirmText="Leave page"
        cancelText="Stay"
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      />
    </>
  );
}
