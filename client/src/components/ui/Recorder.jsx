import { useEffect, useRef, useState } from 'react';
import Button from './Button.jsx';

/**
 * Browser voice / video recording (MediaRecorder) — replaces legacy Recorder.js + WaveSurfer / jQuery recorders.
 *   <MediaRecorderField kind="audio" value={url} onRecorded={(blob, ext) => upload(blob)} uploading={busy} />
 * `value` is the saved recording URL (shown as a player); `onRecorded` gets the Blob once the user stops.
 */
const MIME = {
  audio: ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg', 'audio/mp4'],
  video: ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'],
};
const pickMime = (kind) => (typeof MediaRecorder !== 'undefined' ? MIME[kind].find((m) => MediaRecorder.isTypeSupported?.(m)) : undefined);
const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

export function MediaRecorderField({ kind = 'audio', value, onRecorded, uploading = false, disabled = false, maxSeconds = 600 }) {
  const [state, setState] = useState('idle'); // idle | recording
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [preview, setPreview] = useState(null); // local blob URL until the saved one arrives
  const streamRef = useRef(null);
  const recRef = useRef(null);
  const liveRef = useRef(null);
  const stopRef = useRef(() => {});

  const release = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };
  useEffect(() => () => release(), []);
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);

  useEffect(() => {
    if (state !== 'recording') return undefined;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [state]);
  useEffect(() => {
    if (state === 'recording' && seconds >= maxSeconds) stopRef.current();
  }, [seconds, state, maxSeconds]);

  // the live camera preview mounts with the recording state — attach the stream once it exists
  useEffect(() => {
    if (state === 'recording' && kind === 'video' && liveRef.current && streamRef.current) {
      liveRef.current.srcObject = streamRef.current;
      liveRef.current.play?.().catch(() => {});
    }
  }, [state, kind]);

  const start = async () => {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia(kind === 'video' ? { video: true, audio: true } : { audio: true });
      streamRef.current = stream;
      const mimeType = pickMime(kind);
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        release();
        const type = (rec.mimeType || mimeType || (kind === 'video' ? 'video/webm' : 'audio/webm')).split(';')[0];
        const blob = new Blob(chunks, { type });
        setPreview(URL.createObjectURL(blob));
        onRecorded?.(blob, type.includes('mp4') ? 'mp4' : type.includes('ogg') ? 'ogg' : 'webm');
      };
      recRef.current = rec;
      rec.start(1000);
      setSeconds(0);
      setState('recording');
    } catch (err) {
      release();
      setError(err?.name === 'NotAllowedError' ? `Please allow ${kind === 'video' ? 'camera and microphone' : 'microphone'} access to record.` : 'Could not start recording.');
    }
  };
  const stop = () => {
    if (recRef.current?.state === 'recording') recRef.current.stop();
    setState('idle');
  };
  useEffect(() => {
    stopRef.current = stop;
  });

  const src = preview || value;
  const Player = kind === 'video' ? 'video' : 'audio';
  return (
    <div className="ui-recorder">
      {kind === 'video' && state === 'recording' && <video ref={liveRef} className="ui-recorder-live" muted playsInline />}
      {state !== 'recording' && src && <Player className={kind === 'video' ? 'ui-recorder-video' : 'ui-recorder-audio'} src={src} controls />}
      <div className="ui-recorder-bar">
        {state === 'recording' ? (
          <>
            <span className="ui-recorder-dot" aria-hidden="true" /> <span className="ui-recorder-time">{fmt(seconds)}</span>
            <Button variant="danger" size="sm" icon="fa-solid fa-stop" onClick={stop}>
              Stop
            </Button>
          </>
        ) : (
          <Button size="sm" icon={kind === 'video' ? 'fa-solid fa-video' : 'fa-solid fa-microphone'} onClick={start} disabled={disabled || uploading} loading={uploading} loadingText="Saving…">
            {src ? 'Record again' : 'Start recording'}
          </Button>
        )}
        {value && !uploading && state !== 'recording' && (
          <span className="text-success fs-12">
            <i className="fa fa-check mr-1" />
            Saved
          </span>
        )}
      </div>
      {error && <p className="text-danger fs-12 mt-1 mb-0">{error}</p>}
    </div>
  );
}
