import { z } from 'zod';
import { USER_GROUPS, USER_STATUSES } from '../models/User.js';

// Legacy admin forms use Laravel's Password::min(8) (no strength rule) and "confirmed".
const password = z.string().min(8, 'The password must be at least 8 characters.').max(255);
const confirmed = (d) => !d.password || d.password === d.passwordConfirmation;
const confirmError = { message: 'The password confirmation does not match.', path: ['passwordConfirmation'] };
const optional = (max = 255) => z.string().trim().max(max).optional().or(z.literal('')).transform((v) => v || undefined);

// Roles offered on legacy "Create New User" (admin is only given via Edit → User Group).
export const CREATE_ROLES = ['user', 'subscriber', 'quality_assurance', 'accounts', 'recruiter'];

export const createUserSchema = z
  .object({
    name: z.string().trim().min(1, 'The name field is required.').max(255),
    email: z.string().trim().toLowerCase().email('The email must be a valid email address.').max(255),
    password,
    passwordConfirmation: z.string(),
    role: z.enum(CREATE_ROLES, { errorMap: () => ({ message: 'The role field is required.' }) }),
    country: z.string().trim().min(1, 'The country field is required.').max(255),
    phoneNumber: optional(20),
    address: optional(),
    city: optional(),
    postalCode: optional(),
  })
  .refine(confirmed, confirmError);

export const updateUserSchema = z.object({
  name: z.string().trim().min(1, 'The name field is required.').max(255),
  email: z.string().trim().toLowerCase().email('The email must be a valid email address.').max(255),
  country: z.string().trim().min(1, 'The country field is required.').max(255),
  phoneNumber: optional(20),
  company: optional(),
  website: optional(),
  address: optional(),
  city: optional(),
  postalCode: optional(),
  language: z.array(z.string().trim().max(10)).max(50).optional(),
});

// legacy change(): status + group required, password optional
export const accountSettingsSchema = z
  .object({
    status: z.enum(USER_STATUSES, { errorMap: () => ({ message: 'The status field is required.' }) }),
    group: z.enum(USER_GROUPS, { errorMap: () => ({ message: 'The group field is required.' }) }),
    password: password.optional().or(z.literal('')).transform((v) => v || undefined),
    passwordConfirmation: z.string().optional(),
  })
  .refine(confirmed, confirmError);

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

export const idsSchema = z.object({ ids: z.array(objectId).min(1, 'Select at least one user.').max(1000) });

export const assignAssessmentSchema = z.object({
  assessmentId: objectId,
  ids: z.array(objectId).min(1, 'Select at least one user.').max(1000),
});
