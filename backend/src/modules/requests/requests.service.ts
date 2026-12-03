import { z } from 'zod';
import { Prisma, RequestStatus } from '@prisma/client';
import { lockedTransaction, prisma, type Tx } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { pageArgs, pageMeta, paginationQuery } from '../../lib/pagination.js';
import { nextDocumentNumber } from '../../lib/sequence.js';
import { optionalText, requiredText } from '../../lib/reference-router.js';
import { issueAsset } from '../../lib/issuance.js';
import { departmentScope, hasPermission, type AuthUser } from '../../middleware/auth.js';
import { getSettings } from '../settings/settings.service.js';
import { notifyUsers, usersWith, type NotificationInput } from '../notifications/notifications.service.js';
import { applyStockChange } from '../stock/stock.service.js';

// ─────────────────────────── Shapes ───────────────────────────

const person = { select: { id: true, username: true, fullName: true } } as const;

export const requestInclude = {
  department: { select: { id: true, code: true, name: true } },
  requestedBy: person,
  reviewedBy: person,
  cancelledBy: person,
  items: {
    orderBy: { id: 'asc' },
    include: {
      stockItem: { select: { id: true, itemCode: true, name: true, unit: true, quantity: true } },
      category: { select: { id: true, code: true, name: true } },
      fulfillments: {
        orderBy: { fulfilledAt: 'asc' },
        include: {
          fulfilledBy: person,
          asset: { select: { id: true, assetCode: true, name: true } },
          stockTransaction: { select: { id: true, transactionNumber: true } },
          assignment: { select: { id: true, assignmentNumber: true, staff: { select: { id: true, fullName: true } } } },
        },
      },
    },
  },
  history: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { changedBy: person } },
} satisfies Prisma.PropertyRequestInclude;

type RequestRow = Prisma.PropertyRequestGetPayload<{ include: typeof requestInclude }>;

export type RequestAction = 'edit' | 'submit' | 'cancel' | 'approve' | 'reject' | 'fulfill';

/** What this user may do with the request now. The same rules are enforced by each command below. */
export function actionsFor(user: AuthUser, r: { status: RequestStatus; departmentId: number; requestedById: number }): RequestAction[] {
  const can = (p: Parameters<typeof hasPermission>[1]) => hasPermission(user, p);
  const ownDept = user.departmentId === r.departmentId && can('requests.create');
  const out: RequestAction[] = [];
  if (r.status === 'DRAFT' && ownDept) out.push('edit', 'submit');
  if (['DRAFT', 'PENDING', 'APPROVED'].includes(r.status) && (ownDept || can('requests.approve'))) out.push('cancel');
  if (r.status === 'PENDING' && can('requests.approve') && r.requestedById !== user.id) out.push('approve', 'reject');
  if (['APPROVED', 'PARTIALLY_FULFILLED'].includes(r.status) && can('requests.fulfill')) out.push('fulfill');
  return out;
}

const present = (user: AuthUser, r: RequestRow) => ({ ...r, actions: actionsFor(user, r) });

// ─────────────────────────── Validation ───────────────────────────

const id = z.coerce.number().int().positive();
const qty = (max: number) => z.coerce.number('Enter a quantity').int('Use a whole number').min(1, 'At least 1').max(max, `At most ${max}`);

const ItemInput = z.discriminatedUnion('itemType', [
  z.object({ itemType: z.literal('STOCK'), stockItemId: id, quantityRequested: qty(100_000), remarks: optionalText(255) }).strict(),
  z
    .object({ itemType: z.literal('ASSET'), categoryId: id, description: requiredText(200, 'Description'), quantityRequested: qty(500), remarks: optionalText(255) })
    .strict(),
]);

export const RequestSchema = z
  .object({
    purpose: requiredText(2000, 'Purpose'),
    items: z.array(ItemInput).min(1, 'Add at least one item').max(30, 'At most 30 items per request'),
    submit: z.boolean().default(false),
  })
  .strict();
export type RequestInput = z.infer<typeof RequestSchema>;

export const ApproveSchema = z
  .object({
    items: z.array(z.object({ id, quantityApproved: z.coerce.number().int('Use a whole number').min(0, 'Cannot be negative') })).min(1),
    comment: optionalText(1000),
  })
  .strict();
export const RejectSchema = z.object({ comment: requiredText(1000, 'A reason') }).strict();
export const CancelSchema = z.object({ comment: optionalText(1000) }).strict();

