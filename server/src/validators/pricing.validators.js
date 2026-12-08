import { z } from 'zod';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const note = z.string().trim().max(300, 'The note may not be greater than 300 characters.');

/**
 * Worker rate / folder price: a positive amount with a note saying why (vendor deal…), or null to remove it (note optional).
 * Amounts in USD, 2 decimals.
 */
export const priceSchema = (field) =>
  z
    .object({
      [field]: z.union([z.null(), z.coerce.number({ invalid_type_error: 'Enter an amount.' }).positive('Enter an amount above 0.').max(100000, 'That amount is too high.')]),
      note: note.optional().default(''),
    })
    .superRefine((v, ctx) => {
      if (v[field] != null && v.note.length < 3) ctx.addIssue({ code: 'custom', path: ['note'], message: 'Add a short note, e.g. “Vendor deal, Dec 2026”.' });
    });

export const payFoldersSchema = z.object({
  folderIds: z.array(objectId).min(1, 'Select at least one folder.').max(500, 'Pay at most 500 folders at a time.'),
});
