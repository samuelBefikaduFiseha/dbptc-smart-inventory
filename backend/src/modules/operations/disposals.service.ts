import { z } from 'zod';
import { DisposalMethod, DisposalStatus, type Prisma } from '@prisma/client';
import { lockedTransaction, prisma, type Tx } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { pageArgs, pageMeta, paginationQuery } from '../../lib/pagination.js';
import { nextDocumentNumber } from '../../lib/sequence.js';
import { optionalText, requiredText } from '../../lib/reference-router.js';
import { departmentScope, type AuthUser } from '../../middleware/auth.js';
import { getSettings } from '../settings/settings.service.js';
import { notifyUsers, releaseCondition, usersWith } from '../notifications/notifications.service.js';
import { money } from './maintenance.service.js';

const person = { select: { id: true, username: true, fullName: true } } as const;

export const disposalInclude = {
  asset: {
    select: {
      id: true, assetCode: true, name: true, status: true, condition: true, acquisitionPrice: true, isArchived: true,
      department: { select: { id: true, code: true, name: true } },
    },
  },
  requestedBy: person,
  approvedBy: person,
} satisfies Prisma.DisposalRecordInclude;

const id = z.coerce.number().int().positive();

export const ProposeSchema = z
  .object({
    assetId: id,
    reason: requiredText(2000, 'The reason'),
    method: z.enum(DisposalMethod, 'Choose a disposal method'),
    disposalValue: money.nullish(),
    supportingInfo: optionalText(4000),
  })
  .strict();

export const ApproveSchema = z
  .object({
    disposalDate: z.iso.date('Enter the disposal date'),
    comment: optionalText(1000),
  })
  .strict();
export const RejectSchema = z.object({ comment: requiredText(1000, 'A reason') }).strict();

export const ListDisposalsQuery = z.object({
  ...paginationQuery,
  status: z.enum(DisposalStatus).optional(),
  method: z.enum(DisposalMethod).optional(),
  departmentId: z.coerce.number().int().positive().optional(),
});

const scopeOf = (user: AuthUser) =>
  user.permissions.has('disposal.request') || user.permissions.has('disposal.approve') ? null : departmentScope(user, 'assets.view_all');

async function load(user: AuthUser, recordId: number, db: Tx = prisma) {
  const d = await db.disposalRecord.findUnique({ where: { id: recordId }, include: disposalInclude });
  const scope = scopeOf(user);
  if (!d || (scope !== null && d.asset.department.id !== scope)) throw AppError.notFound('Disposal record');
  return d;
}

export async function listDisposals(user: AuthUser, q: z.infer<typeof ListDisposalsQuery>) {
  const scope = scopeOf(user);
  const and: Prisma.DisposalRecordWhereInput[] = [];
  if (scope !== null) and.push({ asset: { departmentId: scope } });
  if (q.status) and.push({ status: q.status });
  if (q.method) and.push({ method: q.method });
  if (q.departmentId) and.push({ asset: { departmentId: q.departmentId } });
  if (q.search) {
    const s = q.search;
    and.push({ OR: [{ disposalNumber: { contains: s } }, { reason: { contains: s } }, { asset: { assetCode: { contains: s } } }, { asset: { name: { contains: s } } }] });
  }
  const where = { AND: and };
  const [rows, total] = await prisma.$transaction([
    prisma.disposalRecord.findMany({ where, include: disposalInclude, orderBy: [{ createdAt: q.sortDir }, { id: q.sortDir }], ...pageArgs(q.page, q.pageSize) }),
    prisma.disposalRecord.count({ where }),
  ]);
  return { rows, meta: pageMeta(q.page, q.pageSize, total) };
}

export const getDisposal = (user: AuthUser, recordId: number) => load(user, recordId);

