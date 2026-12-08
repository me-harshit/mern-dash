import mongoose from 'mongoose';
import { Project, ProjectApplication } from '../models/Project.js';
import { User } from '../models/User.js';
import { Folder } from '../models/Collection.js';
import { Notification, GENERAL_NOTIFICATION } from '../models/Notification.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { plainText } from '../utils/html.js';
import { money } from '../services/earnings.js';
import { previewPayment, payFolders, priceFolders, priceView, payUnitOf, previewFilePayment, payFiles, PRICE_SOURCE_LABEL } from '../services/folderPricing.js';
import { loadProject } from './collectionReview.controller.js';

/**
 * Prices and payments (admin only; see services/folderPricing.js for the rules).
 *   Worker rates  GET/PUT /api/admin/projects/:id/rates[/:userId]                 (project page → Worker rates)
 *   Folder price  PUT  /api/admin/work/collection/:projectId/folders/:folderId/price
 *   Pay           POST /api/admin/work/collection/:projectId/pay/preview | /pay    { folderIds }
 */
const nameFn = () => (f) => plainText(f.name || 'Folder');
const idOf = (x) => (mongoose.isValidObjectId(x) ? new mongoose.Types.ObjectId(String(x)) : null);

async function projectById(raw) {
  const id = String(raw || '');
  const p = await Project.findOne(/^[a-f\d]{24}$/i.test(id) ? { $or: [{ _id: id }, { uniqueId: id }] } : { uniqueId: id }).lean();
  if (!p) throw new ApiError(404, 'Project not found');
  return p;
}

async function names(ids) {
  const list = [...new Set(ids.filter(Boolean).map(String))];
  return new Map((await User.find({ _id: { $in: list } }, { name: 1 }).lean()).map((u) => [String(u._id), plainText(u.name || '')]));
}

// GET /api/admin/projects/:id/rates — approved workers (and anyone with a rate) with their negotiated rate
export const rates = asyncHandler(async (req, res) => {
  const p = await projectById(req.params.id);
  const apps = await ProjectApplication.find({ projectId: p._id, $or: [{ status: { $regex: /^approved$/i } }, { rate: { $gt: 0 } }] }).lean();
  const users = new Map(
    (await User.find({ _id: { $in: apps.map((a) => a.userId) } }, { name: 1, email: 1, profilePhotoPath: 1, country: 1 }).lean()).map((u) => [String(u._id), u])
  );
  const who = await names(apps.flatMap((a) => [a.rateSetBy, ...(a.rateHistory || []).map((h) => h.by)]));
  const folderCounts = Object.fromEntries(
    (await Folder.aggregate([{ $match: { projectId: p._id, deletedAt: null } }, { $group: { _id: '$userId', n: { $sum: 1 } } }])).map((r) => [String(r._id), r.n])
  );
  const rows = apps
    .filter((a) => users.has(String(a.userId)))
    .map((a) => {
      const u = users.get(String(a.userId));
      return {
        id: String(u._id),
        user: { id: String(u._id), name: plainText(u.name || ''), email: u.email, profilePhotoPath: u.profilePhotoPath || null },
        status: a.status,
        rate: a.rate > 0 ? a.rate : null,
        note: a.rateNote || '',
        setAt: a.rateSetAt || null,
        setBy: who.get(String(a.rateSetBy)) || null,
        history: (a.rateHistory || []).map((h) => ({ rate: h.rate ?? null, note: h.note || '', at: h.at, by: who.get(String(h.by)) || null })).reverse(),
        folders: folderCounts[String(u._id)] || 0,
      };
    })
    .sort((x, y) => (y.rate != null) - (x.rate != null) || x.user.name.localeCompare(y.user.name));
  res.json({ project: { id: String(p._id), name: plainText(p.name), price: p.price > 0 ? p.price : null, payUnit: payUnitOf(p) }, rows });
});

// PUT /api/admin/projects/:id/rates/:userId { rate | null, note }
export const setRate = asyncHandler(async (req, res) => {
  const p = await projectById(req.params.id);
  const userId = idOf(req.params.userId);
  if (!userId) throw new ApiError(404, 'Worker not found');
  const a = await ProjectApplication.findOne({ projectId: p._id, userId });
  if (!a) throw new ApiError(404, 'This person hasn’t applied to the project.');
  const { rate, note } = req.body;
  const now = new Date();
  const entry = { rate: rate == null ? null : money(rate), note, by: req.user._id, at: now };
  if (rate == null) {
    a.set({ rate: undefined, rateNote: undefined, rateSetBy: req.user._id, rateSetAt: now });
  } else {
    a.set({ rate: entry.rate, rateNote: note, rateSetBy: req.user._id, rateSetAt: now });
  }
  a.rateHistory = [...(a.rateHistory || []), entry].slice(-50);
  await a.save();
  res.json({ message: rate == null ? 'Rate removed. The project price applies.' : 'Rate saved.', rate: entry.rate });
});

