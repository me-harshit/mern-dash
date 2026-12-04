import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { env } from '../config/env.js';
import { UPLOAD_ROOT } from '../config/uploads.js';

/**
 * Public file storage for user-submitted media (assessment answers).
 *  - s3:    uploaded public-read to AWS_BUCKET, like legacy (returns the object URL)
 *  - local: server/uploads/<key>, served at /uploads (dev / tests — nothing leaves the machine)
 * Driver: ANSWER_STORAGE (defaults to s3 when AWS_BUCKET is set).
 */
let s3;
const client = () =>
  (s3 ??= new S3Client({
    region: env.s3.region,
    followRegionRedirects: true,
    credentials: { accessKeyId: env.s3.key, secretAccessKey: env.s3.secret },
  }));

const safeName = (name) =>
  String(name || 'file')
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '_')
    .slice(-80);

/** Key like legacy's "<time>_<original name>", under a folder, plus a random part so names can't collide. */
export const storageKey = (folder, originalName) =>
  `${folder}/${Math.floor(Date.now() / 1000)}_${crypto.randomBytes(4).toString('hex')}_${safeName(originalName)}`;

export async function putPublicFile(key, buffer, contentType) {
  if (env.answerStorage === 's3') {
    if (!env.s3.bucket || !env.s3.key) throw new Error('S3 is not configured (AWS_BUCKET / AWS_ACCESS_KEY_ID)');
    await client().send(
      new PutObjectCommand({ Bucket: env.s3.bucket, Key: key, Body: buffer, ContentType: contentType, ACL: 'public-read' })
    );
    return `https://${env.s3.bucket}.s3.${env.s3.region}.amazonaws.com/${key.split('/').map(encodeURIComponent).join('/')}`;
  }
  const file = path.join(UPLOAD_ROOT, key);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buffer);
  return `/uploads/${key}`;
}
