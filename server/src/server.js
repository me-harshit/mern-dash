import { env } from './config/env.js';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';
import { startIdleRelease } from './services/speechPool.js';

async function start() {
  try {
    await connectDB();
    const app = createApp();
    startIdleRelease(); // Speech: idle participants' prompts back to the pool (hourly; on in production)
    app.listen(env.port, () => {
      console.log(`[server] Dash API listening on http://localhost:${env.port} (${env.nodeEnv})`);
    });
  } catch (err) {
    console.error('[server] failed to start:', err.message);
    process.exit(1);
  }
}

start();
