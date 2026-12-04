import { z } from 'zod';
import { PAYMENT_METHODS } from '../models/Referral.js';

// legacy ReferralController::email — email required|email
export const inviteSchema = z.object({
  email: z
    .string({ required_error: 'The email field is required.' })
    .trim()
    .toLowerCase()
    .min(1, 'The email field is required.')
    .email('The email must be a valid email address.'),
});

// legacy gatewayStore — payment_method required; the detail fields are optional free text
export const gatewaySchema = z.object({
  paymentMethod: z.enum(PAYMENT_METHODS.map(([v]) => v), { errorMap: () => ({ message: 'The payment method field is required.' }) }),
  paypal: z.string().trim().max(255).optional().default(''),
  payoneer: z.string().trim().max(255).optional().default(''),
  bankRequisites: z.string().trim().max(2000).optional().default(''),
});
