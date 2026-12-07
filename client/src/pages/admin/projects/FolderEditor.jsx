import { Button, FormField, Input, Switch, Textarea } from '../../../components/ui/index.js';

/**
 * Collection folders, defined by the admin per project (decision 2026-12-05: no folder names in code; legacy hard-coded
 * "1-3 Photos from different years", "Selfie Video", … for every image + video project). Each folder: name, which of the
 * project's media it takes, minimum / maximum files, size limit per file, instructions for the worker.
 */
const newFolder = (media, limits) => ({
  key: undefined,
  name: '',
  media: media.slice(0, 1),
  minFiles: 1,
  maxFiles: 10,
  maxSizeMb: limits?.defaultSizeMb?.[media[0]] || 20,
  instructions: '',
  repeatable: false,
  maxCopies: 0,
});

export default function FolderEditor({ folders, onChange, media, mediaOptions, limits, errors }) {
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
          <i className="fa-regular fa-folder-open" aria-hidden="true" /> No folders yet. Workers can’t upload anything until the project has at least one folder.
        </p>
      )}
      {folders.map((f, i) => (
        <fieldset className="dm-folder" key={f.key || `new-${i}`}>
          <legend className="sr-only">Folder {i + 1}</legend>
          <div className="dm-folder-head">
            <span className="dm-folder-num" aria-hidden="true">
              {i + 1}
            </span>
            <FormField className="dm-folder-name" label="Folder name" required error={err(i, 'name')}>
              <Input value={f.name} maxLength={100} placeholder="e.g. Selfie video" invalid={Boolean(err(i, 'name'))} onChange={(e) => update(i, { name: e.target.value })} />
            </FormField>
            <div className="dm-folder-tools">
              <button type="button" className="dm-icon-btn" aria-label={`Move folder ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                <i className="fa-solid fa-arrow-up" aria-hidden="true" />
              </button>
              <button type="button" className="dm-icon-btn" aria-label={`Move folder ${i + 1} down`} disabled={i === folders.length - 1} onClick={() => move(i, 1)}>
                <i className="fa-solid fa-arrow-down" aria-hidden="true" />
              </button>
              <button type="button" className="dm-icon-btn dm-danger" aria-label={`Remove folder ${i + 1}`} onClick={() => onChange(folders.filter((_, j) => j !== i))}>
                <i className="fa-solid fa-trash-can" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="row">
            {media.length > 1 && (
              <FormField col="col-md-12" label="Takes" error={err(i, 'media')}>
                <div className="dm-toggle-row" role="group" aria-label={`Media folder ${i + 1} takes`}>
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
            <div className="col-md-12 dm-folder-repeat">
              <Switch
                checked={f.repeatable}
                onChange={(v) => update(i, { repeatable: v })}
                label="Workers add their own copies of this folder (e.g. one folder per person photographed)"
              />
              {f.repeatable && (
                <FormField label="Copies per worker" hint="0 = no limit" error={err(i, 'maxCopies')}>
                  <Input type="number" min="0" max="1000" value={f.maxCopies ?? 0} invalid={Boolean(err(i, 'maxCopies'))} onChange={(e) => update(i, { maxCopies: e.target.value })} />
                </FormField>
              )}
            </div>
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
        Add folder
      </Button>
    </div>
  );
}
