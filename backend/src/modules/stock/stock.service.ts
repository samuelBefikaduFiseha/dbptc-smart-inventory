import { z } from 'zod';
import { Prisma, StockTransactionType } from '@prisma/client';
import { prisma, type Tx } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { pageArgs, pageMeta, paginationQuery } from '../../lib/pagination.js';
import { generateQrToken } from '../../lib/tokens.js';
import { nextDocumentNumber, nextSequence, pad } from '../../lib/sequence.js';
import { optionalId, optionalText, requiredText } from '../../lib/reference-router.js';
import { hasPermission, type AuthUser } from '../../middleware/auth.js';
import { getSettings } from '../settings/settings.service.js';
import { stockLevel, syncLowStockAlert } from '../notifications/notifications.service.js';

// ─────────────────────────── Shapes ───────────────────────────

export const stockInclude = {
  category: { select: { id: true, code: true, name: true } },
  supplier: { select: { id: true, code: true, name: true } },
  location: { select: { id: true, code: true, name: true } },
} satisfies Prisma.StockItemInclude;

type StockRow = Prisma.StockItemGetPayload<{ include: typeof stockInclude }>;

export function presentItem(item: StockRow, user: AuthUser) {
  const { qrToken, ...rest } = item;
  return { ...rest, level: stockLevel(item), qrToken: hasPermission(user, 'stock.manage') ? qrToken : undefined };
}

export const transactionInclude = {
  stockItem: { select: { id: true, itemCode: true, name: true, unit: true } },
  department: { select: { id: true, code: true, name: true } },
  performedBy: { select: { id: true, username: true, fullName: true } },
  fulfillment: { select: { requestItem: { select: { request: { select: { id: true, requestNumber: true } } } } } },
} satisfies Prisma.StockTransactionInclude;

// ─────────────────────────── Validation ───────────────────────────

const id = z.coerce.number().int().positive();
const wholeQuantity = (label: string, max = 1_000_000) =>
  z.coerce.number(`Enter the ${label}`).int(`Use a whole number`).min(0, 'Cannot be negative').max(max, 'Too large');
const money = z.coerce
  .number('Enter an amount in birr')
  .min(0, 'Cannot be negative')
  .max(999_999_999_999.99, 'Too large')
  .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, 'Use at most two decimal places');

const editable = {
  name: requiredText(160, 'Item name'),
  categoryId: id,
  unit: requiredText(30, 'Unit of measurement'),
  minimumQuantity: wholeQuantity('minimum stock level'),
  unitCost: money,
  supplierId: optionalId,
  locationId: optionalId,
  description: optionalText(2000),
};

export const CreateStockItemSchema = z
  .object({ ...editable, minimumQuantity: editable.minimumQuantity.default(0), unitCost: money.default(0), openingQuantity: wholeQuantity('opening quantity').default(0) })
  .strict();
/** The balance is never edited directly: it changes only through ledger transactions. */
export const UpdateStockItemSchema = z.object(editable).partial().strict();

