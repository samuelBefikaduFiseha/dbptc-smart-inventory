import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma.js';
import { nextAssetCode, nextSequence } from '../src/lib/sequence.js';
import { generateQrToken } from '../src/lib/tokens.js';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { ALL_PERMISSIONS, DEFAULT_ROLES } from '../src/auth/permissions.js';

afterAll(() => prisma.$disconnect());

describe('code sequences', () => {
  it('formats institutional asset codes', async () => {
    const code = await prisma.$transaction((tx) => nextAssetCode(tx, 'DBPTC', 'zzz', '2019'));
    expect(code).toMatch(/^DBPTC-ZZZ-2019-\d{4}$/);
  });

  it('never hands out the same number under concurrency (50 parallel transactions)', async () => {
    const key = `test:concurrency:${Date.now()}`;
    const values = await Promise.all(
      Array.from({ length: 50 }, () => prisma.$transaction((tx) => nextSequence(tx, key))),
    );
    expect(new Set(values).size).toBe(50);
    expect([...values].sort((a, b) => a - b)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  });

  it('rolls the counter back with a failed transaction', async () => {
    const key = `test:rollback:${Date.now()}`;
    await prisma.$transaction((tx) => nextSequence(tx, key));
    await expect(
      prisma.$transaction(async (tx) => {
        await nextSequence(tx, key);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await prisma.$transaction((tx) => nextSequence(tx, key))).toBe(2);
  });
});

describe('QR tokens', () => {
  it('are 128-bit URL-safe random identifiers', () => {
    const tokens = new Set(Array.from({ length: 2000 }, generateQrToken));
    expect(tokens.size).toBe(2000);
    for (const t of [...tokens].slice(0, 20)) expect(t).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });
});

describe('password hashing', () => {
  it('uses argon2id and verifies correctly', async () => {
    const hash = await hashPassword('Secret123');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'Secret123')).toBe(true);
    expect(await verifyPassword(hash, 'secret123')).toBe(false);
    expect(await verifyPassword('not-a-hash', 'x')).toBe(false);
  });
});

describe('default role matrix', () => {
  it('gives the administrator every permission', () => {
    expect(new Set(DEFAULT_ROLES.ADMIN.permissions)).toEqual(new Set(ALL_PERMISSIONS));
  });
  it('only grants known permissions', () => {
    for (const role of Object.values(DEFAULT_ROLES)) for (const p of role.permissions) expect(ALL_PERMISSIONS).toContain(p);
  });
  it('keeps approval and administration away from operational roles', () => {
    for (const r of ['STOREKEEPER', 'DEPARTMENT_HEAD', 'AUDITOR'] as const) {
      const perms: readonly string[] = DEFAULT_ROLES[r].permissions;
      for (const p of ['users.manage', 'roles.manage', 'settings.manage', 'requests.approve', 'disposal.approve']) {
        expect(perms).not.toContain(p);
      }
    }
  });
  it('limits department heads to their own department data', () => {
    const perms: readonly string[] = DEFAULT_ROLES.DEPARTMENT_HEAD.permissions;
    expect(perms).not.toContain('assets.view_all');
    expect(perms).not.toContain('requests.view_all');
  });
});

describe('database integrity guards', () => {
  it('rejects a negative stock quantity at the database level', async () => {
    const item = await prisma.stockItem.findFirstOrThrow();
    await expect(prisma.stockItem.update({ where: { id: item.id }, data: { quantity: -1 } })).rejects.toThrow();
  });

  it('allows only one active assignment per asset', async () => {
    const active = await prisma.assetAssignment.findFirstOrThrow({ where: { status: 'ACTIVE' } });
    const { id: _id, assignmentNumber: _n, createdAt: _c, updatedAt: _u, ...rest } = active;
    await expect(
      prisma.assetAssignment.create({ data: { ...rest, assignmentNumber: `TEST-DUP-${Date.now()}` } }),
    ).rejects.toThrow();
  });
});
