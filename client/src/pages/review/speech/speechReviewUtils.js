/**
 * Speech review pages are shared by the admin (/admin/work/speech/…) and QC (/quality-assurance/speech/…).
 * `area` says where the API and the pages live and what the reviewer may do (QC decisions are final).
 */
export const SPEECH_AREAS = {
  admin: { key: 'admin', admin: true, api: '/admin/work/speech', ui: '/admin/work/speech', home: { label: 'Projects', to: '/admin/projects' } },
  qc: { key: 'qc', admin: false, api: '/qc/speech', ui: '/quality-assurance/speech', home: { label: 'Review queue', to: '/quality-assurance/collection' } },
};

const enc = encodeURIComponent;
export const speechReviewUrl = (area, projectId) => `${area.ui}/${enc(projectId)}`;
export const speechApi = (area, projectId, rest = '') => `${area.api}/${enc(projectId)}${rest}`;
