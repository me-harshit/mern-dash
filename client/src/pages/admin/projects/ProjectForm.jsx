import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import {
  Button,
  Card,
  ChoiceCards,
  EmptyState,
  FormField,
  Input,
  MultiSelect,
  PageLoader,
  RichTextEditor,
  Select,
  StatusPill,
  StepTabs,
  Switch,
  Textarea,
  UnsavedChangesPrompt,
  apiErrorMessages,
  formatDateTime,
  useToast,
} from '../../../components/ui/index.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import FolderEditor, { SetSetup } from './FolderEditor.jsx';
import ReadAloudSetup from './ReadAloudSetup.jsx';

/**
 * /admin/projects/new and /admin/projects/:id/edit — legacy admin/project-instruction create + edit (one long form).
 * Steps: work type × media → details → who can apply → terms → registration → work settings (Collection folders).
 * Fixed: editing no longer changes the project's unique id (legacy made a new one on every save, breaking shared links);
 * question and rejection-reason edits are saved (legacy ignored them).
 * Dropped from the form: "Email" / "Phone Number" notification lists (never used by legacy), video size (unused),
 * Saved values stay on the project. Legacy audio kHz is now the Read Aloud sample rate (Work settings).
 */
const EMPTY = {
  workType: 'collection',
  media: [],
  name: '',
  status: 'inactive',
  price: '',
  shortDescription: '',
  description: '',
  termAndCondition: '',
  consentForm: '',
  allCountries: true,
  countries: [],
  testUsers: [],
  assessmentId: '',
  autoApprove: false,
  phoneVerification: false,
  questions: [],
  remarks: [],
  folders: [],
  payUnit: 'set',
  startSets: 1,
  workerSets: false,
  maxSets: 0,
  workerSubfolders: false,
  maxSubfolders: 0,
  // Read Aloud
  promptMode: 'pool',
  batchSize: 250,
  maxBatches: 0,
  sampleRate: 44100,
  minSeconds: 1,
  maxSeconds: 0,
  qcTeamIds: [],
};

const STEPS = [
  { key: 'type', label: 'Work type', fields: ['workType', 'media'] },
  { key: 'details', label: 'Details', fields: ['name', 'status', 'shortDescription', 'description'] },
  { key: 'audience', label: 'Who can apply', fields: ['allCountries', 'countries', 'testUsers', 'assessmentId'] },
  { key: 'terms', label: 'Terms and consent', fields: ['termAndCondition', 'consentForm'] },
  { key: 'registration', label: 'Registration', fields: ['questions', 'remarks'] },
  { key: 'work', label: 'Work settings', fields: ['price', 'folders', 'payUnit', 'startSets', 'workerSets', 'maxSets', 'workerSubfolders', 'maxSubfolders', 'promptMode', 'batchSize', 'maxBatches', 'sampleRate', 'minSeconds', 'maxSeconds'] },
  { key: 'qc', label: 'Quality check', fields: ['qcTeamIds'] },
];
const stepOfField = (field) => STEPS.findIndex((s) => s.fields.some((f) => field === f || field.startsWith(`${f}.`)));
const STATUS_TEXT = {
  active: 'Listed for users in the chosen countries; they can apply.',
  test: 'Only the test users below can see and apply.',
  inactive: 'Hidden from users. Approved users keep their access.',
};
const errorsOf = (err) => Object.fromEntries(Object.entries(err?.response?.data?.errors || {}).map(([k, v]) => [k, v[0]]));
const plainLength = (html) => (html ? new DOMParser().parseFromString(html, 'text/html').body.textContent.trim().length : 0);

