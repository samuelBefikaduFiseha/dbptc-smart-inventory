import { PrismaClient, type Prisma } from '@prisma/client';
import { isProduction } from '../config/env.js';

export const prisma = new PrismaClient({
  log: isProduction ? ['error'] : ['warn', 'error'],
});

/** Either the root client or an interactive-transaction client. */
export type Tx = Prisma.TransactionClient;
