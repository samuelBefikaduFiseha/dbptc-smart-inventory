import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { pageArgs, pageMeta, paginationQuery } from '../../lib/pagination.js';
import { hashPassword } from '../../auth/password.js';
import { revokeUserSessions } from '../../session/prisma-session-store.js';
import { passwordPolicy } from '../auth/auth.schemas.js';
import { optionalEmail, optionalId, optionalPhone } from '../../lib/reference-router.js';

// Never select passwordHash or lockout internals beyond what administrators need.
export const userSelect = {
  id: true,
  username: true,
  fullName: true,
  email: true,
  phone: true,
  isActive: true,
  mustChangePassword: true,
  lockedUntil: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  role: { select: { id: true, code: true, name: true } },
  department: { select: { id: true, code: true, name: true } },
  staff: { select: { id: true, staffNumber: true, fullName: true } },
} satisfies Prisma.UserSelect;

const fieldError = (field: string, message: string) => new AppError(400, 'VALIDATION_ERROR', message, { fields: { [field]: message } });

export const ListUsersQuery = z.object({
  ...paginationQuery,
  sortBy: z.enum(['username', 'fullName', 'lastLoginAt', 'createdAt']).default('fullName'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
  roleId: z.coerce.number().int().positive().optional(),
  departmentId: z.coerce.number().int().positive().optional(),
  status: z.enum(['active', 'inactive', 'all']).default('all'),
});

const profileFields = {
  fullName: z.string().trim().min(2, 'Enter the full name').max(120),
  email: optionalEmail,
  phone: optionalPhone,
  roleId: z.coerce.number({ error: 'Choose a role' }).int().positive('Choose a role'),
  departmentId: optionalId,
  staffId: optionalId,
};

export const CreateUserSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9._-]{2,59}$/, '3–60 characters: letters, digits, dot, hyphen or underscore'),
  ...profileFields,
  temporaryPassword: passwordPolicy,
});

export const UpdateUserSchema = z.object(profileFields);
export const ResetPasswordSchema = z.object({ temporaryPassword: passwordPolicy });

export async function listUsers(q: z.infer<typeof ListUsersQuery>) {
  const where: Prisma.UserWhereInput = {
    ...(q.status === 'active' ? { isActive: true } : q.status === 'inactive' ? { isActive: false } : {}),
    ...(q.roleId ? { roleId: q.roleId } : {}),
    ...(q.departmentId ? { departmentId: q.departmentId } : {}),
    ...(q.search
      ? { OR: [{ username: { contains: q.search } }, { fullName: { contains: q.search } }, { email: { contains: q.search } }] }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.user.findMany({ where, select: userSelect, orderBy: { [q.sortBy]: q.sortDir }, ...pageArgs(q.page, q.pageSize) }),
    prisma.user.count({ where }),
  ]);
  return { rows, meta: pageMeta(q.page, q.pageSize, total) };
}

export async function getUser(id: number) {
  const user = await prisma.user.findUnique({ where: { id }, select: userSelect });
  if (!user) throw AppError.notFound('User');
  return user;
}

/** Cross-table rules shared by create and update. */
async function validateAssignment(data: { roleId: number; departmentId?: number | null; staffId?: number | null }, userId?: number) {
  const role = await prisma.role.findUnique({ where: { id: data.roleId } });
  if (!role) throw fieldError('roleId', 'Choose a valid role');

  if (role.code === 'DEPARTMENT_HEAD' && !data.departmentId) {
    throw fieldError('departmentId', 'A department head must belong to a department');
  }
  if (data.departmentId) {
    const dept = await prisma.department.findUnique({ where: { id: data.departmentId } });
    if (!dept) throw fieldError('departmentId', 'Choose a valid department');
    if (!dept.isActive) throw fieldError('departmentId', 'This department is inactive');
  }
  if (data.staffId) {
    const staff = await prisma.staff.findUnique({ where: { id: data.staffId }, include: { user: { select: { id: true } } } });
    if (!staff) throw fieldError('staffId', 'Choose a valid staff member');
    if (staff.user && staff.user.id !== userId) throw fieldError('staffId', 'This staff member already has an account');
    if (data.departmentId && staff.departmentId !== data.departmentId) {
      throw fieldError('staffId', 'The staff member belongs to a different department');
    }
  }
  return role;
}

/** At least one active account must keep the ability to manage users, or nobody could fix access problems. */
async function assertAnotherManagerRemains(excludingUserId: number) {
  const others = await prisma.user.count({
    where: {
      id: { not: excludingUserId },
      isActive: true,
      role: { permissions: { some: { permission: { code: 'users.manage' } } } },
    },
  });
  if (others === 0) throw AppError.rule('At least one active account must keep user-management rights.');
}

async function roleCanManageUsers(roleId: number) {
  return (await prisma.rolePermission.count({ where: { roleId, permission: { code: 'users.manage' } } })) > 0;
}

export async function createUser(data: z.infer<typeof CreateUserSchema>) {
  await validateAssignment(data);
  const { temporaryPassword, ...rest } = data;
  return prisma.user.create({
    data: { ...rest, passwordHash: await hashPassword(temporaryPassword), mustChangePassword: true, passwordChangedAt: new Date() },
    select: userSelect,
  });
}

export async function updateUser(actorId: number, id: number, data: z.infer<typeof UpdateUserSchema>) {
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) throw AppError.notFound('User');
  if (id === actorId && data.roleId !== existing.roleId) {
    throw fieldError('roleId', 'You cannot change your own role');
  }
  await validateAssignment(data, id);
  if (existing.isActive && (await roleCanManageUsers(existing.roleId)) && !(await roleCanManageUsers(data.roleId))) {
    await assertAnotherManagerRemains(id);
  }
  const updated = await prisma.user.update({ where: { id }, data, select: userSelect });
  // A role change alters permissions; existing sessions pick it up on the next request (loadUser re-reads them).
  return { user: updated, roleChanged: existing.roleId !== data.roleId };
}

export async function setActive(actorId: number, id: number, active: boolean) {
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) throw AppError.notFound('User');
  if (!active) {
    if (id === actorId) throw AppError.rule('You cannot deactivate your own account.');
    if (await roleCanManageUsers(existing.roleId)) await assertAnotherManagerRemains(id);
  }
  const user = await prisma.user.update({
    where: { id },
    data: { isActive: active, ...(active ? { failedLoginCount: 0, lockedUntil: null } : {}) },
    select: userSelect,
  });
  if (!active) await revokeUserSessions(id);
  return user;
}

export async function resetPassword(actorId: number, id: number, temporaryPassword: string) {
  if (id === actorId) throw AppError.rule('Use “Change password” on your profile to change your own password.');
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) throw AppError.notFound('User');
  const user = await prisma.user.update({
    where: { id },
    data: {
      passwordHash: await hashPassword(temporaryPassword),
      mustChangePassword: true,
      passwordChangedAt: new Date(),
      failedLoginCount: 0,
      lockedUntil: null,
    },
    select: userSelect,
  });
  await revokeUserSessions(id);
  return user;
}
