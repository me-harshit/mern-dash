import { useEffect, useState } from 'react';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { Button, Card, FormField, Input, RadioGroup, SkeletonText, Textarea, UnsavedChangesPrompt, apiErrorMessages, useToast } from '../../../components/ui/index.js';
import { CRUMB, ICON } from './shared.jsx';

/** /account/referral/gateway — port of legacy user/referrals/gateway/index.blade.php ("My Payment Gateway"). */
const BANK_PLACEHOLDER = 'Bank Name:\nAccount Name/Full Name:\nAccount Number/IBAN:\nBIC/Swift:\nRouting Number:';

export default function ReferralGateway() {
  const toast = useToast();
  const [methods, setMethods] = useState([]);
  const [saved, setSaved] = useState(null);
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/account/referral/gateway').then(
      (r) => {
        setMethods(r.data.methods);
        setSaved(r.data.gateway);
        setForm(r.data.gateway);
      },
      (err) => toast.error(apiErrorMessages(err)[0])
    );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- load once

  const set = (k) => (v) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const dirty = Boolean(form && saved && JSON.stringify(form) !== JSON.stringify(saved));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.paymentMethod) return setErrors({ paymentMethod: 'The payment method field is required.' });
    setSaving(true);
    try {
      const r = await api.put('/account/referral/gateway', form);
      setSaved(r.data.gateway);
      setForm(r.data.gateway);
      toast.success(r.data.message);
    } catch (err) {
      const fe = err.response?.data?.errors;
      if (fe) setErrors(Object.fromEntries(Object.entries(fe).map(([k, v]) => [k, v[0]])));
      else toast.error(apiErrorMessages(err)[0]);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader title="My Payment Gateway" icon={ICON} crumbs={[CRUMB, { label: 'My Payment Gateway' }]} />
      <div className="row">
        <div className="col-lg-12 col-md-12 col-xm-12">
          <Card className="overflow-hidden" bodyClassName="p-6">
            <h3 className="card-title fs-20 text-center">My Payment Gateway</h3>
            <p className="fs-14 text-center">Select your preferred payment method to receive commissions.</p>
            {!form ? (
              <SkeletonText lines={6} />
            ) : (
              <form onSubmit={submit} noValidate className="ui-fade">
                <div className="row mb-6 mt-4">
                  <div className="col-md-12 col-sm-12 d-flex flex-column align-items-center">
                    <RadioGroup name="payment_method" inline value={form.paymentMethod} onChange={set('paymentMethod')} options={methods} invalid={Boolean(errors.paymentMethod)} />
                    {errors.paymentMethod && <p className="text-danger mt-2 mb-0">{errors.paymentMethod}</p>}
                  </div>
                </div>
                <div className="row">
                  <FormField label="Enter your Payoneer Email" error={errors.payoneer} col="col-lg-6 col-md-6 col-sm-12">
                    <Input value={form.payoneer} maxLength={255} onChange={(e) => set('payoneer')(e.target.value)} />
                  </FormField>
                  <FormField label="Enter your PayPal ID" error={errors.paypal} col="col-lg-6 col-md-6 col-sm-12">
                    <Input value={form.paypal} maxLength={255} onChange={(e) => set('paypal')(e.target.value)} />
                  </FormField>
                  <FormField label="Enter your Bank Account Requisites" error={errors.bankRequisites} col="col-lg-12 col-md-12 col-sm-12">
                    <Textarea rows={7} maxLength={2000} placeholder={BANK_PLACEHOLDER} value={form.bankRequisites} onChange={(e) => set('bankRequisites')(e.target.value)} />
                  </FormField>
                </div>
                <div className="border-0 text-right mt-1">
                  <Button variant="cancel" to="/account/referral" className="mr-2">
                    Return
                  </Button>
                  <Button type="submit" loading={saving} loadingText="Saving…">
                    Save
                  </Button>
                </div>
              </form>
            )}
          </Card>
        </div>
      </div>
      <UnsavedChangesPrompt when={dirty && !saving} message="Your payment details haven't been saved. Leave without saving?" />
    </>
  );
}
