import { ChoiceCards, FormField, Input, Select } from '../../../components/ui/index.js';

/**
 * Speech work settings (user decisions 2026-12-10): how many prompts each participant holds at a time, an optional cap on
 * accepted prompts, the recording rules and the pay per accepted minute / hour of audio. The prompts themselves are managed on
 * the project's Prompt pool page, not in this form.
 */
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

export default function SpeechSetup({ form, set, errors, limits }) {
  return (
    <div className="dm-set-setup">
      <h3 className="dm-form-subtitle">Payment</h3>
      <ChoiceCards label="Payment by" value={form.payUnit} onChange={(v) => set({ payUnit: v })} options={UNITS} meta={UNIT_META} invalid={Boolean(errors.payUnit)} />
      <div className="row mt-3">
        <FormField
          col="col-sm-6"
          label={form.payUnit === 'hour' ? 'Price per accepted hour' : 'Price per accepted minute'}
          hint="$. A participant’s negotiated rate (same unit) overrides it."
          error={errors.price}
        >
          <Input type="number" min="0" step="0.01" value={form.price} invalid={Boolean(errors.price)} onChange={(e) => set({ price: e.target.value })} />
        </FormField>
      </div>

      <h3 className="dm-form-subtitle mt-4">Prompts</h3>
      <p className="dm-hint-line">
        One shared pool, handed out in import order: every participant records different prompts. Add them on the project’s Prompt pool page after saving.
      </p>
      <div className="row">
        <FormField
          col="col-sm-6"
          label="Prompts per participant"
          hint={`1–${limits.maxPerParticipant}. How many each person holds at a time; an accepted recording frees a slot for a new prompt.`}
          error={errors.perParticipant}
        >
          <Input type="number" min="1" max={limits.maxPerParticipant} value={form.perParticipant} invalid={Boolean(errors.perParticipant)} onChange={(e) => set({ perParticipant: num(e.target.value) })} />
        </FormField>
        <FormField col="col-sm-6" label="Most accepted per participant" hint="Optional. Empty = no limit; nobody is given more prompts once they reach it." error={errors.maxAccepted}>
          <Input
            type="number"
            min="0"
            placeholder="No limit"
            value={form.maxAccepted || ''}
            invalid={Boolean(errors.maxAccepted)}
            onChange={(e) => set({ maxAccepted: num(e.target.value) })}
          />
        </FormField>
      </div>
      <p className="dm-hint-line mt-1">
        A prompt rejected {limits.maxRejections} times, or skipped, goes to someone else. Prompts held by someone inactive for {limits.idleDays} days go back to the pool.
      </p>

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
