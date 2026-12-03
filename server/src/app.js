import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import routes from './routes/index.js';
import { notFound, errorHandler } from './middleware/error.js';

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: env.clientUrl,
      credentials: true, // allow the refresh-token cookie
    })
  );
  app.use(express.json());
  app.use(cookieParser());

  app.use('/api', routes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
