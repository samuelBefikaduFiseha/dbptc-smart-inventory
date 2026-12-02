import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { getDummyHash, hashPassword, verifyPassword } from '../../auth/password.js';
import type { AuthUser } from '../../middleware/auth.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const INVALID = 'Invalid username or password.';

/** Verifies credentials with constant-ish timing and progressive account lockout. Returns the user id. */
export async function authenticate(username: string, password: string): Promise<number> {
  const user = await prisma.user.findUnique({ where: { username: username.toLowerCase() } });
  if (!user) {
    await verifyPassword(await getDummyHash(), password);
    throw new AppError(401, 'UNAUTHENTICATED', INVALID);
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new AppError(423, 'FORBIDDEN','Account temporarily locked after repeated failed sign-ins. Try again later.');
  }
  const valid = await verifyPassword(user.passwordHash, password);
  if (!valid) {
    const failed = user.failedLoginCount + 1;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: failed >= MAX_FAILED_ATTEMPTS ? 0 : failed,
        lockedUntil: failed >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
      },
    });
    throw new AppError(401, 'UNAUTHENTICATED', INVALID);
  }
  if (!user.isActive) {
    throw new AppError(403, 'FORBIDDEN', 'This account has been deactivated. Contact the system administrator.');
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  return user.id;
}

export async function changePassword(userId: number, currentPassword: string, newPassword: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(user.passwordHash, currentPassword))) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Current password is incorrect.', {
      fields: { currentPassword: 'Current password is incorrect' },
    });
  }
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false, passwordChangedAt: new Date() },
  });
}

export async function getProfile(user: AuthUser) {
  const row = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: {
      id: true,
      username: true,
      fullName: true,
      email: true,
      phone: true,
      lastLoginAt: true,
      mustChangePassword: true,
      createdAt: true,
      role: { select: { id: true, code: true, name: true } },
      department: { select: { id: true, code: true, name: true } },
      staff: { select: { id: true, staffNumber: true, position: true } },
    },
  });
  return { ...row, permissions: [...user.permissions].sort() };
}

export async function updateProfile(userId: number, data: { fullName: string; email: string | null; phone: string | null }) {
  await prisma.user.update({ where: { id: userId }, data });
}
