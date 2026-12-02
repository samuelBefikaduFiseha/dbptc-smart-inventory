import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { sessionStore } from '../src/session/session.js';
import { DEMO, TestClient } from './helpers.js';

let app: Express;
let admin: TestClient;
let head: TestClient;
const uid = () => Date.now().toString(36).toUpperCase().slice(-6) + Math.floor(Math.random() * 36).toString(36).toUpperCase();

// 1×1 transparent PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

beforeAll(async () => {
  app = createApp();
  await prisma.user.updateMany({ data: { failedLoginCount: 0, lockedUntil: null } });
  admin = new TestClient(app);
  await admin.login(...DEMO.admin);
  head = new TestClient(app);
  await head.login(...DEMO.deptHead);
});
afterAll(async () => {
  sessionStore.close();
  await prisma.$disconnect();
});

describe('departments', () => {
  it('creates, lists, searches and updates; the code is upper-cased and immutable', async () => {
    const code = `D${uid()}`.slice(0, 12);
    const res = await admin.post('/departments', { code: code.toLowerCase(), name: `Test Department ${code}`, description: '' });
    expect(res.status).toBe(201);
    expect(res.body.data.code).toBe(code);
    expect(res.body.data.description).toBeNull();

    const list = await admin.get(`/departments?search=${code}`);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.meta.total).toBe(1);

    const upd = await admin.patch(`/departments/${res.body.data.id}`, { name: `Renamed ${code}`, code: 'HACK' });
    expect(upd.status).toBe(200);
    expect(upd.body.data.name).toBe(`Renamed ${code}`);
    expect(upd.body.data.code).toBe(code); // unknown/immutable keys are stripped
  });

  it('reports duplicate codes as a field error', async () => {
    const res = await admin.post('/departments', { code: 'ICT', name: `Another ${uid()}` });
    expect(res.status).toBe(409);
    expect(res.body.error.details.fields).toHaveProperty('code');
  });

  it('validates input', async () => {
    const res = await admin.post('/departments', { code: 'bad code!', name: '' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.details.fields)).toEqual(expect.arrayContaining(['code', 'name']));
  });

  it('lets department heads read but not change organisation data', async () => {
    expect((await head.get('/departments')).status).toBe(200);
    expect((await head.post('/departments', { code: `X${uid()}`, name: 'Nope' })).status).toBe(403);
  });

  it('blocks deactivating a department that still has active users', async () => {
    const ict = await prisma.department.findUniqueOrThrow({ where: { code: 'ICT' } });
    const res = await admin.post(`/departments/${ict.id}/deactivate`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('BUSINESS_RULE');
  });

  it('deactivates and reactivates; inactive records drop out of select options', async () => {
    const code = `D${uid()}`.slice(0, 12);
    const { body } = await admin.post('/departments', { code, name: `Toggle ${code}` });
    expect((await admin.post(`/departments/${body.data.id}/deactivate`)).body.data.isActive).toBe(false);
    const options = await admin.get('/departments/options');
    expect(options.body.data.some((o: { id: number }) => o.id === body.data.id)).toBe(false);
    expect((await admin.post(`/departments/${body.data.id}/activate`)).body.data.isActive).toBe(true);
  });
});

describe('staff, locations and categories', () => {
  it('rejects staff in an inactive department', async () => {
    const code = `D${uid()}`.slice(0, 12);
    const { body } = await admin.post('/departments', { code, name: `Inactive ${code}` });
    await admin.post(`/departments/${body.data.id}/deactivate`);
    const res = await admin.post('/staff', { staffNumber: `S-${uid()}`, fullName: 'Test Person', departmentId: body.data.id });
    expect(res.status).toBe(400);
    expect(res.body.error.details.fields).toHaveProperty('departmentId');
  });

  it('blocks deactivating a staff member who holds property', async () => {
    const custodian = await prisma.asset.findFirstOrThrow({ where: { custodianId: { not: null } } });
    const res = await admin.post(`/staff/${custodian.custodianId}/deactivate`);
    expect(res.status).toBe(422);
  });

  it('filters locations by department', async () => {
    const ict = await prisma.department.findUniqueOrThrow({ where: { code: 'ICT' } });
    const res = await admin.get(`/locations?departmentId=${ict.id}&pageSize=100`);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data.every((l: { departmentId: number }) => l.departmentId === ict.id)).toBe(true);
  });

  it('does not let a used category change between asset and stock', async () => {
    const comp = await prisma.category.findUniqueOrThrow({ where: { code: 'COMP' } });
    const res = await admin.patch(`/categories/${comp.id}`, { kind: 'STOCK' });
    expect(res.status).toBe(400);
    expect(res.body.error.details.fields).toHaveProperty('kind');
  });

  it('validates supplier TIN and email', async () => {
    const res = await admin.post('/suppliers', { code: `SUP-${uid()}`, name: `Supplier ${uid()}`, tinNumber: 'ABC', email: 'nope' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.details.fields)).toEqual(expect.arrayContaining(['tinNumber', 'email']));
  });
});

