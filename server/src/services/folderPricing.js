import mongoose from 'mongoose';
import { Folder, STORE_LIST } from '../models/Collection.js';
import { ProjectApplication } from '../models/Project.js';
import { User } from '../models/User.js';
import { plainText } from '../utils/html.js';
import { creditEarning, money } from './earnings.js';
import { OTHER_PART, partsOf, partOfFile, partMatch } from './collectionParts.js';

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

/**
 * What a project pays for (user decisions 2026-12-08, project form "Payment by"): 'set' = each complete set once (above) or
 * 'file' = each ACCEPTED file, at the price per file of the sub-folder it is in (filePriceOf). Sets never close for payment in
 * that mode. Admins pay in batches: every accepted, unpaid file of the selected folders, one invoice per worker per payment.
 * Each paid file keeps paidAt / paidAmount / priceSource / paymentId / invoiceId and can no longer change.
 */
export const payUnitOf = (p) => (p.options?.payUnit === 'file' ? 'file' : 'set');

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

// ---------------------------------------------------------------- pay per accepted file

/**
 * Per-file price of one sub-folder for one worker (user decision 2026-12-08): the sub-folder's own price per file ("Type 1"
 * $0.50, "Type 2" $2.00) applies to everyone; sub-folders without one (the worker's own, files outside any sub-folder, plain
 * projects) use the worker's negotiated rate, else the project price.
 */
export function filePriceOf(part, userId, project, rates) {
  const own = amountOf(part?.price);
  if (own != null) return { amount: own, source: 'folder' };
  const r = amountOf(rates.get(String(userId))?.rate);
  if (r != null) return { amount: r, source: 'worker' };
  const p = amountOf(project.price);
  return p != null ? { amount: p, source: 'project' } : { amount: null, source: null };
}

const OWED = { status: 'active', paidAt: { $exists: false } };
const blankMoney = () => ({ paidFiles: 0, paidAmount: 0, owedFiles: 0, owed: 0, unpriced: 0, parts: [] });

/**
 * Money of each folder of a per-file project: Map folderId → { paidFiles, paidAmount, owedFiles (accepted, unpaid), owed (their
 * value), unpriced (owed files with no price anywhere), parts: [{ key, name, price, source, owedFiles, owed }] }.
 */
export async function fileMoney(project, folders, rates) {
  const out = new Map(folders.map((f) => [String(f._id), blankMoney()]));
  if (!folders.length) return out;
  const r = rates || (await workerRates(project._id, folders.map((f) => f.userId)));
  const byId = new Map(folders.map((f) => [String(f._id), f]));
  const rows = await Promise.all(
    STORE_LIST.map(({ model }) =>
      model.aggregate([
        { $match: { folderId: { $in: folders.map((f) => f._id) }, $or: [{ paidAt: { $exists: true } }, { status: 'active' }] } },
        { $group: { _id: { f: '$folderId', p: '$part', paid: { $ne: [{ $ifNull: ['$paidAt', null] }, null] } }, n: { $sum: 1 }, amount: { $sum: { $ifNull: ['$paidAmount', 0] } } } },
      ])
    )
  );
  for (const row of rows.flat()) {
    const f = byId.get(String(row._id.f));
    const m = out.get(String(row._id.f));
    if (row._id.paid) {
      m.paidFiles += row.n;
      m.paidAmount = money(m.paidAmount + row.amount);
      continue;
    }
    const parts = partsOf(project, f);
    const key = partOfFile(row._id.p ? { part: row._id.p } : null, f, parts) || OTHER_PART;
    const part = parts.find((x) => x.key === key) || null;
    let pm = m.parts.find((x) => x.key === key);
    if (!pm) {
      const price = filePriceOf(part, f.userId, project, r);
      pm = { key, name: part ? (part.implicit ? 'Files' : plainText(part.name)) : 'Other files', price: price.amount, source: price.source, owedFiles: 0, owed: 0 };
      m.parts.push(pm);
    }
    pm.owedFiles += row.n;
    m.owedFiles += row.n;
    if (pm.price == null) m.unpriced += row.n;
    else {
      pm.owed = money(pm.owedFiles * pm.price);
      m.owed = money(m.owed + row.n * pm.price);
    }
  }
  return out;
}

/** Folders grouped by worker: Map userId → folders. */
const byWorker = (folders) => {
  const m = new Map();
  for (const f of folders) m.set(String(f.userId), [...(m.get(String(f.userId)) || []), f]);
  return m;
};

/** "10 × $0.50 Type 1 + 4 × $2.00 Type 2" per worker, from fileMoney entries. */
function breakdown(list, moneyMap) {
  const parts = new Map();
  for (const f of list) {
    for (const x of moneyMap.get(String(f._id)).parts) {
      if (x.price == null) continue;
      const k = `${x.name}|${x.price}`;
      const b = parts.get(k) || { name: x.name, price: x.price, files: 0 };
      b.files += x.owedFiles;
      parts.set(k, b);
    }
  }
  return [...parts.values()];
}

