import mongoose from 'mongoose';
import { Project, ProjectApplication } from '../models/Project.js';
import { User, isPlaceholderCountry } from '../models/User.js';
import { Folder, STORE_LIST } from '../models/Collection.js';
import { priceFolders, payUnitOf, fileMoney } from '../services/folderPricing.js';
import { money } from '../services/earnings.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { plainText } from '../utils/html.js';
import { PER_PAGE, MAX_ALL } from '../utils/tableQuery.js';
import { tzOf, dayStart } from '../utils/zonedTime.js';
import { workTypeFilter, workTypeOf, workTypeLabel } from '../data/workTypes.js';
import { FOLDER_STATUS_LABEL } from './collectionWork.controller.js';
import { Recording, recordingState } from '../models/Speech.js';
import { moneyByUser, projectMoney } from '../services/speechPay.js';
import { adoptLegacy } from '../services/speechPool.js';
import { promptKind } from '../services/speechPrompts.js';

/**
 * Admin → Projects → Report (/admin/projects/report) — replaces legacy "Projects Report Data" (Admin\ProjectReportData: active +
 * test projects with users applied / approved, date inputs that were never applied) and the folder report (Admin\ReportController
 * project(): every folder with worker, QC, images, accepted, rejected and a "QA %" that was really the share still in review,
 * images only).
 *
 *   GET /api/admin/reports/projects            totals + one row per project (applicant funnel, files, review progress)
 *   GET /api/admin/reports/projects/:id        one project: the same figures
 *   GET /api/admin/reports/projects/:id/:tab   workers | qc | folders tables
 * Every list takes ?from&to (YYYY-MM-DD, admin's timezone; applications by apply date, files by upload date), the DataTable
 * params (page, perPage, q, sort, dir) and ?format=csv for a download of every row.
 * Upload / review figures exist for Collection (files, folders) and Speech (recordings, accepted audio time); other work types
 * show applicants only.
 */
const { ObjectId } = mongoose.Types;
const FILE_KEY = { Pending: 'review', active: 'accepted', inactive: 'rejected', discard: 'discarded' };
const DONE_FOLDER = ['complete', 'paid'];
const emptyFiles = () => ({ files: 0, review: 0, accepted: 0, rejected: 0, discarded: 0 });
const rate = (a, r) => (a + r ? Math.round((a / (a + r)) * 1000) / 10 : null); // % accepted of decided (discarded left out)
const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);

function rangeOf(req) {
  const tz = tzOf(req.user);
  const from = dayStart(req.query.from, tz);
  const to = dayStart(req.query.to, tz, 1);
  if (from && to && from >= to) throw new ApiError(422, 'The start date must be before the end date.', { from: ['The start date must be before the end date.'] });
  const createdAt = {};
  if (from) createdAt.$gte = from;
  if (to) createdAt.$lt = to;
  return Object.keys(createdAt).length ? { createdAt } : {};
}

/** Sort / search / page rows built in memory, same contract as utils/tableQuery.js (+ CSV). */
export function sendTable(req, res, rows, { sortable, defaultSort, defaultDir = 'desc', search, csv }, extra = {}) {
  const q = req.query;
  const text = typeof q.q === 'string' ? q.q.trim().toLowerCase().slice(0, 100) : '';
  let out = text ? rows.filter((r) => search(r).toLowerCase().includes(text)) : rows;
  const key = sortable.includes(q.sort) ? q.sort : defaultSort;
  const dir = q.dir === 'asc' ? 1 : q.dir === 'desc' ? -1 : defaultDir === 'asc' ? 1 : -1;
  const val = (r) => (r[key] == null ? -Infinity : r[key] instanceof Date ? r[key].getTime() : r[key]);
  out = [...out].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    if (typeof x === 'string' || typeof y === 'string') return String(x).localeCompare(String(y)) * dir;
    return (x - y) * dir;
  });
  if (q.format === 'csv') {
    const cell = (v) => {
      let s = v == null ? '' : v instanceof Date ? v.toISOString() : String(v);
      if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // no spreadsheet formulas from user text
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [csv.map((c) => cell(c[0])).join(','), ...out.map((r) => csv.map((c) => cell(c[1](r))).join(','))];
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${csv.filename || 'report'}.csv"` });
    return res.send(`﻿${lines.join('\r\n')}`);
  }
  const all = q.perPage === 'all';
  const perPage = all ? MAX_ALL : PER_PAGE.includes(Number(q.perPage)) ? Number(q.perPage) : PER_PAGE[0];
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  res.json({ ...extra, rows: out.slice((page - 1) * perPage, page * perPage), total: out.length, page, perPage: all ? 'all' : perPage, pages: Math.max(1, Math.ceil(out.length / perPage)) });
}

