import { ApiError } from '../utils/ApiError.js';

// Validates req.body against a Zod schema; replaces body with parsed data.
// On failure responds 422 with Laravel-style field errors: { error, errors: { field: [msg] } }.
export const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    const errors = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || '_';
      (errors[key] ||= []).push(issue.message);
    }
    return next(new ApiError(422, result.error.issues[0].message, errors));
  }
  req.body = result.data;
  next();
};