/** Pay dialog rows for a per-file project: one row per worker — accepted unpaid files × their folder's price. */
export async function previewFilePayment(project, folders) {
  const groups = byWorker(folders);
  const rates = await workerRates(project._id, [...groups.keys()]);
  const m = await fileMoney(project, folders, rates);
  const users = new Map((await User.find({ _id: { $in: [...groups.keys()] } }, { name: 1, email: 1 }).lean()).map((u) => [String(u._id), u]));
  const rows = [...groups.entries()].map(([userId, list]) => {
    const sum = list.reduce((t, f) => {
      const x = m.get(String(f._id));
      return { files: t.files + x.owedFiles - x.unpriced, owed: money(t.owed + x.owed), unpriced: t.unpriced + x.unpriced };
    }, { files: 0, owed: 0, unpriced: 0 });
    const u = users.get(userId);
    return {
      id: userId,
      name: `${sum.files} accepted file${sum.files === 1 ? '' : 's'}`,
      worker: u ? { id: userId, name: plainText(u.name || ''), email: u.email } : null,
      files: sum.files,
      unpriced: sum.unpriced,
      parts: breakdown(list, m),
      amount: sum.files ? sum.owed : null,
      blocked: sum.files ? null : sum.unpriced ? 'No price set' : 'Nothing accepted to pay',
    };
  });
  const payable = rows.filter((r) => !r.blocked);
  return { unit: 'file', rows, payable: payable.length, files: payable.reduce((s, r) => s + r.files, 0), total: money(payable.reduce((s, r) => s + r.amount, 0)) };
}

/**
 * Pays every accepted, unpaid file of these folders, per worker, each at its sub-folder's price: files are claimed first
 * (paidAt set only where missing, so two clicks at once can't pay a file twice), then ONE invoice + balance + referral
 * commission per worker; if crediting fails the claim is undone. Files with no price stay owed.
 * Returns { paid: [{ id, userId, name, files, amount }], skipped, total }.
 */
export async function payFiles(project, folders, admin) {
  const groups = byWorker(folders);
  const rates = await workerRates(project._id, [...groups.keys()]);
  const paid = [];
  const skipped = [];
  for (const [userId, list] of groups) {
    const user = await User.findById(userId).lean();
    const label = plainText(user?.name || 'Deleted user');
    const paymentId = new mongoose.Types.ObjectId();
    const now = new Date();
    let files = 0;
    let amount = 0;
    let unpriced = false;
    for (const f of list) {
      const parts = partsOf(project, f);
      for (const key of [...parts.map((x) => x.key), OTHER_PART]) {
        const part = parts.find((x) => x.key === key) || null;
        const price = filePriceOf(part, userId, project, rates);
        const match = { folderId: f._id, ...partMatch(key, f, parts), ...OWED };
        if (price.amount == null) {
          if ((await Promise.all(STORE_LIST.map(({ model }) => model.countDocuments(match)))).some(Boolean)) unpriced = true;
          continue;
        }
        const res = await Promise.all(
          STORE_LIST.map(({ model }) => model.collection.updateMany(match, { $set: { paidAt: now, paidBy: admin._id, paidAmount: price.amount, priceSource: price.source, paymentId } }))
        );
        const n = res.reduce((s, x) => s + x.modifiedCount, 0);
        files += n;
        amount = money(amount + n * price.amount);
      }
    }
    if (!files) {
      skipped.push({ id: userId, name: label, reason: unpriced ? 'No price set' : 'Nothing accepted to pay' });
      continue;
    }
    try {
      if (!user) throw new Error('Worker not found');
      const referrer = user.referredBy ? await User.findById(user.referredBy).lean() : null;
      const invoice = await creditEarning({
        user,
        projectName: `${plainText(project.name)} — ${files} file${files === 1 ? '' : 's'}`,
        acceptedData: files,
        rejectedData: 0,
        earning: amount,
        referrer,
      });
      await Promise.all(STORE_LIST.map(({ model }) => model.collection.updateMany({ paymentId }, { $set: { invoiceId: invoice._id } })));
      paid.push({ id: userId, userId, name: label, files, amount });
    } catch (err) {
      await Promise.all(STORE_LIST.map(({ model }) => model.collection.updateMany({ paymentId }, { $unset: { paidAt: 1, paidBy: 1, paidAmount: 1, priceSource: 1, paymentId: 1 } })));
      skipped.push({ id: userId, name: label, reason: `Payment failed: ${err.message}` });
    }
  }
  return { paid, skipped, total: money(paid.reduce((s, r) => s + r.amount, 0)) };
}
