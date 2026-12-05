import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { geoEqualEarth, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import { geoName } from '../../lib/countryGeo.js';

/**
 * Choropleth world map (replaces legacy Google GeoChart — no API key, no third-party script, follows the theme).
 *   <WorldMap data={[{ country: 'India', count: 7389 }]} label="Registered users by country" onSelect={(names) => …} />
 * - `country` = stored name; legacy spellings / territories are folded into map shapes (lib/countryGeo.js).
 * - Sequential one-hue scale in 5 log-spaced bins (tokens --ui-map-1…5, validated light + dark); 0 = neutral grey.
 * - Tiny countries with users (Singapore, Bahrain…) get a dot so they stay visible.
 * - Hover / tap → tooltip; keyboard: focus the map, ←/→ walk countries by user count, Enter = onSelect.
 * - Zoom with the +/− buttons or double-click, drag to pan when zoomed.
 * Shapes (Natural Earth 1:50m, ~750 KB) load lazily on first use.
 */
let atlasPromise = null;
const loadAtlas = () => {
  atlasPromise ??= import('world-atlas/countries-50m.json').then((m) => {
    const topo = m.default || m;
    return feature(topo, topo.objects.countries).features.filter((f) => f.properties.name !== 'Antarctica');
  });
  return atlasPromise;
};

const NICE = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
/** 5 bins: [1, t1, t2, t3, t4] log-spaced up to the largest value, snapped to 1/2/5 steps. */
function mapBins(max) {
  const out = [1];
  for (let i = 1; i <= 4; i++) {
    const target = Math.pow(Math.max(max, 2), i / 5);
    const next = NICE.find((n) => n >= target && n > out[out.length - 1]);
    if (next && next <= max) out.push(next);
  }
  return out;
}
const binOf = (bins, v) => (v > 0 ? bins.filter((t) => v >= t).length : 0);
const fmt = (n) => Number(n).toLocaleString();
const ASPECT = 0.5;
const DOT_AREA = 14; // px² — smaller shapes with users get a dot

export function WorldMap({ data = [], label = 'Map', unit = 'users', onSelect, height }) {
  const titleId = useId();
  const wrapRef = useRef(null);
  const svgRef = useRef(null);
  const [features, setFeatures] = useState(null);
  const [failed, setFailed] = useState(false);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState(null); // { name, x, y }
  const [focusIdx, setFocusIdx] = useState(-1);
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const drag = useRef(null);

  useEffect(() => {
    let alive = true;
    loadAtlas().then((f) => alive && setFeatures(f), () => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // stored names → map shapes
  const byGeo = useMemo(() => {
    const m = new Map();
    let unmapped = 0;
    for (const d of data) {
      const g = geoName(d.country);
      if (!g) {
        unmapped += d.count;
        continue;
      }
      const cur = m.get(g) || { name: g, count: 0, sources: [] };
      cur.count += d.count;
      cur.sources.push(d);
      m.set(g, cur);
    }
    return { m, unmapped };
  }, [data]);

  const total = useMemo(() => data.reduce((s, d) => s + d.count, 0), [data]);
  const max = useMemo(() => Math.max(0, ...[...byGeo.m.values()].map((v) => v.count)), [byGeo]);
  const bins = useMemo(() => mapBins(max), [max]);
  const h = height || Math.round(width * ASPECT);
  const dotR = Math.min(3.5, Math.max(2, width / 220)); // smaller dots on narrow maps

  const geo = useMemo(() => {
    if (!features || !width) return null;
    const projection = geoEqualEarth().fitExtent(
      [
        [4, 4],
        [width - 4, h - 4],
      ],
      { type: 'FeatureCollection', features }
    );
    const path = geoPath(projection);
    const names = new Set(features.map((f) => f.properties.name));
    const shapes = features.map((f) => {
      const name = f.properties.name;
      const v = byGeo.m.get(name);
      const area = path.area(f);
      return { name, d: path(f), area, bin: binOf(bins, v?.count || 0), dot: v && area < DOT_AREA ? path.centroid(f) : null, centroid: path.centroid(f) };
    });
    return { shapes, byName: new Map(shapes.map((s) => [s.name, s])), missing: [...byGeo.m.keys()].filter((n) => !names.has(n)) };
  }, [features, width, h, byGeo, bins]);

  // keyboard order: countries with users, most first
  const ranked = useMemo(() => [...byGeo.m.values()].filter((v) => geo?.byName.has(v.name)).sort((a, b) => b.count - a.count), [byGeo, geo]);

  const toScreen = ([px, py]) => [px * view.k + view.x, py * view.k + view.y];
  const tipFor = (name, x, y) => setHover({ name, x, y });

  const onPointerMove = (e) => {
    if (drag.current) {
      const dx = e.clientX - drag.current.cx;
      const dy = e.clientY - drag.current.cy;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.current.moved = true;
      setView((v) => clampView({ ...v, x: drag.current.x + dx, y: drag.current.y + dy }, width, h));
      setHover(null);
      return;
    }
    const name = e.target?.dataset?.name;
    if (!name) return setHover(null);
    const r = wrapRef.current.getBoundingClientRect();
    tipFor(name, e.clientX - r.left, e.clientY - r.top);
  };
  const onPointerDown = (e) => {
    if (view.k === 1 || e.button !== 0) return;
    drag.current = { cx: e.clientX, cy: e.clientY, x: view.x, y: view.y, moved: false };
    svgRef.current?.setPointerCapture?.(e.pointerId);
  };
  const onPointerUp = (e) => {
    const moved = drag.current?.moved;
    drag.current = null;
    if (moved) return;
    const name = e.target?.dataset?.name;
    if (name && byGeo.m.has(name) && onSelect) onSelect(byGeo.m.get(name).sources.map((s) => s.country), name);
  };

  const zoom = (factor, cx = width / 2, cy = h / 2) =>
    setView((v) => {
      const k = Math.min(8, Math.max(1, v.k * factor));
      // keep the point under (cx, cy) in place
      return clampView({ k, x: cx - ((cx - v.x) / v.k) * k, y: cy - ((cy - v.y) / v.k) * k }, width, h);
    });

  const onKey = (e) => {
    if (!ranked.length) return;
    let i = focusIdx;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') i = Math.min(ranked.length - 1, i + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') i = Math.max(0, i - 1);
    else if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = ranked.length - 1;
    else if (e.key === 'Enter' && i >= 0) {
      onSelect?.(ranked[i].sources.map((s) => s.country), ranked[i].name);
      return;
    } else if (e.key === 'Escape') {
      setFocusIdx(-1);
      setHover(null);
      return;
    } else if (e.key === '+' || e.key === '=') return zoom(1.6);
    else if (e.key === '-') return zoom(1 / 1.6);
    else return;
    e.preventDefault();
    setFocusIdx(i);
    const s = geo.byName.get(ranked[i].name);
    const [x, y] = toScreen(s.dot || s.centroid);
    tipFor(ranked[i].name, x, y);
  };

  const hv = hover && byGeo.m.get(hover.name);
  const legend = bins.map((t, i) => ({ bin: i + 1, text: i === bins.length - 1 ? `${fmt(t)}+` : t === bins[i + 1] - 1 ? fmt(t) : `${fmt(t)}–${fmt(bins[i + 1] - 1)}` }));

  return (
    <div className="ui-map">
      <div ref={wrapRef} className="ui-map-plot" style={{ height: h || undefined }} onMouseLeave={() => !drag.current && setHover(null)}>
        {failed ? (
          <p className="ui-map-msg">The map couldn’t be loaded.</p>
        ) : !geo ? (
          <div className="ui-map-msg ui-map-loading" aria-hidden="true" />
        ) : (
          <svg
            ref={svgRef}
            width={width}
            height={h}
            viewBox={`0 0 ${width} ${h}`}
            role="img"
            aria-labelledby={titleId}
            tabIndex={0}
            className={view.k > 1 ? 'is-zoomed' : ''}
            onKeyDown={onKey}
            onBlur={() => setFocusIdx(-1)}
            onPointerMove={onPointerMove}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onPointerLeave={() => !drag.current && setHover(null)}
            onDoubleClick={(e) => {
              const r = wrapRef.current.getBoundingClientRect();
              zoom(e.shiftKey ? 1 / 2 : 2, e.clientX - r.left, e.clientY - r.top);
            }}
          >
            <title id={titleId}>
              {`${label}. ${ranked.length} countries. Highest: ${ranked
                .slice(0, 3)
                .map((r) => `${r.name} ${fmt(r.count)}`)
                .join(', ')}. Use arrow keys to step through countries.`}
            </title>
            <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              {geo.shapes.map((s) => (
                <path
                  key={s.name}
                  d={s.d}
                  data-name={s.name}
                  className={`ui-map-c b${s.bin}${hover?.name === s.name ? ' is-active' : ''}${byGeo.m.has(s.name) && onSelect ? ' is-link' : ''}`}
                />
              ))}
              {geo.shapes
                // a dot only while the shape itself is too small to see at this zoom
                .filter((s) => s.dot && s.area * view.k * view.k < DOT_AREA)
                .map((s) => (
                  <circle
                    key={`dot-${s.name}`}
                    cx={s.dot[0]}
                    cy={s.dot[1]}
                    r={dotR / Math.sqrt(view.k)}
                    data-name={s.name}
                    className={`ui-map-dot b${s.bin}${hover?.name === s.name ? ' is-active' : ''}${onSelect ? ' is-link' : ''}`}
                  />
                ))}
            </g>
          </svg>
        )}

        {geo && (
          <div className="ui-map-zoom" role="group" aria-label="Zoom">
            <button type="button" onClick={() => zoom(1.6)} aria-label="Zoom in" disabled={view.k >= 8}>
              <i className="fa-solid fa-plus" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => zoom(1 / 1.6)} aria-label="Zoom out" disabled={view.k <= 1}>
              <i className="fa-solid fa-minus" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => setView({ k: 1, x: 0, y: 0 })} aria-label="Reset view" disabled={view.k === 1}>
              <i className="fa-solid fa-arrows-to-circle" aria-hidden="true" />
            </button>
          </div>
        )}

        {hover && (
          <div
            className="ui-chart-tip ui-map-tip"
            style={{ left: Math.max(90, Math.min(width - 90, hover.x)), top: Math.max(hover.y - 12, 70) }}
            role="status"
          >
            <span>{hover.name}</span>
            <strong>
              {fmt(hv?.count || 0)} {unit}
            </strong>
            {hv && total > 0 && <span>{((hv.count / total) * 100).toFixed(hv.count / total < 0.01 ? 2 : 1)}% of all</span>}
            {hv && (hv.sources.length > 1 || hv.sources[0].country !== hover.name) && (
              <span className="ui-map-src">Stored as {hv.sources.map((s) => `${s.country} (${fmt(s.count)})`).join(', ')}</span>
            )}
          </div>
        )}
      </div>

      <div className="ui-map-legend" aria-label={`Colour scale: ${unit} per country`}>
        <span className="ui-map-key">
          <i className="ui-map-sw b0" /> None
        </span>
        {legend.map((l) => (
          <span className="ui-map-key" key={l.bin}>
            <i className={`ui-map-sw b${l.bin}`} /> {l.text}
          </span>
        ))}
        {(byGeo.unmapped > 0 || geo?.missing.length > 0) && (
          <span className="ui-map-note" title={geo?.missing.join(', ')}>
            {fmt(byGeo.unmapped + (geo?.missing || []).reduce((s, n) => s + byGeo.m.get(n).count, 0))} not on the map
          </span>
        )}
      </div>
    </div>
  );
}

function clampView(v, w, h) {
  // never pan the map fully out of the frame
  const minX = w - w * v.k;
  const minY = h - h * v.k;
  return { k: v.k, x: Math.min(0, Math.max(minX, v.x)), y: Math.min(0, Math.max(minY, v.y)) };
}
