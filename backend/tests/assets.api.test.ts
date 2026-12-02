import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import QRCode from 'qrcode';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { sessionStore } from '../src/session/session.js';
import { getSettings } from '../src/modules/settings/settings.service.js';
import { DEMO, TestClient } from './helpers.js';

let app: Express;
let admin: TestClient;
let keeper: TestClient;
let head: TestClient; // ICT department head
let auditor: TestClient;
const ids = { ict: 0, eet: 0, comp: 0, stat: 0, ictLab: 0, eetShop: 0 };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const tag = () => Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1e4);

/** Collects a binary response body (PDF/PNG) as a Buffer. */
const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

const newAsset = (overrides: Record<string, unknown> = {}) => ({
  name: `Test Laptop ${tag()}`,
  categoryId: ids.comp,
  departmentId: ids.ict,
  locationId: ids.ictLab,
  brand: 'Dell',
  model: 'Latitude 5440',
  acquisitionDate: '2026-09-15',
  acquisitionPrice: '64500.50',
  condition: 'NEW',
  ...overrides,
});

beforeAll(async () => {
  app = createApp();
  await prisma.user.updateMany({ data: { failedLoginCount: 0, lockedUntil: null } });
  [admin, keeper, head, auditor] = [new TestClient(app), new TestClient(app), new TestClient(app), new TestClient(app)];
  await admin.login(...DEMO.admin);
  await keeper.login(...DEMO.storekeeper);
  await head.login(...DEMO.deptHead);
  await auditor.login(...DEMO.auditor);
  const dept = async (code: string) => (await prisma.department.findUniqueOrThrow({ where: { code } })).id;
  ids.ict = await dept('ICT');
  ids.eet = await dept('EET');
  ids.comp = (await prisma.category.findUniqueOrThrow({ where: { code: 'COMP' } })).id;
  ids.stat = (await prisma.category.findUniqueOrThrow({ where: { code: 'STAT' } })).id;
  ids.ictLab = (await prisma.location.findUniqueOrThrow({ where: { code: 'ICT-LAB1' } })).id;
  ids.eetShop = (await prisma.location.findUniqueOrThrow({ where: { code: 'EET-WS1' } })).id;
});
afterAll(async () => {
  sessionStore.close();
  await prisma.$disconnect();
});

describe('asset registration', () => {
  it('generates a permanent institutional code and a random QR token on the server', async () => {
    const res = await keeper.post('/assets', newAsset({ serialNumber: `SN-${tag()}` }));
    expect(res.status).toBe(201);
    const a = res.body.data;
    expect(a.assetCode).toMatch(/^DBPTC-ICT-2019-\d{4}$/);
    expect(a.qrToken).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(a.status).toBe('AVAILABLE');
    expect(a.acquisitionPrice).toBe('64500.5');
    expect(a.registeredBy.username).toBe('storekeeper');
    const log = await prisma.activityLog.findFirst({ where: { entityType: 'Asset', entityId: String(a.id), action: 'CREATED' } });
    expect(log?.description).toContain(a.assetCode);
  });

  it('gives concurrent registrations distinct, consecutive codes', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => keeper.post('/assets', newAsset())));
    expect(results.map((r) => r.status)).toEqual(Array(8).fill(201));
    const numbers = results.map((r) => Number(r.body.data.assetCode.slice(-4))).sort((x, y) => x - y);
    expect(new Set(numbers).size).toBe(8);
    expect(numbers[7]! - numbers[0]!).toBe(7);
  });

  it('rejects invalid references and values with field messages', async () => {
    const stock = await keeper.post('/assets', newAsset({ categoryId: ids.stat }));
    expect(stock.status).toBe(422);
    expect(stock.body.error.details.fields.categoryId).toMatch(/stock category/);

    const otherRoom = await keeper.post('/assets', newAsset({ locationId: ids.eetShop }));
    expect(otherRoom.status).toBe(422);
    expect(otherRoom.body.error.details.fields.locationId).toMatch(/another department/);

    const future = await keeper.post('/assets', newAsset({ acquisitionDate: '2099-01-01' }));
    expect(future.body.error.details.fields.acquisitionDate).toMatch(/future/);

    const negative = await keeper.post('/assets', newAsset({ acquisitionPrice: -5 }));
    expect(negative.status).toBe(400);
    expect(negative.body.error.details.fields.acquisitionPrice).toBeDefined();

    // The code, token and status are server-controlled.
    for (const extra of [{ assetCode: 'X-1' }, { qrToken: 'abc' }, { status: 'MISSING' }]) {
      expect((await keeper.post('/assets', newAsset(extra))).status).toBe(400);
    }
  });

  it('reports a duplicate serial number on the field', async () => {
    const serialNumber = `DUP-${tag()}`;
    expect((await keeper.post('/assets', newAsset({ serialNumber }))).status).toBe(201);
    const dup = await keeper.post('/assets', newAsset({ serialNumber }));
    expect(dup.status).toBe(409);
    expect(dup.body.error.details.fields.serialNumber).toBeDefined();
  });
});

