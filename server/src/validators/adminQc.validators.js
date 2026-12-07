import { z } from 'zod';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

/** Admin → QC Management → QC Teams create / edit. Members must be QC users (checked in the controller). */
export const qcTeamSchema = z.object({
  name: z.string().trim().min(2, 'Give the team a name.').max(80, 'The team name may not be greater than 80 characters.'),
  description: z.string().trim().max(500, 'The description may not be greater than 500 characters.').optional().default(''),
  members: z.array(objectId).max(200, 'A team can have at most 200 members.').default([]),
});
