import { READ_ALOUD } from '../data/workTypes.js';
import { phpData } from '../controllers/projects.controller.js';

/**
 * A Read Aloud project's settings (`options.readAloud`), with the defaults legacy projects get:
 *   promptMode   'script' — every worker records the same prompts (the bank is copied into their batch)
 *                'pool'   — the bank is cut into batches of `batchSize`; a worker takes the next one (legacy projects: their
 *                           batches were made by hand, so they read as a pool)
 *   batchSize    prompts per batch (pool)
 *   maxBatches   batches per worker in total, 0 = no limit (pool)
 *   sampleRate   Hz of the WAV the browser records (legacy `data.audioKHZ`, default 44100)
 *   minSeconds / maxSeconds   length rules per recording (0 = no rule)
 *   payUnit      'minute' | 'hour' — the project price (and a worker's rate) is per accepted minute or hour of audio
 */
export function readAloudOf(p) {
  const o = p?.options?.readAloud || {};
  const legacyRate = Number(phpData(p?.data).audioKHZ);
  const rate = Number(o.sampleRate) || legacyRate;
  return {
    promptMode: o.promptMode === 'script' ? 'script' : 'pool',
    batchSize: clamp(o.batchSize, 1, READ_ALOUD.maxBatchSize, READ_ALOUD.defaultBatchSize),
    maxBatches: clamp(o.maxBatches, 0, 1000, 0),
    sampleRate: READ_ALOUD.sampleRates.includes(rate) ? rate : READ_ALOUD.defaultSampleRate,
    minSeconds: clamp(o.minSeconds, 0, READ_ALOUD.maxSeconds, 1),
    maxSeconds: clamp(o.maxSeconds, 0, READ_ALOUD.maxSeconds, 0),
    payUnit: p?.options?.payUnit === 'hour' ? 'hour' : 'minute',
  };
}

function clamp(v, min, max, fallback) {
  const n = Number(v);
  return Number.isFinite(n) && v !== '' && v != null ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

/** "per minute" / "per hour" */
export const payUnitLabel = (unit) => (unit === 'hour' ? 'per hour' : 'per minute');
