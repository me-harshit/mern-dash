import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * WAV recording in the browser (Read Aloud) — legacy Recorder.js + WaveSurfer, without jQuery.
 *
 *   const rec = useWavRecorder({ sampleRate: 16000, maxSeconds: 30 });
 *   rec.start();  rec.stop() → { blob, samples, seconds }   rec.state: idle | starting | recording   rec.level (0–1), rec.seconds
 *   <LiveWave analyser={rec.analyser} />   <Waveform samples={take.samples} src={url} />   (WavRecorder.jsx)
 *
 * The mic is read raw (no echo cancellation / noise suppression / auto gain: these are training recordings) into an AudioContext
 * at the requested rate. Browsers that can't open one at that rate record at the device rate and the take is resampled after
 * stop (OfflineAudioContext). The result is a 16-bit PCM mono WAV.
 */

const TAP = `
class PcmTap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor('pcm-tap', PcmTap);
`;
let tapUrl;

/** 16-bit PCM mono WAV from float samples (-1…1). */
export function encodeWav(samples, sampleRate) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

async function resample(samples, from, to) {
  if (from === to || !samples.length) return samples;
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const off = new Offline(1, Math.max(1, Math.round((samples.length * to) / from)), to);
  const buffer = off.createBuffer(1, samples.length, from);
  buffer.copyToChannel(samples, 0);
  const src = off.createBufferSource();
  src.buffer = buffer;
  src.connect(off.destination);
  src.start();
  return (await off.startRendering()).getChannelData(0);
}

const micError = (err) =>
  err?.name === 'NotAllowedError' || err?.name === 'SecurityError'
    ? 'Microphone access is blocked. Allow the microphone for this site in your browser, then try again.'
    : err?.name === 'NotFoundError'
      ? 'No microphone was found. Connect one and try again.'
      : err?.name === 'NotReadableError'
        ? 'The microphone is being used by another app. Close it and try again.'
        : 'The microphone could not be started.';

export function useWavRecorder({ sampleRate = 44100, maxSeconds = 0 } = {}) {
  const [state, setState] = useState('idle');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const [analyser, setAnalyser] = useState(null);
  const r = useRef({});

  const cleanup = useCallback(() => {
    const x = r.current;
    clearInterval(x.timer);
    x.stream?.getTracks().forEach((t) => t.stop());
    try {
      x.src?.disconnect();
      x.node?.disconnect();
    } catch {
      /* already disconnected */
    }
    x.ctx?.close().catch(() => {});
    r.current = {};
    setAnalyser(null);
  }, []);
  useEffect(() => cleanup, [cleanup]);

  const stop = useCallback(async () => {
    const x = r.current;
    if (!x.ctx) return null;
    const rate = x.ctx.sampleRate;
    const chunks = x.chunks;
    cleanup();
    setState('idle');
    const total = chunks.reduce((n, c) => n + c.length, 0);
    const all = new Float32Array(total);
    let o = 0;
    for (const c of chunks) {
      all.set(c, o);
      o += c.length;
    }
    const samples = await resample(all, rate, sampleRate);
    return { blob: encodeWav(samples, sampleRate), samples, seconds: samples.length / sampleRate, sampleRate };
  }, [cleanup, sampleRate]);

  const start = useCallback(async () => {
    if (r.current.ctx) return false;
    setError('');
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!navigator.mediaDevices?.getUserMedia || !Ctx) {
      setError('Recording is not supported in this browser. Use a recent Chrome, Edge, Firefox or Safari.');
      return false;
    }
    setState('starting');
    const x = { chunks: [] };
    r.current = x;
    try {
      x.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      try {
        x.ctx = new Ctx({ sampleRate });
        x.src = x.ctx.createMediaStreamSource(x.stream);
      } catch {
        // e.g. Firefox can't connect a mic to a context at another rate: record at the device rate, resample on stop
        x.ctx?.close().catch(() => {});
        x.ctx = new Ctx();
        x.src = x.ctx.createMediaStreamSource(x.stream);
      }
      if (x.ctx.state === 'suspended') await x.ctx.resume();
      const sink = x.ctx.createGain();
      sink.gain.value = 0; // keeps the graph pulling samples without playing the mic back
      sink.connect(x.ctx.destination);
      if (x.ctx.audioWorklet) {
        tapUrl ??= URL.createObjectURL(new Blob([TAP], { type: 'application/javascript' }));
        await x.ctx.audioWorklet.addModule(tapUrl);
        x.node = new AudioWorkletNode(x.ctx, 'pcm-tap');
        x.node.port.onmessage = (e) => x.chunks.push(e.data);
      } else {
        x.node = x.ctx.createScriptProcessor(4096, 1, 1);
        x.node.onaudioprocess = (e) => x.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      }
      x.src.connect(x.node);
      x.node.connect(sink);
      const an = x.ctx.createAnalyser();
      an.fftSize = 2048;
      x.src.connect(an);
      setAnalyser(an);
      const t0 = performance.now();
      setSeconds(0);
      x.timer = setInterval(() => {
        const s = (performance.now() - t0) / 1000;
        setSeconds(s);
        if (maxSeconds && s >= maxSeconds) x.onLimit?.();
      }, 100);
      if (r.current !== x) return false; // stopped while starting
      setState('recording');
      return true;
    } catch (err) {
      cleanup();
      setState('idle');
      setError(micError(err));
      return false;
    }
  }, [cleanup, sampleRate, maxSeconds]);

  /** Called once the maximum length is reached (the page stops and keeps the take). */
  const onLimit = useCallback((fn) => {
    if (r.current) r.current.onLimit = fn;
  }, []);

  const cancel = useCallback(() => {
    cleanup();
    setState('idle');
  }, [cleanup]);

  return { state, seconds, error, analyser, start, stop, cancel, onLimit, setError };
}

/** "0:07", "1:05:09" */
export function formatDuration(s) {
  const t = Math.max(0, Math.floor(Number(s) || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