// PUT …/work/collection/:projectId/folders/:folderId/price { price | null, note } — a one-off price for this set
export const setFolderPrice = asyncHandler(async (req, res) => {
  const p = await loadProject(req);
  const id = idOf(req.params.folderId);
  const f = id && (await Folder.findOne({ _id: id, projectId: p._id, deletedAt: null }));
  if (!f) throw new ApiError(404, 'Folder not found');
  if (f.status === 'paid') throw new ApiError(422, 'This folder has been paid; its price can’t change.');
  if (payUnitOf(p) === 'file') throw new ApiError(422, 'This project pays per file: set the project price or the worker’s rate instead.');
  const { price, note } = req.body;
  const now = new Date();
  const amount = price == null ? null : money(price);
  f.set(amount == null ? { price: undefined, priceNote: undefined } : { price: amount, priceNote: note });
  f.set({ priceSetBy: req.user._id, priceSetAt: now });
  f.priceHistory = [...(f.priceHistory || []), { price: amount, note, by: req.user._id, at: now }].slice(-50);
  await f.save();
  const [current] = (await priceFolders(p, [f.toObject()])).values();
  res.json({ message: amount == null ? 'Folder price removed.' : 'Folder price saved.', price: priceView(f.toObject(), current) });
});

async function selectedFolders(req, p) {
  const ids = req.body.folderIds.map((x) => new mongoose.Types.ObjectId(x));
  const folders = await Folder.find({ _id: { $in: ids }, projectId: p._id, deletedAt: null }).sort({ createdAt: 1, _id: 1 }).lean();
  if (folders.length !== ids.length) throw new ApiError(404, 'Some folders were not found in this project.');
  return folders;
}

// POST …/pay/preview { folderIds } — what would be paid
export const payPreview = asyncHandler(async (req, res) => {
  const p = await loadProject(req);
  const folders = await selectedFolders(req, p);
  const preview = payUnitOf(p) === 'file' ? await previewFilePayment(p, folders) : { unit: 'set', ...(await previewPayment(p, folders, nameFn(p))) };
  res.json({ ...preview, sources: PRICE_SOURCE_LABEL });
});

// POST …/pay { folderIds } — pay complete folders once each; the worker gets a notification per payment run
export const pay = asyncHandler(async (req, res) => {
  const p = await loadProject(req);
  const folders = await selectedFolders(req, p);
  const perFile = payUnitOf(p) === 'file';
  const result = perFile ? await payFiles(p, folders, req.user) : await payFolders(p, folders, req.user, nameFn(p));
  const byWorker = {};
  for (const r of result.paid) (byWorker[r.userId] ??= []).push(r);
  const project = plainText(p.name);
  await Promise.all(
    Object.entries(byWorker).map(([userId, rows]) =>
      Notification.create({
        type: GENERAL_NOTIFICATION,
        notifiableType: 'User',
        notifiableId: new mongoose.Types.ObjectId(userId),
        data: {
          sender: 'Admin',
          subject: 'Payment',
          message: perFile
            ? `${rows[0].files} accepted file${rows[0].files === 1 ? '' : 's'} in ${project} ${rows[0].files === 1 ? 'was' : 'were'} paid: $${rows[0].amount.toFixed(2)} added to your balance.`
            : `${rows.length === 1 ? `Your folder “${rows[0].name}”` : `${rows.length} of your folders`} in ${project} ${rows.length === 1 ? 'was' : 'were'} paid: $${money(
                rows.reduce((s, r) => s + r.amount, 0)
              ).toFixed(2)} added to your balance.`,
          type: 'payment',
          action: 'Info',
        },
      })
    )
  );
  const n = result.paid.length;
  res.json({
    message: !n
      ? 'Nothing was paid.'
      : perFile
        ? `Paid ${result.paid.reduce((s, r) => s + r.files, 0)} files of ${n} worker${n === 1 ? '' : 's'}: $${result.total.toFixed(2)}.`
        : `Paid ${n} folder${n === 1 ? '' : 's'}: $${result.total.toFixed(2)}.`,
    ...result,
  });
});