export const FulfillSchema = z
  .object({
    stock: z.array(z.object({ requestItemId: id, quantity: qty(100_000) }).strict()).default([]),
    assets: z
      .array(z.object({ requestItemId: id, assetIds: z.array(id).min(1, 'Choose at least one property'), staffId: id.nullish() }).strict())
      .default([]),
    remarks: optionalText(255),
  })
  .strict()
  .refine((b) => b.stock.length + b.assets.length > 0, 'Enter at least one quantity to fulfil');

export const ListRequestsQuery = z.object({
  ...paginationQuery,
  status: z.enum(RequestStatus).optional(),
  departmentId: z.coerce.number().int().positive().optional(),
  /** Requests waiting for this user: approvals for approvers, fulfilment for storekeepers. */
  mine: z.enum(['action']).optional(),
});

// ─────────────────────────── Helpers ───────────────────────────

const scopeOf = (user: AuthUser) => departmentScope(user, 'requests.view_all');

async function lockRequest(tx: Tx, user: AuthUser, requestId: number) {
  await tx.$queryRaw`SELECT id FROM property_requests WHERE id = ${requestId} FOR UPDATE`;
  const r = await tx.propertyRequest.findUnique({ where: { id: requestId }, include: { items: true, department: true } });
  const scope = scopeOf(user);
  if (!r || (scope !== null && r.departmentId !== scope)) throw AppError.notFound('Request');
  return r;
}

function requireAction(user: AuthUser, r: { status: RequestStatus; departmentId: number; requestedById: number }, action: RequestAction, message: string) {
  if (actionsFor(user, r).includes(action)) return;
  // Distinguish "not allowed for you" from "not possible in this state".
  const permission = { edit: 'requests.create', submit: 'requests.create', cancel: null, approve: 'requests.approve', reject: 'requests.approve', fulfill: 'requests.fulfill' }[action];
  if (permission && !hasPermission(user, permission as never)) throw AppError.forbidden();
  throw AppError.rule(message);
}

/** Inserts items one by one so they keep the order the requester entered them in. */
async function createItems(tx: Tx, requestId: number, rows: Prisma.RequestItemCreateWithoutRequestInput[]) {
  for (const row of rows) await tx.requestItem.create({ data: { ...row, request: { connect: { id: requestId } } } });
}

async function addHistory(tx: Tx, requestId: number, from: RequestStatus | null, to: RequestStatus, userId: number, comment?: string | null) {
  await tx.requestStatusHistory.create({ data: { requestId, fromStatus: from, toStatus: to, changedById: userId, comment: comment?.slice(0, 500) ?? null } });
}

async function validateItems(tx: Tx, items: RequestInput['items']) {
  const fields: Record<string, string> = {};
  const seen = new Set<number>();
  const rows: Prisma.RequestItemCreateWithoutRequestInput[] = [];
  for (const [i, item] of items.entries()) {
    if (item.itemType === 'STOCK') {
      const s = await tx.stockItem.findUnique({ where: { id: item.stockItemId } });
      if (!s || !s.isActive) fields[`items.${i}.stockItemId`] = 'Choose an active stock item';
      else if (seen.has(s.id)) fields[`items.${i}.stockItemId`] = 'This item is already in the request';
      else {
        seen.add(s.id);
        rows.push({ itemType: 'STOCK', stockItem: { connect: { id: s.id } }, description: s.name, quantityRequested: item.quantityRequested, remarks: item.remarks ?? null });
      }
    } else {
      const c = await tx.category.findUnique({ where: { id: item.categoryId } });
      if (!c || !c.isActive || c.kind !== 'ASSET') fields[`items.${i}.categoryId`] = 'Choose an active fixed-asset category';
      else rows.push({ itemType: 'ASSET', category: { connect: { id: c.id } }, description: item.description, quantityRequested: item.quantityRequested, remarks: item.remarks ?? null });
    }
  }
  if (Object.keys(fields).length) throw AppError.rule('Please correct the highlighted items.', { fields });
  return rows;
}

// ─── Notifications ───

async function requestNotificationsOn() {
  return (await getSettings()).notifications.requestUpdatesEnabled;
}

