import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { sessionStore } from '../src/session/session.js';
import { sweepOverdueReturns } from '../src/modules/operations/assignments.service.js';
import { DEMO, TestClient } from './helpers.js';

let app: Express;
let admin: TestClient;
let keeper: TestClient;
let head: TestClient; // ICT department head
let auditor: TestClient;
const ids = { comp: 0, ict: 0, eet: 0, ictLab: 0, eetWs: 0, ictStaff: 0, eetStaff: 0, headUser: 0 };
const tag = () => Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1e4);
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Africa/Addis_Ababa' });

interface AssetRow {
  id: number;
  assetCode: string;
  status: string;
  condition: string;
  departmentId: number;
  custodianId: number | null;
  locationId: number | null;
}

async function newAsset(overrides: Record<string, unknown> = {}) {
  const res = await keeper.post('/assets', { name: `Ops Laptop ${tag()}`, categoryId: ids.comp, departmentId: ids.ict, locationId: ids.ictLab, condition: 'GOOD', ...overrides });
  expect(res.status).toBe(201);
  return res.body.data as AssetRow;
}
const assetNow = (id: number) => prisma.asset.findUniqueOrThrow({ where: { id } });

beforeAll(async () => {
  app = createApp();
  await prisma.user.updateMany({ data: { failedLoginCount: 0, lockedUntil: null } });
  [admin, keeper, head, auditor] = [new TestClient(app), new TestClient(app), new TestClient(app), new TestClient(app)];
  await admin.login(...DEMO.admin);
  await keeper.login(...DEMO.storekeeper);
  await head.login(...DEMO.deptHead);
  await auditor.login(...DEMO.auditor);
  ids.comp = (await prisma.category.findUniqueOrThrow({ where: { code: 'COMP' } })).id;
  ids.ict = (await prisma.department.findUniqueOrThrow({ where: { code: 'ICT' } })).id;
  ids.eet = (await prisma.department.findUniqueOrThrow({ where: { code: 'EET' } })).id;
  ids.ictLab = (await prisma.location.findUniqueOrThrow({ where: { code: 'ICT-LAB1' } })).id;
  ids.eetWs = (await prisma.location.findUniqueOrThrow({ where: { code: 'EET-WS1' } })).id;
  ids.ictStaff = (await prisma.staff.findFirstOrThrow({ where: { departmentId: ids.ict, isActive: true } })).id;
  ids.eetStaff = (await prisma.staff.findFirstOrThrow({ where: { departmentId: ids.eet, isActive: true } })).id;
  ids.headUser = (await prisma.user.findUniqueOrThrow({ where: { username: 'depthead.ict' } })).id;
});

afterAll(async () => {
  sessionStore.close();
  await prisma.$disconnect();
});

