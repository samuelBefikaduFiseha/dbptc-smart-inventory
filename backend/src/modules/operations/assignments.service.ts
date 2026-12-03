import { z } from 'zod';
import { AssetCondition, Prisma } from '@prisma/client';
import { lockedTransaction, prisma, type Tx } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { pageArgs, pageMeta, paginationQuery } from '../../lib/pagination.js';
import { nextDocumentNumber } from '../../lib/sequence.js';
import { issueAsset } from '../../lib/issuance.js';
import { optionalText } from '../../lib/reference-router.js';
import { departmentScope, hasPermission, type AuthUser } from '../../middleware/auth.js';
import { getSettings } from '../settings/settings.service.js';
import { notifyUsers, releaseCondition, usersWith } from '../notifications/notifications.service.js';

// ─────────────────────────── Shapes ───────────────────────────

const person = { select: { id: true, username: true, fullName: true } } as const;
const assetRef = { select: { id: true, assetCode: true, name: true, brand: true, model: true, serialNumber: true, condition: true, status: true } } as const;

export const assignmentInclude = {
  asset: assetRef,
  department: { select: { id: true, code: true, name: true } },
  staff: { select: { id: true, staffNumber: true, fullName: true, position: true } },
  issuedBy: person,
  returnRequestedBy: person,
  return: { include: { receivedBy: person } },
  fulfillment: { select: { requestItem: { select: { request: { select: { id: true, requestNumber: true } } } } } },
} satisfies Prisma.AssetAssignmentInclude;

export const returnInclude = {
  receivedBy: person,
  assignment: { include: { asset: assetRef, department: { select: { id: true, code: true, name: true } }, staff: { select: { id: true, staffNumber: true, fullName: true } }, issuedBy: person } },
} satisfies Prisma.AssetReturnInclude;

/** Dates are entered as calendar days in Addis Ababa: a due date lasts until the end of that day. */
export const endOfDay = (d: string) => new Date(`${d}T23:59:59.999+03:00`);
export const startOfDay = (d: string) => new Date(`${d}T00:00:00.000+03:00`);
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Addis_Ababa' });

const isOverdue = (a: { status: string; expectedReturnAt: Date | null }) => a.status === 'ACTIVE' && !!a.expectedReturnAt && a.expectedReturnAt < new Date();
const presentAssignment = <T extends { status: string; expectedReturnAt: Date | null }>(a: T) => ({ ...a, overdue: isOverdue(a) });

// ─────────────────────────── Validation ───────────────────────────

const id = z.coerce.number().int().positive();
const dateField = (label: string) => z.iso.date(`Enter a valid ${label}`);

export const IssueSchema = z
  .object({
    staffId: id.nullish(),
    expectedReturnAt: dateField('expected return date').nullish(),
    purpose: optionalText(255),
    remarks: optionalText(255),
  })
  .strict();

export const ReturnSchema = z
  .object({
    condition: z.enum(AssetCondition, 'Choose the condition at return'),
    returnedAt: dateField('return date').optional(),
    damageDescription: optionalText(2000),
    remarks: optionalText(255),
    /** For damaged returns: open a maintenance record straight away. */
    sendToMaintenance: z.boolean().default(false),
  })
  .strict()
  .superRefine((v, ctx) => {
    if ((v.condition === 'DAMAGED' || v.condition === 'UNSERVICEABLE') && !v.damageDescription) {
      ctx.addIssue({ code: 'custom', path: ['damageDescription'], message: 'Describe the damage' });
    }
    if (v.sendToMaintenance && v.condition !== 'DAMAGED' && v.condition !== 'UNSERVICEABLE') {
      ctx.addIssue({ code: 'custom', path: ['sendToMaintenance'], message: 'Only damaged property is sent to maintenance' });
    }
  });

export const RequestReturnSchema = z.object({ note: optionalText(255) }).strict();

