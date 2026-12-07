import crypto from 'node:crypto';
import { env } from '../config/env.js';

/**
 * Short-lived links to private files: <img>/<video> can't send the access token, so the API hands out
 * /api/files/<token> where token = base64url(payload).hmac. Payload { c: collection, id, u: user, exp, d: download }.
 * Anyone holding a link can open it until it expires (default 2 h) — like an S3 presigned URL.
 */
const secret = () => env.fileLinkSecret || crypto.createHash('sha256').update(`file-links:${env.jwt.accessSecret}`).digest();
const mac = (data) => crypto.createHmac('sha256', secret()).update(data).digest('base64url');

/** Signed, expiring token (`data.hmac`) — file links and zip downloads. */
export function signToken(payload, ttlSeconds) {
  const data = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString('base64url');
  return `${data}.${mac(data)}`;
}

export function signFileLink(payload, ttlSeconds = 2 * 60 * 60) {
  return `/api/files/${signToken(payload, ttlSeconds)}`;
}

export const verifyToken = (token) => verifyFileLink(token);

export function verifyFileLink(token) {
  const [data, sig] = String(token || '').split('.');
  if (!data || !sig) return null;
  const expected = mac(data);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const p = JSON.parse(Buffer.from(data, 'base64url').toString());
    return p.exp > Date.now() / 1000 ? p : null;
  } catch {
    return null;
  }
}
