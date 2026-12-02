import type { NotificationType } from '@prisma/client';
import { prisma, type Tx } from '../../lib/prisma.js';
import { logger } from '../../lib/logger.js';
import type { PermissionCode } from '../../auth/permissions.js';
import { getSettings } from '../settings/settings.service.js';

export interface NotificationInput {
  type: NotificationType;
  title: string;
  message: string;
  link?: string;
  /** Identifies an ongoing condition; a user never receives two notifications with the same key. */
  dedupeKey?: string;
}

/** Active users holding any of the permissions, optionally limited to one department. */
export async function usersWith(
  tx: Tx,
  codes: PermissionCode[],
  opts: { departmentId?: number; exclude?: number | null } = {},
): Promise<number[]> {
  const users = await tx.user.findMany({
    where: {
      isActive: true,
      role: { permissions: { some: { permission: { code: { in: codes } } } } },
      ...(opts.departmentId !== undefined ? { departmentId: opts.departmentId } : {}),
      ...(opts.exclude ? { id: { not: opts.exclude } } : {}),
    },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

/** Creates the notification for each user; duplicates of an unchanged condition are skipped by the unique (userId, dedupeKey) index. */
export async function notifyUsers(tx: Tx, userIds: number[], n: NotificationInput) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return 0;
  const res = await tx.notification.createMany({
    data: ids.map((userId) => ({ userId, ...n, title: n.title.slice(0, 160), message: n.message.slice(0, 500) })),
    skipDuplicates: true,
  });
  return res.count;
}

/** Releases a condition key so that the condition can notify again if it recurs. Existing notifications stay as history. */
export async function releaseCondition(tx: Tx, dedupeKey: string) {
  await tx.notification.updateMany({ where: { dedupeKey }, data: { dedupeKey: null } });
}

// ─────────────────────────── Low stock ───────────────────────────

export type StockLevel = 'ok' | 'low' | 'out';

export function stockLevel(item: { quantity: number; minimumQuantity: number }): StockLevel {
  if (item.quantity === 0) return 'out';
  return item.quantity <= item.minimumQuantity ? 'low' : 'ok';
}

/**
 * Keeps low-stock alerts in step with the current balance: one alert per level
 * ("low", then "out") per stock keeper, and the alert re-arms after a restock.
 */
export async function syncLowStockAlert(
  tx: Tx,
  item: { id: number; itemCode: string; name: string; unit: string; quantity: number; minimumQuantity: number; isActive: boolean },
) {
  const level = item.isActive ? stockLevel(item) : 'ok';
  for (const other of ['low', 'out'] as const) {
    if (other !== level) await releaseCondition(tx, `${other}-stock:${item.id}`);
  }
  if (level === 'ok') return;
  const settings = await getSettings();
  if (!settings.notifications.lowStockEnabled) return;
  const recipients = await usersWith(tx, ['stock.manage', 'stock.transact']);
  await notifyUsers(tx, recipients, {
    type: 'LOW_STOCK',
    title: level === 'out' ? `Out of stock: ${item.name}` : `Low stock: ${item.name}`,
    message: `${item.itemCode} has ${item.quantity} ${item.unit} left (minimum ${item.minimumQuantity}). Record a stock-in when new supplies arrive.`,
    link: `/stock/${item.id}`,
    dedupeKey: `${level}-stock:${item.id}`,
  });
}

/** Startup sweep so that balances present before the server started (e.g. seeded data) also raise alerts. Idempotent. */
export async function sweepLowStock() {
  try {
    const items = await prisma.stockItem.findMany({
      where: { isActive: true, quantity: { lte: prisma.stockItem.fields.minimumQuantity } },
    });
    for (const item of items) await syncLowStockAlert(prisma, item);
  } catch (err) {
    logger.error({ err }, 'Low-stock sweep failed');
  }
}

// ─────────────────────────── Queries ───────────────────────────

export async function listNotifications(userId: number, q: { page: number; pageSize: number; unread?: boolean }) {
  const where = { userId, ...(q.unread ? { isRead: false } : {}) };
  const [rows, total, unread] = await prisma.$transaction([
    prisma.notification.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      select: { id: true, type: true, title: true, message: true, link: true, isRead: true, readAt: true, createdAt: true },
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId, isRead: false } }),
  ]);
  return { rows, total, unread };
}
