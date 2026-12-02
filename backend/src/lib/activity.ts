import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma, type Tx } from './prisma.js';

export interface ActivityInput {
  action: string;
  entityType: string;
  entityId?: string | number | null;
  description: string;
  metadata?: Prisma.InputJsonValue;
}

/** Writes an audit-trail entry. Pass the transaction client so the log commits or rolls back with the change. */
export async function logActivity(req: Request | null, input: ActivityInput, tx: Tx = prisma) {
  await tx.activityLog.create({
    data: {
      userId: req?.user?.id ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId == null ? null : String(input.entityId),
      description: input.description.slice(0, 500),
      metadata: input.metadata,
      ipAddress: req?.ip?.slice(0, 64) ?? null,
      userAgent: req?.get('user-agent')?.slice(0, 255) ?? null,
    },
  });
}
