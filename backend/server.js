import http from 'node:http';
import { env, validateStartupConfig } from '../config/env.js';
import { closeDatabase, initDatabase } from '../database/index.js';
import { ensureBootstrapAdmin } from '../services/adminService.js';
import { startCleanupScheduler, stopCleanupScheduler } from '../services/cleanupService.js';
import { createApp } from './app.js';
import { createSocketServer } from './socket.js';

async function start() {
  const { errors, warnings } = validateStartupConfig();
  for (const warn of warnings) console.warn(`[config:warn] ${warn}`);
  if (errors.length > 0) {
    for (const err of errors) console.error(`[config:error] ${err}`);
    process.exit(1);
  }

  const db = await initDatabase();
  console.log(`[db] Initialized ${db.client} database.`);

  await ensureBootstrapAdmin();

  const app = createApp();
  const server = http.createServer(app);
  const io = createSocketServer(server);
  app.set('io', io);

  startCleanupScheduler(io);

  server.listen(env.port, () => {
    console.log(`[server] SP CONNECT backend listening on http://localhost:${env.port} (${env.nodeEnv})`);
  });

  const shutdown = async (signal) => {
    console.log(`[server] Received ${signal}, shutting down gracefully...`);
    stopCleanupScheduler();
    io.close();
    server.close(async () => {
      await closeDatabase();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
