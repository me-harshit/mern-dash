import { CheckboxGroup, Check, FormField, Input, MultiSelect, RadioGroup, Select } from '../../../components/ui/index.js';
import LanguagePairs from './LanguagePairs.jsx';

const COL = { 6: 'col-sm-12 col-md-6', 12: 'col-sm-12 col-md-12' };
const today = () => new Date().toISOString().slice(0, 10);

/**
 * Renders one questionnaire field from the server schema (server/src/data/completeProfile.js).
 * `set(name, value)` updates any answer (some fields write more than one key).
 */
export default function QuestionField({ field: f, answers, set, errors, lookups }) {
  const value = answers[f.name];
  const error = errors[f.name];
  const label = f.required ? (
    <>
      {f.label} <span className="text-muted">(Required)</span>
    </>
  ) : (
    f.label
  );

  let control;
  switch (f.type) {
    case 'select':
      control = (
        <Select
          value={value}
          onChange={(v) => set(f.name, v)}
          options={f.options === 'countries' ? lookups.countries : f.options}
          placeholder={f.placeholder}
        />
      );
      break;
    case 'radio':
      control = <RadioGroup value={value} onChange={(v) => set(f.name, v)} options={f.options} inline={f.options.length <= 3} />;
      break;
    case 'checkboxes':
      control = (
        <>
          <CheckboxGroup value={value} onChange={(v) => set(f.name, v)} options={f.options} columns={f.options.length > 6 ? 3 : 1} />
          {f.other && value.includes('OTHER') && (
            <Input
              className="mt-2 ui-fade"
              placeholder="Please specify if other"
              value={answers[f.other]}
              onChange={(e) => set(f.other, e.target.value)}
              aria-label="Please specify"
            />
          )}
        </>
      );
      break;
    case 'check':
      return (
        <div className={COL[f.col]}>
          <Check checked={value} onChange={(v) => set(f.name, v)} label={f.label} />
        </div>
      );
    case 'text':
      control = <Input type="text" value={value} onChange={(e) => set(f.name, e.target.value)} maxLength={255} />;
      break;
    case 'date':
      control = <Input type="date" value={value} max={today()} min="1900-01-01" onChange={(e) => set(f.name, e.target.value)} />;
      break;
    case 'income':
      control = (
        <div className="row">
          <div className="col-sm-4 col-md-4 mb-2">
            <Select
              value={answers[f.currencyField]}
              onChange={(v) => set(f.currencyField, v)}
              options={f.currencies}
              placeholder="Currency"
            />
          </div>
          <div className="col-sm-4 col-md-4 mb-2">
            <Input
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              placeholder="Amount"
              value={value}
              invalid={Boolean(error)}
              onChange={(e) => set(f.name, e.target.value)}
              aria-label="Household income amount"
            />
          </div>
          <div className="col-sm-4 col-md-4 mb-2">
            <Select value={answers[f.periodField]} onChange={(v) => set(f.periodField, v)} options={f.periods} placeholder="Period" />
          </div>
        </div>
      );
      break;
    case 'language':
      control = (
        <Select value={value} onChange={(v) => set(f.name, v)} options={lookups.languages} placeholder="Select your languages" />
      );
      break;
    case 'languages':
      control = (
        <MultiSelect value={value} onChange={(v) => set(f.name, v)} options={lookups.languages} placeholder="Select your languages" />
      );
      break;
    case 'languagePairs':
      control = <LanguagePairs value={value} onChange={(v) => set(f.name, v)} languages={lookups.languages} />;
      break;
    default:
      control = null;
  }

  return (
    <FormField col={COL[f.col]} label={label} error={error}>
      {control}
    </FormField>
  );
}
