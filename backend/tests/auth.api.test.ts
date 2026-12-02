import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { sessionStore } from '../src/session/session.js';
import { DEMO, TestClient } from './helpers.js';

let app: Express;

beforeAll(async () => {
  app = createApp();
  // Make sure lockout state from earlier runs cannot affect these tests.
  await prisma.user.updateMany({ data: { failedLoginCount: 0, lockedUntil: null } });
});
afterAll(async () => {
  sessionStore.close();
  await prisma.$disconnect();
});

describe('health & errors', () => {
  it('reports health with the standard envelope', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ok');
  });

  it('returns JSON 404 for unknown routes', async () => {
    const res = await request(app).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('authentication', () => {
  it('rejects anonymous access to protected endpoints', async () => {
    expect((await request(app).get('/api/v1/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/v1/dashboard/summary')).status).toBe(401);
  });

  it('requires a CSRF token for login', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ username: 'admin', password: 'Admin@2019' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });

  it('rejects a wrong password with a generic message', async () => {
    const c = new TestClient(app);
    const res = await c.login('admin', 'wrong-password1');
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid username or password.');
    const unknown = await c.login('no.such.user', 'whatever1');
    expect(unknown.body.error.message).toBe('Invalid username or password.');
    await prisma.user.update({ where: { username: 'admin' }, data: { failedLoginCount: 0 } });
  });

  it('validates the login body', async () => {
    const c = new TestClient(app);
    await c.fetchCsrf();
    const res = await c.post('/auth/login', { username: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.fields).toHaveProperty('username');
  });

  it('signs in with an HTTP-only cookie, regenerates the session and rotates the CSRF token', async () => {
    const c = new TestClient(app);
    const preLoginCsrf = await c.fetchCsrf();
    const res = await c.login(...DEMO.admin);
    expect(res.status).toBe(200);
    expect(res.body.data.user.username).toBe('admin');
    expect(res.body.data.user).not.toHaveProperty('passwordHash');
    expect(res.body.data.csrfToken).not.toBe(preLoginCsrf);

    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toContain('dbptc.sid=');
    expect(cookie.toLowerCase()).toContain('httponly');
    expect(cookie.toLowerCase()).toContain('samesite=lax');

    // The pre-login token is no longer accepted.
    const stale = await c.agent.patch('/api/v1/settings').set('X-CSRF-Token', preLoginCsrf).send({});
    expect(stale.status).toBe(403);

    const me = await c.get('/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data.permissions).toContain('settings.manage');
  });

  it('logs out and destroys the server-side session', async () => {
    const c = new TestClient(app);
    await c.login(...DEMO.storekeeper);
    expect((await c.get('/auth/me')).status).toBe(200);
    expect((await c.post('/auth/logout')).status).toBe(204);
    expect((await c.get('/auth/me')).status).toBe(401);
  });

  it('blocks deactivated accounts immediately, including existing sessions', async () => {
    const c = new TestClient(app);
    await c.login(...DEMO.auditor);
    await prisma.user.update({ where: { username: 'auditor' }, data: { isActive: false } });
    try {
      expect((await c.get('/auth/me')).status).toBe(401);
      const again = await new TestClient(app).login(...DEMO.auditor);
      expect(again.status).toBe(403);
    } finally {
      await prisma.user.update({ where: { username: 'auditor' }, data: { isActive: true } });
    }
  });

  it('locks an account after 5 failed attempts', async () => {
    const c = new TestClient(app);
    for (let i = 0; i < 5; i++) await c.login('storekeeper', 'Wrong-pass1');
    const res = await c.login(...DEMO.storekeeper);
    expect(res.status).toBe(423);
    await prisma.user.update({ where: { username: 'storekeeper' }, data: { failedLoginCount: 0, lockedUntil: null } });
  });

  it('changes a password, validates the policy and revokes other sessions', async () => {
    const a = new TestClient(app);
    const b = new TestClient(app);
    await a.login(...DEMO.deptHead);
    await b.login(...DEMO.deptHead);

    const weak = await a.post('/auth/change-password', { currentPassword: 'Head@2019', newPassword: 'short' });
    expect(weak.status).toBe(400);

    const wrongCurrent = await a.post('/auth/change-password', { currentPassword: 'nope', newPassword: 'NewHead2019' });
    expect(wrongCurrent.status).toBe(400);

    const ok = await a.post('/auth/change-password', { currentPassword: 'Head@2019', newPassword: 'NewHead2019' });
    expect(ok.status).toBe(200);
    expect((await a.get('/auth/me')).status).toBe(200);
    expect((await b.get('/auth/me')).status).toBe(401);

    // Restore the demo password for other tests.
    await a.post('/auth/change-password', { currentPassword: 'NewHead2019', newPassword: 'Head@2019' });
  });
});

describe('authorization', () => {
  it('forbids a department head from changing system settings', async () => {
    const c = new TestClient(app);
    await c.login(...DEMO.deptHead);
    const res = await c.patch('/settings', { academicYear: { ethiopian: '2020', gregorianLabel: 'x' } });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('lets an administrator update settings, with validation and an activity log entry', async () => {
    const c = new TestClient(app);
    await c.login(...DEMO.admin);
    const bad = await c.patch('/settings', { application: { publicUrl: 'not a url', assetCodePrefix: 'DBPTC' } });
    expect(bad.status).toBe(400);

    const before = await prisma.activityLog.count({ where: { action: 'SETTINGS_UPDATED' } });
    const res = await c.patch('/settings', { reports: { headerSubtitle: 'Property Office (test)', footerNote: '' } });
    expect(res.status).toBe(200);
    expect(res.body.data.reports.headerSubtitle).toBe('Property Office (test)');
    expect(await prisma.activityLog.count({ where: { action: 'SETTINGS_UPDATED' } })).toBe(before + 1);
  });

  it('scopes the dashboard to the department head’s own department', async () => {
    const head = new TestClient(app);
    await head.login(...DEMO.deptHead);
    const own = await head.get('/dashboard/summary');
    expect(own.status).toBe(200);
    expect(own.body.data.scope.type).toBe('department');
    const ict = await prisma.department.findUniqueOrThrow({ where: { code: 'ICT' } });
    const ictAssets = await prisma.asset.count({ where: { departmentId: ict.id, isArchived: false } });
    expect(own.body.data.summary.totalAssets).toBe(ictAssets);

    const admin = new TestClient(app);
    await admin.login(...DEMO.admin);
    const all = await admin.get('/dashboard/summary');
    expect(all.body.data.scope.type).toBe('institution');
    expect(all.body.data.summary.totalAssets).toBe(await prisma.asset.count({ where: { isArchived: false } }));
    expect(typeof all.body.data.summary.totalValue).toBe('string');
  });
});
