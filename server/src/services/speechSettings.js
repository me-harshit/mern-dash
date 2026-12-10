import { SPEECH } from '../data/workTypes.js';
import { phpData } from '../controllers/projects.controller.js';

/**
 * A Speech project's settings (`options.speech`; projects saved as "Read Aloud" before 2026-12-10 kept them in
 * `options.readAloud`), with the defaults legacy projects get:
 *   perParticipant  prompts a participant holds at a time (to record, in review or to record again)
 *   maxAccepted     most accepted recordings per participant, 0 = no limit (optional)
 *   sampleRate      Hz of the WAV the browser records (legacy `data.audioKHZ`, default 44100)
 *   minSeconds / maxSeconds   length rules per recording (0 = no rule)
 *   payUnit         'minute' | 'hour' — the project price (and a participant's rate) is per accepted minute or hour of audio
 */
export function speechOf(p) {
  const o = p?.options?.speech || p?.options?.readAloud || {};
  const legacyRate = Number(phpData(p?.data).audioKHZ);
  const rate = Number(o.sampleRate) || legacyRate;
  return {
    perParticipant: clamp(o.perParticipant, 1, SPEECH.maxPerParticipant, SPEECH.defaultPerParticipant),
    maxAccepted: clamp(o.maxAccepted, 0, SPEECH.maxAcceptedCap, 0),
    sampleRate: SPEECH.sampleRates.includes(rate) ? rate : SPEECH.defaultSampleRate,
    minSeconds: clamp(o.minSeconds, 0, SPEECH.maxSeconds, 1),
    maxSeconds: clamp(o.maxSeconds, 0, SPEECH.maxSeconds, 0),
    payUnit: p?.options?.payUnit === 'hour' ? 'hour' : 'minute',
  };
}

function clamp(v, min, max, fallback) {
  const n = Number(v);
  return Number.isFinite(n) && v !== '' && v != null ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}
