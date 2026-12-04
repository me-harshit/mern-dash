import { z } from 'zod';
import { SUPPORT_CATEGORIES, SUPPORT_PRIORITIES } from '../models/Support.js';

// legacy UserSupportController::store — all four required (Laravel messages)
export const createSupportSchema = z.object({
  category: z.enum(SUPPORT_CATEGORIES.map(([v]) => v), { errorMap: () => ({ message: 'The category field is required.' }) }),
  priority: z.enum(SUPPORT_PRIORITIES, { errorMap: () => ({ message: 'The priority field is required.' }) }),
  subject: z
    .string({ required_error: 'The subject field is required.' })
    .trim()
    .min(1, 'The subject field is required.')
    .max(255, 'The subject must not be greater than 255 characters.'),
  message: z
    .string({ required_error: 'The message field is required.' })
    .trim()
    .min(1, 'The message field is required.')
    .max(10000, 'The message must not be greater than 10000 characters.'),
});
