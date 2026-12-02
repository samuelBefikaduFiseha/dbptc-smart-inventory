import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { sessionStore } from '../src/session/session.js';
import { DEMO, TestClient } from './helpers.js';

let app: Express;
let admin: TestClient;
let keeper: TestClient;
let head: TestClient; // ICT department head
const ids = { stat: 0, comp: 0, ict: 0, store: 0 };
const tag = () => Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1e4);

interface Notice {
  id: number;
  type: string;
  title: string;
  link: string | null;
  isRead: boolean;
}

const newItem = (overrides: Record<string, unknown> = {}) => ({
  name: `Test Item ${tag()}`,
  categoryId: ids.stat,
  unit: 'Piece',
  minimumQuantity: 5,
  unitCost: '12.50',
  locationId: ids.store,
  openingQuantity: 20,
  ...overrides,
});

async function createItem(overrides: Record<string, unknown> = {}) {
  const res = await keeper.post('/stock-items', newItem(overrides));
  expect(res.status).toBe(201);
  return res.body.data as { id: number; itemCode: string; quantity: number; name: string };
}

const move = (client: TestClient, body: Record<string, unknown>) => client.post('/stock-transactions', body);
const out = (stockItemId: number, quantity: number) => move(keeper, { stockItemId, type: 'STOCK_OUT', quantity, departmentId: ids.ict, reference: 'Test' });

async function notices(client: TestClient, link: string) {
  const res = await client.get('/notifications?pageSize=100');
  return (res.body.data as Notice[]).filter((n) => n.link === link);
}

beforeAll(async () => {
  app = createApp();
  await prisma.user.updateMany({ data: { failedLoginCount: 0, lockedUntil: null } });
  [admin, keeper, head] = [new TestClient(app), new TestClient(app), new TestClient(app)];
  await admin.login(...DEMO.admin);
  await keeper.login(...DEMO.storekeeper);
  await head.login(...DEMO.deptHead);
  ids.stat = (await prisma.category.findUniqueOrThrow({ where: { code: 'STAT' } })).id;
  ids.comp = (await prisma.category.findUniqueOrThrow({ where: { code: 'COMP' } })).id;
  ids.ict = (await prisma.department.findUniqueOrThrow({ where: { code: 'ICT' } })).id;
  ids.store = (await prisma.location.findUniqueOrThrow({ where: { code: 'MAIN-STR' } })).id;
});
afterAll(async () => {
  sessionStore.close();
  await prisma.$disconnect();
});

// ─────────────────────────── Stock ───────────────────────────

