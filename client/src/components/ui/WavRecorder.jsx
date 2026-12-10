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

/** Give it `key={src}` so a new recording starts from a clean state. */
export function Waveform({ samples, src, seconds, label = 'Recording', className = '', onPlayingChange, controlRef }) {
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
      list.forEach((p, i) => {
        const bh = Math.max(2, p * (h - 6));
        g.fillStyle = i * bw < cut ? done : rest;
        g.fillRect(i * bw + 0.5, (h - bh) / 2, Math.max(1, bw - 1.5), bh);
      });
    };
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(c);
    return () => ro.disconnect();
  }, [peaks, pos, dur]);

  const toggle = useCallback(() => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => {});
    else a.pause();
  }, []);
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