/** Notifies the requesting department (its request viewers and the requester), never the person who acted. */
async function notifyDepartment(tx: Tx, r: { id: number; departmentId: number; requestedById: number }, actorId: number, n: NotificationInput) {
  if (!(await requestNotificationsOn())) return;
  const users = await usersWith(tx, ['requests.view', 'requests.create'], { departmentId: r.departmentId, exclude: actorId });
  if (r.requestedById !== actorId) users.push(r.requestedById);
  await notifyUsers(tx, users, n);
}

/** Marks "please act" notifications as done once someone has acted, and lets them fire again later. */
async function closeTask(tx: Tx, dedupeKey: string) {
  await tx.notification.updateMany({ where: { dedupeKey }, data: { dedupeKey: null, isRead: true, readAt: new Date() } });
}

async function notifyApprovers(tx: Tx, r: { id: number; requestNumber: string; purpose: string; department: { name: string } }, actorId: number) {
  if (!(await requestNotificationsOn())) return;
  await notifyUsers(tx, await usersWith(tx, ['requests.approve'], { exclude: actorId }), {
    type: 'REQUEST_PENDING',
    title: `Request ${r.requestNumber} awaits approval`,
    message: `${r.department.name}: ${r.purpose}`,
    link: `/requests/${r.id}`,
    dedupeKey: `request-pending:${r.id}`,
  });
}

// ─────────────────────────── Queries ───────────────────────────

