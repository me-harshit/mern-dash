import fs from 'node:fs/promises';

/**
 * What a file really is, from its first bytes (never trust the browser's MIME type or the extension alone).
 * Returns { media, mime, ext } or null. media ∈ image | video | audio | document.
 */
const ascii = (b, start, end) => b.subarray(start, end).toString('latin1');

export function sniffBuffer(b, originalName = '') {
  const ext = (String(originalName).match(/\.([a-z0-9]{1,8})$/i)?.[1] || '').toLowerCase();
  const hex = (n) => b.subarray(0, n).toString('hex');
  if (b.length < 4) return null;

  if (hex(3) === 'ffd8ff') return { media: 'image', mime: 'image/jpeg', ext: 'jpg' };
  if (hex(8) === '89504e470d0a1a0a') return { media: 'image', mime: 'image/png', ext: 'png' };
  if (ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a') return { media: 'image', mime: 'image/gif', ext: 'gif' };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return { media: 'image', mime: 'image/webp', ext: 'webp' };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WAVE') return { media: 'audio', mime: 'audio/wav', ext: 'wav' };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 11) === 'AVI') return { media: 'video', mime: 'video/x-msvideo', ext: 'avi' };
  if (hex(4) === '49492a00' || hex(4) === '4d4d002a') return { media: 'image', mime: 'image/tiff', ext: 'tif' };
  if (ascii(b, 0, 2) === 'BM') return { media: 'image', mime: 'image/bmp', ext: 'bmp' };

  // ISO base media (mp4, mov, m4a, heic, avif, 3gp)
  if (ascii(b, 4, 8) === 'ftyp') {
    const brand = ascii(b, 8, 12).trim().toLowerCase();
    if (['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return { media: 'image', mime: 'image/heic', ext: 'heic' };
    if (brand === 'avif') return { media: 'image', mime: 'image/avif', ext: 'avif' };
    if (['m4a', 'm4b', 'm4p'].includes(brand)) return { media: 'audio', mime: 'audio/mp4', ext: 'm4a' };
    if (brand === 'qt') return { media: 'video', mime: 'video/quicktime', ext: 'mov' };
    if (brand.startsWith('3g')) return { media: 'video', mime: 'video/3gpp', ext: '3gp' };
    return { media: 'video', mime: 'video/mp4', ext: 'mp4' };
  }
  if (hex(4) === '1a45dfa3') return ext === 'mkv' ? { media: 'video', mime: 'video/x-matroska', ext: 'mkv' } : { media: 'video', mime: 'video/webm', ext: 'webm' };

  if (ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && ext === 'mp3')) return { media: 'audio', mime: 'audio/mpeg', ext: 'mp3' };
  if (ascii(b, 0, 4) === 'OggS') return { media: 'audio', mime: 'audio/ogg', ext: 'ogg' };
  if (ascii(b, 0, 4) === 'fLaC') return { media: 'audio', mime: 'audio/flac', ext: 'flac' };
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return { media: 'audio', mime: 'audio/aac', ext: 'aac' };

  if (ascii(b, 0, 5) === '%PDF-') return { media: 'document', mime: 'application/pdf', ext: 'pdf' };
  if (hex(4) === '504b0304') {
    const office = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet' };
    if (office[ext]) return { media: 'document', mime: office[ext], ext };
    return null; // other zips are not documents
  }
  if (hex(8) === 'd0cf11e0a1b11ae1') {
    const legacy = { doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint' };
    return legacy[ext] ? { media: 'document', mime: legacy[ext], ext } : null;
  }
  // plain text documents: by extension, and only if the start is valid UTF-8 text without NUL bytes
  if (['txt', 'csv', 'tsv', 'json', 'md'].includes(ext)) {
    const head = b.subarray(0, 4096);
    if (head.includes(0)) return null;
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(head.length === b.length ? head : head.subarray(0, head.length - 4));
    } catch {
      return null;
    }
    const mime = { txt: 'text/plain', csv: 'text/csv', tsv: 'text/tab-separated-values', json: 'application/json', md: 'text/markdown' }[ext];
    return { media: 'document', mime, ext };
  }
  return null;
}

export async function sniffFile(file, originalName) {
  const fh = await fs.open(file, 'r');
  try {
    const buf = Buffer.alloc(4096);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    return sniffBuffer(buf.subarray(0, bytesRead), originalName);
  } finally {
    await fh.close();
  }
}

/** For the upload picker's accept attribute and the rules line. */
export const ACCEPT = {
  image: ['image/*', '.heic', '.heif'],
  video: ['video/*', '.mkv'],
  audio: ['audio/*', '.m4a'],
  document: ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.txt', '.csv', '.tsv', '.json', '.md'],
};