describe('stock items and ledger', () => {
  it('creates an item with a generated code and an opening-balance ledger entry', async () => {
    const item = await createItem();
    expect(item.itemCode).toMatch(/^STK-STAT-\d{4}$/);
    expect(item.quantity).toBe(20);
    const ledger = await keeper.get(`/stock-transactions?stockItemId=${item.id}`);
    expect(ledger.body.data).toHaveLength(1);
    expect(ledger.body.data[0]).toMatchObject({ type: 'STOCK_IN', quantity: 20, balanceBefore: 0, balanceAfter: 20, reference: 'Opening balance' });
  });

  it('rejects fixed-asset categories and never lets the balance be edited directly', async () => {
    const res = await keeper.post('/stock-items', newItem({ categoryId: ids.comp }));
    expect(res.status).toBe(422);
    expect(res.body.error.details.fields.categoryId).toMatch(/fixed-asset category/);
    const item = await createItem();
    expect((await keeper.patch(`/stock-items/${item.id}`, { quantity: 999 })).status).toBe(400);
  });

  it('records stock-out with exact balances and refuses to go below zero', async () => {
    const item = await createItem({ openingQuantity: 8 });
    const res = await out(item.id, 3);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ type: 'STOCK_OUT', quantity: 3, balanceBefore: 8, balanceAfter: 5 });
    expect(res.body.data.transactionNumber).toMatch(/^STK-2019-\d{5}$/);

    const tooMany = await out(item.id, 6);
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error.details.fields.quantity).toMatch(/only 5 available/);
    expect((await prisma.stockItem.findUniqueOrThrow({ where: { id: item.id } })).quantity).toBe(5);

    const noDept = await move(keeper, { stockItemId: item.id, type: 'STOCK_OUT', quantity: 1 });
    expect(noDept.status).toBe(400);
    expect(noDept.body.error.details.fields.departmentId).toBeDefined();
  });

  it('prevents negative stock under concurrent stock-outs', async () => {
    const item = await createItem({ openingQuantity: 10, minimumQuantity: 0 });
    const results = await Promise.all(Array.from({ length: 15 }, () => out(item.id, 1)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(10);
    expect(results.filter((r) => r.status === 422)).toHaveLength(5);
    expect((await prisma.stockItem.findUniqueOrThrow({ where: { id: item.id } })).quantity).toBe(0);
    // The ledger is a gap-free chain of balances.
    const ledger = await prisma.stockTransaction.findMany({ where: { stockItemId: item.id }, orderBy: { id: 'asc' } });
    for (let i = 1; i < ledger.length; i++) expect(ledger[i]!.balanceBefore).toBe(ledger[i - 1]!.balanceAfter);
    expect(ledger.at(-1)!.balanceAfter).toBe(0);
  });

  it('requires a reason and the adjust permission for adjustments', async () => {
    const item = await createItem();
    const noReason = await move(keeper, { stockItemId: item.id, type: 'ADJUSTMENT_OUT', quantity: 2 });
    expect(noReason.body.error.details.fields.remarks).toMatch(/reason/);
    const ok = await move(keeper, { stockItemId: item.id, type: 'ADJUSTMENT_OUT', quantity: 2, remarks: 'Physical count: 2 damaged' });
    expect(ok.body.data.balanceAfter).toBe(18);
    expect((await move(head, { stockItemId: item.id, type: 'STOCK_IN', quantity: 1 })).status).toBe(403);
    expect((await head.get('/stock-items')).status).toBe(200); // department heads may view stock
  });

  it('filters by stock level', async () => {
    const item = await createItem({ openingQuantity: 3, minimumQuantity: 5 });
    const low = await keeper.get(`/stock-items?level=low&search=${encodeURIComponent(item.name)}`);
    expect(low.body.data.map((i: { id: number }) => i.id)).toEqual([item.id]);
    expect(low.body.data[0].level).toBe('low');
    expect((await keeper.get(`/stock-items?level=ok&search=${encodeURIComponent(item.name)}`)).body.meta.total).toBe(0);
  });

  it('resolves stock QR tokens and item codes', async () => {
    const item = await prisma.stockItem.findFirstOrThrow({ where: { isActive: true } });
    expect((await head.get(`/stock-items/scan/${item.qrToken}`)).body.data.itemCode).toBe(item.itemCode);
    expect((await head.get(`/stock-items/lookup?code=${item.itemCode.toLowerCase()}`)).body.data.id).toBe(item.id);
  });
});

describe('low-stock notifications', () => {
  it('alerts stock keepers once per level and re-arms after a restock', async () => {
    const item = await createItem({ openingQuantity: 8, minimumQuantity: 5 });
    const link = `/stock/${item.id}`;
    expect(await notices(keeper, link)).toHaveLength(0);

    await out(item.id, 4); // 4 ≤ 5 → low
    let n = await notices(keeper, link);
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ type: 'LOW_STOCK', title: `Low stock: ${item.name}` });

    await out(item.id, 1); // still low → no duplicate
    expect(await notices(keeper, link)).toHaveLength(1);

    await out(item.id, 3); // 0 → out of stock
    n = await notices(keeper, link);
    expect(n.map((x) => x.title)).toContain(`Out of stock: ${item.name}`);
    expect(n).toHaveLength(2);

    await move(keeper, { stockItemId: item.id, type: 'STOCK_IN', quantity: 20, unitCost: 15 });
    await out(item.id, 17); // low again after a restock → new alert
    expect(await notices(keeper, link)).toHaveLength(3);
    // Department heads are not stock keepers.
    expect(await notices(head, link)).toHaveLength(0);
  });
});

describe('notifications API', () => {
  it('counts, marks one and all as read, and keeps notifications private', async () => {
    const item = await createItem({ openingQuantity: 1, minimumQuantity: 5 });
    const [notice] = await notices(keeper, `/stock/${item.id}`);
    expect(notice!.isRead).toBe(false);
    expect((await head.post(`/notifications/${notice!.id}/read`)).status).toBe(404);
    expect((await keeper.post(`/notifications/${notice!.id}/read`)).body.data.isRead).toBe(true);
    await keeper.post('/notifications/read-all');
    expect((await keeper.get('/notifications/unread-count')).body.data.unread).toBe(0);
  });
});

// ─────────────────────────── Requests ───────────────────────────

