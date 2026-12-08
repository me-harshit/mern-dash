import { Button, ChoiceCards, FormField, Input, Switch, Textarea } from '../../../components/ui/index.js';

/**
 * Collection folders (user decisions 2026-12-08). A SET ("Set 1", "Set 2"…) is one unit of work — reviewed and paid as a whole.
 * SetSetup: how many sets each worker starts with, whether they can create more (and how many in total), whether they can add
 * their own sub-folders to a set (and how many per set). FolderEditor: the sub-folders every set gets (no names in code; legacy
 * hard-coded "Selfie Video", … for every image + video project): name, which media, min / max files, size limit, instructions.
 * "Payment by": per set (project price per complete set) or per file (each accepted file, at its sub-folder's price per file).
 */
const PAY_UNITS = [
  { value: 'set', label: 'Per set' },
  { value: 'file', label: 'Per file' },
];
const PAY_META = {
  set: { icon: 'fa-regular fa-folder', text: 'A complete set is paid once, at the price per set (or a worker’s rate).' },
  file: { icon: 'fa-regular fa-file-lines', text: 'Every accepted file is paid, at the price of the sub-folder it is in. Sets stay open.' },
};

export function SetSetup({ form, set, errors }) {
  const perFile = form.payUnit === 'file';
  return (
    <div className="dm-set-setup">
      <h3 className="dm-form-subtitle">Payment by</h3>
      <ChoiceCards label="Payment by" value={form.payUnit} onChange={(v) => set({ payUnit: v })} options={PAY_UNITS} meta={PAY_META} invalid={Boolean(errors.payUnit)} />
      <div className="row mt-3">
        <FormField
          col="col-sm-6"
          label={perFile ? 'Default price per file' : 'Price per set'}
          hint={perFile ? '$ per accepted file in sub-folders without their own price.' : '$ per complete set. A worker’s negotiated rate or a folder price can override it.'}
          error={errors.price}
        >
          <Input type="number" min="0" step="0.01" value={form.price} invalid={Boolean(errors.price)} onChange={(e) => set({ price: e.target.value })} />
        </FormField>
      </div>
      <h3 className="dm-form-subtitle mt-4">Sets</h3>
      <p className="dm-hint-line">
        {perFile
          ? 'A set is a folder the worker uploads into. For “just upload” document work: 1 starting set and no extra sets.'
          : 'A set is one piece of work, e.g. one person photographed. It is reviewed and paid as a whole (the project price is per set).'}
      </p>
      <div className="row">
        <FormField col="col-sm-6" label="Sets each worker starts with" hint="Named Set 1, Set 2… 0 = none, workers create them." error={errors.startSets}>
          <Input type="number" min="0" max="20" value={form.startSets} invalid={Boolean(errors.startSets)} onChange={(e) => set({ startSets: e.target.value === '' ? '' : Number(e.target.value) })} />
        </FormField>
      </div>
      <div className="dm-set-rule">
        <Switch checked={form.workerSets} onChange={(v) => set({ workerSets: v })} label="Workers can create more sets themselves" />
        {form.workerSets && (
          <FormField label="Most sets per worker" hint="All their sets, the starting ones included. 0 = no limit." error={errors.maxSets}>
            <Input type="number" min="0" max="1000" value={form.maxSets} invalid={Boolean(errors.maxSets)} onChange={(e) => set({ maxSets: e.target.value === '' ? '' : Number(e.target.value) })} />
          </FormField>
        )}
      </div>
      <div className="dm-set-rule">
        <Switch checked={form.workerSubfolders} onChange={(v) => set({ workerSubfolders: v })} label="Workers can add their own sub-folders to a set" />
        {form.workerSubfolders && (
          <FormField label="Most sub-folders per set" hint="Yours below included. 0 = no limit." error={errors.maxSubfolders}>
            <Input type="number" min="0" max="50" value={form.maxSubfolders} invalid={Boolean(errors.maxSubfolders)} onChange={(e) => set({ maxSubfolders: e.target.value === '' ? '' : Number(e.target.value) })} />
          </FormField>
        )}
      </div>
    </div>
  );
}

const newFolder = (media, limits) => ({
  key: undefined,
  name: '',
  media: media.slice(0, 1),
  minFiles: 1,
  maxFiles: 10,
  maxSizeMb: limits?.defaultSizeMb?.[media[0]] || 20,
  instructions: '',
});

