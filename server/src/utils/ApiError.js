export class ApiError extends Error {
  // `errors` (optional): Laravel-style field errors, { field: [message, …] }.
  constructor(statusCode, message, errors) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
    this.isOperational = true;
  }
}

// Field validation error shortcut: fieldError('email', 'This password reset token is invalid.')
export const fieldError = (field, message, status = 422) => new ApiError(status, message, { [field]: [message] });

// Wraps async route handlers so thrown errors reach the error middleware.
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
