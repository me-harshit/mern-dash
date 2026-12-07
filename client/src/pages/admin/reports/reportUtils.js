import { api } from '../../../lib/api.js';

/** Helpers shared by the project report pages (components live in ReportParts.jsx). */
export const fmtPct = (v) => (v == null ? '—' : `${v}%`);
export const fmtNum = (v) => (v == null ? '—' : Number(v).toLocaleString('en-US'));
export const fmtHours = (h) => (h == null ? '—' : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h} h` : `${Math.round(h / 24)} days`);

/** Report params without empty values (the DataTable params plus from / to / status / workType). */
export const cleanParams = (params) => Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null));

/** Downloads `url` with `params` + format=csv as a file (every row, not just the page). */
export async function downloadCsv(url, params, fallbackName) {
  const { page, perPage, ...rest } = params; // eslint-disable-line no-unused-vars -- the CSV has every row
  const r = await api.get(url, { params: { ...cleanParams(rest), format: 'csv' }, responseType: 'blob' });
  const name = /filename="([^"]+)"/.exec(r.headers['content-disposition'] || '')?.[1] || `${fallbackName}.csv`;
  const href = URL.createObjectURL(r.data);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