describe('user management', () => {
  const roleId = async (code: string) => (await prisma.role.findUniqueOrThrow({ where: { code } })).id;

  it('is restricted to users.manage', async () => {
    expect((await head.get('/users')).status).toBe(403);
  });

  it('never returns password hashes', async () => {
    const res = await admin.get('/users?pageSize=100');
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    expect(JSON.stringify(res.body)).not.toContain('$argon2');
  });

  it('requires a department for department heads', async () => {
    const res = await admin.post('/users', {
      username: `u${uid()}`.toLowerCase(), fullName: 'Test Head', roleId: await roleId('DEPARTMENT_HEAD'), temporaryPassword: 'Temp12345',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details.fields).toHaveProperty('departmentId');
  });

  it('creates a user who must change the temporary password at first sign-in', async () => {
    const username = `u${uid()}`.toLowerCase();
    const res = await admin.post('/users', {
      username, fullName: 'Test Storekeeper', roleId: await roleId('STOREKEEPER'), temporaryPassword: 'Temp12345', email: '',
    });
    expect(res.status).toBe(201);
    expect(res.body.data.mustChangePassword).toBe(true);

    const dup = await admin.post('/users', { username, fullName: 'Dup', roleId: await roleId('STOREKEEPER'), temporaryPassword: 'Temp12345' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details.fields).toHaveProperty('username');

    const c = new TestClient(app);
    expect((await c.login(username, 'Temp12345')).status).toBe(200);
    expect((await c.get('/auth/me')).body.data.mustChangePassword).toBe(true);
  });

  it('resets a password: unlocks, forces a change and signs the user out everywhere', async () => {
    const username = `u${uid()}`.toLowerCase();
    const { body } = await admin.post('/users', { username, fullName: 'Reset Me', roleId: await roleId('AUDITOR'), temporaryPassword: 'Temp12345' });
    const c = new TestClient(app);
    await c.login(username, 'Temp12345');
    await prisma.user.update({ where: { id: body.data.id }, data: { lockedUntil: new Date(Date.now() + 600_000) } });

    const res = await admin.post(`/users/${body.data.id}/reset-password`, { temporaryPassword: 'Fresh12345' });
    expect(res.status).toBe(200);
    expect((await c.get('/auth/me')).status).toBe(401);
    expect((await new TestClient(app).login(username, 'Fresh12345')).status).toBe(200);
  });

  it('deactivation signs the user out; reactivation restores access', async () => {
    const username = `u${uid()}`.toLowerCase();
    const { body } = await admin.post('/users', { username, fullName: 'Toggle', roleId: await roleId('AUDITOR'), temporaryPassword: 'Temp12345' });
    const c = new TestClient(app);
    await c.login(username, 'Temp12345');
    expect((await admin.post(`/users/${body.data.id}/deactivate`)).status).toBe(200);
    expect((await c.get('/auth/me')).status).toBe(401);
    expect((await new TestClient(app).login(username, 'Temp12345')).status).toBe(403);
    await admin.post(`/users/${body.data.id}/activate`);
    expect((await new TestClient(app).login(username, 'Temp12345')).status).toBe(200);
  });

  it('protects administrators from locking themselves out', async () => {
    const me = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    expect((await admin.post(`/users/${me.id}/deactivate`)).status).toBe(422);
    const roleChange = await admin.patch(`/users/${me.id}`, { fullName: me.fullName, roleId: await roleId('AUDITOR'), departmentId: me.departmentId });
    expect(roleChange.status).toBe(400);
    expect(roleChange.body.error.details.fields).toHaveProperty('roleId');
    expect((await admin.post(`/users/${me.id}/reset-password`, { temporaryPassword: 'Whatever123' })).status).toBe(422);
  });
});

describe('roles and permissions', () => {
  it('keeps the Administrator role locked to all permissions', async () => {
    const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: 'ADMIN' } });
    const res = await admin.agent.put(`/api/v1/roles/${adminRole.id}/permissions`).set('X-CSRF-Token', admin.csrf).send({ permissions: [] });
    expect(res.status).toBe(422);
  });

  it('creates a custom role, edits its permissions and deletes it', async () => {
    const res = await admin.post('/roles', { code: `ROLE_${uid()}`, name: `Viewer ${uid()}`, permissions: ['dashboard.view'] });
    expect(res.status).toBe(201);
    expect(res.body.data.permissions).toEqual(['dashboard.view']);
    const id = res.body.data.id;

    const bad = await admin.agent.put(`/api/v1/roles/${id}/permissions`).set('X-CSRF-Token', admin.csrf).send({ permissions: ['nope.nope'] });
    expect(bad.status).toBe(400);

    const upd = await admin.agent
      .put(`/api/v1/roles/${id}/permissions`)
      .set('X-CSRF-Token', admin.csrf)
      .send({ permissions: ['dashboard.view', 'org.view', 'org.view'] });
    expect(upd.body.data.permissions).toEqual(['dashboard.view', 'org.view']);

    expect((await admin.agent.delete(`/api/v1/roles/${id}`).set('X-CSRF-Token', admin.csrf)).status).toBe(204);
  });

  it('refuses to delete system roles or roles in use', async () => {
    const sk = await prisma.role.findUniqueOrThrow({ where: { code: 'STOREKEEPER' } });
    expect((await admin.agent.delete(`/api/v1/roles/${sk.id}`).set('X-CSRF-Token', admin.csrf)).status).toBe(422);
  });

  it('applies permission changes to signed-in users immediately', async () => {
    const res = await admin.post('/roles', { code: `ROLE_${uid()}`, name: `Temp ${uid()}`, permissions: ['org.view'] });
    const username = `u${uid()}`.toLowerCase();
    await admin.post('/users', { username, fullName: 'Perm Test', roleId: res.body.data.id, temporaryPassword: 'Temp12345' });
    const c = new TestClient(app);
    await c.login(username, 'Temp12345');
    expect((await c.get('/departments')).status).toBe(200);
    await admin.agent.put(`/api/v1/roles/${res.body.data.id}/permissions`).set('X-CSRF-Token', admin.csrf).send({ permissions: [] });
    expect((await c.get('/departments')).status).toBe(403);
  });
});

