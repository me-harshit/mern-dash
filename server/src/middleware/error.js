import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

export function notFound(req, res, next) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal Server Error';

  // Mongoose duplicate key (e.g. email already registered)
  if (err.code === 11000) {
    statusCode = 409;
    const field = Object.keys(err.keyValue || { field: '' })[0];
    message = `${field} already in use`;
  }

  // Multer upload errors (file too large, …)
  if (err.name === 'MulterError') {
    statusCode = 422;
    const SIZE_MESSAGES = {
      profilePhoto: 'The profile photo must not be greater than 5048 kilobytes.',
      pdfFile: 'The pdf file must not be greater than 2048 kilobytes.',
      file: 'The file must not be greater than 100 MB.',
      csv: 'The csv must not be greater than 2048 kilobytes.',
      prompts: 'The prompt file must not be greater than 10 MB.',
    };
    message = err.code === 'LIMIT_FILE_SIZE' ? SIZE_MESSAGES[err.field] || 'The file is too large.' : err.message;
    if (err.field) err = Object.assign(new ApiError(422, message, { [err.field]: [message] }), { stack: err.stack });
  }

  if (statusCode >= 500) {
    console.error('[error]', err);
  }

  res.status(statusCode).json({
    error: message,
    ...(err instanceof ApiError && err.errors ? { errors: err.errors } : {}),
    ...(env.isProd ? {} : { stack: err.stack }),
  });
}