describe('editing, archiving and history', () => {
  it('edits allowed fields, keeps the code immutable and records history', async () => {
    const a = (await keeper.post('/assets', newAsset())).body.data;
    const res = await keeper.patch(`/assets/${a.id}`, { condition: 'GOOD', notes: 'Screen protector fitted', name: a.name });
    expect(res.status).toBe(200);
    expect(res.body.data.condition).toBe('GOOD');
    expect(res.body.data.assetCode).toBe(a.assetCode);
    expect((await keeper.patch(`/assets/${a.id}`, { assetCode: 'DBPTC-X' })).status).toBe(400);
    expect((await keeper.patch(`/assets/${a.id}`, { departmentId: ids.eet })).status).toBe(400);

    const history = (await keeper.get(`/assets/${a.id}/history`)).body.data as { type: string; detail: string }[];
    expect(history.map((h) => h.type)).toEqual(['UPDATED', 'REGISTERED']);
    expect(history[0]!.detail).toContain('condition, notes');
    expect(history[0]!.detail).not.toContain('name');
  });

  it('archives and restores; archived property is hidden by default and read-only', async () => {
    const a = (await keeper.post('/assets', newAsset())).body.data;
    expect((await keeper.post(`/assets/${a.id}/archive`)).status).toBe(403); // storekeeper lacks assets.archive
    expect((await admin.post(`/assets/${a.id}/archive`)).status).toBe(200);
    expect((await admin.get(`/assets?search=${a.assetCode}`)).body.meta.total).toBe(0);
    expect((await admin.get(`/assets?search=${a.assetCode}&archived=true`)).body.meta.total).toBe(1);
    expect((await admin.patch(`/assets/${a.id}`, { notes: 'x' })).status).toBe(422);
    expect((await admin.post(`/assets/${a.id}/restore`)).status).toBe(200);
    const history = (await admin.get(`/assets/${a.id}/history`)).body.data as { type: string }[];
    expect(history.map((h) => h.type)).toEqual(['RESTORED', 'ARCHIVED', 'REGISTERED']);
  });

  it('refuses to archive issued property and shows the issue in its history', async () => {
    const issued = await prisma.asset.findFirstOrThrow({ where: { status: 'ISSUED' } });
    const res = await admin.post(`/assets/${issued.id}/archive`);
    expect(res.status).toBe(422);
    const history = (await admin.get(`/assets/${issued.id}/history`)).body.data as { type: string }[];
    expect(history.some((h) => h.type === 'ISSUED')).toBe(true);
  });

  it('offers no way to delete property', async () => {
    const a = await prisma.asset.findFirstOrThrow();
    const res = await admin.agent.delete(`/api/v1/assets/${a.id}`).set('X-CSRF-Token', admin.csrf);
    expect(res.status).toBe(404);
    expect(await prisma.asset.findUnique({ where: { id: a.id } })).not.toBeNull();
  });
});