describe('property requests', () => {
  let paper: { id: number; quantity: number };
  beforeAll(async () => {
    paper = await createItem({ openingQuantity: 50, minimumQuantity: 0, name: `Request Paper ${tag()}` });
  });

  const draft = (quantity = 10) => ({
    purpose: 'Examination materials for Level III students',
    items: [
      { itemType: 'STOCK', stockItemId: paper.id, quantityRequested: quantity },
      { itemType: 'ASSET', categoryId: ids.comp, description: 'Laptop for the instructor', quantityRequested: 1 },
    ],
  });

  it('runs draft → pending → approved (reduced) → partially fulfilled → fulfilled with notifications', async () => {
    // Draft, then edit, then submit.
    const created = await head.post('/requests', draft(5));
    expect(created.status).toBe(201);
    const r = created.body.data;
    expect(r.status).toBe('DRAFT');
    expect(r.requestNumber).toMatch(/^REQ-2019-\d{5}$/);
    expect(r.actions).toEqual(['edit', 'submit', 'cancel']);
    const edited = await head.agent.put(`/api/v1/requests/${r.id}`).set('X-CSRF-Token', head.csrf).send(draft(10));
    expect(edited.body.data.items[0].quantityRequested).toBe(10);
    expect((await admin.get(`/requests/${r.id}`)).status).toBe(404); // drafts stay inside the department

    const submitted = await head.post(`/requests/${r.id}/submit`);
    expect(submitted.body.data.status).toBe('PENDING');
    expect((await notices(admin, `/requests/${r.id}`)).map((x) => x.type)).toEqual(['REQUEST_PENDING']);
    expect((await head.post(`/requests/${r.id}/approve`, { items: [] })).status).toBe(403);

    // Approve with a reduced stock quantity.
    const [stockLine, assetLine] = submitted.body.data.items as { id: number }[];
    const over = await admin.post(`/requests/${r.id}/approve`, { items: [{ id: stockLine!.id, quantityApproved: 11 }, { id: assetLine!.id, quantityApproved: 1 }] });
    expect(over.status).toBe(422);
    const approved = await admin.post(`/requests/${r.id}/approve`, {
      items: [{ id: stockLine!.id, quantityApproved: 8 }, { id: assetLine!.id, quantityApproved: 1 }],
      comment: 'Eight reams are enough for this exam period.',
    });
    expect(approved.body.data.status).toBe('APPROVED');
    expect((await notices(head, `/requests/${r.id}`)).map((x) => x.type)).toContain('REQUEST_APPROVED');
    expect((await notices(keeper, `/requests/${r.id}`))[0]!.title).toMatch(/ready to fulfil/);
    expect((await notices(admin, `/requests/${r.id}`))[0]!.isRead).toBe(true); // the approval task is closed
    const again = await admin.post(`/requests/${r.id}/approve`, { items: [{ id: stockLine!.id, quantityApproved: 8 }, { id: assetLine!.id, quantityApproved: 1 }] });
    expect(again.status).toBe(422);
    expect(again.body.error.message).toMatch(/Only pending requests/);

    // Partial fulfilment of the stock line.
    const tooMuch = await keeper.post(`/requests/${r.id}/fulfill`, { stock: [{ requestItemId: stockLine!.id, quantity: 9 }] });
    expect(tooMuch.status).toBe(422);
    const partial = await keeper.post(`/requests/${r.id}/fulfill`, { stock: [{ requestItemId: stockLine!.id, quantity: 3 }] });
    expect(partial.body.data.status).toBe('PARTIALLY_FULFILLED');
    const tx = await prisma.stockTransaction.findFirstOrThrow({ where: { stockItemId: paper.id, reference: r.requestNumber } });
    expect(tx).toMatchObject({ type: 'STOCK_OUT', quantity: 3, departmentId: ids.ict });
    expect((await head.post(`/requests/${r.id}/cancel`)).status).toBe(422); // partly handed over

    // Fulfil the rest: remaining paper and a laptop registered for ICT.
    const laptop = await keeper.post('/assets', { name: `Request Laptop ${tag()}`, categoryId: ids.comp, departmentId: ids.ict, condition: 'NEW' });
    const candidates = await keeper.get(`/requests/${r.id}/items/${assetLine!.id}/candidates`);
    expect(candidates.body.data.map((a: { id: number }) => a.id)).toContain(laptop.body.data.id);
    const done = await keeper.post(`/requests/${r.id}/fulfill`, {
      stock: [{ requestItemId: stockLine!.id, quantity: 5 }],
      assets: [{ requestItemId: assetLine!.id, assetIds: [laptop.body.data.id] }],
    });
    expect(done.status).toBe(200);
    expect(done.body.data.status).toBe('FULFILLED');
    expect(done.body.data.items.map((i: { quantityFulfilled: number }) => i.quantityFulfilled)).toEqual([8, 1]);
    expect(done.body.data.history.map((h: { toStatus: string }) => h.toStatus)).toEqual(['DRAFT', 'PENDING', 'APPROVED', 'PARTIALLY_FULFILLED', 'FULFILLED']);

    const issued = await prisma.asset.findUniqueOrThrow({ where: { id: laptop.body.data.id } });
    expect(issued.status).toBe('ISSUED');
    const history = (await keeper.get(`/assets/${issued.id}/history`)).body.data as { type: string; detail: string }[];
    expect(history[0]).toMatchObject({ type: 'ISSUED' });
    expect(history[0]!.detail).toContain(r.requestNumber);
    expect((await prisma.stockItem.findUniqueOrThrow({ where: { id: paper.id } })).quantity).toBe(paper.quantity - 8);
    expect((await notices(head, `/requests/${r.id}`)).filter((x) => x.type === 'REQUEST_FULFILLED')).toHaveLength(2);
    expect((await keeper.post(`/requests/${r.id}/fulfill`, { stock: [{ requestItemId: stockLine!.id, quantity: 1 }] })).status).toBe(422);
  });

  it('rolls back the whole fulfilment when stock is insufficient', async () => {
    const scarce = await createItem({ openingQuantity: 2, minimumQuantity: 0 });
    const r = (await head.post('/requests', { purpose: 'Workshop consumables', items: [{ itemType: 'STOCK', stockItemId: scarce.id, quantityRequested: 5 }], submit: true })).body.data;
    await admin.post(`/requests/${r.id}/approve`, { items: [{ id: r.items[0].id, quantityApproved: 5 }] });
    const res = await keeper.post(`/requests/${r.id}/fulfill`, { stock: [{ requestItemId: r.items[0].id, quantity: 5 }] });
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/Only 2/);
    const after = await prisma.propertyRequest.findUniqueOrThrow({ where: { id: r.id }, include: { items: true } });
    expect(after.status).toBe('APPROVED');
    expect(after.items[0]!.quantityFulfilled).toBe(0);
    expect((await prisma.stockItem.findUniqueOrThrow({ where: { id: scarce.id } })).quantity).toBe(2);
  });

  it('lets only one of two simultaneous fulfilments take the remaining quantity', async () => {
    const r = (await head.post('/requests', { purpose: 'Printing', items: [{ itemType: 'STOCK', stockItemId: paper.id, quantityRequested: 4 }], submit: true })).body.data;
    await admin.post(`/requests/${r.id}/approve`, { items: [{ id: r.items[0].id, quantityApproved: 4 }] });
    const body = { stock: [{ requestItemId: r.items[0].id, quantity: 4 }] };
    const results = await Promise.all([keeper.post(`/requests/${r.id}/fulfill`, body), keeper.post(`/requests/${r.id}/fulfill`, body)]);
    expect(results.map((x) => x.status).sort()).toEqual([200, 422]);
    const fulfilments = await prisma.requestFulfillment.count({ where: { requestItem: { requestId: r.id } } });
    expect(fulfilments).toBe(1);
  });

  it('rejects with a reason, cancels, and blocks self-approval', async () => {
    const pending = (await head.post('/requests', { ...draft(2), submit: true })).body.data;
    expect((await admin.post(`/requests/${pending.id}/reject`, {})).status).toBe(400);
    const rejected = await admin.post(`/requests/${pending.id}/reject`, { comment: 'Budget exhausted this quarter' });
    expect(rejected.body.data.status).toBe('REJECTED');
    expect((await notices(head, `/requests/${pending.id}`)).map((x) => x.type)).toContain('REQUEST_REJECTED');

    const other = (await head.post('/requests', { ...draft(2), submit: true })).body.data;
    expect((await head.post(`/requests/${other.id}/cancel`, { comment: 'No longer needed' })).body.data.status).toBe('CANCELLED');

    const own = (await admin.post('/requests', { ...draft(1), submit: true })).body.data;
    const self = await admin.post(`/requests/${own.id}/approve`, { items: own.items.map((i: { id: number }) => ({ id: i.id, quantityApproved: 1 })) });
    expect(self.status).toBe(422);
    expect(self.body.error.message).toMatch(/created yourself/);
    // The ICT head cannot see another department's request.
    expect((await head.get(`/requests/${own.id}`)).status).toBe(404);
  });

  it('blocks deactivating a stock item that is part of an open request', async () => {
    const item = await createItem();
    await head.post('/requests', { purpose: 'Open request', items: [{ itemType: 'STOCK', stockItemId: item.id, quantityRequested: 1 }], submit: true });
    const res = await keeper.post(`/stock-items/${item.id}/deactivate`);
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/open request/);
  });
});