describe('issuance and returns', () => {
  it('issues to a staff member, updating status and custodian together, and prints a receipt', async () => {
    const a = await newAsset();
    const res = await keeper.post(`/assets/${a.id}/issue`, { staffId: ids.ictStaff, expectedReturnAt: day(30), purpose: 'Lab teaching' });
    expect(res.status).toBe(201);
    const issued = res.body.data;
    expect(issued.assignmentNumber).toMatch(/^ISS-\d{4}-\d{5}$/);
    expect(issued.status).toBe('ACTIVE');
    expect(issued.conditionAtIssue).toBe('GOOD');
    expect(issued.overdue).toBe(false);
    const now = await assetNow(a.id);
    expect(now.status).toBe('ISSUED');
    expect(now.custodianId).toBe(ids.ictStaff);

    const pdf = await keeper.get(`/assignments/${issued.id}/receipt`).buffer(true);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(Buffer.from(pdf.body).subarray(0, 5).toString()).toBe('%PDF-');

    // The asset history shows the issue.
    const history = await keeper.get(`/assets/${a.id}/history`);
    expect(JSON.stringify(history.body.data)).toContain(issued.assignmentNumber);
  });

  it('prevents a second active assignment, also when two issues race', async () => {
    const a = await newAsset();
    const [r1, r2] = await Promise.all([keeper.post(`/assets/${a.id}/issue`, {}), keeper.post(`/assets/${a.id}/issue`, {})]);
    expect([r1.status, r2.status].sort()).toEqual([201, 422]);
    expect(await prisma.assetAssignment.count({ where: { assetId: a.id, status: 'ACTIVE' } })).toBe(1);
    const again = await keeper.post(`/assets/${a.id}/issue`, {});
    expect(again.status).toBe(422);
    expect(again.body.error.message).toMatch(/not available/);
  });

  it('validates issue input: staff from another department, past return date, damaged property, permissions', async () => {
    const a = await newAsset();
    expect((await keeper.post(`/assets/${a.id}/issue`, { staffId: ids.eetStaff })).body.error.message).toMatch(/not a member of the receiving department/);
    const past = await keeper.post(`/assets/${a.id}/issue`, { expectedReturnAt: day(-2) });
    expect(past.status).toBe(422);
    expect(past.body.error.details.fields.expectedReturnAt).toMatch(/past/);
    expect((await head.post(`/assets/${a.id}/issue`, {})).status).toBe(403);
    const damaged = await newAsset({ condition: 'DAMAGED' });
    expect((await keeper.post(`/assets/${damaged.id}/issue`, {})).body.error.message).toMatch(/damaged and cannot be issued/);
  });

  it('department head requests a return once; the store is notified; return closes the assignment and prints a receipt', async () => {
    const a = await newAsset();
    const issued = (await keeper.post(`/assets/${a.id}/issue`, { staffId: ids.ictStaff })).body.data;

    const req1 = await head.post(`/assignments/${issued.id}/request-return`, { note: 'Staff member is leaving' });
    expect(req1.status).toBe(200);
    expect(req1.body.data.returnRequestedAt).not.toBeNull();
    expect((await head.post(`/assignments/${issued.id}/request-return`, {})).status).toBe(422);
    const keeperId = (await prisma.user.findUniqueOrThrow({ where: { username: 'storekeeper' } })).id;
    expect(await prisma.notification.count({ where: { userId: keeperId, dedupeKey: `return-request:${issued.id}` } })).toBe(1);
    const requested = await keeper.get('/assignments?returnRequested=true&pageSize=100');
    expect(requested.body.data.map((x: { id: number }) => x.id)).toContain(issued.id);

    // Damage needs a description.
    const missing = await keeper.post(`/assets/${a.id}/return`, { condition: 'DAMAGED' });
    expect(missing.status).toBe(400);
    const ret = await keeper.post(`/assets/${a.id}/return`, { condition: 'FAIR', remarks: 'Scratched lid' });
    expect(ret.status).toBe(201);
    expect(ret.body.data.returnNumber).toMatch(/^RET-\d{4}-\d{5}$/);
    const now = await assetNow(a.id);
    expect(now).toMatchObject({ status: 'AVAILABLE', condition: 'FAIR', custodianId: null });
    const closed = await prisma.assetAssignment.findUniqueOrThrow({ where: { id: issued.id } });
    expect(closed).toMatchObject({ status: 'RETURNED', activeAssetId: null });
    // The open return request is closed for the store, and its key released.
    expect(await prisma.notification.count({ where: { dedupeKey: `return-request:${issued.id}` } })).toBe(0);

    const pdf = await keeper.get(`/returns/${ret.body.data.id}/receipt`).buffer(true);
    expect(pdf.status).toBe(200);
    expect(Buffer.from(pdf.body).subarray(0, 5).toString()).toBe('%PDF-');
    // Nothing left to return.
    expect((await keeper.post(`/assets/${a.id}/return`, { condition: 'GOOD' })).status).toBe(422);
    // It can be issued again.
    expect((await keeper.post(`/assets/${a.id}/issue`, {})).status).toBe(201);
  });

  it('a damaged return can go straight to maintenance', async () => {
    const a = await newAsset();
    await keeper.post(`/assets/${a.id}/issue`, {});
    const ret = await keeper.post(`/assets/${a.id}/return`, { condition: 'DAMAGED', damageDescription: 'Screen cracked', sendToMaintenance: true });
    expect(ret.status).toBe(201);
    expect(ret.body.data.maintenanceId).toBeGreaterThan(0);
    expect((await assetNow(a.id)).status).toBe('UNDER_MAINTENANCE');
    // Under maintenance it cannot be issued.
    expect((await keeper.post(`/assets/${a.id}/issue`, {})).body.error.message).toMatch(/not available/);
  });

  it('department heads see only their department’s issue records; others are 404', async () => {
    const eetAsset = await newAsset({ departmentId: ids.eet, locationId: ids.eetWs });
    const issued = (await keeper.post(`/assets/${eetAsset.id}/issue`, {})).body.data;
    expect((await head.get(`/assignments/${issued.id}`)).status).toBe(404);
    expect((await head.post(`/assignments/${issued.id}/request-return`, {})).status).toBe(404);
    const list = await head.get('/assignments?pageSize=100');
    expect(list.status).toBe(200);
    expect(list.body.data.every((x: { department: { id: number } }) => x.department.id === ids.ict)).toBe(true);
  });

  it('overdue returns notify the store and the department exactly once', async () => {
    const a = await newAsset();
    const issued = (await keeper.post(`/assets/${a.id}/issue`, { staffId: ids.ictStaff })).body.data;
    await prisma.assetAssignment.update({ where: { id: issued.id }, data: { expectedReturnAt: new Date(Date.now() - 86_400_000) } });
    expect((await keeper.get('/assignments?overdue=true&pageSize=100')).body.data.map((x: { id: number }) => x.id)).toContain(issued.id);

    await sweepOverdueReturns();
    await sweepOverdueReturns();
    const notes = await prisma.notification.findMany({ where: { dedupeKey: `overdue:${issued.id}` } });
    const keeperId = (await prisma.user.findUniqueOrThrow({ where: { username: 'storekeeper' } })).id;
    expect(notes.filter((n) => n.userId === keeperId)).toHaveLength(1);
    expect(notes.filter((n) => n.userId === ids.headUser)).toHaveLength(1);
    expect(notes[0]!.type).toBe('OVERDUE_RETURN');
    expect((await prisma.assetAssignment.findUniqueOrThrow({ where: { id: issued.id } })).overdueNotifiedAt).not.toBeNull();
  });
});

