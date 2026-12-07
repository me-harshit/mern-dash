import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env.js';
import { STORAGE_ROOT } from '../config/uploads.js';

/**
 * PRIVATE storage for Collection uploads (worker photos, IDs, videos). Nothing here is publicly readable by URL:
 *  - local: server/storage/collection/<key> (never served by express.static) — default, and the only driver for tests
 *  - s3:    AWS_BUCKET, no public ACL; read through presigned URLs (bucket policy must not make the prefix public)
 * Keys follow legacy UploadImageOnAWSBucket: "<project-slug>/<user-slug>/<file>" (+ time and random part, so no overwrites).
 */
export const COLLECTION_ROOT = path.join(STORAGE_ROOT, 'collection');
export const TMP_ROOT = path.join(STORAGE_ROOT, 'tmp');
fs.mkdirSync(COLLECTION_ROOT, { recursive: true });
fs.mkdirSync(TMP_ROOT, { recursive: true });

let s3;
const client = () =>
  (s3 ??= new S3Client({
    region: env.s3.region,
    followRegionRedirects: true,
    credentials: { accessKeyId: env.s3.key, secretAccessKey: env.s3.secret },
  }));

export const driver = () => env.collectionStorage;

/** Str::slug() */
export const slug = (s) =>
  String(s || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'x';

const safeName = (name) =>
  String(name || 'file')
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '_')
    .slice(-80);

export const collectionKey = (projectName, userName, originalName) =>
  `${slug(projectName)}/${slug(userName)}/${Math.floor(Date.now() / 1000)}_${crypto.randomBytes(4).toString('hex')}_${safeName(originalName)}`;

const localPath = (key) => {
  const file = path.resolve(COLLECTION_ROOT, key);
  if (!file.startsWith(COLLECTION_ROOT + path.sep)) throw new Error('Bad storage key');
  return file;
};

/** Moves a finished temp upload into storage. Returns { driver, key }. */
export async function store(tempFile, key, mime) {
  if (driver() === 's3') {
    if (!env.s3.bucket || !env.s3.key) throw new Error('S3 is not configured (AWS_BUCKET / AWS_ACCESS_KEY_ID)');
    const { size } = await fs.promises.stat(tempFile);
    await client().send(new PutObjectCommand({ Bucket: env.s3.bucket, Key: key, Body: fs.createReadStream(tempFile), ContentLength: size, ContentType: mime }));
    await fs.promises.rm(tempFile, { force: true });
    return { driver: 's3', key };
  }
  const file = localPath(key);
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  try {
    await fs.promises.rename(tempFile, file);
  } catch {
    await fs.promises.copyFile(tempFile, file);
    await fs.promises.rm(tempFile, { force: true });
  }
  return { driver: 'local', key };
}

export async function remove(storage) {
  if (!storage?.key) return;
  if (storage.driver === 's3') {
    await client().send(new DeleteObjectCommand({ Bucket: env.s3.bucket, Key: storage.key }));
    return;
  }
  await fs.promises.rm(localPath(storage.key), { force: true });
}

/** How to answer a signed-link request: a local file to stream, or a presigned S3 URL to redirect to. */
export async function locate(storage, { download = false, filename, mime } = {}) {
  if (storage.driver === 's3') {
    const url = await getSignedUrl(
      client(),
      new GetObjectCommand({
        Bucket: env.s3.bucket,
        Key: storage.key,
        ResponseContentType: mime,
        ResponseContentDisposition: download ? `attachment; filename="${safeName(filename)}"` : undefined,
      }),
      { expiresIn: 15 * 60 }
    );
    return { redirect: url };
  }
  return { file: localPath(storage.key) };
}

/**
 * Legacy file URLs: files once on `gtsdashbucket` (eu-west-1) were moved to the current bucket with the same keys, and the old
 * bucket now answers 404 (legacy's own download already rewrote the host to the configured bucket). Old URLs are pointed at
 * LEGACY_FILE_BASE (default the current public bucket); other URLs are returned unchanged.
 */
const MOVED_HOSTS = ['gtsdashbucket.s3.eu-west-1.amazonaws.com', 'gtsdashbucket.s3.amazonaws.com'];
const LEGACY_BASE = (process.env.LEGACY_FILE_BASE || 'https://gts-dash.s3.ap-south-1.amazonaws.com').replace(/\/+$/, '');
export function legacyFileUrl(url) {
  if (!url || typeof url !== 'string') return url || null;
  try {
    const u = new URL(url);
    return MOVED_HOSTS.includes(u.host) ? `${LEGACY_BASE}${u.pathname}${u.search}` : url;
  } catch {
    return url;
  }
}

/** Readable stream of a stored file (zip downloads). */
export async function openStored(storage) {
  if (storage.driver === 's3') {
    const out = await client().send(new GetObjectCommand({ Bucket: env.s3.bucket, Key: storage.key }));
    return out.Body;
  }
  const file = localPath(storage.key);
  await fs.promises.access(file);
  return fs.createReadStream(file);
}

/** Readable stream of a legacy public file URL — S3 hosts only (the URL comes from the DB, but never fetch arbitrary hosts). */
export async function openLegacyUrl(url, { signal } = {}) {
  const u = new URL(legacyFileUrl(url));
  if (u.protocol !== 'https:' || !/(^|\.)amazonaws\.com$/i.test(u.hostname)) throw new Error('Not a storage URL');
  const res = await fetch(u, { signal, redirect: 'error' });
  if (!res.ok || !res.body) {
    res.body?.cancel().catch(() => {});
    throw new Error(`HTTP ${res.status}`);
  }
  const { Readable } = await import('node:stream');
  return Readable.fromWeb(res.body);
}
