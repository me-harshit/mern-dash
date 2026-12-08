import { Folder, STORE_LIST } from '../models/Collection.js';
import { ProjectApplication } from '../models/Project.js';
import { User } from '../models/User.js';
import { plainText } from '../utils/html.js';
import { creditEarning, money } from './earnings.js';

/**
 * Folder pricing (user decisions 2026-12-08). A folder's price is the most specific one that is set:
 *   1. folder.price      — a one-off price for this set (admin, with a note)
 *   2. application.rate  — the worker's negotiated rate for this project (a vendor brought in at an agreed price)
 *   3. project.price     — everyone else (legacy: the project price, paid flat per folder)
 * Workers see their price before they upload. The referrer's commission (configured %) is paid on the price actually paid.
 * Paying writes a snapshot on the folder (paidAmount, priceSource, paidAt/By, invoiceId), so later rate changes never touch
 * past payments. Fixed legacy (Admin/COCOController.php:532): a folder could be paid twice; a missing price was swallowed and
 * the page said "success"; the commission was hard-coded at 20 %.
 */
export const PRICE_SOURCE_LABEL = { folder: 'Folder price', worker: 'Worker rate', project: 'Project price' };

const amountOf = (v) => (v === null || v === undefined || v === '' || !(Number(v) > 0) ? null : money(v));

/** Map userId → { rate, note } for these workers in the project. */
export async function workerRates(projectId, userIds) {
  const ids = [...new Set(userIds.map(String))];
  if (!ids.length) return new Map();
  const apps = await ProjectApplication.find({ projectId, userId: { $in: ids }, rate: { $gt: 0 } }, { userId: 1, rate: 1, rateNote: 1 }).lean();
  return new Map(apps.map((a) => [String(a.userId), { rate: a.rate, note: a.rateNote || '' }]));
}

/** { amount, source } for one folder — amount null when no level has a price. */
export function priceOf(folder, project, rates) {
  const own = amountOf(folder.price);
  if (own != null) return { amount: own, source: 'folder', note: folder.priceNote || '' };
  const r = rates.get(String(folder.userId));
  const rate = amountOf(r?.rate);
  if (rate != null) return { amount: rate, source: 'worker', note: r.note };
  const p = amountOf(project.price);
  if (p != null) return { amount: p, source: 'project', note: '' };
  return { amount: null, source: null, note: '' };
}

/** Map folderId → price, for a list of folders of one project. */
export async function priceFolders(project, folders) {
  const rates = await workerRates(project._id, folders.map((f) => f.userId));
  return new Map(folders.map((f) => [String(f._id), priceOf(f, project, rates)]));
}

/** What the price view shows for a folder: paid snapshot, else the current price. */
export function priceView(folder, price) {
  if (folder.status === 'paid')
    return { amount: folder.paidAmount ?? null, source: folder.priceSource || null, paid: true, paidAt: folder.paidAt || null, legacy: folder.paidAmount == null };
  return { amount: price?.amount ?? null, source: price?.source || null, paid: false };
}

async function fileCounts(folderId) {
  const rows = await Promise.all(STORE_LIST.map(({ model }) => model.aggregate([{ $match: { folderId } }, { $group: { _id: '$status', n: { $sum: 1 } } }])));
  const by = {};
  for (const r of rows.flat()) by[r._id] = (by[r._id] || 0) + r.n;
  return { accepted: by.active || 0, rejected: by.inactive || 0, review: by.Pending || 0 };
}

/** Why a folder can't be paid right now, or null. */
function blocker(f, price) {
  if (f.status === 'paid') return 'Already paid';
  if (f.status !== 'complete') return 'Not complete yet';
  if (price.amount == null) return 'No price set';
  return null;
}

/** Rows for the pay dialog: each folder, its price and source, and whether it can be paid. */
export async function previewPayment(project, folders, nameOf) {
  const prices = await priceFolders(project, folders);
  const users = new Map((await User.find({ _id: { $in: folders.map((f) => f.userId) } }, { name: 1, email: 1 }).lean()).map((u) => [String(u._id), u]));
  const rows = folders.map((f) => {
    const price = prices.get(String(f._id));
    const u = users.get(String(f.userId));
    return {
      id: String(f._id),
      name: nameOf(f),
      worker: u ? { id: String(u._id), name: plainText(u.name || ''), email: u.email } : null,
      amount: price.amount,
      source: price.source,
      blocked: blocker(f, price),
    };
  });
  const payable = rows.filter((r) => !r.blocked);
  return { rows, payable: payable.length, total: money(payable.reduce((s, r) => s + r.amount, 0)) };
}

/**
 * Pays complete folders once each. The status flip complete → paid is the lock (two clicks at once: only one wins);
 * if crediting fails the folder goes back to complete. Returns { paid: [...], skipped: [...], total }.
 */
export async function payFolders(project, folders, admin, nameOf) {
  const prices = await priceFolders(project, folders);
  const paid = [];
  const skipped = [];
  for (const f of folders) {
    const price = prices.get(String(f._id));
    const name = nameOf(f);
    const why = blocker(f, price);
    if (why) {
      skipped.push({ id: String(f._id), name, reason: why });
      continue;
    }
    const now = new Date();
    const claimed = await Folder.findOneAndUpdate(
      { _id: f._id, status: 'complete', paidAt: { $exists: false } },
      { $set: { status: 'paid', paidAt: now, paidBy: admin._id, paidAmount: price.amount, priceSource: price.source } },
      { new: true }
    ).lean();
    if (!claimed) {
      skipped.push({ id: String(f._id), name, reason: 'Already paid' });
      continue;
    }
    try {
      const user = await User.findById(f.userId).lean();
      if (!user) throw new Error('Worker not found');
      const referrer = user.referredBy ? await User.findById(user.referredBy).lean() : null;
      const counts = await fileCounts(f._id);
      const invoice = await creditEarning({
        user,
        projectName: `${plainText(project.name)} ${name}`,
        acceptedData: counts.accepted,
        rejectedData: counts.rejected,
        earning: price.amount,
        referrer,
      });
      await Folder.updateOne({ _id: f._id }, { $set: { invoiceId: invoice._id } });
      paid.push({ id: String(f._id), name, amount: price.amount, source: price.source, userId: String(f.userId) });
    } catch (err) {
      await Folder.updateOne({ _id: f._id, paidAt: now }, { $set: { status: 'complete' }, $unset: { paidAt: 1, paidBy: 1, paidAmount: 1, priceSource: 1 } });
      skipped.push({ id: String(f._id), name, reason: `Payment failed: ${err.message}` });
    }
  }
  return { paid, skipped, total: money(paid.reduce((s, r) => s + r.amount, 0)) };
}
