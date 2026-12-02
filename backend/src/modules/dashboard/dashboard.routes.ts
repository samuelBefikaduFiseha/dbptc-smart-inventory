import { Router } from 'express';
import { currentUser, requirePermission } from '../../middleware/auth.js';
import { ok } from '../../lib/http.js';
import { getDashboard } from './dashboard.service.js';

export const dashboardRouter = Router();

dashboardRouter.get('/summary', requirePermission('dashboard.view'), async (req, res) => {
  ok(res, await getDashboard(currentUser(req)));
});