export default function FolderEditor({ folders, onChange, media, mediaOptions, limits, errors, perFile }) {
  const label = (m) => mediaOptions.find((o) => o.value === m)?.label || m;
  const update = (i, patch) => onChange(folders.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const move = (i, d) => {
    const next = [...folders];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  const err = (i, k) => errors[`folders.${i}.${k}`];

  return (
    <div className="dm-folders">
      {folders.length === 0 && (
        <p className="dm-folders-empty">
          <i className="fa-regular fa-folder-open" aria-hidden="true" /> No sub-folders: each set is a plain folder of files, in the project’s media.
        </p>
      )}
      {folders.map((f, i) => (
        <fieldset className="dm-folder" key={f.key || `new-${i}`}>
          <legend className="sr-only">Sub-folder {i + 1}</legend>
          <div className="dm-folder-head">
            <span className="dm-folder-num" aria-hidden="true">
              {i + 1}
            </span>
            <FormField className="dm-folder-name" label="Sub-folder name" required error={err(i, 'name')}>
              <Input value={f.name} maxLength={100} placeholder="e.g. Selfie video" invalid={Boolean(err(i, 'name'))} onChange={(e) => update(i, { name: e.target.value })} />
            </FormField>
            <div className="dm-folder-tools">
              <button type="button" className="dm-icon-btn" aria-label={`Move sub-folder ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                <i className="fa-solid fa-arrow-up" aria-hidden="true" />
              </button>
              <button type="button" className="dm-icon-btn" aria-label={`Move sub-folder ${i + 1} down`} disabled={i === folders.length - 1} onClick={() => move(i, 1)}>
                <i className="fa-solid fa-arrow-down" aria-hidden="true" />
              </button>
              <button type="button" className="dm-icon-btn dm-danger" aria-label={`Remove sub-folder ${i + 1}`} onClick={() => onChange(folders.filter((_, j) => j !== i))}>
                <i className="fa-solid fa-trash-can" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="row">
            {media.length > 1 && (
              <FormField col="col-md-12" label="Takes" error={err(i, 'media')}>
                <div className="dm-toggle-row" role="group" aria-label={`Media sub-folder ${i + 1} takes`}>
                  {media.map((m) => {
                    const on = f.media.includes(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        className={`dm-toggle${on ? ' active' : ''}`}
                        aria-pressed={on}
                        onClick={() => update(i, { media: on ? f.media.filter((x) => x !== m) : [...f.media, m] })}
                      >
                        {on && <i className="fa-solid fa-check" aria-hidden="true" />} {label(m)}
                      </button>
                    );
                  })}
                </div>
              </FormField>
            )}
            <FormField col="col-sm-4" label="Minimum files" error={err(i, 'minFiles')}>
              <Input type="number" min="0" max={limits.maxFiles} value={f.minFiles} invalid={Boolean(err(i, 'minFiles'))} onChange={(e) => update(i, { minFiles: e.target.value })} />
            </FormField>
            <FormField col="col-sm-4" label="Maximum files" error={err(i, 'maxFiles')}>
              <Input type="number" min="1" max={limits.maxFiles} value={f.maxFiles} invalid={Boolean(err(i, 'maxFiles'))} onChange={(e) => update(i, { maxFiles: e.target.value })} />
            </FormField>
            <FormField col="col-sm-4" label="Size limit per file" hint="MB" error={err(i, 'maxSizeMb')}>
              <Input type="number" min="1" max={limits.maxSizeMb} value={f.maxSizeMb} invalid={Boolean(err(i, 'maxSizeMb'))} onChange={(e) => update(i, { maxSizeMb: e.target.value })} />
            </FormField>
            {perFile && (
              <FormField col="col-sm-4" label="Price per file" hint="$ per accepted file. Empty = the default price per file." error={err(i, 'price')}>
                <Input type="number" min="0" step="0.01" value={f.price ?? ''} invalid={Boolean(err(i, 'price'))} onChange={(e) => update(i, { price: e.target.value })} />
              </FormField>
            )}
            <FormField col="col-md-12" label="Instructions for the worker" error={err(i, 'instructions')}>
              <Textarea
                rows={2}
                maxLength={2000}
                value={f.instructions}
                placeholder="What to upload, e.g. “A 10–20 second selfie video in daylight, face fully visible.”"
                onChange={(e) => update(i, { instructions: e.target.value })}
              />
            </FormField>
          </div>
        </fieldset>
      ))}
      <Button
        variant="light"
        icon="fa-solid fa-folder-plus"
        disabled={folders.length >= limits.maxFolders}
        onClick={() => onChange([...folders, newFolder(media, limits)])}
      >
        Add sub-folder
      </Button>
    </div>
  );
}
