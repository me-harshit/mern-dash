import { useId, useMemo, useRef } from 'react';
import { normalizeOptions } from './utils.js';

/**
 * Choice controls in the legacy Bootstrap markup (`.form-check` + `.form-check-input` + `.form-check-label`).
 * Options: strings, [value, label] pairs, or { value, label } objects.
 */

/** Single-answer radios. `inline` puts them on one row (legacy Yes/No questions). */
export function RadioGroup({ name, value, onChange, options, inline = false, invalid }) {
  const uid = useId();
  const opts = useMemo(() => normalizeOptions(options), [options]);
  return (
    <div className={`ui-choices${inline ? ' ui-choices-inline' : ''}${invalid ? ' ui-choices-invalid' : ''}`} role="radiogroup">
      {opts.map((o, i) => {
        const id = `${uid}-${i}`;
        return (
          <div className={`form-check${inline ? ' form-check-inline' : ''}`} key={o.value}>
            <input
              className="form-check-input"
              type="radio"
              id={id}
              name={name || uid}
              value={o.value}
              checked={String(value) === String(o.value)}
              onChange={() => onChange(o.value)}
            />
            <label className="form-check-label" htmlFor={id}>
              {o.label}
            </label>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Radio choice shown as selectable cards (payment method, plan …). `meta` maps a value to { icon, text, disabled }.
 *   <ChoiceCards name="method" value={v} onChange={setV} options={[['PayPal','PayPal']]} meta={{ PayPal: { icon: 'fa-brands fa-paypal' } }} />
 */
export function ChoiceCards({ name, value, onChange, options, meta = {}, invalid, label }) {
  const uid = useId();
  const opts = useMemo(() => normalizeOptions(options), [options]);
  return (
    <div className={`dm-choice-cards${invalid ? ' dm-invalid' : ''}`} role="radiogroup" aria-label={label}>
      {opts.map((o) => {
        const m = meta[o.value] || {};
        const checked = String(value) === String(o.value);
        return (
          <label className={`dm-choice-card${checked ? ' dm-checked' : ''}${m.disabled ? ' dm-disabled' : ''}`} key={o.value}>
            <input type="radio" name={name || uid} value={o.value} checked={checked} disabled={m.disabled} onChange={() => onChange(o.value)} />
            {m.icon && (
              <span className="dm-tile" aria-hidden="true">
                <i className={m.icon} />
              </span>
            )}
            <span className="dm-choice-text">
              <strong>{o.label}</strong>
              {m.text && <small>{m.text}</small>}
            </span>
            <i className="fa-solid fa-circle-check dm-choice-check" aria-hidden="true" />
          </label>
        );
      })}
    </div>
  );
}

/** Multiple-answer checkboxes; value is an array. `columns` lays long lists out in a grid. */
export function CheckboxGroup({ value = [], onChange, options, columns = 1, invalid }) {
  const uid = useId();
  const opts = useMemo(() => normalizeOptions(options), [options]);
  const selected = value.map(String);
  const toggle = (v) =>
    onChange(selected.includes(String(v)) ? value.filter((x) => String(x) !== String(v)) : [...value, v]);
  return (
    <div
      className={`ui-choices ui-choices-grid${invalid ? ' ui-choices-invalid' : ''}`}
      style={{ '--cols': columns }}
      role="group"
    >
      {opts.map((o, i) => {
        const id = `${uid}-${i}`;
        return (
          <div className="form-check" key={o.value}>
            <input
              className="form-check-input"
              type="checkbox"
              id={id}
              checked={selected.includes(String(o.value))}
              onChange={() => toggle(o.value)}
            />
            <label className="form-check-label" htmlFor={id}>
              {o.label}
            </label>
          </div>
        );
      })}
    </div>
  );
}

/** One checkbox with its label (e.g. "I have work experience in proofreading."). */
export function Check({ checked, onChange, label, id }) {
  const uid = useId();
  return (
    <div className="form-check">
      <input className="form-check-input" type="checkbox" id={id || uid} checked={Boolean(checked)} onChange={(e) => onChange(e.target.checked)} />
      <label className="form-check-label" htmlFor={id || uid}>
        {label}
      </label>
    </div>
  );
}

/** Legacy on/off switch (`.switch-btn`) with a label to its right. */
export function Switch({ checked, onChange, label }) {
  const uid = useId();
  return (
    <label className="ui-switch" htmlFor={uid}>
      <input id={uid} type="checkbox" checked={Boolean(checked)} onChange={(e) => onChange(e.target.checked)} />
      <span className="ui-switch-track" aria-hidden="true" />
      {label && <span className="ui-switch-label">{label}</span>}
    </label>
  );
}

/**
 * Segmented control — one look for every filter / view switch / short choice (quick filters, tabs, "By month | This month",
 * response status…): a pill track with spaced options, the chosen one raised.
 *   <SegmentedControl label="Status" value={status} onChange={setStatus}
 *     options={[{ value: '', label: 'All' }, { value: 'review', label: 'To review', count: 5, tone: 'amber' }]} />
 * options: [value, label] pairs or { value, label, count?, tone?: 'amber' | 'muted' (default), icon?, disabled? }.
 * A count shows when > 0 (or a non-empty text, e.g. "Signed"). Arrow keys move the choice (radio group). `scroll` keeps one row and scrolls on phones;
 * `block` stretches it to the full width.
 */
export function SegmentedControl({ value, onChange, options, label, scroll = false, block = false, size, className = '' }) {
  const opts = useMemo(() => normalizeOptions(options), [options]);
  const refs = useRef([]);
  const current = opts.findIndex((o) => String(o.value ?? '') === String(value ?? ''));
  const pick = (i) => {
    const o = opts[i];
    if (!o || o.disabled) return;
    if (String(o.value ?? '') !== String(value ?? '')) onChange(o.value);
  };
  const onKey = (e, i) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const enabled = opts.map((o, n) => (o.disabled ? -1 : n)).filter((n) => n >= 0);
    if (!enabled.length) return;
    const pos = Math.max(0, enabled.indexOf(i));
    const next = e.key === 'Home' ? enabled[0] : e.key === 'End' ? enabled[enabled.length - 1] : enabled[(pos + step + enabled.length) % enabled.length];
    pick(next);
    refs.current[next]?.focus();
  };
  return (
    <div
      className={`dm-quick${scroll ? ' dm-quick-scroll' : ''}${block ? ' dm-quick-block' : ''}${size === 'sm' ? ' dm-quick-sm' : ''} ${className}`.trim()}
      role="radiogroup"
      aria-label={label}
    >
      {opts.map((o, i) => {
        const on = i === current;
        return (
          <button
            key={String(o.value ?? i)}
            ref={(el) => (refs.current[i] = el)}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on || (current < 0 && i === 0) ? 0 : -1}
            disabled={o.disabled}
            className={`dm-quick-btn${on ? ' active' : ''}`}
            onClick={() => pick(i)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {o.icon && <i className={o.icon} aria-hidden="true" />}
            {o.label}
            {(typeof o.count === 'string' ? o.count : o.count > 0) && (
              <span className={`dm-quick-count${o.tone === 'amber' ? '' : ' muted'}`}>{typeof o.count === 'number' ? o.count.toLocaleString() : o.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Legacy vertical step tabs (`.sidetab` — numbered pills, active one pink).
 * steps: [{ key, label, done? }]
 */
export function StepTabs({ steps, active, onChange }) {
  const done = steps.filter((s) => s.done).length;
  return (
    <div className="card dm-stepper-card">
      <div className="dm-stepper-head">
        <span>Your progress</span>
        <strong>
          {done}/{steps.length}
        </strong>
      </div>
      <div className="dm-stepper-bar" aria-hidden="true">
        <span style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="dm-stepper" role="tablist" aria-orientation="vertical">
        {steps.map((s, i) => (
          <li key={s.key} className={`${active === i ? 'dm-current' : ''}${s.done ? ' dm-done' : ''}`}>
            <a
              href={`#${s.key}`}
              role="tab"
              aria-selected={active === i}
              className="dm-stepper-link"
              onClick={(e) => {
                e.preventDefault();
                onChange(i);
              }}
            >
              <span className="dm-stepper-num" aria-hidden="true">
                {s.done ? <i className="fa-solid fa-check" /> : String(i + 1).padStart(2, '0')}
              </span>
              <span className="dm-stepper-label">{s.label}</span>
              {s.done && <span className="sr-only">(completed)</span>}
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}
