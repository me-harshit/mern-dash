import { useEffect, useState } from 'react';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { Button, Card, ChoiceCards, FormField, Input, SkeletonText, Textarea, UnsavedChangesPrompt, apiErrorMessages, useToast } from '../../../components/ui/index.js';
import { CRUMB, ICON } from './shared.jsx';

/** /account/referral/gateway — port of legacy user/referrals/gateway/index.blade.php ("My Payment Gateway"). */
const METHOD_META = {
  Payoneer: { icon: 'fa-solid fa-p', text: 'Paid to your Payoneer email' },
  PayPal: { icon: 'fa-brands fa-paypal', text: 'Paid to your PayPal account' },
  BankTransfer: { icon: 'fa-solid fa-building-columns', text: 'Paid to your bank account' },
};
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
        <div className="col-xl-8 col-lg-10">
          <Card title="My Payment Gateway">
            <p className="dm-card-intro">Select your preferred payment method to receive commissions.</p>
            {!form ? (
              <SkeletonText lines={6} />
            ) : (
              <form onSubmit={submit} noValidate className="ui-fade">
                <ChoiceCards
                  name="payment_method"
                  label="Payment method"
                  value={form.paymentMethod}
                  onChange={set('paymentMethod')}
                  options={methods}
                  meta={METHOD_META}
                  invalid={Boolean(errors.paymentMethod)}
                />
                {errors.paymentMethod && <p className="text-danger fs-12 mt-2 mb-0">{errors.paymentMethod}</p>}

                <div className="dm-method-fields">
                  {form.paymentMethod === 'Payoneer' && (
                    <FormField label="Enter your Payoneer Email" error={errors.payoneer}>
                      <Input type="email" value={form.payoneer} maxLength={255} placeholder="you@example.com" onChange={(e) => set('payoneer')(e.target.value)} />
                    </FormField>
                  )}
                  {form.paymentMethod === 'PayPal' && (
                    <FormField label="Enter your PayPal ID" error={errors.paypal}>
                      <Input value={form.paypal} maxLength={255} placeholder="PayPal email or username" onChange={(e) => set('paypal')(e.target.value)} />
                    </FormField>
                  )}
                  {form.paymentMethod === 'BankTransfer' && (
                    <FormField label="Enter your Bank Account Requisites" error={errors.bankRequisites}>
                      <Textarea rows={6} maxLength={2000} placeholder={BANK_PLACEHOLDER} value={form.bankRequisites} onChange={(e) => set('bankRequisites')(e.target.value)} />
                    </FormField>
                  )}
                  {!form.paymentMethod && <p className="dm-muted fs-13 mb-0">Choose a method above to enter its details.</p>}
                  {form.paymentMethod && <p className="dm-muted fs-12 mb-0">Details you saved for other methods are kept.</p>}
                </div>

                <div className="d-flex justify-content-end mt-4" style={{ gap: 8 }}>
                  <Button variant="cancel" to="/account/referral">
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