/** Proposes disposal of an asset in the store. Approvers are notified; the asset is frozen while pending. */
export async function proposeDisposal(user: AuthUser, input: z.infer<typeof ProposeSchema>) {
  const year = (await getSettings()).academicYear.ethiopian;
  const recordId = await lockedTransaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM assets WHERE id = ${input.assetId} FOR UPDATE`;
    const asset = await tx.asset.findUnique({ where: { id: input.assetId } });
    if (!asset) throw AppError.notFound('Property');
    if (asset.status === 'DISPOSED') throw AppError.rule(`${asset.assetCode} has already been disposed of.`);
    if (asset.status === 'ISSUED') throw AppError.rule(`${asset.assetCode} is issued. Receive it back first.`);
    if (asset.status === 'UNDER_MAINTENANCE') throw AppError.rule(`${asset.assetCode} is under maintenance. Close the maintenance record first.`);
    if (await tx.disposalRecord.count({ where: { assetId: asset.id, status: 'PENDING' } })) throw AppError.rule(`${asset.assetCode} already has a pending disposal request.`);

    const d = await tx.disposalRecord.create({
      data: {
        disposalNumber: await nextDocumentNumber(tx, 'DSP', year),
        assetId: asset.id,
        reason: input.reason,
        method: input.method,
        disposalValue: input.disposalValue ?? null,
        supportingInfo: input.supportingInfo ?? null,
        requestedById: user.id,
      },
    });
    const approvers = await usersWith(tx, ['disposal.approve'], { exclude: user.id });
    await notifyUsers(tx, approvers, {
      type: 'SYSTEM',
      title: `Disposal ${d.disposalNumber} awaits approval`,
      message: `${asset.assetCode} ${asset.name}: ${input.reason}`,
      link: `/disposals?status=PENDING`,
      dedupeKey: `disposal-pending:${d.id}`,
    });
    return d.id;
  });
  return load(user, recordId);
}

async function review(user: AuthUser, recordId: number, approve: boolean, comment: string | null, disposalDate?: string) {
  await lockedTransaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM disposal_records WHERE id = ${recordId} FOR UPDATE`;
    const d = await load(user, recordId, tx);
    if (d.status !== 'PENDING') throw AppError.rule(`${d.disposalNumber} has already been ${d.status.toLowerCase()}.`);
    if (d.requestedBy.id === user.id) throw AppError.rule('You cannot review a disposal you proposed yourself.');
    let date: Date | null = null;
    if (approve) {
      date = new Date(`${disposalDate!}T00:00:00.000Z`);
      if (new Date(`${disposalDate!}T00:00:00.000+03:00`) > new Date()) {
        throw AppError.rule('Please correct the highlighted fields.', { fields: { disposalDate: 'The disposal date cannot be in the future' } });
      }
    }
    await tx.disposalRecord.update({
      where: { id: recordId },
      data: { status: approve ? 'APPROVED' : 'REJECTED', approvedById: user.id, approvedAt: new Date(), reviewComment: comment, ...(approve ? { disposalDate: date } : {}) },
    });
    // The record is kept for reporting: the asset becomes DISPOSED and leaves the active register.
    if (approve) await tx.asset.update({ where: { id: d.asset.id }, data: { status: 'DISPOSED', custodianId: null } });

    await tx.notification.updateMany({ where: { dedupeKey: `disposal-pending:${d.id}`, isRead: false }, data: { isRead: true, readAt: new Date() } });
    await releaseCondition(tx, `disposal-pending:${d.id}`);
    await notifyUsers(tx, [d.requestedBy.id], {
      type: 'SYSTEM',
      title: `Disposal ${d.disposalNumber} ${approve ? 'approved' : 'rejected'}`,
      message: approve ? `${d.asset.assetCode} is recorded as disposed.` : `Reason: ${comment}`,
      link: `/disposals`,
    });
  });
  return load(user, recordId);
}

export const approveDisposal = (user: AuthUser, recordId: number, input: z.infer<typeof ApproveSchema>) =>
  review(user, recordId, true, input.comment ?? null, input.disposalDate);
export const rejectDisposal = (user: AuthUser, recordId: number, input: z.infer<typeof RejectSchema>) => review(user, recordId, false, input.comment);