/** { "<folderId>": { files, review, accepted, rejected, discarded, last } } for files uploaded in the range. */
async function filesByFolder(folderIds, range) {
  const out = {};
  if (!folderIds.length) return out;
  const rows = await Promise.all(
    STORE_LIST.map(({ model }) =>
      model.aggregate([{ $match: { folderId: { $in: folderIds }, ...range } }, { $group: { _id: { f: '$folderId', s: '$status' }, n: { $sum: 1 }, last: { $max: '$createdAt' } } }])
    )
  );
  for (const r of rows.flat()) {
    const c = (out[String(r._id.f)] ??= { ...emptyFiles(), last: null });
    c.files += r.n;
    if (FILE_KEY[r._id.s]) c[FILE_KEY[r._id.s]] += r.n;
    if (!c.last || r.last > c.last) c.last = r.last;
  }
  return out;
}

/** Applicant funnel per project: { "<projectId>": { applied, approved, rejected, waiting } } (applied in the range). */
async function applicantsBy(projectIds, range) {
  const rows = await ProjectApplication.aggregate([
    { $match: { projectId: { $in: projectIds }, ...range } },
    { $project: { projectId: 1, s: { $toLower: { $ifNull: ['$status', ''] } } } },
    {
      $group: {
        _id: '$projectId',
        applied: { $sum: 1 },
        approved: { $sum: { $cond: [{ $eq: ['$s', 'approved'] }, 1, 0] } },
        rejected: { $sum: { $cond: [{ $eq: ['$s', 'failed'] }, 1, 0] } },
        waiting: { $sum: { $cond: [{ $in: ['$s', ['pending', 'applied']] }, 1, 0] } },
      },
    },
  ]);
  return Object.fromEntries(rows.map((r) => [String(r._id), r]));
}

/** Folder + file figures for collection projects: { "<projectId>": { folders, foldersDone, foldersPaid, workers, ...files } } */
async function workBy(projectIds, range) {
  const folders = await Folder.find({ projectId: { $in: projectIds }, deletedAt: null }, { projectId: 1, userId: 1, status: 1 }).lean();
  const files = await filesByFolder(folders.map((f) => f._id), range);
  const out = {};
  const workers = {};
  for (const f of folders) {
    const p = String(f.projectId);
    const c = (out[p] ??= { folders: 0, foldersDone: 0, foldersPaid: 0, workers: 0, ...emptyFiles() });
    c.folders++;
    if (DONE_FOLDER.includes(f.status)) c.foldersDone++;
    if (f.status === 'paid') c.foldersPaid++;
    const x = files[String(f._id)];
    if (x) {
      for (const k of Object.keys(emptyFiles())) c[k] += x[k];
      (workers[p] ??= new Set()).add(String(f.userId));
    }
  }
  for (const [p, s] of Object.entries(workers)) out[p].workers = s.size;
  return out;
}

/**
 * Recording figures for Speech projects: { "<projectId>": { workers, files (recordings), review, accepted, rejected, acceptedSeconds } }.
 * Legacy recordings carry projectId once the project's batches are adopted (services/speechPool.js). `adopt` = adopt first: only
 * the single-project report does (opening one project's pages adopts it anyway); the all-projects list only reads.
 */
async function speechWorkBy(projects, range, adopt = false) {
  if (adopt) for (const p of projects) await adoptLegacy(p, promptKind(p));
  const rows = await Recording.aggregate([
    { $match: { projectId: { $in: projects.map((p) => p._id) }, ...range } },
    { $group: { _id: { p: '$projectId', s: '$status' }, n: { $sum: 1 }, sec: { $sum: { $ifNull: ['$length', 0] } }, users: { $addToSet: '$userId' } } },
  ]);
  const out = {};
  const workers = {};
  for (const r of rows) {
    const k = String(r._id.p);
    const c = (out[k] ??= { workers: 0, ...emptyFiles(), acceptedSeconds: 0 });
    const st = recordingState(r._id.s);
    c.files += r.n;
    c[st] += r.n;
    if (st === 'accepted') c.acceptedSeconds += r.sec;
    for (const u of r.users) (workers[k] ??= new Set()).add(String(u));
  }
  for (const [k, set] of Object.entries(workers)) out[k].workers = set.size;
  for (const c of Object.values(out)) c.acceptedSeconds = Math.round(c.acceptedSeconds);
  return out;
}

