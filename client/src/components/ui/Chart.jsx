import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';

/**
 * Single-series bar chart (SVG, no library). One validated hue per mode: --dm-chart-1.
 *   <BarChart label="New registrations per month" data={[{ key: 1, label: 'Jan', title: 'January 2026', value: 415 }]} />
 * - thin bars with a 4px rounded top on the baseline, recessive grid, one y axis;
 * - hover / tap / arrow keys show a tooltip for one bar (the whole column is the hit target);
 * - "View as table" swaps the plot for a table (also kept for screen readers).
 */
const PAD = { top: 12, right: 8, bottom: 26 };

function niceMax(max) {
  if (max <= 4) return 4;
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw);
  return step * 4;
}

export function BarChart({ data, label, height = 240, format = (n) => n.toLocaleString(), unit = '' }) {
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(null);
  const [table, setTable] = useState(false);
  const titleId = useId();

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [table]);

  const max = useMemo(() => niceMax(Math.max(0, ...data.map((d) => d.value))), [data]);
  const ticks = [0, 1, 2, 3, 4].map((i) => (max / 4) * i);
  const left = Math.max(...ticks.map((t) => format(t).length)) * 7 + 10;
  const plotW = Math.max(0, width - left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const band = data.length ? plotW / data.length : 0;
  const barW = Math.max(3, Math.min(28, band * 0.62));
  const every = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 34))));
  const y = (v) => PAD.top + plotH - (v / max) * plotH;

  const bar = (d, i) => {
    if (!d.value) return null;
    const x = left + i * band + (band - barW) / 2;
    const top = y(d.value);
    const h = PAD.top + plotH - top;
    const r = Math.min(4, barW / 2, h);
    const path = `M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${top + h} Z`;
    return <path key={d.key} d={path} className="ui-chart-bar" style={{ '--i': i }} />;
  };

  const onKey = (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const last = data.length - 1;
    const cur = active ?? -1;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? last : e.key === 'ArrowLeft' ? Math.max(0, cur - 1) : Math.min(last, cur + 1);
    setActive(next);
  };

  const a = active != null ? data[active] : null;
  const tipX = a ? left + active * band + band / 2 : 0;
  const tipY = a ? Math.min(y(a.value), PAD.top + plotH) - 8 : 0;

  const tableView = (
    <table className={table ? 'ui-chart-table' : 'ui-sr-only'}>
      <caption className="ui-sr-only">{label}</caption>
      <thead>
        <tr>
          <th scope="col">Period</th>
          <th scope="col">{unit || 'Value'}</th>
        </tr>
      </thead>
      <tbody>
        {data.map((d) => (
          <tr key={d.key}>
            <th scope="row">{d.title || d.label}</th>
            <td>{format(d.value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="ui-chart">
      {table ? (
        <div className="ui-chart-table-wrap">{tableView}</div>
      ) : (
        <div ref={wrapRef} className="ui-chart-plot" style={{ height }} onMouseLeave={() => setActive(null)}>
          {width > 0 && (
            <svg
              width={width}
              height={height}
              role="img"
              aria-labelledby={titleId}
              tabIndex={0}
              onKeyDown={onKey}
              onFocus={() => setActive((v) => v ?? data.findLastIndex((d) => d.value > 0))}
              onBlur={() => setActive(null)}
            >
              <title id={titleId}>{`${label}. Use the left and right arrow keys to read each bar.`}</title>
              <g className="ui-chart-axis">
                {ticks.map((t) => (
                  <g key={t}>
                    <line className={t ? 'ui-chart-grid' : 'ui-chart-base'} x1={left} x2={left + plotW} y1={y(t)} y2={y(t)} />
                    <text x={left - 8} y={y(t)} dy="0.32em" textAnchor="end">
                      {format(t)}
                    </text>
                  </g>
                ))}
                {data.map((d, i) =>
                  i % every === 0 ? (
                    <text key={d.key} x={left + i * band + band / 2} y={height - 8} textAnchor="middle">
                      {d.label}
                    </text>
                  ) : null,
                )}
              </g>
              {a && <rect className="ui-chart-hover" x={left + active * band} y={PAD.top} width={band} height={plotH} rx="6" />}
              <g aria-hidden="true">{data.map(bar)}</g>
              <g>
                {data.map((d, i) => (
                  <rect
                    key={d.key}
                    x={left + i * band}
                    y={PAD.top}
                    width={band}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => setActive(i)}
                  />
                ))}
              </g>
            </svg>
          )}
          {a && (
            <div className="ui-chart-tip" style={{ left: Math.max(60, Math.min(width - 60, tipX)), top: tipY }} role="status">
              <span>{a.title || a.label}</span>
              <strong>
                {format(a.value)}
                {unit ? ` ${unit}` : ''}
              </strong>
            </div>
          )}
          {tableView}
        </div>
      )}
      <button type="button" className="ui-chart-toggle" onClick={() => setTable((v) => !v)}>
        <i className={`fa-regular ${table ? 'fa-chart-column' : 'fa-table'}`} aria-hidden="true" /> {table ? 'View as chart' : 'View as table'}
      </button>
    </div>
  );
}
