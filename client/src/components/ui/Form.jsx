import { cloneElement, isValidElement, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useDisclosure } from './hooks.js';
import { PASSWORD_RULES, normalizeOptions as normalize } from './utils.js';

/* ======================================================================= field */

/**
 * Legacy form group: `.input-box > .form-group > label.form-label.fs-12 + control + p.text-danger`.
 * The child control gets the generated id (label association) and `is-danger` when there's an error.
 */
export function FormField({ label, hint, required, error, col, children, className = '' }) {
  const id = useId();
  // only kit components (not plain DOM elements / fragments) understand the id/invalid props
  const isComponent = isValidElement(children) && typeof children.type === 'function';
  const control = isComponent
    ? cloneElement(children, {
        id: children.props.id || id,
        invalid: children.props.invalid ?? Boolean(error),
        'aria-invalid': error ? true : undefined,
      })
    : children;
  const body = (
    <div className={`input-box ${className}`}>
      <div className="form-group">
        {label && (
          <label className="form-label fs-12" htmlFor={isComponent ? children.props.id || id : undefined}>
            {label} {hint && <span className="text-muted">({hint})</span>}
            {required && (
              <span className="text-required" aria-hidden="true">
                <i className="fa-solid fa-asterisk" />
              </span>
            )}
          </label>
        )}
        {control}
        {error && <p className="text-danger fs-12 mb-0 mt-1 ui-fade">{error}</p>}
      </div>
    </div>
  );
  return col ? <div className={col}>{body}</div> : body;
}

/** Legacy text input (`form-control`, `is-danger` on error). */
export function Input({ invalid, className = '', ...rest }) {
  return <input className={`form-control${invalid ? ' is-danger' : ''} ${className}`} {...rest} />;
}

/** Legacy textarea (). */
export function Textarea({ invalid, className = '', rows = 5, ...rest }) {
  return <textarea className={`form-control${invalid ? ' is-danger' : ''} ${className}`} rows={rows} {...rest} />;
}

/* ==================================================================== password */

/** Password field with show/hide toggle. */
export function PasswordInput({ invalid, className = '', inputClassName = 'form-control', ...rest }) {
  const [show, setShow] = useState(false);
  return (
    <div className={`ui-password ${className}`}>
      <input
        type={show ? 'text' : 'password'}
        className={`${inputClassName}${invalid ? ' is-danger' : ''}`}
        {...rest}
      />
      <button
        type="button"
        className="ui-password-toggle"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? 'Hide password' : 'Show password'}
        tabIndex={-1}
      >
        <i className={show ? 'fa fa-eye' : 'fa fa-eye-slash'} />
      </button>
    </div>
  );
}

