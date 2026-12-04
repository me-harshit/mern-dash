import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import {
  Button,
  Card,
  FormField,
  Input,
  Select,
  Textarea,
  UnsavedChangesPrompt,
  apiErrorMessages,
  useToast,
} from '../../../components/ui/index.js';

/**
 * /account/support/create — port of legacy user/support/create.blade.php.
 * Options come from the server (models/Support.js) so the form and validation can't drift.
 */
const EMPTY = { category: 'General Inquiry', priority: 'Low', subject: '', message: '' };
const MESSAGE_MAX = 10000;

export default function SupportCreate() {
  const navigate = useNavigate();
  const toast = useToast();
  const [options, setOptions] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/account/support/options').then((r) => setOptions(r.data), () => setOptions({ categories: [], priorities: [] }));
  }, []);

  const set = (field) => (value) => {
    setForm((f) => ({ ...f, [field]: value }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  };
  const dirty = Boolean(form.subject.trim() || form.message.trim());

  const submit = async (e) => {
    e.preventDefault();
    const local = {};
    if (!form.subject.trim()) local.subject = 'The subject field is required.';
    if (!form.message.trim()) local.message = 'The message field is required.';
    if (Object.keys(local).length) return setErrors(local);

    setSaving(true);
    try {
      const r = await api.post('/account/support', form);
      navigate('/account/support', { state: { flash: { type: 'success', message: r.data.message } } });
    } catch (err) {
      const fieldErrors = err.response?.data?.errors;
      if (fieldErrors) setErrors(Object.fromEntries(Object.entries(fieldErrors).map(([k, v]) => [k, v[0]])));
      else toast.error(apiErrorMessages(err)[0]);
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title="New Support Request"
        icon="fa-solid fa-messages-question"
        crumbs={[{ label: 'Support Request', to: '/account/support' }, { label: 'Create Support Request' }]}
      />

      <div className="row">
        <div className="col-lg-12 col-md-12 col-xm-12">
          <Card title="Create Support Request" className="overflow-hidden border-0" bodyClassName="pt-5">
            <form onSubmit={submit} noValidate>
              <div className="row">
                <FormField label="Support Category" required error={errors.category} col="col-lg-4 col-md-4 col-sm-12">
                  <Select value={form.category} onChange={set('category')} options={options?.categories || []} disabled={!options} />
                </FormField>
                <FormField label="Support Priority" required error={errors.priority} col="col-lg-4 col-md-4 col-sm-12">
                  <Select value={form.priority} onChange={set('priority')} options={options?.priorities || []} disabled={!options} />
                </FormField>
                <FormField label="Subject" required error={errors.subject} col="col-lg-4 col-md-4 col-sm-12">
                  <Input value={form.subject} maxLength={255} onChange={(e) => set('subject')(e.target.value)} />
                </FormField>
              </div>
              <div className="row mt-2">
                <FormField
                  label="Support Message"
                  required
                  error={errors.message}
                  hint={form.message.length > MESSAGE_MAX * 0.9 ? `${form.message.length}/${MESSAGE_MAX}` : undefined}
                  col="col-lg-12 col-md-12 col-sm-12"
                >
                  <Textarea rows={10} value={form.message} maxLength={MESSAGE_MAX} onChange={(e) => set('message')(e.target.value)} />
                </FormField>
              </div>
              <div className="border-0 text-right mb-2 mt-1">
                <Button variant="cancel" to="/account/support" className="mr-2">
                  Cancel
                </Button>
                <Button type="submit" loading={saving} loadingText="Sending…">
                  Send
                </Button>
              </div>
            </form>
          </Card>
        </div>
      </div>

      <UnsavedChangesPrompt when={dirty && !saving} message="Your support request hasn't been sent. Leave without sending it?" />
    </>
  );
}
