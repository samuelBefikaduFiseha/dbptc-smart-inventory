import { Prisma, PrismaClient } from '@prisma/client';
import { isProduction } from '../config/env.js';

export const prisma = new PrismaClient({
  log: isProduction ? ['error'] : ['warn', 'error'],
});

/** Either the root client or an interactive-transaction client. */
export type Tx = Prisma.TransactionClient;

/**
 * Interactive transaction for workflows that lock rows with SELECT … FOR UPDATE and then
 * read them. Under MariaDB's default REPEATABLE READ, plain reads use a snapshot taken at
 * the transaction's first read, which can predate the lock and miss a change committed by
 * the transaction that held it. READ COMMITTED makes every read see the latest committed
 * data, so state read after the lock is current (e.g. an asset just issued or sent to repair).
 */
export function lockedTransaction<T>(fn: (tx: Tx) => Promise<T>, options: { timeout?: number; maxWait?: number } = {}) {
  return prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, ...options });
}
