import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseWavHeader } from '../utils/wav.js';
import { openStored, TMP_ROOT } from './collectionStorage.js';

/**
 * Trimming a Speech recording (a reviewer cuts silence or a false start off the ends). The recording is a 16-bit PCM mono WAV
 * (speechWork.controller.js checks that on upload), so a trim is a byte slice of the samples under a new 44-byte header.
 * The result is written to a temp file for collectionStorage.store(); the caller keeps the worker's original take.
 */
const MAX_BYTES = 64 * 1024 * 1024; // a 30-minute take at 16 kHz is ~58 MB; longer files aren't trimmed here
export const MIN_TRIM_SECONDS = 0.3;

async function readAll(storage) {
  const stream = await openStored(storage);
  const chunks = [];
  let size = 0;
  for await (const c of stream) {
    size += c.length;
    if (size > MAX_BYTES) {
      stream.destroy?.();
      throw Object.assign(new Error('too big'), { code: 'TOO_BIG' });
    }
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

function header(dataBytes, sampleRate) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + dataBytes, 4);
  h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(dataBytes, 40);
  return h;
}

/**
 * Cuts the stored WAV to [start, end] seconds. Returns { file (temp path), seconds, sampleRate }.
 * Throws Error with code BAD_FILE (not a 16-bit mono PCM WAV), TOO_BIG, or BAD_RANGE.
 */
export async function trimWav(storage, start, end) {
  const buf = await readAll(storage);
  const wav = parseWavHeader(buf, buf.length);
  if (!wav || wav.format !== 1 || wav.bitsPerSample !== 16 || wav.channels !== 1) throw Object.assign(new Error('not a mono PCM WAV'), { code: 'BAD_FILE' });
  const frames = Math.floor(wav.dataBytes / 2);
  const from = Math.max(0, Math.floor(start * wav.sampleRate));
  const to = Math.min(frames, Math.round(end * wav.sampleRate));
  if (to - from < MIN_TRIM_SECONDS * wav.sampleRate) throw Object.assign(new Error('range'), { code: 'BAD_RANGE' });
  const data = buf.subarray(wav.dataOffset + from * 2, wav.dataOffset + to * 2);
  await fs.promises.mkdir(TMP_ROOT, { recursive: true });
  const file = path.join(TMP_ROOT, `trim-${crypto.randomBytes(8).toString('hex')}.wav`);
  await fs.promises.writeFile(file, Buffer.concat([header(data.length, wav.sampleRate), data]));
  return { file, seconds: Math.round(((to - from) / wav.sampleRate) * 100) / 100, sampleRate: wav.sampleRate };
}
