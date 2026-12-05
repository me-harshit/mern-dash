import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCountUp } from './hooks.js';
import { Skeleton } from './Feedback.jsx';

/**
 * Legacy card (`card border-0` + optional `card-header` title and footer).
 *   <Card title="Edit Profile" footer={<Button>Save</Button>}>…</Card>
 */
export function Card({ title, actions, footer, children, className = '', bodyClassName = '', reveal, index = 0, ...rest }) {
  return (
    <div
      className={`card border-0 ${reveal ? 'ui-reveal' : ''} ${className}`}
      style={reveal ? { '--i': index } : undefined}
      {...rest}
    >
      {(title || actions) && (
        <div className="card-header">
          {title && <h3 className="card-title">{title}</h3>}
          {actions && <div className="ml-auto">{actions}</div>}
        </div>
      )}
      <div className={`card-body ${bodyClassName}`}>{children}</div>
      {footer && <div className="card-footer border-0 text-right">{footer}</div>}
    </div>
  );
}

/** Read-only "Label: value" block of the legacy detail pages (ticket / notification views). */
export function DetailField({ label, value, col = 'col-lg-4 col-md-4 col-12', children }) {
  return (
    <div className={col}>
      <h6 className="font-weight-bold mb-1">{label}: </h6>
      {children ?? <span className="fs-14">{value}</span>}
    </div>
  );
}

/** Number that counts up when it appears. `format` turns the animated value into text. */
export function CountUp({ value, format = (n) => Math.round(n).toLocaleString('en-US') }) {
  const shown = useCountUp(value);
  return <>{format(shown)}</>;
}

/**
 * KPI card (2026 redesign of the legacy dashboard stat tile): tinted icon tile, big number that counts up, label,
 * "View →" when it links. Shows a skeleton while `loading`. `tone`: blue (default) | pink | green | amber
 * (`pink` kept for the legacy call sites). `col` = the Bootstrap column wrapper.
 */
export function StatCard({ icon, pink = false, tone, value, format, title, note, to, loading = false, index = 0, col = 'col-lg-6 col-md-12 col-sm-12' }) {
  const t = tone || (pink ? 'pink' : 'blue');
  const inner = (
    <>
      <span className="dm-kpi-top">
        <span className={`dm-tile${t !== 'blue' ? ` dm-tone-${t}` : ''}`}>
          <i className={icon} aria-hidden="true" />
        </span>
        {to && <span className="dm-kpi-link">View →</span>}
      </span>
      <span className="dm-kpi-value">{loading ? <Skeleton width={72} height={28} /> : <CountUp value={value} format={format} />}</span>
      <span className="dm-kpi-label">{title}</span>
      {note && <span className="dm-kpi-note">{loading ? <Skeleton width={120} height={12} /> : note}</span>}
    </>
  );
  const props = { className: 'dm-kpi dm-rise', style: { '--i': index } };
  return (
    <div className={col}>
      {to ? (
        <Link to={to} {...props}>
          {inner}
        </Link>
      ) : (
        <div {...props}>{inner}</div>
      )}
    </div>
  );
}

/** Legacy striped progress bar with a smooth fill. */
export function ProgressBar({ value = 0, color = '#a6477f', track = '#888', height = 15 }) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  // start empty, then fill on the next frame so the width transition plays
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(pct));
    return () => cancelAnimationFrame(id);
  }, [pct]);
  return (
    <div className="progress mb-3" style={{ height, backgroundColor: track, borderRadius: height }}>
      <div
        className="progress-bar progress-bar-striped progress-bar-animated ui-progress-fill"
        role="progressbar"
        style={{ width: `${shown}%`, borderRadius: height, backgroundColor: color }}
        aria-valuenow={pct}
        aria-valuemin="0"
        aria-valuemax="100"
      />
    </div>
  );
}
