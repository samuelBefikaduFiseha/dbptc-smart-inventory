import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import type { PermissionCode } from '../auth/permissions.js';

export interface AuthUser {
  id: number;
  username: string;
  fullName: string;
  email: string | null;
  roleId: number;
  roleCode: string;
  roleName: string;
  departmentId: number | null;
  staffId: number | null;
  mustChangePassword: boolean;
  permissions: Set<PermissionCode>;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

/** Loads the signed-in user on every request, so deactivation and permission changes take effect immediately. */
export async function loadUser(req: Request, _res: Response, next: NextFunction) {
  const userId = req.session?.userId;
  if (!userId) return next();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: { include: { permissions: { include: { permission: true } } } } },
  });
  if (!user || !user.isActive) {
    await new Promise<void>((resolve) => req.session.destroy(() => resolve()));
    return next();
  }
  req.user = {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    email: user.email,
    roleId: user.roleId,
    roleCode: user.role.code,
    roleName: user.role.name,
    departmentId: user.departmentId,
    staffId: user.staffId,
    mustChangePassword: user.mustChangePassword,
    permissions: new Set(user.role.permissions.map((rp) => rp.permission.code as PermissionCode)),
  };
  next();
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) throw AppError.unauthenticated();
  next();
}

/** Passes when the user holds at least one of the listed permissions. */
export function requirePermission(...codes: PermissionCode[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) throw AppError.unauthenticated();
    if (!codes.some((c) => req.user!.permissions.has(c))) throw AppError.forbidden();
    next();
  };
}

export function hasPermission(user: AuthUser, code: PermissionCode) {
  return user.permissions.has(code);
}

export function currentUser(req: Request): AuthUser {
  if (!req.user) throw AppError.unauthenticated();
  return req.user;
}

/**
 * Department scope for data restrictions: null means "all departments".
 * Users without `allPermission` see only their own department; a user with
 * no department and no global permission sees nothing (department id -1).
 */
export function departmentScope(user: AuthUser, allPermission: PermissionCode): number | null {
  if (user.permissions.has(allPermission)) return null;
  return user.departmentId ?? -1;
}
