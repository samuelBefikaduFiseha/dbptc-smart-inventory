import { Router, type Request } from 'express';
import { z } from 'zod';
import { currentUser, requirePermission } from '../../middleware/auth.js';
import { parse } from '../../middleware/error-handler.js';
import { created, ok } from '../../lib/http.js';
import { logActivity } from '../../lib/activity.js';
import * as service from './requests.service.js';

export const requestsRouter = Router();

const canView = requirePermission('requests.view', 'requests.view_all');
const idParam = (req: Request, key = 'id') => parse(z.coerce.number().int().positive(), req.params[key]);

const log = (req: Request, action: string, r: { id: number; requestNumber: string }, text: string) =>
  logActivity(req, { action, entityType: 'PropertyRequest', entityId: r.id, description: `${currentUser(req).username} ${text} ${r.requestNumber}` });

requestsRouter.get('/', canView, async (req, res) => {
  const { rows, meta } = await service.listRequests(currentUser(req), parse(service.ListRequestsQuery, req.query));
  ok(res, rows, meta);
});

requestsRouter.post('/', requirePermission('requests.create'), async (req, res) => {
  const input = parse(service.RequestSchema, req.body);
  const r = await service.createRequest(currentUser(req), input);
  await log(req, input.submit ? 'SUBMITTED' : 'CREATED', r, input.submit ? 'submitted request' : 'saved draft request');
  created(res, r);
});

requestsRouter.get('/:id', canView, async (req, res) => {
  ok(res, await service.getRequest(currentUser(req), idParam(req)));
});

requestsRouter.put('/:id', requirePermission('requests.create'), async (req, res) => {
  const input = parse(service.RequestSchema, req.body);
  const r = await service.updateDraft(currentUser(req), idParam(req), input);
  await log(req, input.submit ? 'SUBMITTED' : 'UPDATED', r, input.submit ? 'edited and submitted request' : 'edited draft request');
  ok(res, r);
});

requestsRouter.post('/:id/submit', requirePermission('requests.create'), async (req, res) => {
  const r = await service.submitRequest(currentUser(req), idParam(req));
  await log(req, 'SUBMITTED', r, 'submitted request');
  ok(res, r);
});

requestsRouter.post('/:id/approve', requirePermission('requests.approve'), async (req, res) => {
  const r = await service.approveRequest(currentUser(req), idParam(req), parse(service.ApproveSchema, req.body));
  await log(req, 'APPROVED', r, 'approved request');
  ok(res, r);
});

requestsRouter.post('/:id/reject', requirePermission('requests.approve'), async (req, res) => {
  const r = await service.rejectRequest(currentUser(req), idParam(req), parse(service.RejectSchema, req.body));
  await log(req, 'REJECTED', r, 'rejected request');
  ok(res, r);
});

requestsRouter.post('/:id/cancel', canView, async (req, res) => {
  const r = await service.cancelRequest(currentUser(req), idParam(req), parse(service.CancelSchema, req.body));
  await log(req, 'CANCELLED', r, 'cancelled request');
  ok(res, r);
});

requestsRouter.post('/:id/fulfill', requirePermission('requests.fulfill'), async (req, res) => {
  const r = await service.fulfillRequest(currentUser(req), idParam(req), parse(service.FulfillSchema, req.body));
  await log(req, r.status === 'FULFILLED' ? 'FULFILLED' : 'PARTIALLY_FULFILLED', r, r.status === 'FULFILLED' ? 'fulfilled request' : 'partially fulfilled request');
  ok(res, r);
});

requestsRouter.get('/:id/items/:itemId/candidates', requirePermission('requests.fulfill'), async (req, res) => {
  ok(res, await service.assetCandidates(currentUser(req), idParam(req), idParam(req, 'itemId')));
});
