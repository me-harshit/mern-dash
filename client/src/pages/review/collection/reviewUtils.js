/**
 * Collection review pages are shared by the admin (/admin/work/collection/…) and QC (/quality-assurance/collection/…).
 * `area` says where the API and the pages live and what the reviewer may do.
 */
export const AREAS = {
  admin: { key: 'admin', admin: true, api: '/admin/work/collection', ui: '/admin/work/collection', home: { label: 'Projects', to: '/admin/projects' } },
  qc: { key: 'qc', admin: false, api: '/qc/collection', ui: '/quality-assurance/collection', home: { label: 'Review queue', to: '/quality-assurance/collection' } },
};

const enc = encodeURIComponent;
export const projectUrl = (area, projectId) => `${area.ui}/${enc(projectId)}`;
export const contributorUrl = (area, projectId, userId) => `${projectUrl(area, projectId)}/contributors/${userId}`;
export const reviewFolderUrl = (area, projectId, folderId) => `${projectUrl(area, projectId)}/folders/${folderId}`;
export const apiUrl = (area, projectId, rest = '') => `${area.api}/${enc(projectId)}${rest}`;

/** Where a folder's price comes from (server services/folderPricing.js). */
export const SOURCE_LABEL = { folder: 'Folder price', worker: 'Worker rate', project: 'Project price' };

export const FOLDER_STATUS = [
  ['in_progress', 'In progress'],
  ['In QC', 'In QC'],
  ['complete', 'Complete'],
  ['paid', 'Paid'],
  ['frozen', 'Frozen'],
];