function projectRow(p, apps = {}, work) {
  const wt = workTypeOf(p);
  const isSpeech = wt.workType === 'speech';
  const hasWork = wt.workType === 'collection' || isSpeech;
  const w = work || { folders: 0, foldersDone: 0, foldersPaid: 0, workers: 0, ...emptyFiles() };
  return {
    id: String(p._id),
    uniqueId: p.uniqueId || null,
    name: plainText(p.name || ''),
    status: p.status,
    workType: wt.workType,
    typeLabel: workTypeLabel(p),
    createdAt: p.createdAt,
    applied: apps.applied || 0,
    approved: apps.approved || 0,
    rejected: apps.rejected || 0,
    waiting: apps.waiting || 0,
    approvalRate: pct(apps.approved || 0, (apps.approved || 0) + (apps.rejected || 0)),
    hasWork,
    ...(hasWork
      ? {
          workers: w.workers,
          files: w.files,
          review: w.review,
          accepted: w.accepted,
          rejectedFiles: w.rejected,
          discarded: w.discarded,
          acceptance: rate(w.accepted, w.rejected),
          reviewed: pct(w.files - w.review, w.files),
          folders: isSpeech ? null : w.folders,
          foldersDone: isSpeech ? null : w.foldersDone,
          foldersPaid: isSpeech ? null : w.foldersPaid,
          acceptedSeconds: isSpeech ? w.acceptedSeconds || 0 : null,
        }
      : { workers: null, files: null, review: null, accepted: null, rejectedFiles: null, discarded: null, acceptance: null, reviewed: null, folders: null, foldersDone: null, foldersPaid: null }),
  };
}

const sum = (rows, k) => rows.reduce((n, r) => n + (r[k] || 0), 0);
const PROJECT_SORT = ['name', 'status', 'createdAt', 'applied', 'approved', 'waiting', 'approvalRate', 'workers', 'files', 'review', 'accepted', 'acceptance', 'reviewed'];
const STATUS_FILTER = { live: ['active', 'test'], active: ['active'], test: ['test'], inactive: ['inactive'] };

// GET /api/admin/reports/projects?from&to&status=live|active|test|inactive|''&workType&…
export const projects = asyncHandler(async (req, res) => {
  const range = rangeOf(req);
  const status = req.query.status ?? 'live';
  const filter = {
    ...(STATUS_FILTER[status] ? { status: { $in: STATUS_FILTER[status] } } : {}),
    ...(req.query.workType ? workTypeFilter(String(req.query.workType)) : {}),
  };
  const list = await Project.find(filter).lean();
  const ids = list.map((p) => p._id);
  const collectionIds = list.filter((p) => workTypeOf(p).workType === 'collection').map((p) => p._id);
  const speech = list.filter((p) => workTypeOf(p).workType === 'speech');
  const [apps, collectionWork, speechWork] = await Promise.all([applicantsBy(ids, range), workBy(collectionIds, range), speechWorkBy(speech, range)]);
  const work = { ...collectionWork, ...speechWork };
  const rows = list.map((p) => projectRow(p, apps[String(p._id)], work[String(p._id)]));
  const decided = sum(rows, 'accepted') + sum(rows, 'rejectedFiles');
  const totals = {
    projects: rows.length,
    applied: sum(rows, 'applied'),
    approved: sum(rows, 'approved'),
    rejected: sum(rows, 'rejected'),
    waiting: sum(rows, 'waiting'),
    workers: sum(rows, 'workers'),
    files: sum(rows, 'files'),
    review: sum(rows, 'review'),
    accepted: sum(rows, 'accepted'),
    rejectedFiles: sum(rows, 'rejectedFiles'),
    acceptance: decided ? rate(sum(rows, 'accepted'), sum(rows, 'rejectedFiles')) : null,
    folders: sum(rows, 'folders'),
    foldersDone: sum(rows, 'foldersDone'),
    foldersPaid: sum(rows, 'foldersPaid'),
  };
  sendTable(req, res, rows, {
    sortable: PROJECT_SORT,
    defaultSort: 'applied',
    search: (r) => `${r.name} ${r.uniqueId || ''} ${r.typeLabel}`,
    csv: Object.assign(
      [
        ['Project', (r) => r.name],
        ['Unique ID', (r) => r.uniqueId],
        ['Work type', (r) => r.typeLabel],
        ['Status', (r) => r.status],
        ['Applied', (r) => r.applied],
        ['Approved', (r) => r.approved],
        ['Rejected', (r) => r.rejected],
        ['Waiting', (r) => r.waiting],
        ['Approval rate %', (r) => r.approvalRate],
        ['Workers uploading', (r) => r.workers],
        ['Files', (r) => r.files],
        ['In review', (r) => r.review],
        ['Accepted', (r) => r.accepted],
        ['Rejected files', (r) => r.rejectedFiles],
        ['Discarded', (r) => r.discarded],
        ['Acceptance %', (r) => r.acceptance],
        ['Reviewed %', (r) => r.reviewed],
        ['Folders', (r) => r.folders],
        ['Folders complete', (r) => r.foldersDone],
        ['Folders paid', (r) => r.foldersPaid],
        ['Created', (r) => r.createdAt],
      ],
      { filename: 'project-report' }
    ),
  }, { totals });
});

