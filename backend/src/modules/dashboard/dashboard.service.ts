import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import type { AuthUser } from '../../middleware/auth.js';
import { departmentScope } from '../../middleware/auth.js';

/**
 * Role-aware dashboard. Every figure is computed from the database at request time.
 * Department heads (no assets.view_all) only see their own department's figures.
 */
export async function getDashboard(user: AuthUser) {
  const deptId = departmentScope(user, 'assets.view_all');
  const assetWhere: Prisma.AssetWhereInput = { isArchived: false, ...(deptId !== null ? { departmentId: deptId } : {}) };
  const requestWhere: Prisma.PropertyRequestWhereInput = deptId !== null ? { departmentId: deptId } : {};
  const canStock = user.permissions.has('stock.view');
  const canActivity = user.permissions.has('activity.view');

  // Monthly series are bucketed in Addis Ababa local time (UTC+3, no daylight saving).
  const deptSql = deptId !== null ? Prisma.sql`AND a.departmentId = ${deptId}` : Prisma.empty;
  const reqDeptSql = deptId !== null ? Prisma.sql`AND departmentId = ${deptId}` : Prisma.empty;

  const [
    total,
    byStatus,
    byCondition,
    valueAgg,
    departments,
    byDept,
    byCategory,
    requestsByStatus,
    lowStockCount,
    lowStockItems,
    recentAssets,
    pendingRequests,
    recentActivity,
    acquisitions,
    stockMovement,
  ] = await Promise.all([
    prisma.asset.count({ where: assetWhere }),
    prisma.asset.groupBy({ by: ['status'], where: assetWhere, _count: { _all: true } }),
    prisma.asset.groupBy({ by: ['condition'], where: assetWhere, _count: { _all: true } }),
    prisma.asset.aggregate({ where: { ...assetWhere, status: { not: 'DISPOSED' } }, _sum: { acquisitionPrice: true } }),
    prisma.department.count({ where: { isActive: true } }),
    prisma.asset.groupBy({ by: ['departmentId'], where: assetWhere, _count: { _all: true } }),
    prisma.asset.groupBy({ by: ['categoryId'], where: assetWhere, _count: { _all: true } }),
    prisma.propertyRequest.groupBy({ by: ['status'], where: requestWhere, _count: { _all: true } }),
    canStock
      ? prisma.stockItem.count({ where: { isActive: true, quantity: { lte: prisma.stockItem.fields.minimumQuantity } } })
      : Promise.resolve(0),
    canStock
      ? prisma.stockItem.findMany({
          where: { isActive: true, quantity: { lte: prisma.stockItem.fields.minimumQuantity } },
          select: { id: true, itemCode: true, name: true, unit: true, quantity: true, minimumQuantity: true },
          orderBy: { quantity: 'asc' },
          take: 6,
        })
      : Promise.resolve([]),
    prisma.asset.findMany({
      where: assetWhere,
      select: {
        id: true, assetCode: true, name: true, status: true, condition: true, createdAt: true,
        department: { select: { code: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 6,
    }),
    prisma.propertyRequest.findMany({
      where: { ...requestWhere, status: 'PENDING' },
      select: {
        id: true, requestNumber: true, status: true, submittedAt: true, purpose: true,
        department: { select: { code: true, name: true } },
        _count: { select: { items: true } },
      },
      orderBy: { submittedAt: 'asc' },
      take: 6,
    }),
    canActivity
      ? prisma.activityLog.findMany({
          select: { id: true, action: true, description: true, createdAt: true, user: { select: { fullName: true } } },
          orderBy: { createdAt: 'desc' },
          take: 8,
        })
      : prisma.activityLog.findMany({
          where: { userId: user.id },
          select: { id: true, action: true, description: true, createdAt: true, user: { select: { fullName: true } } },
          orderBy: { createdAt: 'desc' },
          take: 8,
        }),
    prisma.$queryRaw<{ month: string; count: bigint; value: Prisma.Decimal | null }[]>`
      SELECT DATE_FORMAT(a.acquisitionDate, '%Y-%m') AS month, COUNT(*) AS count, SUM(a.acquisitionPrice) AS value
      FROM assets a
      WHERE a.isArchived = 0 AND a.acquisitionDate >= DATE_SUB(CURDATE(), INTERVAL 11 MONTH) ${deptSql}
      GROUP BY month ORDER BY month`,
    canStock
      ? prisma.$queryRaw<{ month: string; stockIn: Prisma.Decimal | null; stockOut: Prisma.Decimal | null }[]>`
          SELECT DATE_FORMAT(CONVERT_TZ(transactionDate, '+00:00', '+03:00'), '%Y-%m') AS month,
                 SUM(CASE WHEN type IN ('STOCK_IN','ADJUSTMENT_IN') THEN quantity ELSE 0 END) AS stockIn,
                 SUM(CASE WHEN type IN ('STOCK_OUT','ADJUSTMENT_OUT') THEN quantity ELSE 0 END) AS stockOut
          FROM stock_transactions
          WHERE transactionDate >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 12 MONTH) ${reqDeptSql}
          GROUP BY month ORDER BY month`
      : Promise.resolve([]),
  ]);

  const [deptRows, catRows] = await Promise.all([
    prisma.department.findMany({ where: { id: { in: byDept.map((d) => d.departmentId) } }, select: { id: true, code: true, name: true } }),
    prisma.category.findMany({ where: { id: { in: byCategory.map((c) => c.categoryId) } }, select: { id: true, name: true } }),
  ]);
  const deptName = new Map(deptRows.map((d) => [d.id, d]));
  const catName = new Map(catRows.map((c) => [c.id, c.name]));

  const statusCount = (s: string) => byStatus.find((r) => r.status === s)?._count._all ?? 0;
  const conditionCount = (c: string) => byCondition.find((r) => r.condition === c)?._count._all ?? 0;
  const pendingCount = requestsByStatus.find((r) => r.status === 'PENDING')?._count._all ?? 0;

  return {
    scope: deptId === null ? { type: 'institution' as const } : { type: 'department' as const, departmentId: deptId },
    summary: {
      totalAssets: total,
      available: statusCount('AVAILABLE'),
      issued: statusCount('ISSUED'),
      underMaintenance: statusCount('UNDER_MAINTENANCE'),
      missing: statusCount('MISSING'),
      disposed: statusCount('DISPOSED'),
      damaged: conditionCount('DAMAGED') + conditionCount('UNSERVICEABLE'),
      departments,
      pendingRequests: pendingCount,
      lowStockItems: lowStockCount,
      totalValue: (valueAgg._sum.acquisitionPrice ?? new Prisma.Decimal(0)).toFixed(2),
    },
    charts: {
      byDepartment: byDept
        .map((d) => ({ code: deptName.get(d.departmentId)?.code ?? '?', name: deptName.get(d.departmentId)?.name ?? 'Unknown', count: d._count._all }))
        .sort((a, b) => b.count - a.count),
      byCategory: byCategory
        .map((c) => ({ name: catName.get(c.categoryId) ?? 'Unknown', count: c._count._all }))
        .sort((a, b) => b.count - a.count),
      byCondition: byCondition.map((c) => ({ key: c.condition, count: c._count._all })),
      byStatus: byStatus.map((s) => ({ key: s.status, count: s._count._all })),
      requestsByStatus: requestsByStatus.map((r) => ({ key: r.status, count: r._count._all })),
      monthlyAcquisitions: acquisitions.map((r) => ({ month: r.month, count: Number(r.count), value: (r.value ?? new Prisma.Decimal(0)).toFixed(2) })),
      monthlyStockMovement: stockMovement.map((r) => ({ month: r.month, stockIn: Number(r.stockIn ?? 0), stockOut: Number(r.stockOut ?? 0) })),
    },
    lists: { recentAssets, pendingRequests, lowStockItems, recentActivity },
  };
}
