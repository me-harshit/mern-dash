import { env } from '../config/env.js';

// Google reCAPTCHA v3 check — legacy requires success and score >= 0.5.
export async function verifyRecaptcha(token, remoteIp) {
  if (!token) return false;
  const body = new URLSearchParams({ secret: env.recaptcha.secretKey, response: token, remoteip: remoteIp || '' });
  try {
    const res = await fetch('https://www.google.com/recaptcha/api/siteverify', { method: 'POST', body });
    const data = await res.json();
    return data.success === true && (data.score ?? 0) >= 0.5;
  } catch (err) {
    console.error('[recaptcha] verify failed:', err.message);
    return false;
  }
}