async function loadProject(id) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, 'Project not found');
  const p = await Project.findById(id).lean();
  if (!p) throw new ApiError(404, 'Project not found');
  return p;
}

// GET /api/admin/reports/projects/:id?from&to — one project's figures
export const project = asyncHandler(async (req, res) => {
  const range = rangeOf(req);
  const p = await loadProject(req.params.id);
  const wt = workTypeOf(p).workType;
  const [apps, work] = await Promise.all([applicantsBy([p._id], range), wt === 'collection' ? workBy([p._id], range) : wt === 'speech' ? speechWorkBy([p], range, true) : {}]);
  const cash = wt === 'collection' ? await moneyOf(p) : wt === 'speech' ? await projectMoney(p) : null;
  res.json({ project: { ...projectRow(p, apps[String(p._id)], work[String(p._id)]), money: cash } });
});

const PRICE_FIELDS = { userId: 1, status: 1, price: 1, paidAmount: 1, templateKey: 1, subfolders: 1 };

/** Per folder: paid amount (paid folders) or the amount still owed (complete, not paid). Legacy paid folders have no amount. */
function folderMoney(f, prices) {
  if (f.status === 'paid') return { paid: f.paidAmount ?? 0, legacyPaid: f.paidAmount == null ? 1 : 0, unpaid: 0, unpriced: 0 };
  if (f.status !== 'complete') return { paid: 0, legacyPaid: 0, unpaid: 0, unpriced: 0 };
  const amount = prices.get(String(f._id))?.amount;
  return amount == null ? { paid: 0, legacyPaid: 0, unpaid: 0, unpriced: 1 } : { paid: 0, legacyPaid: 0, unpaid: amount, unpriced: 0 };
}

/** Project totals: paid so far (new-app payments), owed for complete folders, complete folders without a price. */
/**
 * Map folderId → { paid, legacyPaid, unpaid, unpriced } for either pay unit. Per set: as folderMoney. Per file: paid files'
 * amounts, accepted unpaid files at their sub-folder's price, and accepted files with no price (unpriced = files, not folders).
 */
async function moneyByFolder(p, folders) {
  const out = new Map();
  if (payUnitOf(p) === 'file') {
    const m = await fileMoney(p, folders);
    for (const f of folders) {
      const x = m.get(String(f._id));
      out.set(String(f._id), { paid: x.paidAmount, legacyPaid: 0, unpaid: x.owed, unpriced: x.unpriced });
    }
    return out;
  }
  const prices = await priceFolders(p, folders);
  for (const f of folders) out.set(String(f._id), folderMoney(f, prices));
  return out;
}

