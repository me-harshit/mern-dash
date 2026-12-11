import fs from 'node:fs';

/**
 * Reads a WAV file's header: { format, channels, sampleRate, bitsPerSample, byteRate, dataBytes, seconds } or null when the
 * file isn't a RIFF/WAVE with a fmt and a data chunk. Only the first chunks are read (the samples are never loaded).
 * format: 1 = PCM, 3 = IEEE float, 0xFFFE = extensible (the sub-format's first two bytes give the real one).
 */
export async function readWavInfo(file) {
  const fh = await fs.promises.open(file, 'r');
  try {
    const { size } = await fh.stat();
    const head = Buffer.alloc(Math.min(size, 1024 * 1024));
    await fh.read(head, 0, head.length, 0);
    return parseWavHeader(head, size);
  } finally {
    await fh.close();
  }
}

export function parseWavHeader(b, fileSize = b.length) {
  if (b.length < 44 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') return null;
  let fmt = null;
  let off = 12;
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4);
    const len = b.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === 'fmt ') {
      if (body + 16 > b.length) return null;
      let format = b.readUInt16LE(body);
      if (format === 0xfffe && len >= 26 && body + 26 <= b.length) format = b.readUInt16LE(body + 24);
      fmt = { format, channels: b.readUInt16LE(body + 2), sampleRate: b.readUInt32LE(body + 4), byteRate: b.readUInt32LE(body + 8), bitsPerSample: b.readUInt16LE(body + 14) };
    } else if (id === 'data') {
      if (!fmt || !fmt.byteRate) return null;
      // streaming writers leave the size at 0 / 0xFFFFFFFF: the data then runs to the end of the file
      const rest = Math.max(0, fileSize - body);
      const dataBytes = len === 0 || len === 0xffffffff || len > rest ? rest : len;
      return { ...fmt, dataOffset: body, dataBytes, seconds: dataBytes / fmt.byteRate };
    }
    off = body + len + (len % 2); // chunks are word-aligned
  }
  return null;
}