/** Live strength bar + rule checklist. `showRules` lists which requirements are met. */
export function PasswordStrength({ value = '', showRules = true }) {
  if (!value) return null;
  const passed = PASSWORD_RULES.filter((r) => r.test(value)).length;
  const levels = [
    { label: 'Too weak', color: '#f22d55' },
    { label: 'Weak', color: '#f22d55' },
    { label: 'Fair', color: '#fca61b' },
    { label: 'Good', color: '#5a98f5' },
    { label: 'Strong', color: '#25a050' },
  ];
  const level = levels[Math.max(0, passed - 1)];
  return (
    <div className="ui-strength ui-fade" aria-live="polite">
      <div className="ui-strength-bar">
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} style={{ background: i <= passed ? level.color : undefined }} />
        ))}
      </div>
      <div className="ui-strength-label" style={{ color: level.color }}>
        {level.label}
      </div>
      {showRules && (
        <ul className="ui-strength-rules">
          {PASSWORD_RULES.map((r) => {
            const ok = r.test(value);
            return (
              <li key={r.key} className={ok ? 'ok' : ''}>
                <i className={ok ? 'fa-solid fa-check' : 'fa-regular fa-circle'} /> {r.label}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ====================================================================== select */


function useListKeyboard(items, onPick, open) {
  const [active, setActive] = useState(0);
  const onKeyDown = (e) => {
    if (!open || !items.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(items.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (items[active]) onPick(items[active]);
    }
  };
  return { active, setActive, onKeyDown };
}

/**
 * Searchable single select styled like the legacy fields (replaces the old "awselect" plugin).
 * Search box appears automatically for long lists.
 */
export function Select({ id, value, onChange, options, placeholder = 'Select', invalid, searchable, disabled }) {
  const opts = useMemo(() => normalize(options), [options]);
  const [open, setOpen, ref] = useDisclosure();
  const [query, setQuery] = useState('');
  const listRef = useRef(null);
  const withSearch = searchable ?? opts.length > 10;
  const filtered = query ? opts.filter((o) => o.label.toLowerCase().includes(query.toLowerCase())) : opts;
  const selected = opts.find((o) => String(o.value) === String(value));

  const pick = (o) => {
    onChange(o.value);
    setOpen(false);
    setQuery('');
  };
  const { active, setActive, onKeyDown } = useListKeyboard(filtered, pick, open);

  // keep the highlighted option in view
  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  return (
    <div className={`ui-select${open ? ' open' : ''}`} ref={ref} onKeyDown={onKeyDown}>
      <button
        id={id}
        type="button"
        className={`form-control ui-select-trigger${invalid ? ' is-danger' : ''}`}
        onClick={() => {
          setOpen((o) => !o);
          setActive(Math.max(0, filtered.findIndex((o) => o === selected)));
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
      >
        <span className="ui-select-value">
          {selected?.image && <img src={selected.image} alt="" style={{ width: 18, marginRight: 8 }} />}
          {selected ? selected.label : <span className="text-muted">{placeholder}</span>}
        </span>
        <i className="fa-solid fa-chevron-down ui-chevron" />
      </button>
      {open && (
        <div className="ui-select-menu ui-menu-enter">
          {withSearch && (
            <input
              className="ui-select-search"
              placeholder="Search…"
              value={query}
              autoFocus
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
            />
          )}
          <ul className="ui-select-options" role="listbox" ref={listRef}>
            {filtered.length === 0 && <li className="ui-select-empty">No results found</li>}
            {filtered.map((o, i) => (
              <li
                key={o.value}
                role="option"
                aria-selected={o === selected}
                className={`ui-select-option${i === active ? ' active' : ''}${o === selected ? ' selected' : ''}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o);
                }}
              >
                {o.image && <img src={o.image} alt="" />}
                {o.label}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Multi select with removable chips (legacy select2 "Known languages" look). value: array of option values. */
/**
 * Chips multi-select. For long server-side lists pass `onQueryChange` (called with the typed text) and feed the
 * matches back through `options` (keep the selected ones in it so their chips keep a label).
 */
export function MultiSelect({ id, value = [], onChange, options, placeholder = 'Select', invalid, onQueryChange, emptyText = 'No results found' }) {
  const opts = useMemo(() => normalize(options), [options]);
  const byValue = useMemo(() => Object.fromEntries(opts.map((o) => [String(o.value), o])), [opts]);
  const [open, setOpen, ref] = useDisclosure();
  const [query, setQuery] = useState('');
  const inputRef = useRef(null);
  const selected = value.map(String);
  const remaining = opts.filter(
    (o) => !selected.includes(String(o.value)) && o.label.toLowerCase().includes(query.toLowerCase())
  );

  const add = (o) => {
    onChange([...value, o.value]);
    setQuery('');
    onQueryChange?.('');
    inputRef.current?.focus();
  };
  const remove = (v) => onChange(value.filter((x) => String(x) !== String(v)));
  const { active, setActive, onKeyDown } = useListKeyboard(remaining, add, open);

  return (
    <div className={`ui-select${open ? ' open' : ''}`} ref={ref}>
      <div
        className={`form-control ui-multi${invalid ? ' is-danger' : ''}`}
        style={{ height: 'auto', minHeight: 44, cursor: 'text' }}
        onClick={() => {
          setOpen(true);
          inputRef.current?.focus();
        }}
      >
        <div className="ui-chips">
          {selected.map((v) => (
            <span className="ui-chip" key={v}>
              {byValue[v]?.image && <img src={byValue[v].image} alt="" />}
              {byValue[v]?.label || v}
              <button
                type="button"
                aria-label={`Remove ${byValue[v]?.label || v}`}
                onClick={(e) => {
                  e.stopPropagation();
                  remove(v);
                }}
              >
                ×
              </button>
            </span>
          ))}
          <input
            id={id}
            ref={inputRef}
            className="ui-chip-input"
            value={query}
            placeholder={selected.length ? '' : placeholder}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              onQueryChange?.(e.target.value);
              setActive(0);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Backspace' && !query && selected.length) remove(selected[selected.length - 1]);
              onKeyDown(e);
            }}
          />
        </div>
      </div>
      {open && (
        <div className="ui-select-menu ui-menu-enter">
          <ul className="ui-select-options" role="listbox">
            {remaining.length === 0 && <li className="ui-select-empty">{emptyText}</li>}
            {remaining.map((o, i) => (
              <li
                key={o.value}
                role="option"
                aria-selected="false"
                className={`ui-select-option${i === active ? ' active' : ''}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  add(o);
                }}
              >
                {o.image && <img src={o.image} alt="" />}
                {o.label}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ======================================================================== file */

/**
 * Legacy "file-browser" input (read-only name field + Browse button) with an image preview.
 * `file` is controlled: pass the File (or null) and receive the new one in onChange.
 */
export function FileInput({ id, file, onChange, accept, invalid, placeholder = 'choose', preview = true }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!file || !preview || !file.type?.startsWith('image/')) return undefined;
    const u = URL.createObjectURL(file);
    const raf = requestAnimationFrame(() => setUrl(u));
    return () => {
      cancelAnimationFrame(raf);
      URL.revokeObjectURL(u);
      setUrl(null);
    };
  }, [file, preview]);

  return (
    <>
      <div className="input-group file-browser">
        <input
          type="text"
          className={`form-control border-right-0 browse-file${invalid ? ' is-danger' : ''}`}
          placeholder={placeholder}
          style={{ marginRight: 80 }}
          value={file?.name || ''}
          readOnly
        />
        <label className="input-group-btn">
          <span className="btn btn-primary special-btn">
            Browse{' '}
            <input id={id} type="file" accept={accept} style={{ display: 'none' }} onChange={(e) => onChange(e.target.files?.[0] || null)} />
          </span>
        </label>
      </div>
      {file && (
        <div className="ui-file-preview">
          {url && <img src={url} alt="Preview" />}
          <span className="text-muted">
            {file.name} · {(file.size / 1024).toFixed(0)} KB
          </span>
          <button type="button" className="btn btn-sm btn-link text-danger p-0" onClick={() => onChange(null)}>
            Remove
          </button>
        </div>
      )}
    </>
  );
}

/**
 * Read-only value with a copy button (legacy referral link box: `.referral-social-icons` + `btn create-project`).
 *   <CopyInput value={url} label="Copy Referral Link" onCopied={() => toast.success('Copied')} />
 */
export function CopyInput({ value, label = 'Copy', onCopied, className = '', id }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return;
    }
    setCopied(true);
    onCopied?.();
  };
  return (
    <div className={`ui-copy ${className}`}>
      <input id={id} type="text" className="form-control" readOnly value={value} onFocus={(e) => e.target.select()} aria-label={id ? undefined : label} />
      <button type="button" className={`ui-copy-btn${copied ? ' copied' : ''}`} onClick={copy} title={label} aria-label={label}>
        <i className={copied ? 'fa-solid fa-check' : 'fa-regular fa-copy'} aria-hidden="true" />
        <span>{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </div>
  );
}
