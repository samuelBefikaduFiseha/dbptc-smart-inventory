import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { lockedTransaction, prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { pageArgs, pageMeta, paginationQuery } from '../../lib/pagination.js';
import { nextDocumentNumber } from '../../lib/sequence.js';
import { requiredText } from '../../lib/reference-router.js';
import { departmentScope, type AuthUser } from '../../middleware/auth.js';
import { getSettings } from '../settings/settings.service.js';
import { notifyUsers, usersWith } from '../notifications/notifications.service.js';
import { endOfDay, startOfDay } from './assignments.service.js';

const person = { select: { id: true, username: true, fullName: true } } as const;
const dept = { select: { id: true, code: true, name: true } } as const;
const loc = { select: { id: true, code: true, name: true } } as const;
const staff = { select: { id: true, staffNumber: true, fullName: true } } as const;

export const transferInclude = {
  asset: { select: { id: true, assetCode: true, name: true } },
  fromDepartment: dept,
  toDepartment: dept,
  fromLocation: loc,
  toLocation: loc,
  fromCustodian: staff,
  toCustodian: staff,
  requestedBy: person,
  approvedBy: person,
} satisfies Prisma.AssetTransferInclude;

const id = z.coerce.number().int().positive();

export const TransferSchema = z
  .object({
    toDepartmentId: id,
    toLocationId: id.nullish(),
    toCustodianId: id.nullish(),
    reason: requiredText(500, 'The reason'),
  })
  .strict();

export const ListTransfersQuery = z.object({
  ...paginationQuery,
  departmentId: z.coerce.number().int().positive().optional(),
  assetId: z.coerce.number().int().positive().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

/** Viewers outside the store see transfers into or out of their own department. */
const scopeOf = (user: AuthUser) => (user.permissions.has('assets.transfer') ? null : departmentScope(user, 'assets.view_all'));

export async function listTransfers(user: AuthUser, q: z.infer<typeof ListTransfersQuery>) {
  const scope = scopeOf(user);
  const and: Prisma.AssetTransferWhereInput[] = [];
  if (scope !== null) and.push({ OR: [{ fromDepartmentId: scope }, { toDepartmentId: scope }] });
  if (q.departmentId) and.push({ OR: [{ fromDepartmentId: q.departmentId }, { toDepartmentId: q.departmentId }] });
  if (q.assetId) and.push({ assetId: q.assetId });
  if (q.from) and.push({ transferDate: { gte: startOfDay(q.from) } });
  if (q.to) and.push({ transferDate: { lte: endOfDay(q.to) } });
  if (q.search) {
    const s = q.search;
    and.push({ OR: [{ transferNumber: { contains: s } }, { reason: { contains: s } }, { asset: { assetCode: { contains: s } } }, { asset: { name: { contains: s } } }] });
  }
  const where = { AND: and };
  const [rows, total] = await prisma.$transaction([
    prisma.assetTransfer.findMany({ where, include: transferInclude, orderBy: [{ transferDate: q.sortDir }, { id: q.sortDir }], ...pageArgs(q.page, q.pageSize) }),
    prisma.assetTransfer.count({ where }),
  ]);
  return { rows, meta: pageMeta(q.page, q.pageSize, total) };
}

/**
 * Moves an asset to another department, location and/or custodian. The asset code never changes.
 * Department changes need the asset back in the store (not issued); for an issued asset only the
 * location can change, since custody follows the issue record. The transfer is recorded as
 * completed by the authorised user (who is both requester and approver).
 */
export async function transferAsset(user: AuthUser, assetId: number, input: z.infer<typeof TransferSchema>) {
  const year = (await getSettings()).academicYear.ethiopian;
  const transferId = await lockedTransaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM assets WHERE id = ${assetId} FOR UPDATE`;
    const asset = await tx.asset.findUnique({ where: { id: assetId } });
    if (!asset) throw AppError.notFound('Property');
    const label = asset.assetCode;
    if (asset.isArchived) throw AppError.rule(`${label} is archived and cannot be transferred.`);
    if (asset.status === 'DISPOSED') throw AppError.rule(`${label} has been disposed of.`);
    if (asset.status === 'UNDER_MAINTENANCE') throw AppError.rule(`${label} is under maintenance. Complete the maintenance first.`);
    if (await tx.disposalRecord.count({ where: { assetId, status: 'PENDING' } })) throw AppError.rule(`${label} has a pending disposal request.`);

    const toLocationId = input.toLocationId ?? null;
    const toCustodianId = input.toCustodianId ?? null;
    const fields: Record<string, string> = {};
    const department = await tx.department.findUnique({ where: { id: input.toDepartmentId } });
    if (!department || !department.isActive) fields.toDepartmentId = 'Choose an active department';
    if (toLocationId) {
      const l = await tx.location.findUnique({ where: { id: toLocationId } });
      if (!l || !l.isActive) fields.toLocationId = 'Choose an active location';
      else if (l.departmentId !== null && l.departmentId !== input.toDepartmentId) fields.toLocationId = 'This location belongs to another department';
    }
    if (toCustodianId) {
      const s = await tx.staff.findUnique({ where: { id: toCustodianId } });
      if (!s || !s.isActive) fields.toCustodianId = 'Choose an active staff member';
      else if (s.departmentId !== input.toDepartmentId) fields.toCustodianId = 'This staff member is not in the receiving department';
    }
    if (Object.keys(fields).length) throw AppError.rule('Please correct the highlighted fields.', { fields });

    const issued = asset.status === 'ISSUED';
    if (issued && input.toDepartmentId !== asset.departmentId) {
      throw AppError.rule(`${label} is issued. Receive it back before transferring it to another department.`);
    }
    if (issued && toCustodianId !== asset.custodianId) {
      throw AppError.rule(`${label} is issued; its custodian changes through a return and a new issue.`);
    }
    // An available asset has no custodian: custody is given by issuing it.
    if (!issued && toCustodianId) {
      throw AppError.rule('Please correct the highlighted fields.', { fields: { toCustodianId: 'Property in the store has no custodian; issue it to a staff member instead' } });
    }
    if (input.toDepartmentId === asset.departmentId && toLocationId === asset.locationId && toCustodianId === asset.custodianId) {
      throw AppError.rule('Nothing would change: choose a different department or location.');
    }

    const t = await tx.assetTransfer.create({
      data: {
        transferNumber: await nextDocumentNumber(tx, 'TRF', year),
        assetId,
        fromDepartmentId: asset.departmentId,
        toDepartmentId: input.toDepartmentId,
        fromLocationId: asset.locationId,
        toLocationId,
        fromCustodianId: asset.custodianId,
        toCustodianId,
        reason: input.reason,
        status: 'COMPLETED',
        requestedById: user.id,
        approvedById: user.id,
        approvedAt: new Date(),
      },
    });
    await tx.asset.update({ where: { id: assetId }, data: { departmentId: input.toDepartmentId, locationId: toLocationId, custodianId: toCustodianId } });

    if (input.toDepartmentId !== asset.departmentId) {
      const recipients = await usersWith(tx, ['assets.view'], { departmentId: input.toDepartmentId, exclude: user.id });
      const senders = await usersWith(tx, ['assets.view'], { departmentId: asset.departmentId, exclude: user.id });
      const n = { type: 'SYSTEM' as const, title: `${label} transferred to ${department!.name}`, message: `${asset.name}: ${input.reason}` };
      await notifyUsers(tx, recipients, { ...n, link: `/assets/${assetId}` });
      // The sending department can no longer open the record, so its notice carries no link.
      await notifyUsers(tx, senders, n);
    }
    return t.id;
  });
  return prisma.assetTransfer.findUniqueOrThrow({ where: { id: transferId }, include: transferInclude });
}
