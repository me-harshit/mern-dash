import { TextPrompt, ImagePrompt } from '../models/Speech.js';
import { workTypeOf } from '../data/workTypes.js';
import { signFileLink } from '../utils/signedLinks.js';
import { legacyFileUrl, remove } from './collectionStorage.js';

/** Shared prompt helpers for the Speech admin (adminPrompts), participant (speechWork) controllers and the pool (speechPool). */

/** 'image' when the project records from pictures, else 'text'. */
export const promptKind = (p) => (workTypeOf(p).media[0] === 'image' ? 'image' : 'text');

export const promptModel = (kind) => (kind === 'image' ? ImagePrompt : TextPrompt);
export const linkField = (kind) => (kind === 'image' ? 'imageId' : 'textModelId');

/** Every prompt of the project (pool rows + legacy batch rows once adopted). text_translation rows are Translation's. */
export const ofProject = (p, kind) => ({ projectId: p._id, ...(kind === 'image' ? { prompt: true } : { type: { $in: [null] } }) });

/** Prompts nobody holds: waiting in the pool, handed out in import order. */
export const poolFilter = (p, kind) => ({ ...ofProject(p, kind), folderId: null, assignedTo: null });
export const POOL_SORT = { order: 1, legacyId: 1, _id: 1 };

/** What an <img> can open: a 2-hour signed link for private files, the (moved) public URL for legacy ones. */
export function imageSrc(doc) {
  if (doc.storage?.key) return signFileLink({ c: 'images', id: String(doc._id) });
  return legacyFileUrl(doc.image) || null;
}

/** Removes the stored files of deleted image prompts, unless another prompt row still points at the same file. */
export async function removeUnusedImages(docs) {
  const keys = [...new Set(docs.filter((d) => d.storage?.key).map((d) => d.storage.key))];
  if (!keys.length) return;
  const used = new Set(await ImagePrompt.distinct('storage.key', { 'storage.key': { $in: keys } }));
  const gone = new Map(docs.filter((d) => d.storage?.key && !used.has(d.storage.key)).map((d) => [d.storage.key, d.storage]));
  await Promise.all([...gone.values()].map((s) => remove(s).catch(() => {})));
}
