import { useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';

/** Labels for users.group / roles (legacy role names). */
export const GROUP_LABELS = {
  user: 'User',
  subscriber: 'Subscriber',
  admin: 'Admin',
  quality_assurance: 'Quality Assurance',
  accounts: 'Accounts',
  upwork: 'Upwork',
  recruiter: 'Recruiter',
};
export const groupLabel = (g) => GROUP_LABELS[g] || (g ? g.replace(/_/g, ' ') : '—');
export const STATUS_LABELS = { pending: 'Pending', active: 'Active', suspended: 'Suspended', deactivated: 'Deactivated' };

let cached = null;
/** Choices for filters/forms (countries, languages, assessments, groups…) — loaded once per session. */
export function useUserOptions() {
  const [options, setOptions] = useState(cached);
  useEffect(() => {
    if (cached) return undefined;
    let alive = true;
    api.get('/admin/users/options').then((r) => {
      cached = r.data;
      if (alive) setOptions(r.data);
    });
    return () => {
      alive = false;
    };
  }, []);
  return options;
}

/** Shortens a user agent to "Chrome on Windows"-style text; the full string stays in the tooltip. */
export function device(ua) {
  if (!ua) return '—';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null;
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : null;
  return browser || os ? [browser, os].filter(Boolean).join(' on ') : ua.slice(0, 40);
}