export const ListAssignmentsQuery = z.object({
  ...paginationQuery,
  status: z.enum(['ACTIVE', 'RETURNED']).optional(),
  overdue: z.enum(['true']).optional(),
  returnRequested: z.enum(['true']).optional(),
  departmentId: z.coerce.number().int().positive().optional(),
  assetId: z.coerce.number().int().positive().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

export const ListReturnsQuery = z.object({
  ...paginationQuery,
  departmentId: z.coerce.number().int().positive().optional(),
  condition: z.enum(AssetCondition).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

// ─────────────────────────── Scope ───────────────────────────

/** Storekeepers (issue/return) and institution-wide viewers see every department; others only their own. */
export function opsScope(user: AuthUser) {
  if (hasPermission(user, 'assets.issue') || hasPermission(user, 'assets.return')) return null;
  return departmentScope(user, 'assets.view_all');
}

async function loadAssignment(user: AuthUser, assignmentId: number, db: Tx = prisma) {
  const a = await db.assetAssignment.findUnique({ where: { id: assignmentId }, include: assignmentInclude });
  const scope = opsScope(user);
  if (!a || (scope !== null && a.departmentId !== scope)) throw AppError.notFound('Issue record');
  return a;
}

// ─────────────────────────── Queries ───────────────────────────

export async function listAssignments(user: AuthUser, q: z.infer<typeof ListAssignmentsQuery>) {
  const scope = opsScope(user);
  const and: Prisma.AssetAssignmentWhereInput[] = [];
  if (scope !== null) and.push({ departmentId: scope });
  if (q.status) and.push({ status: q.status });
  if (q.departmentId) and.push({ departmentId: q.departmentId });
  if (q.assetId) and.push({ assetId: q.assetId });
  if (q.overdue) and.push({ status: 'ACTIVE', expectedReturnAt: { lt: new Date() } });
  if (q.returnRequested) and.push({ status: 'ACTIVE', returnRequestedAt: { not: null } });
  if (q.from) and.push({ issuedAt: { gte: startOfDay(q.from) } });
  if (q.to) and.push({ issuedAt: { lte: endOfDay(q.to) } });
  if (q.search) {
    const s = q.search;
    and.push({
      OR: [
        { assignmentNumber: { contains: s } },
        { asset: { assetCode: { contains: s } } },
        { asset: { name: { contains: s } } },
        { staff: { fullName: { contains: s } } },
        { purpose: { contains: s } },
      ],
    });
  }
  const where = { AND: and };
  const [rows, total] = await prisma.$transaction([
    prisma.assetAssignment.findMany({
      where,
      include: assignmentInclude,
      // Requested returns first, then the most recent.
      orderBy: q.returnRequested ? [{ returnRequestedAt: 'desc' }] : [{ issuedAt: q.sortDir }, { id: q.sortDir }],
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.assetAssignment.count({ where }),
  ]);
  return { rows: rows.map(presentAssignment), meta: pageMeta(q.page, q.pageSize, total) };
}

export async function getAssignment(user: AuthUser, assignmentId: number) {
  return presentAssignment(await loadAssignment(user, assignmentId));
}

export async function listReturns(user: AuthUser, q: z.infer<typeof ListReturnsQuery>) {
  const scope = opsScope(user);
  const and: Prisma.AssetReturnWhereInput[] = [];
  if (scope !== null) and.push({ assignment: { departmentId: scope } });
  if (q.departmentId) and.push({ assignment: { departmentId: q.departmentId } });
  if (q.condition) and.push({ condition: q.condition });
  if (q.from) and.push({ returnedAt: { gte: startOfDay(q.from) } });
  if (q.to) and.push({ returnedAt: { lte: endOfDay(q.to) } });
  if (q.search) {
    const s = q.search;
    and.push({
      OR: [
        { returnNumber: { contains: s } },
        { assignment: { assignmentNumber: { contains: s } } },
        { assignment: { asset: { assetCode: { contains: s } } } },
        { assignment: { asset: { name: { contains: s } } } },
      ],
    });
  }
  const where = { AND: and };
  const [rows, total] = await prisma.$transaction([
    prisma.assetReturn.findMany({ where, include: returnInclude, orderBy: [{ returnedAt: q.sortDir }, { id: q.sortDir }], ...pageArgs(q.page, q.pageSize) }),
    prisma.assetReturn.count({ where }),
  ]);
  return { rows, meta: pageMeta(q.page, q.pageSize, total) };
}

export async function getReturn(user: AuthUser, returnId: number) {
  const r = await prisma.assetReturn.findUnique({ where: { id: returnId }, include: returnInclude });
  const scope = opsScope(user);
  if (!r || (scope !== null && r.assignment.departmentId !== scope)) throw AppError.notFound('Return record');
  return r;
}

// ─────────────────────────── Commands ───────────────────────────

/** Direct issuance (not through a request) to the asset's own department and optionally a staff member. */
export async function issue(user: AuthUser, assetId: number, input: z.infer<typeof IssueSchema>) {
  if (input.expectedReturnAt && endOfDay(input.expectedReturnAt) < new Date()) {
    throw AppError.rule('Please correct the highlighted fields.', { fields: { expectedReturnAt: 'The expected return date cannot be in the past' } });
  }
  const year = (await getSettings()).academicYear.ethiopian;
  const assignmentId = await lockedTransaction(async (tx) => {
    const asset = await tx.asset.findUnique({ where: { id: assetId }, select: { departmentId: true } });
    if (!asset) throw AppError.notFound('Property');
    const { assignment } = await issueAsset(tx, {
      assetId,
      departmentId: asset.departmentId,
      staffId: input.staffId ?? null,
      issuedById: user.id,
      purpose: input.purpose ?? null,
      remarks: input.remarks ?? null,
      expectedReturnAt: input.expectedReturnAt ? endOfDay(input.expectedReturnAt) : null,
      year,
    });
    return assignment.id;
  });
  return getAssignment(user, assignmentId);
}

/**
 * Receives the asset back: closes the active assignment, records the return and sets the
 * asset to AVAILABLE (or UNDER_MAINTENANCE when sent straight to repair) in one transaction.
 */
export async function receiveReturn(user: AuthUser, assetId: number, input: z.infer<typeof ReturnSchema>) {
  const returnedAt = input.returnedAt ? (input.returnedAt === today() ? new Date() : endOfDay(input.returnedAt)) : new Date();
  if (returnedAt > new Date(Date.now() + 60_000)) {
    throw AppError.rule('Please correct the highlighted fields.', { fields: { returnedAt: 'The return date cannot be in the future' } });
  }
  const year = (await getSettings()).academicYear.ethiopian;
  const result = await lockedTransaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM assets WHERE id = ${assetId} FOR UPDATE`;
    const asset = await tx.asset.findUnique({ where: { id: assetId } });
    if (!asset) throw AppError.notFound('Property');
    const active = await tx.assetAssignment.findUnique({ where: { activeAssetId: assetId } });
    if (!active || asset.status !== 'ISSUED') throw AppError.rule(`${asset.assetCode} is not currently issued, so there is nothing to return.`);
    if (returnedAt < active.issuedAt) {
      throw AppError.rule('Please correct the highlighted fields.', { fields: { returnedAt: 'The return date cannot be before the issue date' } });
    }

    const ret = await tx.assetReturn.create({
      data: {
        returnNumber: await nextDocumentNumber(tx, 'RET', year),
        assignmentId: active.id,
        returnedAt,
        condition: input.condition,
        receivedById: user.id,
        damageDescription: input.damageDescription ?? null,
        remarks: input.remarks ?? null,
      },
    });
    await tx.assetAssignment.update({ where: { id: active.id }, data: { status: 'RETURNED', activeAssetId: null } });

    let maintenanceId: number | null = null;
    if (input.sendToMaintenance) {
      const m = await tx.maintenanceRecord.create({
        data: {
          maintenanceNumber: await nextDocumentNumber(tx, 'MNT', year),
          assetId,
          problem: input.damageDescription ?? 'Damaged on return',
          reportedById: user.id,
          previousStatus: 'AVAILABLE',
          remarks: `Opened on return ${ret.returnNumber}`,
        },
      });
      maintenanceId = m.id;
    }
    await tx.asset.update({
      where: { id: assetId },
      data: { status: input.sendToMaintenance ? 'UNDER_MAINTENANCE' : 'AVAILABLE', condition: input.condition, custodianId: null },
    });
    // The overdue and return-request conditions end with the assignment.
    await releaseCondition(tx, `overdue:${active.id}`);
    await tx.notification.updateMany({ where: { dedupeKey: `return-request:${active.id}`, isRead: false }, data: { isRead: true, readAt: new Date() } });
    await releaseCondition(tx, `return-request:${active.id}`);

    if ((await getSettings()).notifications.requestUpdatesEnabled) {
      const deptUsers = await usersWith(tx, ['assets.view', 'assets.request_return'], { departmentId: active.departmentId, exclude: user.id });
      await notifyUsers(tx, deptUsers, {
        type: 'SYSTEM',
        title: `${asset.assetCode} returned to the store`,
        message: `${asset.name} was received back in ${input.condition.toLowerCase()} condition (${ret.returnNumber}).`,
        link: `/assets/${assetId}`,
      });
    }
    return { returnId: ret.id, maintenanceId, asset };
  });
  return { ...(await getReturn(user, result.returnId)), maintenanceId: result.maintenanceId };
}

/** A department asks the store to take an issued asset back. Storekeepers are notified once per assignment. */
export async function requestReturn(user: AuthUser, assignmentId: number, input: z.infer<typeof RequestReturnSchema>) {
  await lockedTransaction(async (tx) => {
    const a = await tx.assetAssignment.findUnique({ where: { id: assignmentId }, include: { asset: true, department: true } });
    if (!a || (user.departmentId !== a.departmentId && !hasPermission(user, 'assets.view_all'))) throw AppError.notFound('Issue record');
    if (a.status !== 'ACTIVE') throw AppError.rule('This property has already been returned.');
    if (a.returnRequestedAt) throw AppError.rule('A return has already been requested for this property.');
    await tx.assetAssignment.update({
      where: { id: assignmentId },
      data: { returnRequestedAt: new Date(), returnRequestedById: user.id, returnRequestNote: input.note ?? null },
    });
    const store = await usersWith(tx, ['assets.return'], { exclude: user.id });
    await notifyUsers(tx, store, {
      type: 'RETURN_REQUESTED',
      title: `Return requested: ${a.asset.assetCode}`,
      message: `${a.department.name} asks the store to take back ${a.asset.name}${input.note ? `: ${input.note}` : '.'}`,
      link: `/returns?view=requested`,
      dedupeKey: `return-request:${a.id}`,
    });
  });
  return getAssignment(user, assignmentId);
}

// ─────────────────────────── Overdue sweep ───────────────────────────

/**
 * Notifies the store and the holding department once for each assignment that passes its
 * expected return date. `overdueNotifiedAt` plus the dedupe key keep it to one notice per assignment.
 */
export async function sweepOverdueReturns() {
  try {
    const settings = await getSettings();
    if (!settings.notifications.overdueReturnsEnabled) return 0;
    const due = await prisma.assetAssignment.findMany({
      where: { status: 'ACTIVE', expectedReturnAt: { lt: new Date() }, overdueNotifiedAt: null },
      include: { asset: true, department: true, staff: true },
      take: 500,
    });
    for (const a of due) {
      await lockedTransaction(async (tx) => {
        const store = await usersWith(tx, ['assets.return']);
        const dept = await usersWith(tx, ['assets.request_return', 'assets.view'], { departmentId: a.departmentId });
        await notifyUsers(tx, [...store, ...dept], {
          type: 'OVERDUE_RETURN',
          title: `Overdue return: ${a.asset.assetCode}`,
          message: `${a.asset.name} issued to ${a.staff?.fullName ?? a.department.name} was due back on ${a.expectedReturnAt!.toLocaleDateString('en-GB', { timeZone: 'Africa/Addis_Ababa' })}.`,
          link: `/issuance?view=overdue`,
          dedupeKey: `overdue:${a.id}`,
        });
        await tx.assetAssignment.update({ where: { id: a.id }, data: { overdueNotifiedAt: new Date() } });
      });
    }
    return due.length;
  } catch (err) {
    logger.error({ err }, 'Overdue-return sweep failed');
    return 0;
  }
}
