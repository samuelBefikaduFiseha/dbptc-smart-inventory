import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';
import { sessionStore } from './session/session.js';
import { sweepLowStock } from './modules/notifications/notifications.service.js';
import { sweepOverdueReturns } from './modules/operations/assignments.service.js';

const HOUR = 60 * 60 * 1000;
let overdueTimer: NodeJS.Timeout | undefined;

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info(`DBPTC Smart Inventory API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  logger.info(`API docs: http://localhost:${env.PORT}/api/docs`);
  // Raise alerts for balances that were already low before this start (idempotent).
  void sweepLowStock();
  // Overdue returns are checked now and hourly; each assignment is notified once.
  void sweepOverdueReturns();
  overdueTimer = setInterval(() => void sweepOverdueReturns(), HOUR);
  overdueTimer.unref();
});

async function shutdown(signal: string) {
  logger.info(`${signal} received, shutting down`);
  if (overdueTimer) clearInterval(overdueTimer);
  server.close(async () => {
    sessionStore.close();
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