describe('listing and department scope', () => {
  it('filters, sorts and paginates on the server', async () => {
    const res = await keeper.get(`/assets?departmentId=${ids.ict}&categoryId=${ids.comp}&sortBy=assetCode&sortDir=asc&pageSize=5`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(5);
    expect(res.body.meta.total).toBeGreaterThan(5);
    const codes = res.body.data.map((a: { assetCode: string }) => a.assetCode);
    expect([...codes].sort()).toEqual(codes);
    expect(res.body.data.every((a: { department: { code: string } }) => a.department.code === 'ICT')).toBe(true);
    expect(res.body.data[0].qrToken).toBeDefined();
  });

  it('limits a department head to their own department and hides QR tokens', async () => {
    const list = await head.get('/assets?pageSize=100');
    expect(list.status).toBe(200);
    expect(list.body.data.every((a: { department: { code: string } }) => a.department.code === 'ICT')).toBe(true);
    expect(list.body.data[0].qrToken).toBeUndefined();

    const eetAsset = await prisma.asset.findFirstOrThrow({ where: { departmentId: ids.eet } });
    expect((await head.get(`/assets/${eetAsset.id}`)).status).toBe(404);
    expect((await head.get(`/assets/${eetAsset.id}/history`)).status).toBe(404);
    expect((await head.post('/assets', newAsset())).status).toBe(403);
  });

  it('lets the auditor read every department but not register', async () => {
    const eetAsset = await prisma.asset.findFirstOrThrow({ where: { departmentId: ids.eet } });
    expect((await auditor.get(`/assets/${eetAsset.id}`)).status).toBe(200);
    expect((await auditor.post('/assets', newAsset())).status).toBe(403);
  });
});

describe('QR scanning', () => {
  it('resolves a token to the live record with the actions the user may take', async () => {
    const a = await prisma.asset.findFirstOrThrow({ where: { departmentId: ids.ict, status: 'AVAILABLE', isArchived: false } });
    const res = await keeper.get(`/assets/scan/${a.qrToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.access).toBe('full');
    expect(res.body.data.asset.assetCode).toBe(a.assetCode);
    expect(res.body.data.actions).toEqual(expect.arrayContaining(['view', 'edit', 'print_label', 'issue', 'transfer']));
    expect(res.body.data.actions).not.toContain('return');

    const own = await head.get(`/assets/scan/${a.qrToken}`);
    expect(own.body.data.access).toBe('full');
    expect(own.body.data.actions).toEqual(['view']);
  });

  it('shows only a summary, with no actions, for another department’s property', async () => {
    const eetAsset = await prisma.asset.findFirstOrThrow({ where: { departmentId: ids.eet } });
    const res = await head.get(`/assets/scan/${eetAsset.qrToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.access).toBe('limited');
    expect(res.body.data.actions).toEqual([]);
    expect(res.body.data.asset.location).toBeUndefined();
    expect(res.body.data.asset.custodian).toBeUndefined();
  });

  it('handles unknown and malformed codes, and requires sign-in', async () => {
    expect((await keeper.get('/assets/scan/AAAAAAAAAAAAAAAAAAAAAA')).body.error.message).toMatch(/not registered/);
    expect((await keeper.get('/assets/scan/not a token')).status).toBe(404);
    const a = await prisma.asset.findFirstOrThrow();
    expect((await request(app).get(`/api/v1/assets/scan/${a.qrToken}`)).status).toBe(401);
  });

  it('looks property up by its printed code (case-insensitive)', async () => {
    const a = await prisma.asset.findFirstOrThrow({ where: { departmentId: ids.ict } });
    const res = await keeper.get(`/assets/lookup?code=${a.assetCode.toLowerCase()}`);
    expect(res.body.data.asset.id).toBe(a.id);
    expect((await keeper.get('/assets/lookup?code=DBPTC-NONE-0000')).status).toBe(404);
  });
});

describe('QR images and labels', () => {
  it('encodes the configured public URL and the token, never mutable details', async () => {
    const a = await prisma.asset.findFirstOrThrow({ where: { departmentId: ids.ict } });
    const res = await keeper.get(`/assets/${a.id}/qr?format=png`).buffer(true).parse(binary);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    const url = `${(await getSettings()).application.publicUrl.replace(/\/+$/, '')}/assets/scan/${a.qrToken}`;
    const expected = await QRCode.toBuffer(url, { errorCorrectionLevel: 'M', margin: 2, type: 'png', width: 512, color: { dark: '#0F172A', light: '#FFFFFF' } });
    expect(Buffer.compare(res.body as Buffer, expected)).toBe(0);

    const svg = await keeper.get(`/assets/${a.id}/qr?format=svg&download=1`);
    expect(svg.headers['content-type']).toContain('image/svg+xml');
    expect(svg.headers['content-disposition']).toBe(`attachment; filename="${a.assetCode}-qr.svg"`);
    expect((await head.get(`/assets/${a.id}/qr`)).status).toBe(403);
  });

  it('produces an A4 PDF of labels for selected assets or for a filter', async () => {
    const assets = await prisma.asset.findMany({ where: { departmentId: ids.ict }, take: 3 });
    const res = await keeper.agent
      .post('/api/v1/assets/labels')
      .set('X-CSRF-Token', keeper.csrf)
      .send({ assetIds: assets.map((a) => a.id) })
      .buffer(true)
      .parse(binary);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    const pdf = (res.body as Buffer).toString('latin1');
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(1);

    const byFilter = await keeper.agent
      .post('/api/v1/assets/labels')
      .set('X-CSRF-Token', keeper.csrf)
      .send({ filters: { departmentId: ids.ict } })
      .buffer(true)
      .parse(binary);
    expect(byFilter.status).toBe(200);

    expect((await keeper.post('/assets/labels', { filters: { search: 'no-such-asset-zzz' } })).status).toBe(422);
    expect((await keeper.post('/assets/labels', {})).status).toBe(400);
    expect((await head.post('/assets/labels', { assetIds: [assets[0]!.id] })).status).toBe(403);
  });

  it('rejects label sizes that cannot fit on A4', async () => {
    const res = await admin.patch('/settings', { qrLabels: { widthMm: 70, heightMm: 40, columns: 3, gapMm: 5 } });
    expect(res.status).toBe(422);
    expect(res.body.error.details.fields['qrLabels.widthMm']).toBeDefined();
  });
});

describe('asset photos', () => {
  it('stores a content-checked photo and replaces it', async () => {
    const a = (await keeper.post('/assets', newAsset())).body.data;
    const up = await keeper.agent.post(`/api/v1/assets/${a.id}/photo`).set('X-CSRF-Token', keeper.csrf).attach('photo', PNG, 'photo.png');
    expect(up.status).toBe(200);
    expect(up.body.data.photoUrl).toMatch(/^\/api\/v1\/files\/assets\/[A-Za-z0-9_-]+\.png$/);
    expect((await head.get(up.body.data.photoUrl.replace('/api/v1', ''))).status).toBe(200);

    const fake = await keeper.agent
      .post(`/api/v1/assets/${a.id}/photo`)
      .set('X-CSRF-Token', keeper.csrf)
      .attach('photo', Buffer.from('<svg onload="alert(1)"/>'), { filename: 'x.png', contentType: 'image/png' });
    expect(fake.status).toBe(415);

    const del = await keeper.agent.delete(`/api/v1/assets/${a.id}/photo`).set('X-CSRF-Token', keeper.csrf);
    expect(del.body.data.photoUrl).toBeNull();
    expect((await keeper.get(up.body.data.photoUrl.replace('/api/v1', ''))).status).toBe(404);
  });
});