export const ListStockQuery = z.object({
  ...paginationQuery,
  sortBy: z.enum(['itemCode', 'name', 'quantity', 'unitCost', 'createdAt']).default('name'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
  categoryId: z.coerce.number().int().positive().optional(),
  locationId: z.coerce.number().int().positive().optional(),
  level: z.enum(['low', 'out', 'ok', 'attention']).optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export const TransactionSchema = z
  .object({
    stockItemId: id,
    type: z.enum(StockTransactionType),
    quantity: z.coerce.number('Enter the quantity').int('Use a whole number').min(1, 'Must be at least 1').max(1_000_000, 'Too large'),
    unitCost: money.optional(),
    reference: optionalText(120),
    remarks: optionalText(255),
    departmentId: optionalId,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.type.startsWith('ADJUSTMENT') && !v.remarks) {
      ctx.addIssue({ code: 'custom', path: ['remarks'], message: 'Give the reason for the adjustment (e.g. count correction, damage, expiry)' });
    }
    if (v.type === 'STOCK_OUT' && !v.departmentId) {
      ctx.addIssue({ code: 'custom', path: ['departmentId'], message: 'Choose the department receiving the items' });
    }
  });
export type TransactionInput = z.infer<typeof TransactionSchema>;

export const ListTransactionsQuery = z.object({
  ...paginationQuery,
  stockItemId: z.coerce.number().int().positive().optional(),
  departmentId: z.coerce.number().int().positive().optional(),
  type: z.enum(StockTransactionType).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

// ─────────────────────────── Stock items ───────────────────────────

export function buildItemWhere(q: Partial<z.infer<typeof ListStockQuery>>): Prisma.StockItemWhereInput {
  const min = prisma.stockItem.fields.minimumQuantity;
  const and: Prisma.StockItemWhereInput[] = [];
  if (q.search) and.push({ OR: [{ itemCode: { contains: q.search } }, { name: { contains: q.search } }, { description: { contains: q.search } }] });
  if (q.categoryId) and.push({ categoryId: q.categoryId });
  if (q.locationId) and.push({ locationId: q.locationId });
  if (q.status) and.push({ isActive: q.status === 'active' });
  if (q.level === 'out') and.push({ quantity: 0 });
  if (q.level === 'low') and.push({ quantity: { gt: 0, lte: min } });
  if (q.level === 'attention') and.push({ quantity: { lte: min } });
  if (q.level === 'ok') and.push({ quantity: { gt: min } }, { quantity: { gt: 0 } });
  return { AND: and };
}

export async function listItems(user: AuthUser, q: z.infer<typeof ListStockQuery>) {
  const where = buildItemWhere(q);
  const [rows, total] = await prisma.$transaction([
    prisma.stockItem.findMany({ where, include: stockInclude, orderBy: [{ [q.sortBy]: q.sortDir }, { id: 'asc' }], ...pageArgs(q.page, q.pageSize) }),
    prisma.stockItem.count({ where }),
  ]);
  return { rows: rows.map((r) => presentItem(r, user)), meta: pageMeta(q.page, q.pageSize, total) };
}

export async function getItem(itemId: number, db: Tx = prisma) {
  const item = await db.stockItem.findUnique({ where: { id: itemId }, include: stockInclude });
  if (!item) throw AppError.notFound('Stock item');
  return item;
}

async function validateRefs(tx: Tx, input: { categoryId?: number; supplierId?: number | null; locationId?: number | null }, current?: StockRow) {
  const fields: Record<string, string> = {};
  if (input.categoryId !== undefined && input.categoryId !== current?.categoryId) {
    const c = await tx.category.findUnique({ where: { id: input.categoryId } });
    if (!c || !c.isActive) fields.categoryId = 'Choose an active category';
    else if (c.kind !== 'STOCK') fields.categoryId = 'This is a fixed-asset category; choose a stock category';
  }
  if (input.supplierId && input.supplierId !== current?.supplierId) {
    const s = await tx.supplier.findUnique({ where: { id: input.supplierId } });
    if (!s || !s.isActive) fields.supplierId = 'Choose an active supplier';
  }
  if (input.locationId && input.locationId !== current?.locationId) {
    const l = await tx.location.findUnique({ where: { id: input.locationId } });
    if (!l || !l.isActive) fields.locationId = 'Choose an active location';
  }
  if (Object.keys(fields).length) throw AppError.rule('Please correct the highlighted fields.', { fields });
}

/** STK-<category>-NNNN from a counter; codes already taken (e.g. imported records) are skipped. */
async function nextItemCode(tx: Tx, categoryCode: string) {
  for (let i = 0; i < 1000; i++) {
    const code = `STK-${categoryCode}-${pad(await nextSequence(tx, `stock:${categoryCode}`))}`;
    if (!(await tx.stockItem.findUnique({ where: { itemCode: code }, select: { id: true } }))) return code;
  }
  throw new Error('Could not allocate a stock item code');
}

export async function createItem(user: AuthUser, input: z.infer<typeof CreateStockItemSchema>) {
  const { openingQuantity, ...data } = input;
  const year = (await getSettings()).academicYear.ethiopian;
  return prisma.$transaction(async (tx) => {
    await validateRefs(tx, data);
    const category = await tx.category.findUniqueOrThrow({ where: { id: data.categoryId } });
    const item = await tx.stockItem.create({
      data: { ...data, itemCode: await nextItemCode(tx, category.code), qrToken: generateQrToken(), quantity: 0 },
    });
    if (openingQuantity > 0) {
      await applyStockChange(tx, user.id, year, {
        stockItemId: item.id,
        type: 'STOCK_IN',
        quantity: openingQuantity,
        unitCost: data.unitCost,
        reference: 'Opening balance',
        remarks: null,
        departmentId: null,
      });
    } else {
      await syncLowStockAlert(tx, item);
    }
    return getItem(item.id, tx);
  });
}

export async function updateItem(itemId: number, input: z.infer<typeof UpdateStockItemSchema>) {
  return prisma.$transaction(async (tx) => {
    const current = await getItem(itemId, tx);
    await validateRefs(tx, input, current);
    const item = await tx.stockItem.update({ where: { id: itemId }, data: input, include: stockInclude });
    if (input.minimumQuantity !== undefined) await syncLowStockAlert(tx, item);
    return item;
  });
}

export async function setItemActive(itemId: number, active: boolean) {
  return prisma.$transaction(async (tx) => {
    const current = await getItem(itemId, tx);
    if (current.isActive === active) throw AppError.rule(active ? 'This item is already active.' : 'This item is already inactive.');
    if (!active) {
      const open = await tx.requestItem.count({
        where: { stockItemId: itemId, request: { status: { in: ['PENDING', 'APPROVED', 'PARTIALLY_FULFILLED'] } } },
      });
      if (open) throw AppError.rule(`This item is part of ${open} open request${open === 1 ? '' : 's'}. Finish or cancel them first.`);
    }
    const item = await tx.stockItem.update({ where: { id: itemId }, data: { isActive: active }, include: stockInclude });
    await syncLowStockAlert(tx, item);
    return item;
  });
}

// ─────────────────────────── Ledger ───────────────────────────

const INCREASES: StockTransactionType[] = ['STOCK_IN', 'ADJUSTMENT_IN'];

/**
 * The only way a stock balance changes. The item row is locked (SELECT … FOR UPDATE)
 * for the rest of the transaction, so concurrent movements are applied one after
 * another, the recorded before/after balances are exact, and the balance can never
 * go below zero (also guarded by a CHECK constraint).
 */
export async function applyStockChange(tx: Tx, userId: number, year: string, input: Omit<TransactionInput, 'unitCost'> & { unitCost?: number | null }) {
  const locked = await tx.$queryRaw<{ quantity: number }[]>`SELECT quantity FROM stock_items WHERE id = ${input.stockItemId} FOR UPDATE`;
  if (!locked[0]) throw AppError.notFound('Stock item');
  const item = await tx.stockItem.findUniqueOrThrow({ where: { id: input.stockItemId } });
  if (!item.isActive) throw AppError.rule(`${item.itemCode} is inactive. Activate it before recording movements.`);

  const before = Number(locked[0].quantity);
  const increase = INCREASES.includes(input.type);
  const after = increase ? before + input.quantity : before - input.quantity;
  if (after < 0) {
    throw AppError.rule(`Only ${before} ${item.unit} of ${item.name} in stock.`, {
      fields: { quantity: `Cannot remove ${input.quantity}; only ${before} available` },
      available: before,
    });
  }
  if (input.departmentId) {
    const d = await tx.department.findUnique({ where: { id: input.departmentId } });
    if (!d || !d.isActive) throw AppError.rule('Please correct the highlighted fields.', { fields: { departmentId: 'Choose an active department' } });
  }

  const updated = await tx.stockItem.update({
    where: { id: item.id },
    // A purchase records the latest unit cost of the item.
    data: { quantity: after, ...(input.type === 'STOCK_IN' && input.unitCost != null ? { unitCost: input.unitCost } : {}) },
  });
  const transaction = await tx.stockTransaction.create({
    data: {
      transactionNumber: await nextDocumentNumber(tx, 'STK', year),
      stockItemId: item.id,
      type: input.type,
      quantity: input.quantity,
      balanceBefore: before,
      balanceAfter: after,
      unitCost: input.unitCost ?? item.unitCost,
      reference: input.reference ?? null,
      remarks: input.remarks ?? null,
      departmentId: input.departmentId ?? null,
      performedById: userId,
    },
    include: transactionInclude,
  });
  await syncLowStockAlert(tx, updated);
  return { transaction, item: updated };
}

export async function recordTransaction(user: AuthUser, input: TransactionInput) {
  const needed = input.type.startsWith('ADJUSTMENT') ? 'stock.adjust' : 'stock.transact';
  if (!hasPermission(user, needed)) throw AppError.forbidden();
  const year = (await getSettings()).academicYear.ethiopian;
  return prisma.$transaction((tx) => applyStockChange(tx, user.id, year, input));
}

export function buildTransactionWhere(q: Partial<z.infer<typeof ListTransactionsQuery>>): Prisma.StockTransactionWhereInput {
  const and: Prisma.StockTransactionWhereInput[] = [];
  if (q.search) {
    and.push({
      OR: [
        { transactionNumber: { contains: q.search } },
        { reference: { contains: q.search } },
        { stockItem: { name: { contains: q.search } } },
        { stockItem: { itemCode: { contains: q.search } } },
      ],
    });
  }
  if (q.stockItemId) and.push({ stockItemId: q.stockItemId });
  if (q.departmentId) and.push({ departmentId: q.departmentId });
  if (q.type) and.push({ type: q.type });
  if (q.from) and.push({ transactionDate: { gte: new Date(`${q.from}T00:00:00.000+03:00`) } });
  if (q.to) and.push({ transactionDate: { lte: new Date(`${q.to}T23:59:59.999+03:00`) } });
  return { AND: and };
}

export async function listTransactions(q: z.infer<typeof ListTransactionsQuery>) {
  const where = buildTransactionWhere(q);
  const [rows, total] = await prisma.$transaction([
    prisma.stockTransaction.findMany({
      where,
      include: transactionInclude,
      orderBy: [{ transactionDate: q.sortDir }, { id: q.sortDir }],
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.stockTransaction.count({ where }),
  ]);
  return { rows, meta: pageMeta(q.page, q.pageSize, total) };
}
