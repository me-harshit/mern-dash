import { z } from 'zod';

// Legacy RegisteredUserController password rule.
const STRONG_PASSWORD = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*(_|[^\w])).+$/;
const STRONG_PASSWORD_MSG =
  'The password must include at least one uppercase letter, one lowercase letter, one number, and one special character.';

const confirmed = (field, confirmField) => (d) => d[field] === d[confirmField];

export const registerSchema = z
  .object({
    name: z.string().trim().min(1, 'The name field is required.').max(255),
    email: z.string().trim().email('The email must be a valid email address.').max(255),
    country: z.string().trim().min(1, 'The country field is required.'),
    password: z
      .string()
      .min(8, 'The password must be at least 8 characters.')
      .regex(STRONG_PASSWORD, STRONG_PASSWORD_MSG),
    passwordConfirmation: z.string(),
    agreement: z.literal(true, { errorMap: () => ({ message: 'The agreement field is required.' }) }),
    referralCode: z.string().trim().max(32).optional(),
    recaptcha: z.string().optional(),
  })
  .refine(confirmed('password', 'passwordConfirmation'), {
    message: 'The password confirmation does not match.',
    path: ['passwordConfirmation'],
  });

export const loginSchema = z.object({
  email: z.string().trim().email('The email must be a valid email address.'),
  password: z.string().min(1, 'The password field is required.'),
  portal: z.enum(['user', 'admin']).optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('The email must be a valid email address.'),
});

export const resetPasswordSchema = z
  .object({
    token: z.string().min(1, 'The token field is required.'),
    email: z.string().trim().email('The email must be a valid email address.'),
    password: z.string().min(8, 'The password must be at least 8 characters.'),
    passwordConfirmation: z.string(),
  })
  .refine(confirmed('password', 'passwordConfirmation'), {
    message: 'The password confirmation does not match.',
    path: ['passwordConfirmation'],
  });

export const verifyEmailSchema = z.object({
  token: z.string().min(1),
});