describe('transfers', () => {
  it('moves an available asset to another department and location, keeping its code and recording history', async () => {
    const a = await newAsset();
    const res = await keeper.post(`/assets/${a.id}/transfer`, { toDepartmentId: ids.eet, toLocationId: ids.eetWs, reason: 'Needed for the EET workshop' });
    expect(res.status).toBe(201);
    const t = res.body.data;
    expect(t.transferNumber).toMatch(/^TRF-\d{4}-\d{5}$/);
    expect(t).toMatchObject({ fromDepartment: { id: ids.ict }, toDepartment: { id: ids.eet }, fromLocation: { id: ids.ictLab }, toLocation: { id: ids.eetWs }, status: 'COMPLETED' });
    const now = await assetNow(a.id);
    expect(now).toMatchObject({ departmentId: ids.eet, locationId: ids.eetWs, assetCode: a.assetCode });
    const list = await keeper.get(`/transfers?assetId=${a.id}`);
    expect(list.body.data).toHaveLength(1);
    // The ICT head can still see the transfer out of their department, but no longer the asset.
    expect((await head.get(`/transfers?assetId=${a.id}`)).body.data).toHaveLength(1);
    expect((await head.get(`/assets/${a.id}`)).status).toBe(404);
  });

  it('refuses invalid transfers', async () => {
    const a = await newAsset();
    const wrongLoc = await keeper.post(`/assets/${a.id}/transfer`, { toDepartmentId: ids.eet, toLocationId: ids.ictLab, reason: 'x' });
    expect(wrongLoc.body.error.details.fields.toLocationId).toMatch(/another department/);
    const custodian = await keeper.post(`/assets/${a.id}/transfer`, { toDepartmentId: ids.ict, toCustodianId: ids.ictStaff, reason: 'x' });
    expect(custodian.body.error.details.fields.toCustodianId).toMatch(/issue it/);
    const nothing = await keeper.post(`/assets/${a.id}/transfer`, { toDepartmentId: ids.ict, toLocationId: ids.ictLab, reason: 'x' });
    expect(nothing.body.error.message).toMatch(/Nothing would change/);
    expect((await keeper.post(`/assets/${a.id}/transfer`, { toDepartmentId: ids.eet })).status).toBe(400);
    expect((await head.post(`/assets/${a.id}/transfer`, { toDepartmentId: ids.eet, reason: 'x' })).status).toBe(403);

    await keeper.post(`/assets/${a.id}/issue`, { staffId: ids.ictStaff });
    const issued = await keeper.post(`/assets/${a.id}/transfer`, { toDepartmentId: ids.eet, reason: 'x' });
    expect(issued.body.error.message).toMatch(/Receive it back/);
    // An issued asset may still move to another room of the same department.
    const ictLab2 = (await prisma.location.findUniqueOrThrow({ where: { code: 'ICT-LAB2' } })).id;
    const moved = await keeper.post(`/assets/${a.id}/transfer`, { toDepartmentId: ids.ict, toLocationId: ictLab2, toCustodianId: ids.ictStaff, reason: 'Room change' });
    expect(moved.status).toBe(201);
    expect((await assetNow(a.id)).status).toBe('ISSUED');
  });
});

