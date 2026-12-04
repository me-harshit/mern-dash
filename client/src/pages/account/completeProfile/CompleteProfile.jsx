import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useFlash } from '../../../layouts/AppLayout.jsx';
import { api } from '../../../lib/api.js';
import PageHeader from '../../../components/PageHeader.jsx';
import {
  Button,
  ConfirmDialog,
  Input,
  SegmentedControl,
  SkeletonText,
  StepTabs,
  useToast,
  useUnsavedChanges,
} from '../../../components/ui/index.js';
import QuestionField from './QuestionField.jsx';
import { isAnswered, isVisible } from './answers.js';

/**
 * /account/complete-profile — port of legacy user/dashboard/complete-profile.blade.php
 * (route user.dashboard.complete.profile). Questions are defined once on the server
 * (server/src/data/completeProfile.js) and rendered here by QuestionField.
 * Like legacy, every step's Submit saves the whole questionnaire.
 */
export default function CompleteProfile() {
  const { user, setUser } = useAuth();
  const setFlash = useFlash();
  const toast = useToast();

  const [data, setData] = useState(null); // { steps, languages, countries }
  const [initial, setInitial] = useState(null);
  const [answers, setAnswers] = useState(null);
  const [errors, setErrors] = useState({});
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [contributor, setContributor] = useState('independent'); // legacy UI-only toggle

  useEffect(() => {
    api.get('/account/complete-profile').then(({ data: d }) => {
      setData(d);
      setInitial(d.answers);
      setAnswers(d.answers);
    });
  }, []);

  const lookups = useMemo(
    () => ({
      languages: (data?.languages || []).map((l) => ({ value: l.id, label: l.language, image: l.flag })),
      countries: data?.countries || [],
    }),
    [data]
  );

  const dirty = Boolean(answers) && JSON.stringify(answers) !== JSON.stringify(initial);
  const blocker = useUnsavedChanges(dirty && !saving);

  const set = (name, value) => {
    setAnswers((a) => ({ ...a, [name]: value }));
    setErrors((e) => (e[name] ? { ...e, [name]: undefined } : e));
  };

  const goTo = (i) => {
    setStep(i);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data: res } = await api.put('/account/complete-profile', answers);
      setInitial(res.answers);
      setAnswers(res.answers);
      setErrors({});
      setUser(res.user);
      setFlash({ type: 'success', message: res.message });
      toast.success(res.message);
    } catch (ex) {
      const errs = Object.fromEntries(Object.entries(ex.response?.data?.errors || {}).map(([k, v]) => [k, v[0]]));
      setErrors(errs);
      // jump to the first step that has a problem
      const bad = data.steps.findIndex((s) => s.fields.some((f) => errs[f.name] || errs[f.currencyField] || errs[f.periodField]));
      if (bad >= 0 && bad !== step) goTo(bad);
      toast.error(ex.response?.data?.error || 'Something went wrong');
    } finally {
      setSaving(false);
    }
  };

  const header = (
    <PageHeader
      title="Update Personal Information"
      crumbs={[{ label: 'My Dashboard', to: '/account/dashboard' }, { label: 'Complete Profile' }]}
    />
  );

  if (!data || !answers) {
    return (
      <>
        {header}
        <div className="row">
          <div className="col-md-3">
            <SkeletonText lines={6} height={40} gap={6} />
          </div>
          <div className="col-md-9">
            <div className="card">
              <div className="card-body">
                <SkeletonText lines={8} height={18} gap={16} />
              </div>
            </div>
          </div>
        </div>
      </>
    );
  }

  const tabs = data.steps.map((s) => {
    const visible = s.fields.filter((f) => isVisible(f, answers) && f.type !== 'check');
    return { key: s.key, label: s.tab, done: visible.length > 0 && visible.every((f) => isAnswered(f, answers)) };
  });
  const current = data.steps[step];
  const last = step === data.steps.length - 1;

  return (
    <>
      {header}
      <div className="row">
        <div className="col-lg-3 col-md-4 ui-reveal">
          <StepTabs steps={tabs} active={step} onChange={goTo} />
        </div>
        <div className="col-lg-9 col-md-8">
          <form onSubmit={onSubmit} noValidate>
            <div className="card ui-fade" key={current.key}>
              <div className="card-body formsec dm-form-step">
                <div className="dm-wiz-eyebrow">
                  Step {step + 1} of {data.steps.length}
                </div>
                <h3 className="dm-wiz-title">{current.title.replace(/^STEP\s*\d+:\s*/i, '')}</h3>
                {current.intro && <p className="dm-wiz-intro">{current.intro}</p>}

                {current.contributorType && (
                  <div className="mb-3">
                    <label className="form-label">Contributor Type</label>
                    <br />
                    <SegmentedControl
                      label="Contributor Type"
                      value={contributor}
                      onChange={setContributor}
                      options={[
                        ['independent', 'Independent Contractor'],
                        ['business', 'Business Contractor'],
                      ]}
                    />
                  </div>
                )}

                <div className={current.profileHeading ? 'formin' : undefined}>
                  {current.profileHeading && (
                    <>
                      <h3>{current.profileHeading}</h3>
                      <div className="row">
                        <div className="col-sm-6 col-md-6">
                          <div className="form-group">
                            <label>Full Name</label>
                            {contributor === 'business' ? (
                              <Input defaultValue={user.name} aria-label="Business name" />
                            ) : (
                              <p>{user.name}</p>
                            )}
                          </div>
                        </div>
                        <div className="col-sm-6 col-md-6">
                          <div className="form-group">
                            <label>Email</label>
                            <p>{user.email}</p>
                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  <div className="row">
                    {current.fields
                      .filter((f) => isVisible(f, answers))
                      .map((f) => (
                        <QuestionField key={f.name} field={f} answers={answers} set={set} errors={errors} lookups={lookups} />
                      ))}
                  </div>
                </div>

                <div className="d-flex flex-wrap align-items-center mt-4" style={{ gap: 8 }}>
                  {step > 0 && (
                    <Button variant="cancel" onClick={() => goTo(step - 1)}>
                      <i className="fa-solid fa-arrow-left mr-1" /> Previous
                    </Button>
                  )}
                  <div className="ml-auto d-flex" style={{ gap: 8 }}>
                    <Button type="submit" loading={saving} loadingText="Saving…">
                      Submit
                    </Button>
                    {!last && (
                      <Button variant="outline-primary" onClick={() => goTo(step + 1)}>
                        Next <i className="fa-solid fa-arrow-right ml-1" />
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </form>
        </div>
      </div>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Discard changes?"
        message="You have unsaved answers. Leave without submitting?"
        confirmText="Leave page"
        cancelText="Stay"
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      />
    </>
  );
}
