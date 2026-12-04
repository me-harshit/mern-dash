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
 * Legacy dashboard stat tile (`card-body dasbox` > `.dessec` with coloured `.icons`).
 * Shows a skeleton while `loading`; links when `to` is set.
 */
export function StatCard({ icon, pink = false, value, format, title, to, loading = false, index = 0, col = 'col-lg-6 col-md-12 col-sm-12' }) {
  const inner = (
    <>
      <div className={`icons${pink ? ' pinkbg' : ''}`}>
        <i className={icon} />
      </div>
      <div style={{ flex: 1 }}>
        <div className="count">{loading ? <Skeleton width={56} height={30} /> : <CountUp value={value} format={format} />}</div>
        <div className="titletext">{title}</div>
      </div>
    </>
  );
  return (
    <div className={col}>
      <div className="card overflow-hidden border-0 ui-reveal ui-hover-lift" style={{ '--i': index }}>
        <div className="card-body dasbox">
          {to ? (
            <Link className="dessec" to={to}>
              {inner}
            </Link>
          ) : (
            <div className="dessec">{inner}</div>
          )}
        </div>
      </div>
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