describe('maintenance', () => {
  it('reports, starts and completes maintenance; status is restored and condition updated; the department is told', async () => {
    const a = await newAsset();
    const rep = await keeper.post('/maintenance', { assetId: a.id, problem: 'Does not power on' });
    expect(rep.status).toBe(201);
    const m = rep.body.data;
    expect(m.maintenanceNumber).toMatch(/^MNT-\d{4}-\d{5}$/);
    expect((await assetNow(a.id)).status).toBe('UNDER_MAINTENANCE');
    expect((await keeper.post('/maintenance', { assetId: a.id, problem: 'again' })).body.error.message).toMatch(/already under maintenance/);
    expect((await keeper.post(`/assets/${a.id}/issue`, {})).status).toBe(422);

    expect((await keeper.patch(`/maintenance/${m.id}`, { status: 'IN_PROGRESS', technician: 'Ato Kebede' })).status).toBe(200);
    expect((await keeper.patch(`/maintenance/${m.id}`, { status: 'COMPLETED' })).status).toBe(400); // final condition required
    const done = await keeper.patch(`/maintenance/${m.id}`, { status: 'COMPLETED', finalCondition: 'GOOD', cost: 1250.5 });
    expect(done.status).toBe(200);
    expect(done.body.data).toMatchObject({ status: 'COMPLETED', finalCondition: 'GOOD', cost: '1250.5' });
    expect(await assetNow(a.id)).toMatchObject({ status: 'AVAILABLE', condition: 'GOOD' });
    expect((await keeper.patch(`/maintenance/${m.id}`, { remarks: 'late note' })).status).toBe(422); // closed
    const told = await prisma.notification.count({ where: { userId: ids.headUser, type: 'MAINTENANCE_UPDATE', link: `/assets/${a.id}` } });
    expect(told).toBeGreaterThanOrEqual(2);
  });

  it('issued property must be returned before maintenance; the department head may view but not manage', async () => {
    const a = await newAsset();
    await keeper.post(`/assets/${a.id}/issue`, {});
    expect((await keeper.post('/maintenance', { assetId: a.id, problem: 'x' })).body.error.message).toMatch(/Receive it back/);
    expect((await head.post('/maintenance', { assetId: a.id, problem: 'x' })).status).toBe(403);
    expect((await head.get('/maintenance')).status).toBe(200);
  });

  it('cancelling restores the previous status', async () => {
    const a = await newAsset();
    const m = (await keeper.post('/maintenance', { assetId: a.id, problem: 'Fan noise' })).body.data;
    expect((await keeper.patch(`/maintenance/${m.id}`, { status: 'CANCELLED' })).status).toBe(200);
    expect((await assetNow(a.id)).status).toBe('AVAILABLE');
  });
});

describe('disposal', () => {
  it('storekeeper proposes, administrator approves; the asset is kept as DISPOSED', async () => {
    const a = await newAsset({ condition: 'UNSERVICEABLE' });
    const prop = await keeper.post('/disposals', { assetId: a.id, reason: 'Beyond economical repair', method: 'SCRAP' });
    expect(prop.status).toBe(201);
    const d = prop.body.data;
    expect(d.disposalNumber).toMatch(/^DSP-\d{4}-\d{5}$/);
    expect((await keeper.post('/disposals', { assetId: a.id, reason: 'again', method: 'SCRAP' })).body.error.message).toMatch(/pending disposal/);
    // Frozen while pending.
    expect((await keeper.post(`/assets/${a.id}/transfer`, { toDepartmentId: ids.eet, reason: 'x' })).body.error.message).toMatch(/pending disposal/);
    expect((await keeper.post(`/disposals/${d.id}/approve`, { disposalDate: day(0) })).status).toBe(403);
    expect((await admin.post(`/disposals/${d.id}/approve`, { disposalDate: day(2) })).body.error.details.fields.disposalDate).toMatch(/future/);

    const ok = await admin.post(`/disposals/${d.id}/approve`, { disposalDate: day(0), comment: 'Approved by committee' });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ status: 'APPROVED', approvedBy: { username: 'admin' } });
    expect((await assetNow(a.id)).status).toBe('DISPOSED');
    expect((await admin.post(`/disposals/${d.id}/approve`, { disposalDate: day(0) })).status).toBe(422);
    // Kept for history and reports.
    expect((await keeper.get(`/assets/${a.id}`)).status).toBe(200);
    expect((await keeper.post(`/assets/${a.id}/issue`, {})).status).toBe(422);
  });

  it('rejection needs a reason and leaves the asset as it was', async () => {
    const a = await newAsset();
    const d = (await keeper.post('/disposals', { assetId: a.id, reason: 'Old model', method: 'AUCTION', disposalValue: 3000 })).body.data;
    expect((await admin.post(`/disposals/${d.id}/reject`, {})).status).toBe(400);
    const rej = await admin.post(`/disposals/${d.id}/reject`, { comment: 'Still usable in the library' });
    expect(rej.body.data.status).toBe('REJECTED');
    expect((await assetNow(a.id)).status).toBe('AVAILABLE');
    expect((await auditor.get('/disposals')).status).toBe(200);
    expect((await auditor.post('/disposals', { assetId: a.id, reason: 'x', method: 'SCRAP' })).status).toBe(403);
  });
});
