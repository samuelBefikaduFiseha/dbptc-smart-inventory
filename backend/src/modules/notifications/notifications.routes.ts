import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import { parse } from '../../middleware/error-handler.js';
import { ok } from '../../lib/http.js';
import { pageMeta } from '../../lib/pagination.js';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { listNotifications } from './notifications.service.js';

/** Every signed-in user sees and manages only their own notifications. */
export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

const ListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  unread: z.enum(['true', 'false']).optional(),
});

notificationsRouter.get('/', async (req, res) => {
  const q = parse(ListQuery, req.query);
  const { rows, total, unread } = await listNotifications(currentUser(req).id, { ...q, unread: q.unread === 'true' });
  ok(res, rows, { ...pageMeta(q.page, q.pageSize, total), unread });
});

notificationsRouter.get('/unread-count', async (req, res) => {
  ok(res, { unread: await prisma.notification.count({ where: { userId: currentUser(req).id, isRead: false } }) });
});

notificationsRouter.post('/read-all', async (req, res) => {
  const { count } = await prisma.notification.updateMany({
    where: { userId: currentUser(req).id, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  ok(res, { updated: count });
});

notificationsRouter.post('/:id/read', async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const { count } = await prisma.notification.updateMany({
    where: { id, userId: currentUser(req).id },
    data: { isRead: true, readAt: new Date() },
  });
  if (!count) throw AppError.notFound('Notification');
  ok(res, { id, isRead: true });
});
