import { ChoiceCards, FormField, Input, Select } from '../../../components/ui/index.js';

/**
 * Read Aloud work settings (user decisions 2026-12-10): how prompts reach workers, the recording rules and the pay per accepted
 * minute / hour of audio. The prompts themselves are managed on the project page (Prompts), not in this form.
 */
const MODES = [
  { value: 'pool', label: 'Pool split into batches' },
  { value: 'script', label: 'Same script for everyone' },
];
const MODE_META = {
  pool: { icon: 'fa-regular fa-layer-group', text: 'Every prompt is recorded once. Workers take the next batch of prompts themselves.' },
  script: { icon: 'fa-regular fa-scroll', text: 'Every worker records all the prompts (e.g. one script read by many speakers).' },
};
const UNITS = [
  { value: 'minute', label: 'Per minute' },
  { value: 'hour', label: 'Per hour' },
];
const UNIT_META = {
  minute: { icon: 'fa-regular fa-stopwatch', text: 'Paid for every accepted minute of audio.' },
  hour: { icon: 'fa-regular fa-clock', text: 'Paid for every accepted hour of audio (pro rata).' },
};
const RATE_LABEL = { 16000: '16 kHz (speech)', 18000: '18 kHz', 22050: '22.05 kHz', 44100: '44.1 kHz (CD quality)', 48000: '48 kHz' };

const num = (v) => (v === '' ? '' : Number(v));

export default function ReadAloudSetup({ form, set, errors, limits, locked }) {
  const pool = form.promptMode === 'pool';
  return (
    <div className="dm-set-setup">
      <h3 className="dm-form-subtitle">Payment</h3>
      <ChoiceCards label="Payment by" value={form.payUnit} onChange={(v) => set({ payUnit: v })} options={UNITS} meta={UNIT_META} invalid={Boolean(errors.payUnit)} />
      <div className="row mt-3">
        <FormField
          col="col-sm-6"
          label={form.payUnit === 'hour' ? 'Price per accepted hour' : 'Price per accepted minute'}
          hint="$. A worker’s negotiated rate (same unit) overrides it."
          error={errors.price}
        >
          <Input type="number" min="0" step="0.01" value={form.price} invalid={Boolean(errors.price)} onChange={(e) => set({ price: e.target.value })} />
        </FormField>
      </div>

      <h3 className="dm-form-subtitle mt-4">Prompts</h3>
      <p className="dm-hint-line">Add the prompts on the project page after saving (Prompts: import a CSV of name,text or upload images).</p>
      <ChoiceCards
        label="How prompts are given out"
        value={form.promptMode}
        onChange={(v) => set({ promptMode: v })}
        options={MODES}
        meta={Object.fromEntries(MODES.map((m) => [m.value, { ...MODE_META[m.value], disabled: locked && m.value !== form.promptMode }]))}
        invalid={Boolean(errors.promptMode)}
      />
      {errors.promptMode && <div className="invalid-feedback d-block">{errors.promptMode[0]}</div>}
      {locked && <p className="dm-hint-line mt-2">Workers already have batches, so this can’t change any more.</p>}
      {pool && (
        <div className="row mt-3">
          <FormField col="col-sm-6" label="Prompts per batch" hint={`1–${limits.maxBatchSize}`} error={errors.batchSize}>
            <Input type="number" min="1" max={limits.maxBatchSize} value={form.batchSize} invalid={Boolean(errors.batchSize)} onChange={(e) => set({ batchSize: num(e.target.value) })} />
          </FormField>
          <FormField col="col-sm-6" label="Batches per worker" hint="In total. 0 = no limit. One open batch at a time." error={errors.maxBatches}>
            <Input type="number" min="0" max="1000" value={form.maxBatches} invalid={Boolean(errors.maxBatches)} onChange={(e) => set({ maxBatches: num(e.target.value) })} />
          </FormField>
        </div>
      )}

      <h3 className="dm-form-subtitle mt-4">Recording</h3>
      <p className="dm-hint-line">Recorded in the browser as mono WAV.</p>
      <div className="row">
        <FormField col="col-sm-4" label="Sample rate" error={errors.sampleRate}>
          <Select value={String(form.sampleRate)} onChange={(v) => set({ sampleRate: Number(v) })} options={limits.sampleRates.map((r) => ({ value: String(r), label: RATE_LABEL[r] || `${r} Hz` }))} />
        </FormField>
        <FormField col="col-sm-4" label="Shortest recording" hint="Seconds. 0 = no rule." error={errors.minSeconds}>
          <Input type="number" min="0" max={limits.maxSeconds} value={form.minSeconds} invalid={Boolean(errors.minSeconds)} onChange={(e) => set({ minSeconds: num(e.target.value) })} />
        </FormField>
        <FormField col="col-sm-4" label="Longest recording" hint="Seconds. 0 = no limit." error={errors.maxSeconds}>
          <Input type="number" min="0" max={limits.maxSeconds} value={form.maxSeconds} invalid={Boolean(errors.maxSeconds)} onChange={(e) => set({ maxSeconds: num(e.target.value) })} />
        </FormField>
      </div>
    </div>
  );
}
