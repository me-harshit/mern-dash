import { ApiError } from '../utils/ApiError.js';

// Validates req.body against a Zod schema; replaces body with parsed data.
export const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    const msg = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    return next(new ApiError(422, msg));
  }
  req.body = result.data;
  next();
};