/** Project totals: paid so far (new-app payments), owed (complete sets / accepted files), what has no price. */
async function moneyOf(p, folders) {
  const list = folders || (await Folder.find({ projectId: p._id, deletedAt: null }, PRICE_FIELDS).lean());
  const by = await moneyByFolder(p, list);
  const t = { paid: 0, legacyPaid: 0, unpaid: 0, unpriced: 0 };
  for (const m of by.values()) for (const k of Object.keys(t)) t[k] += m[k];
  return { unit: payUnitOf(p), paid: money(t.paid), unpaid: money(t.unpaid), legacyPaid: t.legacyPaid, unpriced: t.unpriced };
}

const userBits = (u) => (u ? { id: String(u._id), name: plainText(u.name || ''), email: u.email, profilePhotoPath: u.profilePhotoPath || null } : null);

// GET /api/admin/reports/projects/:id/:tab (workers | qc | folders)
export const projectTab = asyncHandler(async (req, res) => {
  const range = rangeOf(req);
  const p = await loadProject(req.params.id);
  const tab = req.params.tab;
  if (!['workers', 'qc', 'folders'].includes(tab)) throw new ApiError(404, 'Not found');
  if (workTypeOf(p).workType === 'speech') return speechTab(req, res, p, tab, range);
  if (workTypeOf(p).workType !== 'collection') return sendTable(req, res, [], { sortable: [], search: () => '', csv: [] });
  const folders = await Folder.find({ projectId: p._id, deletedAt: null }, { name: 1, userId: 1, qualityAssuranceId: 1, status: 1, isFrozen: 1, updatedAt: 1, completedAt: 1, price: 1, paidAmount: 1, templateKey: 1, subfolders: 1 }).lean();
  const files = await filesByFolder(folders.map((f) => f._id), range);
  const userIds = [...new Set(folders.flatMap((f) => [f.userId, f.qualityAssuranceId]).filter(Boolean).map(String))].map((x) => new ObjectId(x));
  const users = new Map((await User.find({ _id: { $in: userIds } }, { name: 1, email: 1, profilePhotoPath: 1 }).lean()).map((u) => [String(u._id), u]));
  const name = (id) => plainText(users.get(String(id))?.name || '');
  const email = (id) => users.get(String(id))?.email || '';
  const slug = String(p.uniqueId || p._id);

  if (tab === 'folders') {
    const rows = folders.map((f) => {
      const c = files[String(f._id)] || { ...emptyFiles(), last: null };
      return {
        id: String(f._id),
        name: plainText(f.name || ''),
        worker: userBits(users.get(String(f.userId))),
        workerName: name(f.userId),
        qc: f.qualityAssuranceId ? userBits(users.get(String(f.qualityAssuranceId))) : null,
        qcName: f.qualityAssuranceId ? name(f.qualityAssuranceId) : '',
        status: Number(f.isFrozen) === 1 ? 'frozen' : f.status || 'in_progress',
        statusLabel: Number(f.isFrozen) === 1 ? 'Frozen' : FOLDER_STATUS_LABEL[f.status] || f.status || 'In progress',
        ...c,
        acceptance: rate(c.accepted, c.rejected),
        reviewed: pct(c.files - c.review, c.files),
        updatedAt: f.updatedAt,
      };
    });
    return sendTable(req, res, rows, {
      sortable: ['name', 'workerName', 'qcName', 'status', 'files', 'review', 'accepted', 'rejected', 'acceptance', 'reviewed', 'last', 'updatedAt'],
      defaultSort: 'review',
      search: (r) => `${r.name} ${r.workerName} ${r.worker?.email || ''} ${r.qcName} ${r.statusLabel}`,
      csv: Object.assign(
        [
          ['Folder', (r) => r.name],
          ['Worker', (r) => r.workerName],
          ['Worker email', (r) => r.worker?.email],
          ['QC', (r) => r.qcName],
          ['Status', (r) => r.statusLabel],
          ['Files', (r) => r.files],
          ['In review', (r) => r.review],
          ['Accepted', (r) => r.accepted],
          ['Rejected', (r) => r.rejected],
          ['Discarded', (r) => r.discarded],
          ['Acceptance %', (r) => r.acceptance],
          ['Reviewed %', (r) => r.reviewed],
          ['Last upload', (r) => r.last],
        ],
        { filename: `${slug}-folders` }
      ),
    });
  }

  if (tab === 'workers') {
    // legacy admin.*.user pages: every approved applicant (also those who haven't uploaded yet) + their task buckets
    const blank = () => ({ folders: 0, foldersDone: 0, foldersWithQc: 0, paid: 0, unpaid: 0, ...emptyFiles(), last: null });
    const moneyOf_ = await moneyByFolder(p, folders);
    const by = {};
    for (const f of folders) {
      const c = (by[String(f.userId)] ??= blank());
      c.folders++;
      if (DONE_FOLDER.includes(f.status)) c.foldersDone++;
      if (f.qualityAssuranceId) c.foldersWithQc++;
      const m = moneyOf_.get(String(f._id));
      c.paid = money(c.paid + m.paid);
      c.unpaid = money(c.unpaid + m.unpaid);
      const x = files[String(f._id)];
      if (!x) continue;
      for (const k of Object.keys(emptyFiles())) c[k] += x[k];
      if (!c.last || x.last > c.last) c.last = x.last;
    }
    if (!range.createdAt) {
      const approved = await ProjectApplication.find({ projectId: p._id, status: { $regex: /^approved$/i } }, { userId: 1 }).lean();
      for (const a of approved) if (a.userId) by[String(a.userId)] ??= blank();
    }
    const ids = Object.keys(by).map((x) => new ObjectId(x));
    const people = new Map(
      (await User.find({ _id: { $in: ids } }, { name: 1, email: 1, profilePhotoPath: 1, country: 1, oauthId: 1, lastSeen: 1 }).lean()).map((u) => [String(u._id), u])
    );
    const rows = Object.entries(by)
      .filter(([, c]) => c.files > 0 || !range.createdAt)
      .map(([uid, c]) => {
        const u = people.get(uid);
        return {
          id: uid,
          user: userBits(u),
          name: plainText(u?.name || ''),
          email: u?.email || '',
          country: u && !isPlaceholderCountry(u) ? u.country || '' : '',
          lastSeen: u?.lastSeen || null,
          ...c,
          acceptance: rate(c.accepted, c.rejected),
        };
      });
    return sendTable(req, res, rows, {
      sortable: ['name', 'country', 'lastSeen', 'folders', 'foldersWithQc', 'paid', 'unpaid', 'files', 'review', 'accepted', 'rejected', 'acceptance', 'last'],
      defaultSort: 'files',
      search: (r) => `${r.name} ${r.email} ${r.country}`,
      csv: Object.assign(
        [
          ['Worker', (r) => r.name],
          ['Email', (r) => r.email],
          ['Country', (r) => r.country],
          ['Last seen', (r) => r.lastSeen],
          ['Folders', (r) => r.folders],
          ['Folders with QC', (r) => r.foldersWithQc],
          ['Paid USD', (r) => r.paid],
          ['Owed USD', (r) => r.unpaid],
          ['Folders complete', (r) => r.foldersDone],
          ['Files', (r) => r.files],
          ['In review', (r) => r.review],
          ['Accepted', (r) => r.accepted],
          ['Rejected', (r) => r.rejected],
          ['Discarded', (r) => r.discarded],
          ['Acceptance %', (r) => r.acceptance],
          ['Last upload', (r) => r.last],
        ],
        { filename: `${slug}-workers` }
      ),
    });
  }

  // qc: folders per reviewer + review speed (new-app files carry reviewedBy / reviewedAt)
  const byQc = {};
  for (const f of folders) {
    if (!f.qualityAssuranceId) continue;
    const c = (byQc[String(f.qualityAssuranceId)] ??= { folders: 0, foldersDone: 0, ...emptyFiles() });
    c.folders++;
    if (DONE_FOLDER.includes(f.status)) c.foldersDone++;
    const x = files[String(f._id)];
    if (x) for (const k of Object.keys(emptyFiles())) c[k] += x[k];
  }
  const speed = await Promise.all(
    STORE_LIST.map(({ model }) =>
      model.aggregate([
        { $match: { folderId: { $in: folders.map((f) => f._id) }, reviewedBy: { $ne: null }, reviewedAt: { $ne: null }, ...range } },
        { $group: { _id: '$reviewedBy', n: { $sum: 1 }, ms: { $sum: { $subtract: ['$reviewedAt', '$createdAt'] } }, last: { $max: '$reviewedAt' } } },
      ])
    )
  );
  const sp = {};
  for (const r of speed.flat()) {
    const s = (sp[String(r._id)] ??= { n: 0, ms: 0, last: null });
    s.n += r.n;
    s.ms += r.ms;
    if (!s.last || r.last > s.last) s.last = r.last;
  }
  const extra = Object.keys(sp).filter((id) => !byQc[id] && !users.has(id));
  if (extra.length) for (const u of await User.find({ _id: { $in: extra } }, { name: 1, email: 1, profilePhotoPath: 1 }).lean()) users.set(String(u._id), u);
  for (const id of Object.keys(sp)) byQc[id] ??= { folders: 0, foldersDone: 0, ...emptyFiles() };
  const rows = Object.entries(byQc).map(([uid, c]) => ({
    id: uid,
    user: userBits(users.get(uid)),
    name: name(uid),
    email: email(uid),
    ...c,
    decided: c.accepted + c.rejected + c.discarded,
    acceptance: rate(c.accepted, c.rejected),
    reviewedHere: sp[uid]?.n || 0,
    avgHours: sp[uid]?.n ? Math.round((sp[uid].ms / sp[uid].n / 36e5) * 10) / 10 : null,
    lastReview: sp[uid]?.last || null,
  }));
  return sendTable(req, res, rows, {
    sortable: ['name', 'folders', 'foldersDone', 'files', 'review', 'decided', 'acceptance', 'avgHours', 'lastReview'],
    defaultSort: 'review',
    search: (r) => `${r.name} ${r.email}`,
    csv: Object.assign(
      [
        ['QC user', (r) => r.name],
        ['Email', (r) => r.email],
        ['Folders', (r) => r.folders],
        ['Folders complete', (r) => r.foldersDone],
        ['Files', (r) => r.files],
        ['In review', (r) => r.review],
        ['Decided', (r) => r.decided],
        ['Accepted', (r) => r.accepted],
        ['Rejected', (r) => r.rejected],
        ['Acceptance %', (r) => r.acceptance],
        ['Avg hours to review', (r) => r.avgHours],
        ['Last review', (r) => r.lastReview],
      ],
      { filename: `${slug}-qc` }
    ),
  });
});

