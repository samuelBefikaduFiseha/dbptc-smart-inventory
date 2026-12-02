import { Router, type Request } from 'express';
import { z } from 'zod';
import { currentUser, requirePermission } from '../../middleware/auth.js';
import { parse } from '../../middleware/error-handler.js';
import { created, ok } from '../../lib/http.js';
import { logActivity } from '../../lib/activity.js';
import { prisma } from '../../lib/prisma.js';
import * as service from './users.service.js';

export const usersRouter = Router();
usersRouter.use(requirePermission('users.manage'));

const idParam = (req: Request) => parse(z.coerce.number().int().positive(), req.params.id);

usersRouter.get('/', async (req, res) => {
  const { rows, meta } = await service.listUsers(parse(service.ListUsersQuery, req.query));
  ok(res, rows, meta);
});

/** Roles for the user form (users.manage holders may not hold roles.manage). */
usersRouter.get('/role-options', async (_req, res) => {
  const roles = await prisma.role.findMany({ select: { id: true, code: true, name: true }, orderBy: { name: 'asc' } });
  ok(res, roles.map((r) => ({ id: r.id, label: r.name, code: r.code, isActive: true })));
});

usersRouter.get('/:id', async (req, res) => {
  ok(res, await service.getUser(idParam(req)));
});

usersRouter.post('/', async (req, res) => {
  const actor = currentUser(req);
  const user = await service.createUser(parse(service.CreateUserSchema, req.body));
  await logActivity(req, {
    action: 'CREATED',
    entityType: 'User',
    entityId: user.id,
    description: `${actor.username} created user ${user.username} (${user.role.name})`,
  });
  created(res, user);
});

usersRouter.patch('/:id', async (req, res) => {
  const actor = currentUser(req);
  const { user, roleChanged } = await service.updateUser(actor.id, idParam(req), parse(service.UpdateUserSchema, req.body));
  await logActivity(req, {
    action: roleChanged ? 'ROLE_CHANGED' : 'UPDATED',
    entityType: 'User',
    entityId: user.id,
    description: roleChanged
      ? `${actor.username} changed the role of ${user.username} to ${user.role.name}`
      : `${actor.username} updated user ${user.username}`,
  });
  ok(res, user);
});

for (const action of ['activate', 'deactivate'] as const) {
  usersRouter.post(`/:id/${action}`, async (req, res) => {
    const actor = currentUser(req);
    const user = await service.setActive(actor.id, idParam(req), action === 'activate');
    await logActivity(req, {
      action: action === 'activate' ? 'ACTIVATED' : 'DEACTIVATED',
      entityType: 'User',
      entityId: user.id,
      description: `${actor.username} ${action}d user ${user.username}`,
    });
    ok(res, user);
  });
}

usersRouter.post('/:id/reset-password', async (req, res) => {
  const actor = currentUser(req);
  const { temporaryPassword } = parse(service.ResetPasswordSchema, req.body);
  const user = await service.resetPassword(actor.id, idParam(req), temporaryPassword);
  await logActivity(req, {
    action: 'PASSWORD_RESET',
    entityType: 'User',
    entityId: user.id,
    description: `${actor.username} reset the password of ${user.username}`,
  });
  ok(res, user);
});
