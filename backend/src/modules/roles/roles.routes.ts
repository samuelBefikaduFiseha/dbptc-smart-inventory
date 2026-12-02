import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { created, noContent, ok } from '../../lib/http.js';
import { logActivity } from '../../lib/activity.js';
import { currentUser, requirePermission } from '../../middleware/auth.js';
import { parse } from '../../middleware/error-handler.js';
import { ALL_PERMISSIONS, type PermissionCode } from '../../auth/permissions.js';
import { optionalText, requiredText } from '../../lib/reference-router.js';

export const rolesRouter = Router();
rolesRouter.use(requirePermission('roles.manage'));

const idParam = (req: Request) => parse(z.coerce.number().int().positive(), req.params.id);
const permissionList = z
  .array(z.string())
  .max(ALL_PERMISSIONS.length)
  .transform((codes) => [...new Set(codes)])
  .refine((codes) => codes.every((c) => (ALL_PERMISSIONS as string[]).includes(c)), 'Unknown permission code');

const roleInclude = {
  permissions: { select: { permission: { select: { code: true } } } },
  _count: { select: { users: true } },
} as const;

type RoleRow = Awaited<ReturnType<typeof loadRole>>;
const shape = (r: RoleRow) => ({
  id: r.id,
  code: r.code,
  name: r.name,
  description: r.description,
  isSystem: r.isSystem,
  isLocked: r.code === 'ADMIN',
  userCount: r._count.users,
  permissions: r.permissions.map((p) => p.permission.code).sort(),
});

async function loadRole(id: number) {
  const role = await prisma.role.findUnique({ where: { id }, include: roleInclude });
  if (!role) throw AppError.notFound('Role');
  return role;
}

/** Removing users.manage from a role must leave at least one active manager in another role. */
async function assertManagersRemain(roleId: number) {
  const others = await prisma.user.count({
    where: {
      isActive: true,
      roleId: { not: roleId },
      role: { permissions: { some: { permission: { code: 'users.manage' } } } },
    },
  });
  if (others === 0) throw AppError.rule('No other active account could manage users after this change.');
}

async function setPermissions(roleId: number, codes: string[]) {
  const perms = await prisma.permission.findMany({ where: { code: { in: codes } }, select: { id: true } });
  await prisma.$transaction([
    prisma.rolePermission.deleteMany({ where: { roleId } }),
    prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId, permissionId: p.id })) }),
  ]);
}

rolesRouter.get('/', async (_req, res) => {
  const roles = await prisma.role.findMany({ include: roleInclude, orderBy: [{ isSystem: 'desc' }, { name: 'asc' }] });
  ok(res, roles.map(shape));
});

/** The permission catalog grouped by module, for the matrix editor. */
rolesRouter.get('/permissions', async (_req, res) => {
  const perms = await prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { code: 'asc' }] });
  const order = [...new Set(ALL_PERMISSIONS.map((c) => perms.find((p) => p.code === c)?.module).filter(Boolean))] as string[];
  const groups = order.map((module) => ({
    module,
    permissions: ALL_PERMISSIONS.map((c) => perms.find((p) => p.code === c))
      .filter((p): p is NonNullable<typeof p> => p?.module === module)
      .map((p) => ({ code: p.code, name: p.name })),
  }));
  ok(res, groups);
});

rolesRouter.post('/', async (req, res) => {
  const data = parse(
    z.object({
      code: z
        .string()
        .trim()
        .toUpperCase()
        .transform((c) => c.replace(/[\s-]+/g, '_'))
        .pipe(z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/, 'Use 2–40 letters, digits or underscores, starting with a letter')),
      name: requiredText(80, 'Name'),
      description: optionalText(255),
      permissions: permissionList.default([]),
    }),
    req.body,
  );
  const role = await prisma.role.create({
    data: { code: data.code, name: data.name, description: data.description, isSystem: false },
  });
  await setPermissions(role.id, data.permissions);
  await logActivity(req, {
    action: 'CREATED',
    entityType: 'Role',
    entityId: role.id,
    description: `${currentUser(req).username} created role ${role.name}`,
  });
  created(res, shape(await loadRole(role.id)));
});

rolesRouter.patch('/:id', async (req, res) => {
  const id = idParam(req);
  await loadRole(id);
  const data = parse(z.object({ name: requiredText(80, 'Name'), description: optionalText(255) }), req.body);
  await prisma.role.update({ where: { id }, data });
  await logActivity(req, { action: 'UPDATED', entityType: 'Role', entityId: id, description: `${currentUser(req).username} renamed role to ${data.name}` });
  ok(res, shape(await loadRole(id)));
});

rolesRouter.put('/:id/permissions', async (req, res) => {
  const id = idParam(req);
  const role = await loadRole(id);
  if (role.code === 'ADMIN') throw AppError.rule('The Administrator role always holds every permission.');
  const { permissions } = parse(z.object({ permissions: permissionList }), req.body);
  const before = role.permissions.map((p) => p.permission.code);
  if (before.includes('users.manage') && !permissions.includes('users.manage') && role._count.users > 0) {
    await assertManagersRemain(id);
  }
  await setPermissions(id, permissions);
  const added = permissions.filter((p) => !before.includes(p));
  const removed = before.filter((p) => !permissions.includes(p as PermissionCode));
  await logActivity(req, {
    action: 'PERMISSIONS_CHANGED',
    entityType: 'Role',
    entityId: id,
    description: `${currentUser(req).username} changed permissions of ${role.name} (+${added.length} / −${removed.length})`,
    metadata: { added, removed },
  });
  ok(res, shape(await loadRole(id)));
});

rolesRouter.delete('/:id', async (req, res) => {
  const id = idParam(req);
  const role = await loadRole(id);
  if (role.isSystem) throw AppError.rule('System roles cannot be deleted.');
  if (role._count.users > 0) throw AppError.rule(`${role._count.users} user(s) still have this role. Assign them another role first.`);
  await prisma.role.delete({ where: { id } });
  await logActivity(req, { action: 'DELETED', entityType: 'Role', entityId: id, description: `${currentUser(req).username} deleted role ${role.name}` });
  noContent(res);
});