/** Speech report tabs: workers (participants: recordings, accepted audio, paid / owed) and qc (reviewers). No folders tab. */
async function speechTab(req, res, p, tab, range) {
  const slug = String(p.uniqueId || p._id);
  if (tab === 'folders') return sendTable(req, res, [], { sortable: [], search: () => '', csv: [] });
  const match = { projectId: p._id, ...range };
  if (tab === 'workers') {
    const rows = await Recording.aggregate([
      { $match: match },
      { $group: { _id: { u: '$userId', s: '$status' }, n: { $sum: 1 }, sec: { $sum: { $ifNull: ['$length', 0] } }, last: { $max: '$createdAt' } } },
    ]);
    const blank = () => ({ ...emptyFiles(), acceptedSeconds: 0, last: null });
    const by = {};
    for (const r of rows) {
      const c = (by[String(r._id.u)] ??= blank());
      const st = recordingState(r._id.s);
      c.files += r.n;
      c[st] += r.n;
      if (st === 'accepted') c.acceptedSeconds += r.sec;
      if (!c.last || r.last > c.last) c.last = r.last;
    }
    if (!range.createdAt) {
      const approved = await ProjectApplication.find({ projectId: p._id, status: { $regex: /^approved$/i } }, { userId: 1 }).lean();
      for (const a of approved) if (a.userId) by[String(a.userId)] ??= blank();
    }
    const ids = Object.keys(by).map((x) => new ObjectId(x));
    const [people, cash] = await Promise.all([
      User.find({ _id: { $in: ids } }, { name: 1, email: 1, profilePhotoPath: 1, country: 1, oauthId: 1, lastSeen: 1 }).lean(),
      moneyByUser(p, ids),
    ]);
    const users = new Map(people.map((u) => [String(u._id), u]));
    const out = Object.entries(by).map(([uid, c]) => {
      const u = users.get(uid);
      const m = cash.get(uid);
      return {
        id: uid,
        user: userBits(u),
        name: plainText(u?.name || ''),
        email: u?.email || '',
        country: u && !isPlaceholderCountry(u) ? u.country || '' : '',
        lastSeen: u?.lastSeen || null,
        ...c,
        acceptedSeconds: Math.round(c.acceptedSeconds),
        acceptance: rate(c.accepted, c.rejected),
        paid: m?.paid || 0,
        unpaid: m?.owed || 0,
        legacyAccepted: m?.legacyAccepted || 0,
      };
    });
    return sendTable(req, res, out, {
      sortable: ['name', 'country', 'lastSeen', 'files', 'review', 'accepted', 'rejected', 'acceptance', 'acceptedSeconds', 'paid', 'unpaid', 'last'],
      defaultSort: 'files',
      search: (r) => `${r.name} ${r.email} ${r.country}`,
      csv: Object.assign(
        [
          ['Participant', (r) => r.name],
          ['Email', (r) => r.email],
          ['Country', (r) => r.country],
          ['Last seen', (r) => r.lastSeen],
          ['Recordings', (r) => r.files],
          ['In review', (r) => r.review],
          ['Accepted', (r) => r.accepted],
          ['Rejected', (r) => r.rejected],
          ['Acceptance %', (r) => r.acceptance],
          ['Accepted seconds', (r) => r.acceptedSeconds],
          ['Paid USD', (r) => r.paid],
          ['Owed USD', (r) => r.unpaid],
          ['Legacy accepted (paid outside Dash)', (r) => r.legacyAccepted],
          ['Last recording', (r) => r.last],
        ],
        { filename: `${slug}-participants` }
      ),
    });
  }
  // qc: participants per reviewer (speech folder) + decisions they made (reviewedBy) and how long they took
  const folders = await Folder.find({ projectId: p._id, slot: 'speech', qualityAssuranceId: { $ne: null } }, { userId: 1, qualityAssuranceId: 1 }).lean();
  const holders = {};
  for (const f of folders) (holders[String(f.qualityAssuranceId)] ??= []).push(f.userId);
  const [waiting, decided] = await Promise.all([
    Recording.aggregate([{ $match: { ...match, status: { $nin: ['active', 'inactive'] } } }, { $group: { _id: '$userId', n: { $sum: 1 } } }]),
    Recording.aggregate([
      { $match: { ...match, reviewedBy: { $ne: null }, reviewedAt: { $ne: null } } },
      {
        $group: {
          _id: '$reviewedBy',
          accepted: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
          rejected: { $sum: { $cond: [{ $eq: ['$status', 'inactive'] }, 1, 0] } },
          ms: { $sum: { $subtract: ['$reviewedAt', '$createdAt'] } },
          n: { $sum: 1 },
          last: { $max: '$reviewedAt' },
        },
      },
    ]),
  ]);
  const waitingBy = new Map(waiting.map((w) => [String(w._id), w.n]));
  const decidedBy = new Map(decided.map((d) => [String(d._id), d]));
  const ids = [...new Set([...Object.keys(holders), ...decidedBy.keys()])];
  const users = new Map((await User.find({ _id: { $in: ids } }, { name: 1, email: 1, profilePhotoPath: 1 }).lean()).map((u) => [String(u._id), u]));
  const out = ids.map((id) => {
    const d = decidedBy.get(id);
    const u = users.get(id);
    return {
      id,
      user: userBits(u),
      name: plainText(u?.name || ''),
      email: u?.email || '',
      participants: (holders[id] || []).length,
      review: (holders[id] || []).reduce((n, uid) => n + (waitingBy.get(String(uid)) || 0), 0),
      decided: d?.n || 0,
      accepted: d?.accepted || 0,
      rejected: d?.rejected || 0,
      acceptance: rate(d?.accepted || 0, d?.rejected || 0),
      avgHours: d?.n ? Math.round((d.ms / d.n / 36e5) * 10) / 10 : null,
      lastReview: d?.last || null,
    };
  });
  return sendTable(req, res, out, {
    sortable: ['name', 'participants', 'review', 'decided', 'acceptance', 'avgHours', 'lastReview'],
    defaultSort: 'review',
    search: (r) => `${r.name} ${r.email}`,
    csv: Object.assign(
      [
        ['QC user', (r) => r.name],
        ['Email', (r) => r.email],
        ['Participants', (r) => r.participants],
        ['In review', (r) => r.review],
        ['Decided', (r) => r.decided],
        ['Accepted', (r) => r.accepted],
        ['Rejected', (r) => r.rejected],
        ['Acceptance %', (r) => r.acceptance],
        ['Avg hours to review', (r) => r.avgHours],
        ['Last review', (r) => r.lastReview],
      ],
      { filename: `${slug}-qc` }
    ),
  });
}
