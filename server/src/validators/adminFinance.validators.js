import { z } from 'zod';
import { PAYOUT_STATUSES } from '../models/Referral.js';
import { ADMIN_STATUSES } from '../controllers/adminSupport.controller.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const optional = (max) => z.string().trim().max(max).optional().or(z.literal('')).transform((v) => v || undefined);

// legacy admin.support.update: response-status + response required
export const supportResponseSchema = z.object({
  status: z.enum(ADMIN_STATUSES, { errorMap: () => ({ message: 'The response status field is required.' }) }),
  response: z.string().trim().min(1, 'The response field is required.').max(10000),
});
export const supportDeleteSchema = z.object({ ids: z.array(objectId).min(1, 'Select at least one ticket.').max(500) });

export const payoutUpdateSchema = z.object({
  status: z.enum(PAYOUT_STATUSES, { errorMap: () => ({ message: 'The status field is required.' }) }),
  reference: optional(200),
  note: optional(1000),
});

export const referralSettingsSchema = z.object({
  commission: z.coerce.number({ invalid_type_error: 'The commission must be a number.' }).min(0, 'The commission must be at least 0.').max(100, 'The commission may not be greater than 100.'),
  payoutThreshold: z.coerce.number({ invalid_type_error: 'The threshold must be a number.' }).min(0, 'The threshold must be at least 0.').max(100000),
  headline: z.string().trim().min(1, 'The referral headline field is required.').max(500),
  guideline: z.string().trim().min(1, 'The referral guideline field is required.').max(10000),
});
