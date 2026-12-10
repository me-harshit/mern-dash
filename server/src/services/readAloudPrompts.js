import { TextPrompt, ImagePrompt } from '../models/ReadAloud.js';
import { workTypeOf } from '../data/workTypes.js';
import { signFileLink } from '../utils/signedLinks.js';
import { legacyFileUrl, remove } from './collectionStorage.js';

/** Shared prompt helpers for the Read Aloud admin (adminPrompts) and worker (readAloudWork) controllers. */

/** 'image' when the project records from pictures, else 'text'. */
export const promptKind = (p) => (workTypeOf(p).media[0] === 'image' ? 'image' : 'text');

/** Every prompt of the project: its bank + the prompts already in its batches (legacy ones only live there). */
export function promptScope(p, kind, folderIds, state) {
  const bank = kind === 'image' ? { projectId: p._id, prompt: true, folderId: null } : { projectId: p._id, folderId: null };
  const inBatches = { folderId: { $in: folderIds } };
  const base = state === 'bank' ? bank : state === 'batches' ? inBatches : { $or: [bank, inBatches] };
  return { $and: [base, ...(kind === 'text' ? [{ type: { $in: [null] } }] : [])] }; // text_translation rows are Translation's
}

export const promptModel = (kind) => (kind === 'image' ? ImagePrompt : TextPrompt);
export const linkField = (kind) => (kind === 'image' ? 'imageId' : 'textModelId');

/** What an <img> can open: a 2-hour signed link for private files, the (moved) public URL for legacy ones. */
export function imageSrc(doc) {
  if (doc.storage?.key) return signFileLink({ c: 'images', id: String(doc._id) });
  return legacyFileUrl(doc.image) || null;
}

/**
 * Removes the stored files of deleted image prompts. "Same script" copies share the bank image's file, so a file is only
 * removed when no other prompt row still points at it.
 */
export async function removeUnusedImages(docs) {
  const keys = [...new Set(docs.filter((d) => d.storage?.key).map((d) => d.storage.key))];
  if (!keys.length) return;
  const used = new Set(await ImagePrompt.distinct('storage.key', { 'storage.key': { $in: keys } }));
  const gone = new Map(docs.filter((d) => d.storage?.key && !used.has(d.storage.key)).map((d) => [d.storage.key, d.storage]));
  await Promise.all([...gone.values()].map((s) => remove(s).catch(() => {})));
}
