import { Prisma } from '@prisma/client';
import type { Tx } from './prisma.js';
import { AppError } from './errors.js';
import { nextDocumentNumber } from './sequence.js';

export interface IssueInput {
  assetId: number;
  departmentId: number;
  staffId?: number | null;
  issuedById: number;
  purpose?: string | null;
  remarks?: string | null;
  expectedReturnAt?: Date | null;
  year: string;
}

/**
 * Issues one fixed asset. Used by request fulfilment now and by direct issuance (Phase 7).
 * The asset row is locked, and the unique `activeAssetId` column makes a second active
 * assignment for the same asset impossible even if two issues race.
 */
export async function issueAsset(tx: Tx, input: IssueInput) {
  await tx.$queryRaw`SELECT id FROM assets WHERE id = ${input.assetId} FOR UPDATE`;
  const asset = await tx.asset.findUnique({ where: { id: input.assetId } });
  if (!asset) throw AppError.notFound('Property');
  const label = `${asset.assetCode} (${asset.name})`;
  if (asset.isArchived) throw AppError.rule(`${label} is archived.`);
  if (asset.status !== 'AVAILABLE') throw AppError.rule(`${label} is not available (current status: ${asset.status.toLowerCase().replace('_', ' ')}).`);
  if (asset.condition === 'DAMAGED' || asset.condition === 'UNSERVICEABLE') {
    throw AppError.rule(`${label} is ${asset.condition.toLowerCase()} and cannot be issued.`);
  }
  if (asset.departmentId !== input.departmentId) {
    throw AppError.rule(`${label} belongs to another department. Transfer it to the receiving department first.`);
  }
  if (input.staffId) {
    const staff = await tx.staff.findUnique({ where: { id: input.staffId } });
    if (!staff || !staff.isActive) throw AppError.rule('Choose an active staff member.');
    if (staff.departmentId !== input.departmentId) throw AppError.rule(`${staff.fullName} is not a member of the receiving department.`);
  }

  try {
    const assignment = await tx.assetAssignment.create({
      data: {
        assignmentNumber: await nextDocumentNumber(tx, 'ISS', input.year),
        assetId: asset.id,
        activeAssetId: asset.id,
        departmentId: input.departmentId,
        staffId: input.staffId ?? null,
        issuedById: input.issuedById,
        expectedReturnAt: input.expectedReturnAt ?? null,
        conditionAtIssue: asset.condition,
        purpose: input.purpose?.slice(0, 255) ?? null,
        remarks: input.remarks?.slice(0, 255) ?? null,
      },
    });
    await tx.asset.update({ where: { id: asset.id }, data: { status: 'ISSUED', custodianId: input.staffId ?? null } });
    return { asset, assignment };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw AppError.conflict(`${label} has already been issued.`);
    }
    throw err;
  }
}
