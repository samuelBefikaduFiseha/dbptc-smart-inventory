import { Router, type Request } from 'express';
import { z } from 'zod';
import { currentUser, requirePermission } from '../../middleware/auth.js';
import { parse } from '../../middleware/error-handler.js';
import { created, ok } from '../../lib/http.js';
import { logActivity } from '../../lib/activity.js';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { getSettings } from '../settings/settings.service.js';
import { labelsPdf, qrPng, qrSvg, scanUrl } from '../assets/qr.js';
import { QR_TOKEN } from '../assets/assets.service.js';
import * as service from './stock.service.js';

const idParam = (req: Request) => parse(z.coerce.number().int().positive(), req.params.id);
const TYPE_LABEL = { STOCK_IN: 'stock-in', STOCK_OUT: 'stock-out', ADJUSTMENT_IN: 'adjustment (+)', ADJUSTMENT_OUT: 'adjustment (−)' } as const;

// ─────────────────────────── /stock-items ───────────────────────────

export const stockItemsRouter = Router();

stockItemsRouter.get('/', requirePermission('stock.view'), async (req, res) => {
  const { rows, meta } = await service.listItems(currentUser(req), parse(service.ListStockQuery, req.query));
  ok(res, rows, meta);
});

/** Active items for request and transaction forms, with their current balance. */
stockItemsRouter.get('/options', requirePermission('stock.view'), async (_req, res) => {
  const items = await prisma.stockItem.findMany({
    where: { isActive: true },
    select: { id: true, itemCode: true, name: true, unit: true, quantity: true, minimumQuantity: true },
    orderBy: { name: 'asc' },
    take: 1000,
  });
  ok(res, items.map((i) => ({ ...i, label: `${i.name} (${i.itemCode})`, isActive: true })));
});

stockItemsRouter.post('/', requirePermission('stock.manage'), async (req, res) => {
  const user = currentUser(req);
  const item = await service.createItem(user, parse(service.CreateStockItemSchema, req.body));
  await logActivity(req, {
    action: 'CREATED',
    entityType: 'StockItem',
    entityId: item.id,
    description: `${user.username} created stock item ${item.itemCode} (${item.name}) with ${item.quantity} ${item.unit}`,
  });
  created(res, service.presentItem(item, user));
});

const scanResult = async (where: { qrToken: string } | { itemCode: string }) => {
  const item = await prisma.stockItem.findUnique({ where: where as never, include: service.stockInclude });
  if (!item) {
    throw new AppError(404, 'NOT_FOUND', 'qrToken' in where ? 'This QR code is not registered in the inventory.' : `No stock item has the code ${where.itemCode}.`);
  }
  return item;
};

/** Scanned stock label → live balance. */
stockItemsRouter.get('/scan/:token', requirePermission('assets.scan'), async (req, res) => {
  const token = String(req.params.token);
  if (!QR_TOKEN.test(token)) throw new AppError(404, 'NOT_FOUND', 'This is not a valid inventory QR code.');
  const user = currentUser(req);
  ok(res, service.presentItem(await scanResult({ qrToken: token }), user));
});

stockItemsRouter.get('/lookup', requirePermission('assets.scan'), async (req, res) => {
  const { code } = parse(z.object({ code: z.string().trim().toUpperCase().min(3, 'Enter an item code').max(40) }), req.query);
  ok(res, service.presentItem(await scanResult({ itemCode: code }), currentUser(req)));
});

stockItemsRouter.post('/labels', requirePermission('stock.manage'), async (req, res) => {
  const { stockItemIds } = parse(z.object({ stockItemIds: z.array(z.coerce.number().int().positive()).min(1, 'Select at least one item').max(500) }), req.body);
  const items = await prisma.stockItem.findMany({ where: { id: { in: stockItemIds } }, orderBy: { itemCode: 'asc' } });
  if (items.length !== new Set(stockItemIds).size) throw AppError.notFound('One or more stock items');
  const pdf = await labelsPdf(await getSettings(), items.map((i) => ({ code: i.itemCode, name: i.name, qrToken: i.qrToken })), 'stock');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="stock-labels-${new Date().toISOString().slice(0, 10)}.pdf"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
});

stockItemsRouter.get('/:id', requirePermission('stock.view'), async (req, res) => {
  const user = currentUser(req);
  ok(res, service.presentItem(await service.getItem(idParam(req)), user));
});

stockItemsRouter.patch('/:id', requirePermission('stock.manage'), async (req, res) => {
  const user = currentUser(req);
  const input = parse(service.UpdateStockItemSchema, req.body);
  const item = await service.updateItem(idParam(req), input);
  await logActivity(req, {
    action: 'UPDATED',
    entityType: 'StockItem',
    entityId: item.id,
    description: `${user.username} updated stock item ${item.itemCode}: ${Object.keys(input).join(', ')}`,
  });
  ok(res, service.presentItem(item, user));
});

for (const action of ['activate', 'deactivate'] as const) {
  stockItemsRouter.post(`/:id/${action}`, requirePermission('stock.manage'), async (req, res) => {
    const user = currentUser(req);
    const item = await service.setItemActive(idParam(req), action === 'activate');
    await logActivity(req, {
      action: action === 'activate' ? 'ACTIVATED' : 'DEACTIVATED',
      entityType: 'StockItem',
      entityId: item.id,
      description: `${user.username} ${action}d stock item ${item.itemCode}`,
    });
    ok(res, service.presentItem(item, user));
  });
}

stockItemsRouter.get('/:id/qr', requirePermission('stock.manage'), async (req, res) => {
  const { format, download } = parse(z.object({ format: z.enum(['png', 'svg']).default('png'), download: z.enum(['0', '1']).default('0') }), req.query);
  const item = await service.getItem(idParam(req));
  const url = scanUrl(await getSettings(), item.qrToken, 'stock');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('Content-Disposition', `${download === '1' ? 'attachment' : 'inline'}; filename="${item.itemCode}-qr.${format}"`);
  if (format === 'svg') res.type('image/svg+xml').send(await qrSvg(url));
  else res.type('image/png').send(await qrPng(url));
});

// ─────────────────────────── /stock-transactions ───────────────────────────

export const stockTransactionsRouter = Router();

stockTransactionsRouter.get('/', requirePermission('stock.view'), async (req, res) => {
  const { rows, meta } = await service.listTransactions(parse(service.ListTransactionsQuery, req.query));
  ok(res, rows, meta);
});

/** Stock-in / stock-out need stock.transact; adjustments need stock.adjust and a reason. */
stockTransactionsRouter.post('/', requirePermission('stock.transact', 'stock.adjust'), async (req, res) => {
  const user = currentUser(req);
  const { transaction, item } = await service.recordTransaction(user, parse(service.TransactionSchema, req.body));
  await logActivity(req, {
    action: transaction.type,
    entityType: 'StockItem',
    entityId: item.id,
    description: `${user.username} recorded ${TYPE_LABEL[transaction.type]} ${transaction.transactionNumber}: ${transaction.quantity} ${item.unit} of ${item.itemCode} (balance ${transaction.balanceBefore} → ${transaction.balanceAfter})`,
  });
  created(res, transaction);
});