/** Test-user picker: search users by name / email on the server. */
function TestUserPicker({ value, onChange, initialOptions, invalid }) {
  const [known, setKnown] = useState(() => new Map(initialOptions.map((o) => [o.value, o])));
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const timer = useRef(null);
  const search = useCallback((q) => {
    clearTimeout(timer.current);
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    timer.current = setTimeout(() => {
      api
        .get('/admin/projects/users', { params: { q } })
        .then((r) => {
          setResults(r.data.users);
          setKnown((m) => new Map([...m, ...r.data.users.map((u) => [u.value, u])]));
        })
        .finally(() => setSearching(false));
    }, 250);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const options = useMemo(() => {
    const map = new Map(value.filter((v) => known.has(v)).map((v) => [v, known.get(v)]));
    results.forEach((u) => map.set(u.value, u));
    return [...map.values()];
  }, [value, known, results]);
  return (
    <MultiSelect
      value={value}
      onChange={onChange}
      options={options}
      onQueryChange={search}
      invalid={invalid}
      placeholder="Type a name or email…"
      emptyText={searching ? 'Searching…' : 'Type at least 2 letters of a name or email'}
    />
  );
}

/** Editable list of rows (registration questions, rejection reasons). */
function RowList({ rows, onChange, field, placeholder, addLabel, errors, errorKey, typeOptions }) {
  const update = (i, patch) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="dm-rowlist">
      {rows.map((r, i) => (
        <div className="dm-rowlist-row" key={r.id || `new-${i}`}>
          <FormField className="dm-rowlist-main" error={errors[`${errorKey}.${i}.${field}`]}>
            <Input
              value={r[field]}
              maxLength={500}
              placeholder={placeholder}
              aria-label={`${addLabel.replace('Add ', '')} ${i + 1}`}
              invalid={Boolean(errors[`${errorKey}.${i}.${field}`])}
              onChange={(e) => update(i, { [field]: e.target.value })}
            />
          </FormField>
          {typeOptions && (
            <div className="dm-rowlist-type">
              <Select value={r.questionType} onChange={(v) => update(i, { questionType: v })} options={typeOptions} />
            </div>
          )}
          <button type="button" className="dm-icon-btn dm-danger" aria-label={`Remove ${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            <i className="fa-solid fa-trash-can" aria-hidden="true" />
          </button>
        </div>
      ))}
      <Button variant="light" size="sm" icon="fa-solid fa-plus" onClick={() => onChange([...rows, typeOptions ? { [field]: '', questionType: 'text' } : { [field]: '' }])}>
        {addLabel}
      </Button>
    </div>
  );
}

export default function ProjectForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();
  const { user: me } = useAuth();
  const [options, setOptions] = useState(null);
  const [loaded, setLoaded] = useState(null); // edit: { project, meta, testUserOptions }
  const [loadError, setLoadError] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saved, setSaved] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([api.get('/admin/projects/form-options'), editing ? api.get(`/admin/projects/${id}`) : null])
      .then(([o, p]) => {
        if (!alive) return;
        setOptions(o.data);
        if (p) {
          const data = { ...EMPTY, ...p.data.project, price: p.data.project.price ?? '' };
          setLoaded(p.data);
          setForm(data);
          setSaved(data);
        }
      })
      .catch((err) => alive && setLoadError(apiErrorMessages(err)[0]));
    return () => {
      alive = false;
    };
  }, [editing, id]);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const workTypes = useMemo(() => options?.workTypes || [], [options]);
  const module = workTypes.find((w) => w.value === form.workType);
  const moduleBuilt = Boolean(module?.built);
  const lockedType = editing; // the work type never changes after creation
  const lockedMedia = editing && !loaded?.meta.moduleBuilt;

  const setMedia = (media) => {
    // keep folders consistent with the project media
    const folders = form.folders.map((f) => {
      const m = f.media.filter((x) => media.includes(x));
      return { ...f, media: m.length ? m : media.slice(0, 1) };
    });
    set({ media, folders });
  };
  const toggleMedia = (m) => {
    const on = form.media.includes(m);
    if (on) return setMedia(form.media.filter((x) => x !== m));
    if (module?.maxMedia === 1) return setMedia([m]);
    if (form.media.length >= (module?.maxMedia || 1)) return;
    setMedia([...form.media, m]);
  };

  const stepDone = [
    Boolean(form.workType && form.media.length),
    Boolean(form.name.trim() && form.shortDescription.trim() && plainLength(form.description)),
    form.status === 'test' ? form.testUsers.length > 0 : form.allCountries || form.countries.length > 0,
    plainLength(form.termAndCondition) > 0,
    form.questions.length > 0 || form.remarks.length > 0,
    !moduleBuilt || form.workType === 'read-aloud' || form.startSets > 0 || form.workerSets,
    form.qcTeamIds.length > 0,
  ];
  const errorSteps = new Set(Object.keys(errors).map(stepOfField).filter((i) => i >= 0));

  const submit = async (e) => {
    e?.preventDefault();
    setSaving(true);
    setErrors({});
    const body = {
      ...form,
      price: form.price === '' ? null : form.price,
      questions: form.questions.map(({ id: qid, question, questionType }) => ({ ...(qid ? { id: qid } : {}), question, questionType })),
      remarks: form.remarks.map(({ id: rid, remark }) => ({ ...(rid ? { id: rid } : {}), remark })),
      folders: moduleBuilt ? form.folders : [],
    };
    try {
      const { data } = editing ? await api.put(`/admin/projects/${id}`, body) : await api.post('/admin/projects', body);
      toast.success(data.message);
      setSaved(form); // not dirty → no leave prompt
      if (!editing) navigate(`/admin/projects/${data.id}/edit`, { replace: true });
      else {
        // reload: new questions / reasons / folders get their ids
        const p = await api.get(`/admin/projects/${id}`);
        const fresh = { ...EMPTY, ...p.data.project, price: p.data.project.price ?? '' };
        setLoaded(p.data);
        setForm(fresh);
        setSaved(fresh);
      }
    } catch (err) {
      const errs = errorsOf(err);
      setErrors(errs);
      const first = Object.keys(errs).map(stepOfField).filter((i) => i >= 0).sort((a, b) => a - b)[0];
      if (first !== undefined) setStep(first);
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setSaving(false);
    }
  };

  const title = editing ? loaded?.project.name || 'Edit project' : 'Create Project';
  const header = (
    <PageHeader
      title={title}
      icon="fa-solid fa-diagram-project"
      crumbs={[
        { label: 'Projects', to: '/admin/projects' },
        ...(editing ? [{ label: loaded?.project?.name || 'Project', to: `/admin/projects/${id}` }] : []),
        { label: editing ? 'Edit' : 'Create Project' },
      ]}
      actions={
        editing &&
        loaded?.meta.uniqueId && (
          <Button
            variant="light"
            icon="fa-solid fa-link"
            onClick={() =>
              navigator.clipboard
                .writeText(`${window.location.origin}/account/project-details/${loaded.meta.uniqueId}`)
                .then(() => toast.success('Project link copied'), () => toast.error('Couldn’t copy the link'))
            }
          >
            Copy project link
          </Button>
        )
      }
    />
  );

  if (loadError)
    return (
      <>
        {header}
        <Card>
          <EmptyState icon="fa-regular fa-diagram-project" title="Project not found" text={loadError} action={<Button to="/admin/projects">All projects</Button>} />
        </Card>
      </>
    );
  if (!options || (editing && !loaded)) return <PageLoader />;

  const mediaOptions = options.media;
  const countryOptions = options.countries.map((c) => ({ value: c, label: c }));
  const assessmentOptions = [{ value: '', label: 'No assessment' }, ...options.assessments.map((a) => ({ value: a.value, label: `${a.label}${a.type ? ` (${a.type})` : ''}` }))];
  const meta = loaded?.meta;

  const footer = (
    <div className="dm-form-footer">
      <Button variant="cancel" disabled={step === 0} icon="fa-solid fa-arrow-left" onClick={() => setStep((s) => s - 1)}>
        Back
      </Button>
      <span className="dm-form-footer-gap" />
      {step < STEPS.length - 1 && (
        <Button variant={editing ? 'light' : undefined} onClick={() => setStep((s) => s + 1)}>
          Next <i className="fa-solid fa-arrow-right ms-1" aria-hidden="true" />
        </Button>
      )}
      {(editing || step === STEPS.length - 1) && (
        <Button type="submit" loading={saving} disabled={editing && !dirty} icon="fa-solid fa-floppy-disk">
          {editing ? 'Save changes' : 'Create project'}
        </Button>
      )}
    </div>
  );

  return (
    <>
      {header}
      <form className="row dm-project-form" onSubmit={submit} noValidate>
        <div className="col-lg-3">
          <StepTabs steps={STEPS.map((s, i) => ({ key: s.key, label: errorSteps.has(i) ? `${s.label} ⚠` : s.label, done: stepDone[i] }))} active={step} onChange={setStep} />
          {meta && (
            <div className="card dm-project-facts">
              <dl className="dm-side-info">
                <div>
                  <dt>Type</dt>
                  <dd>{meta.typeLabel}</dd>
                </div>
                {meta.legacyId && (
                  <div>
                    <dt>Old id</dt>
                    <dd>
                      #{meta.legacyId} · {meta.legacyType}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Applications</dt>
                  <dd>
                    {meta.applied || 0} ({meta.approved || 0} approved)
                  </dd>
                </div>
                <div>
                  <dt>Created</dt>
                  <dd>{formatDateTime(meta.createdAt, me?.timezone)}</dd>
                </div>
              </dl>
            </div>
          )}
        </div>
        <div className="col-lg-9">
          {/* every step stays mounted (editors keep their mode and undo history); only the active one is shown */}
          <Card title="Work type and media" hidden={step !== 0}>
            <FormField label="What do workers do?" required error={errors.workType}>
              <ChoiceCards
                name="workType"
                label="Work type"
                value={form.workType}
                onChange={(v) => {
                  const w = workTypes.find((x) => x.value === v);
                  set({ workType: v, media: form.media.filter((m) => w.media.includes(m)).slice(0, w.maxMedia), payUnit: v === 'read-aloud' ? 'minute' : 'set' });
                }}
                options={workTypes.map((w) => ({ value: w.value, label: w.label }))}
                meta={Object.fromEntries(
                  workTypes.map((w) => [
                    w.value,
                    {
                      icon: `fa-regular ${w.icon}`,
                      text: w.built || form.workType === w.value ? w.description : `${w.description}. Coming soon.`,
                      disabled: lockedType ? w.value !== form.workType : !w.built,
                    },
                  ])
                )}
              />
            </FormField>
            {lockedType && <p className="dm-hint-line">The work type can’t be changed after a project is created.</p>}
            <FormField
              label={module?.maxMedia > 1 ? `Media (up to ${module.maxMedia})` : 'Media'}
              required
              error={errors.media}
              hint={lockedMedia ? 'set by the module' : undefined}
            >
              <div className="dm-toggle-row" role="group" aria-label="Media">
                {mediaOptions
                  .filter((m) => module?.media.includes(m.value))
                  .map((m) => {
                    const on = form.media.includes(m.value);
                    const full = !on && module?.maxMedia > 1 && form.media.length >= module.maxMedia;
                    return (
                      <button
                        key={m.value}
                        type="button"
                        className={`dm-toggle dm-toggle-lg${on ? ' active' : ''}`}
                        aria-pressed={on}
                        disabled={lockedMedia || full}
                        onClick={() => toggleMedia(m.value)}
                      >
                        <i className={`fa-regular ${m.icon}`} aria-hidden="true" /> {m.label}
                      </button>
                    );
                  })}
              </div>
            </FormField>
            {editing && loaded.meta.applied > 0 && moduleBuilt && (
              <p className="dm-hint-line">This project has applications. Changing its media changes which folders and files workers can use.</p>
            )}
          </Card>

          <Card title="Details" hidden={step !== 1}>
            <div className="row">
              <FormField col="col-md-8" label="Project name" required error={errors.name}>
                <Input value={form.name} maxLength={150} invalid={Boolean(errors.name)} onChange={(e) => set({ name: e.target.value })} />
              </FormField>
              <FormField col="col-md-12" label="Status" required error={errors.status}>
                <div className="dm-status-row">
                  <div className="dm-toggle-row" role="radiogroup" aria-label="Status">
                    {options.statuses.map((s) => (
                      <button key={s} type="button" role="radio" aria-checked={form.status === s} className={`dm-toggle${form.status === s ? ' active' : ''}`} onClick={() => set({ status: s })}>
                        <StatusPill value={s}>{s === 'test' ? 'Test' : s === 'active' ? 'Active' : 'Inactive'}</StatusPill>
                      </button>
                    ))}
                  </div>
                  <small className="text-muted">{STATUS_TEXT[form.status]}</small>
                </div>
              </FormField>
              <FormField col="col-md-12" label="Short description" hint="shown on the project card, about 20 words" error={errors.shortDescription}>
                <Textarea rows={2} maxLength={500} value={form.shortDescription} invalid={Boolean(errors.shortDescription)} onChange={(e) => set({ shortDescription: e.target.value })} />
              </FormField>
              <FormField col="col-md-12" label="Description" hint="the project page" error={errors.description}>
                <RichTextEditor id="description" value={form.description} onChange={(v) => set({ description: v })} invalid={Boolean(errors.description)} placeholder="What the project is about, what workers do, payment, deadlines…" minHeight={260} />
              </FormField>
            </div>
          </Card>

          <Card title="Who can apply" hidden={step !== 2}>
            <div className="row">
              <FormField col="col-md-12" label="Countries" error={errors.countries}>
                <Switch checked={form.allCountries} onChange={(v) => set({ allCountries: v })} label="All countries" />
                {!form.allCountries && (
                  <div className="mt-2">
                    <MultiSelect value={form.countries} onChange={(v) => set({ countries: v })} options={countryOptions} placeholder="Type a country…" invalid={Boolean(errors.countries)} />
                  </div>
                )}
              </FormField>
              <FormField col="col-md-12" label="Test users" hint="see the project while it’s in Test" error={errors.testUsers}>
                <TestUserPicker key={loaded?.meta.id || 'new'} value={form.testUsers} onChange={(v) => set({ testUsers: v })} initialOptions={loaded?.testUserOptions || []} invalid={Boolean(errors.testUsers)} />
                {form.status === 'test' && form.testUsers.length === 0 && <small className="dm-warn-line">In Test with no test users, nobody can see the project.</small>}
                {meta?.missingTestUsers > 0 && <small className="text-muted d-block">{meta.missingTestUsers} saved test user(s) no longer exist and will be removed on save.</small>}
              </FormField>
              <FormField col="col-md-8" label="Qualification assessment" hint="applicants must pass it" error={errors.assessmentId}>
                <Select value={form.assessmentId} onChange={(v) => set({ assessmentId: v })} options={assessmentOptions} searchable />
              </FormField>
              <div className="col-md-12 dm-switches">
                <Switch checked={form.autoApprove} onChange={(v) => set({ autoApprove: v })} label="Approve applicants automatically (when there’s no assessment)" />
                <Switch checked={form.phoneVerification} onChange={(v) => set({ phoneVerification: v })} label="Applicants must verify a smartphone number" />
              </div>
            </div>
          </Card>

          <Card title="Terms and consent" hidden={step !== 3}>
            <FormField label="Terms and conditions" hint="applicants sign these when they apply" error={errors.termAndCondition}>
              <RichTextEditor id="termAndCondition" value={form.termAndCondition} onChange={(v) => set({ termAndCondition: v })} placeholder="The contract applicants sign…" minHeight={220} />
            </FormField>
            <FormField label="Consent form" hint="signed once before the first upload" error={errors.consentForm}>
              <RichTextEditor id="consentForm" value={form.consentForm} onChange={(v) => set({ consentForm: v })} placeholder="Consent for using the worker’s data…" minHeight={200} />
            </FormField>
          </Card>

          <Card title="Registration" hidden={step !== 4}>
            <h3 className="dm-form-subtitle">Registration questions</h3>
            <p className="dm-hint-line">Applicants answer these after applying.</p>
            <RowList
              rows={form.questions}
              onChange={(v) => set({ questions: v })}
              field="question"
              placeholder="e.g. Do you have an iPhone?"
              addLabel="Add question"
              errors={errors}
              errorKey="questions"
              typeOptions={options.questionTypes.map((t) => ({ value: t, label: t.charAt(0).toUpperCase() + t.slice(1) }))}
            />
            <h3 className="dm-form-subtitle mt-4">Rejection reasons</h3>
            <p className="dm-hint-line">Reviewers pick one of these when they reject work.</p>
            <RowList rows={form.remarks} onChange={(v) => set({ remarks: v })} field="remark" placeholder="e.g. Face not fully visible" addLabel="Add reason" errors={errors} errorKey="remarks" />
          </Card>

          <Card title="Work settings" hidden={step !== 5}>
            {form.workType === 'read-aloud' ? (
              <ReadAloudSetup form={form} set={set} errors={errors} limits={options.readAloud} locked={Boolean(editing && meta?.folders)} />
            ) : moduleBuilt ? (
              <>
                <SetSetup form={form} set={set} errors={errors} />
                <h3 className="dm-form-subtitle mt-4">Sub-folders in every set</h3>
                <p className="dm-hint-line">
                  {form.payUnit === 'file'
                    ? 'Every set gets these sub-folders, e.g. Type 1 and Type 2, each with its own price per file. Leave the list empty to upload straight into the set.'
                    : 'Every set gets these sub-folders, e.g. Selfie, Historical, Latest. Leave the list empty for a plain set of files.'}
                </p>
                {form.media.length === 0 ? (
                  <p className="dm-folders-empty">Choose the project’s media first (step 1).</p>
                ) : (
                  <FolderEditor folders={form.folders} onChange={(v) => set({ folders: v })} media={form.media} mediaOptions={mediaOptions} limits={options.collectionLimits} errors={errors} perFile={form.payUnit === 'file'} />
                )}
              </>
            ) : (
              <>
                <div className="row">
                  <FormField col="col-sm-6" label="Price" hint="$ per task" error={errors.price}>
                    <Input type="number" min="0" step="0.01" value={form.price} invalid={Boolean(errors.price)} onChange={(e) => set({ price: e.target.value })} />
                  </FormField>
                </div>
                <EmptyState
                icon={`fa-regular ${module?.icon || 'fa-gear'}`}
                title={`${module?.label || 'This'} settings come with its module`}
                text="This work type’s module isn’t built yet, so its settings (prompts, audio, tasks…) stay as they are. You can still edit everything else."
                />
              </>
            )}
          </Card>

          <Card title="Quality check" hidden={step !== 6}>
            <p className="dm-hint-line">
              Uploads go straight to a member of these teams. A worker’s folders stay with the same person; new workers go to whoever
              has the fewest open folders. Admins can still review everything and reassign folders.
            </p>
            {options.qcTeams.length ? (
              <FormField label="QC teams" hint="optional" error={errors.qcTeamIds}>
                <MultiSelect value={form.qcTeamIds} onChange={(v) => set({ qcTeamIds: v })} options={options.qcTeams} placeholder="Choose teams…" invalid={Boolean(errors.qcTeamIds)} />
              </FormField>
            ) : (
              <p className="dm-folders-empty">
                No QC teams yet. <Link to="/admin/qc-teams/new">Create one</Link> in QC Management, then come back here.
              </p>
            )}
            {!form.qcTeamIds.length && options.qcTeams.length > 0 && <small className="dm-warn-line">Without a team, an admin assigns each folder to a QC user by hand.</small>}
          </Card>

          {footer}
        </div>
      </form>
      <UnsavedChangesPrompt when={dirty && !saving} />
    </>
  );
}
