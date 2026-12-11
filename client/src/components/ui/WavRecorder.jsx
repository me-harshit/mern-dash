import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatDuration } from './wavAudio.js';

/** Waveform pieces for the WAV recorder (useWavRecorder in wavAudio.js). Colours come from the theme tokens. */
const cssVar = (el, name, fallback) => getComputedStyle(el).getPropertyValue(name).trim() || fallback;

function sizeCanvas(c) {
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth;
  const h = c.clientHeight;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h };
}

/** The live input while recording: a scrolling level trace. */
export function LiveWave({ analyser, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!analyser || !ref.current) return undefined;
    const c = ref.current;
    const data = new Float32Array(analyser.fftSize);
    const peaks = [];
    let raf;
    const draw = () => {
      analyser.getFloatTimeDomainData(data);
      let peak = 0;
      for (let i = 0; i < data.length; i += 1) peak = Math.max(peak, Math.abs(data[i]));
      const { g, w, h } = sizeCanvas(c);
      const bar = 3;
      const gap = 2;
      const n = Math.floor(w / (bar + gap));
      peaks.push(Math.min(1, peak * 1.6));
      while (peaks.length > n) peaks.shift();
      g.clearRect(0, 0, w, h);
      g.fillStyle = cssVar(c, '--dm-pink', '#a6477f');
      peaks.forEach((p, i) => {
        const bh = Math.max(2, p * (h - 4));
        g.fillRect(w - (peaks.length - i) * (bar + gap), (h - bh) / 2, bar, bh);
      });
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [analyser]);
  return <canvas ref={ref} className={`ui-wave ui-wave-live ${className}`.trim()} aria-hidden="true" />;
}

function peaksOf(samples, n) {
  const out = new Array(n).fill(0);
  if (!samples?.length) return out;
  const step = samples.length / n;
  for (let i = 0; i < n; i += 1) {
    let m = 0;
    const end = Math.min(samples.length, Math.floor((i + 1) * step));
    for (let j = Math.floor(i * step); j < end; j += 1) m = Math.max(m, Math.abs(samples[j]));
    out[i] = m;
  }
  const top = Math.max(...out, 0.01);
  return out.map((p) => p / top);
}

/**
 * A take or saved recording: waveform + play / pause + click to seek (← → step 1 s). `src` = what plays (a saved file, or an object
 * URL of a fresh take); the bars come from `samples` when given, else from decoding `src` (when it can't be fetched — e.g. an old
 * public file without CORS — the bars show progress only). `controlRef.current.toggle()` lets the page bind a play shortcut.
 */
const BARS = 160;

/**
 * Give it `key={src}` so a new recording starts from a clean state.
 * Trim mode: pass `trim` = { start, end } (seconds) + `onTrimChange`: two handles (drag, or focus + ← → for 0.1 s, Shift for 1 s)
 * mark what is kept, the rest is dimmed, and play runs inside the kept part only.
 */
