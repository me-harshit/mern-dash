import { z } from 'zod';
import { COUNTRIES } from '../data/countries.js';
import { COLLECTION_LIMITS, MEDIA_VALUES, WORK_TYPE_VALUES } from '../data/workTypes.js';

/**
 * Admin → Projects create / edit (legacy AddProjectInstructionRequest only required name, status and type).
 * Cross-field rules that need the project (media allowed for the work type, folder media within the project media,
 * work type locked after creation) are checked in adminProjects.controller.js.
 */
export const PROJECT_STATUSES = ['active', 'test', 'inactive'];
export const QUESTION_TYPES = ['text', 'number', 'email', 'date']; // legacy question_type options

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const html = z.string().max(300_000, 'This text is too long.').optional().default('');
const int = (min, max, label) =>
  z.coerce
    .number({ invalid_type_error: `${label} must be a number.` })
    .int(`${label} must be a whole number.`)
    .min(min, `${label} must be at least ${min}.`)
    .max(max, `${label} may not be greater than ${max}.`);

const folder = z.object({
  key: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/).optional(),
  name: z.string().trim().min(1, 'Give the folder a name.').max(100, 'The folder name may not be greater than 100 characters.'),
  media: z.array(z.enum(MEDIA_VALUES)).min(1, 'Choose what the folder takes.').max(2),
  minFiles: int(0, COLLECTION_LIMITS.maxFiles, 'Minimum files'),
  maxFiles: int(1, COLLECTION_LIMITS.maxFiles, 'Maximum files'),
  maxSizeMb: int(1, COLLECTION_LIMITS.maxSizeMb, 'File size limit'),
  instructions: z.string().trim().max(2000, 'Instructions may not be greater than 2000 characters.').optional().default(''),
  // workers add their own copies of this folder (legacy COCO: one folder per person / set); 0 copies = no limit
  repeatable: z.boolean().optional().default(false),
  maxCopies: int(0, 1000, 'Copies per worker').optional().default(0),
});

export const projectSchema = z
  .object({
    workType: z.enum(WORK_TYPE_VALUES, { errorMap: () => ({ message: 'Choose a work type.' }) }),
    media: z.array(z.enum(MEDIA_VALUES)).min(1, 'Choose at least one media.').max(2, 'Choose at most two media.'),
    name: z.string().trim().min(1, 'The project name field is required.').max(150, 'The project name may not be greater than 150 characters.'),
    status: z.enum(PROJECT_STATUSES, { errorMap: () => ({ message: 'Choose a status.' }) }),
    price: z
      .union([z.literal(''), z.null(), z.coerce.number({ invalid_type_error: 'The price must be a number.' }).min(0, 'The price must be at least 0.').max(100000)])
      .optional()
      .transform((v) => (v === '' || v == null ? null : v)),
    shortDescription: z.string().trim().max(500, 'The short description may not be greater than 500 characters.').optional().default(''),
    description: html,
    termAndCondition: html,
    consentForm: html,
    allCountries: z.boolean().default(true),
    countries: z.array(z.string().refine((c) => COUNTRIES.includes(c), 'Unknown country.')).max(COUNTRIES.length).default([]),
    testUsers: z.array(objectId).max(500).default([]),
    assessmentId: z.union([objectId, z.literal(''), z.null()]).optional().transform((v) => v || null),
    autoApprove: z.boolean().default(false),
    phoneVerification: z.boolean().default(false),
    questions: z
      .array(
        z.object({
          id: objectId.optional(),
          question: z.string().trim().min(1, 'Write the question or remove it.').max(500),
          questionType: z.enum(QUESTION_TYPES).default('text'),
        })
      )
      .max(50)
      .default([]),
    remarks: z
      .array(z.object({ id: objectId.optional(), remark: z.string().trim().min(1, 'Write the reason or remove it.').max(500) }))
      .max(50)
      .default([]),
    qcTeamIds: z.array(objectId).max(20, 'Choose at most 20 teams.').default([]),
    folders: z.array(folder).max(COLLECTION_LIMITS.maxFolders, `At most ${COLLECTION_LIMITS.maxFolders} folders.`).default([]),
  })
  .superRefine((d, ctx) => {
    if (!d.allCountries && !d.countries.length) ctx.addIssue({ code: 'custom', path: ['countries'], message: 'Choose at least one country, or allow all countries.' });
    if (new Set(d.media).size !== d.media.length) ctx.addIssue({ code: 'custom', path: ['media'], message: 'Each media can be chosen once.' });
    const names = new Set();
    d.folders.forEach((f, i) => {
      const n = f.name.toLowerCase();
      if (names.has(n)) ctx.addIssue({ code: 'custom', path: ['folders', i, 'name'], message: 'Two folders have this name.' });
      names.add(n);
      if (f.minFiles > f.maxFiles) ctx.addIssue({ code: 'custom', path: ['folders', i, 'minFiles'], message: 'The minimum can’t be more than the maximum.' });
    });
  });