describe('logo upload', () => {
  it('accepts a real PNG and serves it publicly', async () => {
    const res = await admin.agent.post('/api/v1/settings/logo').set('X-CSRF-Token', admin.csrf).attach('logo', PNG, 'logo.png');
    expect(res.status).toBe(200);
    const path = res.body.data.college.logoPath as string;
    expect(path).toMatch(/^branding\/[A-Za-z0-9_-]+\.png$/);
    const file = await request(app).get(`/api/v1/files/${path}`);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toContain('image/png');
  });

  it('rejects files whose content is not an image, whatever their name', async () => {
    const res = await admin.agent
      .post('/api/v1/settings/logo')
      .set('X-CSRF-Token', admin.csrf)
      .attach('logo', Buffer.from('<svg onload="alert(1)"></svg>'), { filename: 'logo.png', contentType: 'image/png' });
    expect(res.status).toBe(415);
  });

  it('rejects path traversal in file URLs', async () => {
    expect((await request(app).get('/api/v1/files/branding/..%2F..%2F.env')).status).toBe(404);
  });

  it('forbids non-administrators from uploading', async () => {
    const res = await head.agent.post('/api/v1/settings/logo').set('X-CSRF-Token', head.csrf).attach('logo', PNG, 'logo.png');
    expect(res.status).toBe(403);
  });
});
