import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import routes from './routes/index.js';
import { UPLOAD_ROOT } from './config/uploads.js';
import { notFound, errorHandler } from './middleware/error.js';

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: env.clientUrl,
      credentials: true, // allow the refresh-token cookie
    })
  );
  app.use(express.json({ limit: '1mb' })); // assessment autosave sends all text answers at once
  app.use(cookieParser());

  app.use('/api', routes);

  // Uploaded files (profile photos, …). Legacy uploads still live on the old server,
  // so anything not found locally is redirected there.
  app.use('/uploads', express.static(UPLOAD_ROOT, { fallthrough: true }));
  app.use('/uploads', (req, res, next) => {
    if (!env.legacyAssetUrl || req.method !== 'GET') return next();
    res.redirect(302, `${env.legacyAssetUrl}/uploads${req.path}`);
  });

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
