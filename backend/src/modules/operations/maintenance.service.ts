import { z } from 'zod';
import { AssetCondition, MaintenanceStatus, type Prisma } from '@prisma/client';
import { lockedTransaction, prisma, type Tx } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { pageArgs, pageMeta, paginationQuery } from '../../lib/pagination.js';
import { nextDocumentNumber } from '../../lib/sequence.js';
import { optionalText, requiredText } from '../../lib/reference-router.js';
import { departmentScope, type AuthUser } from '../../middleware/auth.js';
import { getSettings } from '../settings/settings.service.js';
import { notifyUsers, usersWith } from '../notifications/notifications.service.js';
import { endOfDay, startOfDay } from './assignments.service.js';

const person = { select: { id: true, username: true, fullName: true } } as const;

export const maintenanceInclude = {
  asset: {
    select: { id: true, assetCode: true, name: true, status: true, condition: true, department: { select: { id: true, code: true, name: true } } },
  },
  reportedBy: person,
} satisfies Prisma.MaintenanceRecordInclude;

const id = z.coerce.number().int().positive();
export const money = z.coerce
  .number('Enter an amount in birr')
  .min(0, 'Cannot be negative')
  .max(999_999_999_999, 'Too large')
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(String(v)), 'Use at most two decimals');

export const ReportSchema = z
  .object({
    assetId: id,
    problem: requiredText(2000, 'The problem'),
    technician: optionalText(120),
    remarks: optionalText(2000),
  })
  .strict();