const MIN_KEEP = 0.3;
export function Waveform({ samples, src, seconds, label = 'Recording', className = '', onPlayingChange, controlRef, trim = null, onTrimChange }) {
  const canvas = useRef(null);
  const audio = useRef(null);
  const [decoded, setDecoded] = useState({ src: null, peaks: null }); // peaks decoded from `src` (false = couldn't be read)
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [metaDur, setMetaDur] = useState(0);
  const url = src;
  const dur = metaDur || seconds || 0;
  const takePeaks = useMemo(() => (samples ? peaksOf(samples, BARS) : null), [samples]);
  const peaks = takePeaks || (decoded.src === src ? decoded.peaks : null);
  const trimRef = useRef(trim);
  useEffect(() => {
    trimRef.current = trim;
  }, [trim]);
  const track = useRef(null);

  useEffect(() => {
    let alive = true;
    if (samples || !src) return undefined;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    fetch(src)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('fetch'))))
      .then((b) => {
        const ctx = new Ctx();
        return ctx.decodeAudioData(b).finally(() => ctx.close());
      })
      .then((buf) => alive && setDecoded({ src, peaks: peaksOf(buf.getChannelData(0), BARS) }))
      .catch(() => alive && setDecoded({ src, peaks: false }));
    return () => {
      alive = false;
    };
  }, [samples, src]);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return undefined;
    const paint = () => {
      const { g, w, h } = sizeCanvas(c);
      g.clearRect(0, 0, w, h);
      const done = cssVar(c, '--dm-accent', '#215d7b');
      const rest = cssVar(c, '--dm-field-line', '#d9dee7');
      const list = peaks || new Array(BARS).fill(0.08);
      const bw = w / list.length;
      const cut = dur ? (pos / dur) * w : 0;
      const keepFrom = trim && dur ? (trim.start / dur) * w : 0;
      const keepTo = trim && dur ? (trim.end / dur) * w : w;
      list.forEach((p, i) => {
        const bh = Math.max(2, p * (h - 6));
        const x = i * bw;
        g.globalAlpha = x + bw < keepFrom || x > keepTo ? 0.35 : 1;
        g.fillStyle = x < cut ? done : rest;
        g.fillRect(x + 0.5, (h - bh) / 2, Math.max(1, bw - 1.5), bh);
      });
      g.globalAlpha = 1;
    };
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(c);
    return () => ro.disconnect();
  }, [peaks, pos, dur, trim]);

  const toggle = useCallback(() => {
    const a = audio.current;
    if (!a) return;
    const t = trimRef.current;
    if (a.paused) {
      if (t && (a.currentTime < t.start || a.currentTime >= t.end - 0.05)) a.currentTime = t.start;
      a.play().catch(() => {});
    } else a.pause();
  }, []);
  // trim mode: stop at the end handle (checked every frame; timeupdate alone overshoots by up to ¼ s)
  useEffect(() => {
    if (!playing || !trim) return undefined;
    let raf;
    const tick = () => {
      const a = audio.current;
      const t = trimRef.current;
      if (a && t && a.currentTime >= t.end) {
        a.pause();
        a.currentTime = t.start;
        setPos(t.start);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, trim]);

  const moveHandle = (which, value) => {
    const t = trimRef.current;
    if (!t || !dur) return;
    const v = Math.round(value * 100) / 100;
    const next = which === 'start' ? { start: Math.max(0, Math.min(v, t.end - MIN_KEEP)), end: t.end } : { start: t.start, end: Math.min(dur, Math.max(v, t.start + MIN_KEEP)) };
    onTrimChange?.(next);
  };
  const dragHandle = (which) => (e) => {
    const el = track.current;
    if (!el || !dur) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const box = el.getBoundingClientRect();
    const at = (ev) => ((Math.max(box.left, Math.min(box.right, ev.clientX)) - box.left) / box.width) * dur;
    const move = (ev) => moveHandle(which, at(ev));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const handleKey = (which) => (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step || !trim) return;
    e.preventDefault();
    e.stopPropagation();
    moveHandle(which, trim[which] + step * (e.shiftKey ? 1 : 0.1));
  };
  const pct = (v) => `${dur ? Math.max(0, Math.min(100, (v / dur) * 100)) : 0}%`;
  useEffect(() => {
    if (controlRef) controlRef.current = { toggle, pause: () => audio.current?.pause() };
  }, [controlRef, toggle]);

  const seek = (e) => {
    const a = audio.current;
    if (!a || !dur) return;
    const box = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.max(0, Math.min(dur, ((e.clientX - box.left) / box.width) * dur));
    setPos(a.currentTime);
  };
  const onKey = (e) => {
    const a = audio.current;
    if (!a || !dur) return;
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    a.currentTime = Math.max(0, Math.min(dur, a.currentTime + step));
    setPos(a.currentTime);
  };

  return (
    <div className={`ui-waveform ${className}`.trim()}>
      <button type="button" className="ui-wave-play" onClick={toggle} aria-label={playing ? `Pause ${label}` : `Play ${label}`} disabled={!url}>
        <i className={`fa-solid ${playing ? 'fa-pause' : 'fa-play'}`} aria-hidden="true" />
      </button>
      <div className={`ui-wave-track${trim ? ' is-trim' : ''}`} ref={track}>
      <canvas
        ref={canvas}
        className="ui-wave"
        role="slider"
        tabIndex={0}
        aria-label={`${label} position`}
        aria-valuemin={0}
        aria-valuemax={Math.round(dur)}
        aria-valuenow={Math.round(pos)}
        aria-valuetext={`${formatDuration(pos)} of ${formatDuration(dur)}`}
        onClick={seek}
        onKeyDown={onKey}
      />
      {trim && dur > 0 && (
        <>
          <span className="ui-wave-dim" style={{ left: 0, width: pct(trim.start) }} aria-hidden="true" />
          <span className="ui-wave-dim" style={{ left: pct(trim.end), right: 0 }} aria-hidden="true" />
          {['start', 'end'].map((which) => (
            <span
              key={which}
              className={`ui-wave-handle is-${which}`}
              style={{ left: pct(trim[which]) }}
              role="slider"
              tabIndex={0}
              aria-label={which === 'start' ? 'Trim start' : 'Trim end'}
              aria-valuemin={0}
              aria-valuemax={Math.round(dur * 10) / 10}
              aria-valuenow={trim[which]}
              aria-valuetext={`${trim[which].toFixed(1)} seconds`}
              onPointerDown={dragHandle(which)}
              onKeyDown={handleKey(which)}
            />
          ))}
        </>
      )}
      </div>
      <span className="ui-wave-time">
        {formatDuration(pos)} / {formatDuration(dur)}
      </span>
      {url && (
        <audio
          ref={audio}
          src={url}
          preload="metadata"
          onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setMetaDur(e.currentTarget.duration)}
          onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
          onPlay={() => {
            setPlaying(true);
            onPlayingChange?.(true);
          }}
          onPause={() => {
            setPlaying(false);
            onPlayingChange?.(false);
          }}
          onEnded={(e) => {
            e.currentTarget.currentTime = 0;
            setPos(0);
          }}
        />
      )}
    </div>
  );
}