export async function listRequests(user: AuthUser, q: z.infer<typeof ListRequestsQuery>) {
  const scope = scopeOf(user);
  const and: Prisma.PropertyRequestWhereInput[] = [];
  if (scope !== null) and.push({ departmentId: scope });
  if (q.search) and.push({ OR: [{ requestNumber: { contains: q.search } }, { purpose: { contains: q.search } }] });
  if (q.status) and.push({ status: q.status });
  if (q.departmentId) and.push({ departmentId: q.departmentId });
  if (q.mine === 'action') {
    const waiting: Prisma.PropertyRequestWhereInput[] = [];
    if (hasPermission(user, 'requests.approve')) waiting.push({ status: 'PENDING', requestedById: { not: user.id } });
    if (hasPermission(user, 'requests.fulfill')) waiting.push({ status: { in: ['APPROVED', 'PARTIALLY_FULFILLED'] } });
    if (hasPermission(user, 'requests.create') && user.departmentId) waiting.push({ status: 'DRAFT', departmentId: user.departmentId });
    and.push(waiting.length ? { OR: waiting } : { id: -1 });
  }
  // Drafts are private to the requesting department.
  if (!hasPermission(user, 'requests.create') || !user.departmentId) and.push({ status: { not: 'DRAFT' } });
  else and.push({ OR: [{ status: { not: 'DRAFT' } }, { departmentId: user.departmentId }] });

  const where: Prisma.PropertyRequestWhereInput = { AND: and };
  const [rows, total] = await prisma.$transaction([
    prisma.propertyRequest.findMany({
      where,
      include: {
        department: { select: { id: true, code: true, name: true } },
        requestedBy: person,
        items: { select: { itemType: true, description: true, quantityRequested: true, quantityApproved: true, quantityFulfilled: true } },
      },
      orderBy: [{ createdAt: q.sortDir }, { id: q.sortDir }],
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.propertyRequest.count({ where }),
  ]);
  return { rows: rows.map((r) => ({ ...r, actions: actionsFor(user, r) })), meta: pageMeta(q.page, q.pageSize, total) };
}

export async function getRequest(user: AuthUser, requestId: number, db: Tx = prisma) {
  const r = await db.propertyRequest.findUnique({ where: { id: requestId }, include: requestInclude });
  const scope = scopeOf(user);
  if (!r || (scope !== null && r.departmentId !== scope)) throw AppError.notFound('Request');
  if (r.status === 'DRAFT' && r.departmentId !== user.departmentId) throw AppError.notFound('Request');
  return present(user, r);
}

// ─────────────────────────── Commands ───────────────────────────

export async function createRequest(user: AuthUser, input: RequestInput) {
  if (!hasPermission(user, 'requests.create')) throw AppError.forbidden();
  if (!user.departmentId) throw AppError.rule('Your account is not linked to a department, so it cannot submit department requests.');
  const year = (await getSettings()).academicYear.ethiopian;
  const result = await lockedTransaction(async (tx) => {
    const department = await tx.department.findUnique({ where: { id: user.departmentId! } });
    if (!department?.isActive) throw AppError.rule('Your department is inactive.');
    const items = await validateItems(tx, input.items);
    const status: RequestStatus = input.submit ? 'PENDING' : 'DRAFT';
    const r = await tx.propertyRequest.create({
      data: {
        requestNumber: await nextDocumentNumber(tx, 'REQ', year),
        departmentId: department.id,
        requestedById: user.id,
        purpose: input.purpose,
        status,
        submittedAt: input.submit ? new Date() : null,
      },
      include: { department: true },
    });
    await createItems(tx, r.id, items);
    await addHistory(tx, r.id, null, 'DRAFT', user.id);
    if (input.submit) {
      await addHistory(tx, r.id, 'DRAFT', 'PENDING', user.id);
      await notifyApprovers(tx, r, user.id);
    }
    return getRequest(user, r.id, tx);
  });
  return result;
}

export async function updateDraft(user: AuthUser, requestId: number, input: RequestInput) {
  return lockedTransaction(async (tx) => {
    const r = await lockRequest(tx, user, requestId);
    requireAction(user, r, 'edit', 'Only draft requests can be edited.');
    const items = await validateItems(tx, input.items);
    await tx.requestItem.deleteMany({ where: { requestId } });
    await createItems(tx, requestId, items);
    await tx.propertyRequest.update({
      where: { id: requestId },
      data: {
        purpose: input.purpose,
        ...(input.submit ? { status: 'PENDING', submittedAt: new Date() } : {}),
      },
    });
    if (input.submit) {
      await addHistory(tx, requestId, 'DRAFT', 'PENDING', user.id);
      await notifyApprovers(tx, { ...r, purpose: input.purpose }, user.id);
    }
    return getRequest(user, requestId, tx);
  });
}

export async function submitRequest(user: AuthUser, requestId: number) {
  return lockedTransaction(async (tx) => {
    const r = await lockRequest(tx, user, requestId);
    requireAction(user, r, 'submit', 'Only draft requests can be submitted.');
    await tx.propertyRequest.update({ where: { id: requestId }, data: { status: 'PENDING', submittedAt: new Date() } });
    await addHistory(tx, requestId, 'DRAFT', 'PENDING', user.id);
    await notifyApprovers(tx, r, user.id);
    return getRequest(user, requestId, tx);
  });
}

export async function approveRequest(user: AuthUser, requestId: number, input: z.infer<typeof ApproveSchema>) {
  return lockedTransaction(async (tx) => {
    const r = await lockRequest(tx, user, requestId);
    if (r.requestedById === user.id && r.status === 'PENDING') throw AppError.rule('You cannot approve a request you created yourself.');
    requireAction(user, r, 'approve', 'Only pending requests can be approved.');

    const byId = new Map(input.items.map((i) => [i.id, i.quantityApproved]));
    const fields: Record<string, string> = {};
    for (const item of r.items) {
      const q = byId.get(item.id);
      if (q === undefined) fields[`items.${item.id}`] = 'Enter the approved quantity';
      else if (q > item.quantityRequested) fields[`items.${item.id}`] = `Cannot exceed the requested ${item.quantityRequested}`;
    }
    if (input.items.some((i) => !r.items.find((item) => item.id === i.id))) throw AppError.badRequest('Unknown request item.');
    if (Object.keys(fields).length) throw AppError.rule('Please correct the approved quantities.', { fields });
    if ([...byId.values()].every((q) => q === 0)) throw AppError.rule('Approve at least one item, or reject the request instead.');

    for (const item of r.items) await tx.requestItem.update({ where: { id: item.id }, data: { quantityApproved: byId.get(item.id)! } });
    await tx.propertyRequest.update({
      where: { id: requestId },
      data: { status: 'APPROVED', reviewedById: user.id, reviewedAt: new Date(), reviewComment: input.comment ?? null },
    });
    const partial = r.items.some((item) => byId.get(item.id)! < item.quantityRequested);
    await addHistory(tx, requestId, 'PENDING', 'APPROVED', user.id, input.comment ?? (partial ? 'Approved with reduced quantities' : null));
    await closeTask(tx, `request-pending:${requestId}`);
    await notifyDepartment(tx, r, user.id, {
      type: 'REQUEST_APPROVED',
      title: `Request ${r.requestNumber} approved${partial ? ' (reduced quantities)' : ''}`,
      message: input.comment ? `Comment: ${input.comment}` : 'The store will fulfil the approved quantities.',
      link: `/requests/${requestId}`,
    });
    if (await requestNotificationsOn()) {
      await notifyUsers(tx, await usersWith(tx, ['requests.fulfill'], { exclude: user.id }), {
        type: 'REQUEST_APPROVED',
        title: `Request ${r.requestNumber} is ready to fulfil`,
        message: `${r.department.name}: ${r.purpose}`,
        link: `/requests/${requestId}`,
        dedupeKey: `request-fulfil:${requestId}`,
      });
    }
    return getRequest(user, requestId, tx);
  });
}

export async function rejectRequest(user: AuthUser, requestId: number, input: z.infer<typeof RejectSchema>) {
  return lockedTransaction(async (tx) => {
    const r = await lockRequest(tx, user, requestId);
    if (r.requestedById === user.id && r.status === 'PENDING') throw AppError.rule('You cannot review a request you created yourself.');
    requireAction(user, r, 'reject', 'Only pending requests can be rejected.');
    await tx.requestItem.updateMany({ where: { requestId }, data: { quantityApproved: 0 } });
    await tx.propertyRequest.update({
      where: { id: requestId },
      data: { status: 'REJECTED', reviewedById: user.id, reviewedAt: new Date(), reviewComment: input.comment },
    });
    await addHistory(tx, requestId, 'PENDING', 'REJECTED', user.id, input.comment);
    await closeTask(tx, `request-pending:${requestId}`);
    await notifyDepartment(tx, r, user.id, {
      type: 'REQUEST_REJECTED',
      title: `Request ${r.requestNumber} rejected`,
      message: `Reason: ${input.comment}`,
      link: `/requests/${requestId}`,
    });
    return getRequest(user, requestId, tx);
  });
}

export async function cancelRequest(user: AuthUser, requestId: number, input: z.infer<typeof CancelSchema>) {
  return lockedTransaction(async (tx) => {
    const r = await lockRequest(tx, user, requestId);
    requireAction(user, r, 'cancel', 'Only draft, pending or approved requests that have not been fulfilled can be cancelled.');
    if (r.items.some((i) => i.quantityFulfilled > 0)) throw AppError.rule('Part of this request has already been fulfilled, so it cannot be cancelled.');
    await tx.propertyRequest.update({ where: { id: requestId }, data: { status: 'CANCELLED', cancelledById: user.id, cancelledAt: new Date() } });
    await addHistory(tx, requestId, r.status, 'CANCELLED', user.id, input.comment);
    await closeTask(tx, `request-pending:${requestId}`);
    await closeTask(tx, `request-fulfil:${requestId}`);
    if (r.status !== 'DRAFT') {
      await notifyDepartment(tx, r, user.id, {
        type: 'SYSTEM',
        title: `Request ${r.requestNumber} cancelled`,
        message: input.comment ? `Reason: ${input.comment}` : `Cancelled by ${user.fullName}.`,
        link: `/requests/${requestId}`,
      });
    }
    return getRequest(user, requestId, tx);
  });
}

/**
 * Fulfils some or all approved quantities. The request row is locked, so two
 * storekeepers cannot fulfil the same remaining quantity; stock lines go through the
 * stock ledger (no negative stock) and asset lines issue specific properties.
 */
export async function fulfillRequest(user: AuthUser, requestId: number, input: z.infer<typeof FulfillSchema>) {
  const year = (await getSettings()).academicYear.ethiopian;
  return prisma.$transaction(
    async (tx) => {
      const r = await lockRequest(tx, user, requestId);
      requireAction(user, r, 'fulfill', 'Only approved requests can be fulfilled.');
      const items = new Map(r.items.map((i) => [i.id, i]));
      const fields: Record<string, string> = {};
      const lineIds = [...input.stock.map((l) => l.requestItemId), ...input.assets.map((l) => l.requestItemId)];
      if (new Set(lineIds).size !== lineIds.length) throw AppError.badRequest('Each request item may appear only once.');

      const remaining = (itemId: number) => {
        const item = items.get(itemId);
        return item ? (item.quantityApproved ?? 0) - item.quantityFulfilled : 0;
      };
      for (const line of input.stock) {
        const item = items.get(line.requestItemId);
        if (!item || item.itemType !== 'STOCK') throw AppError.badRequest('Unknown stock line.');
        if (line.quantity > remaining(item.id)) fields[`items.${item.id}`] = `Only ${remaining(item.id)} remain to be fulfilled`;
      }
      for (const line of input.assets) {
        const item = items.get(line.requestItemId);
        if (!item || item.itemType !== 'ASSET') throw AppError.badRequest('Unknown property line.');
        if (new Set(line.assetIds).size !== line.assetIds.length) fields[`items.${item.id}`] = 'The same property was chosen twice';
        else if (line.assetIds.length > remaining(item.id)) fields[`items.${item.id}`] = `Only ${remaining(item.id)} remain to be fulfilled`;
      }
      if (Object.keys(fields).length) throw AppError.rule('Please correct the quantities.', { fields });

      for (const line of input.stock) {
        const item = items.get(line.requestItemId)!;
        const { transaction } = await applyStockChange(tx, user.id, year, {
          stockItemId: item.stockItemId!,
          type: 'STOCK_OUT',
          quantity: line.quantity,
          reference: r.requestNumber,
          remarks: input.remarks ?? null,
          departmentId: r.departmentId,
        });
        await tx.requestFulfillment.create({
          data: { requestItemId: item.id, quantity: line.quantity, stockTransactionId: transaction.id, fulfilledById: user.id, remarks: input.remarks ?? null },
        });
        await tx.requestItem.update({ where: { id: item.id }, data: { quantityFulfilled: { increment: line.quantity } } });
      }
      for (const line of input.assets) {
        const item = items.get(line.requestItemId)!;
        for (const assetId of line.assetIds) {
          const asset = await tx.asset.findUnique({ where: { id: assetId }, select: { categoryId: true, assetCode: true } });
          if (!asset) throw AppError.notFound('Property');
          if (asset.categoryId !== item.categoryId) throw AppError.rule(`${asset.assetCode} is not in the requested category.`);
          const { assignment } = await issueAsset(tx, {
            assetId,
            departmentId: r.departmentId,
            staffId: line.staffId ?? null,
            issuedById: user.id,
            purpose: `Request ${r.requestNumber}`,
            remarks: input.remarks ?? null,
            year,
          });
          await tx.requestFulfillment.create({
            data: { requestItemId: item.id, quantity: 1, assetId, assignmentId: assignment.id, fulfilledById: user.id, remarks: input.remarks ?? null },
          });
        }
        await tx.requestItem.update({ where: { id: item.id }, data: { quantityFulfilled: { increment: line.assetIds.length } } });
      }

      const after = await tx.requestItem.findMany({ where: { requestId } });
      const complete = after.every((i) => i.quantityFulfilled >= (i.quantityApproved ?? 0));
      const next: RequestStatus = complete ? 'FULFILLED' : 'PARTIALLY_FULFILLED';
      await tx.propertyRequest.update({ where: { id: requestId }, data: { status: next } });
      const moved = input.stock.reduce((n, l) => n + l.quantity, 0) + input.assets.reduce((n, l) => n + l.assetIds.length, 0);
      await addHistory(tx, requestId, r.status, next, user.id, input.remarks ?? `${moved} unit${moved === 1 ? '' : 's'} handed over`);
      if (complete) await closeTask(tx, `request-fulfil:${requestId}`);
      await notifyDepartment(tx, r, user.id, {
        type: 'REQUEST_FULFILLED',
        title: complete ? `Request ${r.requestNumber} fulfilled` : `Request ${r.requestNumber} partially fulfilled`,
        message: complete ? 'All approved items have been handed over.' : `${moved} unit${moved === 1 ? '' : 's'} handed over; the rest will follow.`,
        link: `/requests/${requestId}`,
      });
      return getRequest(user, requestId, tx);
    },
    { timeout: 20_000 },
  );
}

/** Available properties in the requesting department that can fulfil an asset line. */
export async function assetCandidates(user: AuthUser, requestId: number, requestItemId: number) {
  const r = await getRequest(user, requestId);
  const item = r.items.find((i) => i.id === requestItemId);
  if (!item || item.itemType !== 'ASSET') throw AppError.notFound('Request item');
  return prisma.asset.findMany({
    where: {
      departmentId: r.departmentId,
      categoryId: item.categoryId!,
      status: 'AVAILABLE',
      isArchived: false,
      condition: { in: ['NEW', 'GOOD', 'FAIR'] },
    },
    select: { id: true, assetCode: true, name: true, brand: true, model: true, condition: true, location: { select: { name: true } } },
    orderBy: { assetCode: 'asc' },
    take: 200,
  });
}