export const UpdateSchema = z
  .object({
    status: z.enum(['IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
    technician: optionalText(120),
    cost: money.nullish(),
    finalCondition: z.enum(AssetCondition).optional(),
    completedAt: z.iso.date('Enter a valid completion date').optional(),
    remarks: optionalText(2000),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.status === 'COMPLETED' && !v.finalCondition) ctx.addIssue({ code: 'custom', path: ['finalCondition'], message: 'Choose the condition after repair' });
  });

export const ListMaintenanceQuery = z.object({
  ...paginationQuery,
  status: z.enum(MaintenanceStatus).optional(),
  open: z.enum(['true']).optional(),
  departmentId: z.coerce.number().int().positive().optional(),
  assetId: z.coerce.number().int().positive().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

const scopeOf = (user: AuthUser) => (user.permissions.has('maintenance.manage') ? null : departmentScope(user, 'assets.view_all'));

async function load(user: AuthUser, recordId: number, db: Tx = prisma) {
  const m = await db.maintenanceRecord.findUnique({ where: { id: recordId }, include: maintenanceInclude });
  const scope = scopeOf(user);
  if (!m || (scope !== null && m.asset.department.id !== scope)) throw AppError.notFound('Maintenance record');
  return m;
}

export async function listMaintenance(user: AuthUser, q: z.infer<typeof ListMaintenanceQuery>) {
  const scope = scopeOf(user);
  const and: Prisma.MaintenanceRecordWhereInput[] = [];
  if (scope !== null) and.push({ asset: { departmentId: scope } });
  if (q.status) and.push({ status: q.status });
  if (q.open) and.push({ status: { in: ['REPORTED', 'IN_PROGRESS'] } });
  if (q.departmentId) and.push({ asset: { departmentId: q.departmentId } });
  if (q.assetId) and.push({ assetId: q.assetId });
  if (q.from) and.push({ requestedAt: { gte: startOfDay(q.from) } });
  if (q.to) and.push({ requestedAt: { lte: endOfDay(q.to) } });
  if (q.search) {
    const s = q.search;
    and.push({ OR: [{ maintenanceNumber: { contains: s } }, { problem: { contains: s } }, { technician: { contains: s } }, { asset: { assetCode: { contains: s } } }, { asset: { name: { contains: s } } }] });
  }
  const where = { AND: and };
  const [rows, total] = await prisma.$transaction([
    prisma.maintenanceRecord.findMany({ where, include: maintenanceInclude, orderBy: [{ requestedAt: q.sortDir }, { id: q.sortDir }], ...pageArgs(q.page, q.pageSize) }),
    prisma.maintenanceRecord.count({ where }),
  ]);
  return { rows, meta: pageMeta(q.page, q.pageSize, total) };
}

export const getMaintenance = (user: AuthUser, recordId: number) => load(user, recordId);

async function notifyDepartment(tx: Tx, actorId: number, m: { assetId: number; asset: { assetCode: string; name: string; department: { id: number } } }, title: string, message: string) {
  const users = await usersWith(tx, ['assets.view', 'maintenance.view'], { departmentId: m.asset.department.id, exclude: actorId });
  await notifyUsers(tx, users, { type: 'MAINTENANCE_UPDATE', title, message, link: `/assets/${m.assetId}` });
}

/** Sends an asset in the store to maintenance. Issued assets are received back first. */
export async function reportMaintenance(user: AuthUser, input: z.infer<typeof ReportSchema>) {
  const year = (await getSettings()).academicYear.ethiopian;
  const recordId = await lockedTransaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM assets WHERE id = ${input.assetId} FOR UPDATE`;
    const asset = await tx.asset.findUnique({ where: { id: input.assetId }, include: { department: true } });
    if (!asset) throw AppError.notFound('Property');
    if (asset.isArchived) throw AppError.rule(`${asset.assetCode} is archived.`);
    if (asset.status === 'DISPOSED') throw AppError.rule(`${asset.assetCode} has been disposed of.`);
    if (asset.status === 'UNDER_MAINTENANCE') throw AppError.rule(`${asset.assetCode} is already under maintenance.`);
    if (asset.status === 'ISSUED') throw AppError.rule(`${asset.assetCode} is issued. Receive it back (marking it damaged) before sending it to maintenance.`);
    if (await tx.disposalRecord.count({ where: { assetId: asset.id, status: 'PENDING' } })) throw AppError.rule(`${asset.assetCode} has a pending disposal request.`);

    const m = await tx.maintenanceRecord.create({
      data: {
        maintenanceNumber: await nextDocumentNumber(tx, 'MNT', year),
        assetId: asset.id,
        problem: input.problem,
        technician: input.technician ?? null,
        remarks: input.remarks ?? null,
        reportedById: user.id,
        previousStatus: asset.status,
      },
    });
    await tx.asset.update({ where: { id: asset.id }, data: { status: 'UNDER_MAINTENANCE' } });
    await notifyDepartment(tx, user.id, { assetId: asset.id, asset: { assetCode: asset.assetCode, name: asset.name, department: asset.department } }, `${asset.assetCode} sent to maintenance`, `${m.maintenanceNumber}: ${input.problem}`);
    return m.id;
  });
  return load(user, recordId);
}

/**
 * Progresses a record. Completion sets the asset's condition and restores the status it had
 * before maintenance; cancellation restores the status only. Closed records cannot change.
 */
export async function updateMaintenance(user: AuthUser, recordId: number, input: z.infer<typeof UpdateSchema>) {
  await lockedTransaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM maintenance_records WHERE id = ${recordId} FOR UPDATE`;
    const m = await load(user, recordId, tx);
    if (m.status === 'COMPLETED' || m.status === 'CANCELLED') throw AppError.rule(`${m.maintenanceNumber} is closed and can no longer be changed.`);
    if (input.status === 'IN_PROGRESS' && m.status === 'IN_PROGRESS') throw AppError.rule(`${m.maintenanceNumber} is already in progress.`);

    let completedAt: Date | undefined;
    if (input.status === 'COMPLETED') {
      completedAt = input.completedAt ? endOfDay(input.completedAt) : new Date();
      if (input.completedAt && startOfDay(input.completedAt) > new Date()) {
        throw AppError.rule('Please correct the highlighted fields.', { fields: { completedAt: 'The completion date cannot be in the future' } });
      }
      if (completedAt < m.requestedAt) completedAt = new Date();
    }
    const data: Prisma.MaintenanceRecordUpdateInput = {
      ...(input.technician !== undefined ? { technician: input.technician } : {}),
      ...(input.cost !== undefined ? { cost: input.cost } : {}),
      ...(input.remarks !== undefined ? { remarks: input.remarks } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.status === 'IN_PROGRESS' ? { startedAt: new Date() } : {}),
      ...(input.status === 'COMPLETED' ? { completedAt, finalCondition: input.finalCondition!, startedAt: m.startedAt ?? m.requestedAt } : {}),
    };
    await tx.maintenanceRecord.update({ where: { id: recordId }, data });

    if (input.status === 'COMPLETED' || input.status === 'CANCELLED') {
      // An unserviceable result keeps the asset out of circulation: it stays in the store as UNSERVICEABLE, ready for disposal.
      await tx.asset.update({
        where: { id: m.assetId },
        data: { status: m.previousStatus === 'UNDER_MAINTENANCE' ? 'AVAILABLE' : m.previousStatus, ...(input.finalCondition && input.status === 'COMPLETED' ? { condition: input.finalCondition } : {}) },
      });
      const what = input.status === 'COMPLETED' ? `repaired (condition: ${input.finalCondition!.toLowerCase()})` : 'maintenance cancelled';
      await notifyDepartment(tx, user.id, m, `${m.asset.assetCode} ${input.status === 'COMPLETED' ? 'maintenance completed' : 'maintenance cancelled'}`, `${m.asset.name}: ${what}.`);
    } else if (input.status === 'IN_PROGRESS') {
      await notifyDepartment(tx, user.id, m, `${m.asset.assetCode} repair started`, `${m.maintenanceNumber}${input.technician ? ` · technician: ${input.technician}` : ''}`);
    }
  });
  return load(user, recordId);
}
