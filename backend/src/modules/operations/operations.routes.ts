import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { currentUser, requirePermission } from '../../middleware/auth.js';
import { parse } from '../../middleware/error-handler.js';
import { created, ok } from '../../lib/http.js';
import { logActivity } from '../../lib/activity.js';
import { getSettings } from '../settings/settings.service.js';
import * as assignments from './assignments.service.js';
import * as transfers from './transfers.service.js';
import * as maintenance from './maintenance.service.js';
import * as disposals from './disposals.service.js';
import { formatDay, formatMoment, receiptPdf } from './receipts.js';

const idParam = (req: Request) => parse(z.coerce.number().int().positive(), req.params.id);
const humanize = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

async function sendPdf(res: Response, pdf: Buffer, filename: string) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
}

// ─────────────────────────── /assets/:id/(issue|return|transfer) ───────────────────────────

export const assetOperationsRouter = Router();

assetOperationsRouter.post('/:id/issue', requirePermission('assets.issue'), async (req, res) => {
  const a = await assignments.issue(currentUser(req), idParam(req), parse(assignments.IssueSchema, req.body));
  await logActivity(req, {
    action: 'ISSUED',
    entityType: 'Asset',
    entityId: a.asset.id,
    description: `${currentUser(req).username} issued ${a.asset.assetCode} to ${a.staff?.fullName ?? a.department.name} (${a.assignmentNumber})`,
  });
  created(res, a);
});

assetOperationsRouter.post('/:id/return', requirePermission('assets.return'), async (req, res) => {
  const r = await assignments.receiveReturn(currentUser(req), idParam(req), parse(assignments.ReturnSchema, req.body));
  await logActivity(req, {
    action: 'RETURNED',
    entityType: 'Asset',
    entityId: r.assignment.asset.id,
    description: `${currentUser(req).username} received ${r.assignment.asset.assetCode} back in ${r.condition.toLowerCase()} condition (${r.returnNumber})`,
  });
  created(res, r);
});

assetOperationsRouter.post('/:id/transfer', requirePermission('assets.transfer'), async (req, res) => {
  const t = await transfers.transferAsset(currentUser(req), idParam(req), parse(transfers.TransferSchema, req.body));
  await logActivity(req, {
    action: 'TRANSFERRED',
    entityType: 'Asset',
    entityId: t.asset.id,
    description: `${currentUser(req).username} transferred ${t.asset.assetCode} from ${t.fromDepartment.code} to ${t.toDepartment.code} (${t.transferNumber})`,
  });
  created(res, t);
});

// ─────────────────────────── /assignments ───────────────────────────

export const assignmentsRouter = Router();
const canSeeAssignments = requirePermission('assets.issue', 'assets.return', 'assets.request_return', 'assets.view_all');

assignmentsRouter.get('/', canSeeAssignments, async (req, res) => {
  const { rows, meta } = await assignments.listAssignments(currentUser(req), parse(assignments.ListAssignmentsQuery, req.query));
  ok(res, rows, meta);
});

assignmentsRouter.get('/:id', canSeeAssignments, async (req, res) => {
  ok(res, await assignments.getAssignment(currentUser(req), idParam(req)));
});

assignmentsRouter.post('/:id/request-return', requirePermission('assets.request_return'), async (req, res) => {
  const a = await assignments.requestReturn(currentUser(req), idParam(req), parse(assignments.RequestReturnSchema, req.body));
  await logActivity(req, {
    action: 'RETURN_REQUESTED',
    entityType: 'Asset',
    entityId: a.asset.id,
    description: `${currentUser(req).username} requested the return of ${a.asset.assetCode} (${a.assignmentNumber})`,
  });
  ok(res, a);
});

assignmentsRouter.get('/:id/receipt', canSeeAssignments, async (req, res) => {
  const a = await assignments.getAssignment(currentUser(req), idParam(req));
  const pdf = await receiptPdf(await getSettings(), {
    title: 'Property issue receipt',
    number: a.assignmentNumber,
    rows: [
      ['Property', `${a.asset.name} (${a.asset.assetCode})`],
      ['Brand / model', [a.asset.brand, a.asset.model].filter(Boolean).join(' · ')],
      ['Serial number', a.asset.serialNumber],
      ['Receiving department', a.department.name],
      ['Receiving staff member', a.staff ? `${a.staff.fullName} (${a.staff.staffNumber})` : 'The department'],
      ['Issued on', formatMoment(a.issuedAt)],
      ['Expected return', formatDay(a.expectedReturnAt) ?? 'No return date'],
      ['Condition at issue', humanize(a.conditionAtIssue)],
      ['Purpose', a.purpose ?? (a.fulfillment ? `Request ${a.fulfillment.requestItem.request.requestNumber}` : null)],
      ['Remarks', a.remarks],
      ['Issued by', a.issuedBy.fullName],
    ],
    signatures: [
      ['Issued by (storekeeper)', a.issuedBy.fullName],
      ['Received by', a.staff?.fullName ?? `For ${a.department.name}`],
    ],
    note: 'The receiver confirms that the property above was received in the stated condition and will be returned on request.',
  });
  await sendPdf(res, pdf, `${a.assignmentNumber}.pdf`);
});

// ─────────────────────────── /returns ───────────────────────────

export const returnsRouter = Router();
const canSeeReturns = requirePermission('assets.return', 'assets.issue', 'assets.request_return', 'assets.view_all');

returnsRouter.get('/', canSeeReturns, async (req, res) => {
  const { rows, meta } = await assignments.listReturns(currentUser(req), parse(assignments.ListReturnsQuery, req.query));
  ok(res, rows, meta);
});

returnsRouter.get('/:id', canSeeReturns, async (req, res) => {
  ok(res, await assignments.getReturn(currentUser(req), idParam(req)));
});

returnsRouter.get('/:id/receipt', canSeeReturns, async (req, res) => {
  const r = await assignments.getReturn(currentUser(req), idParam(req));
  const a = r.assignment;
  const pdf = await receiptPdf(await getSettings(), {
    title: 'Property return receipt',
    number: r.returnNumber,
    rows: [
      ['Property', `${a.asset.name} (${a.asset.assetCode})`],
      ['Serial number', a.asset.serialNumber],
      ['Original issue', `${a.assignmentNumber} on ${formatDay(a.issuedAt)}`],
      ['Returned by', a.staff ? `${a.staff.fullName} (${a.staff.staffNumber}), ${a.department.name}` : a.department.name],
      ['Returned on', formatMoment(r.returnedAt)],
      ['Condition at issue', humanize(a.conditionAtIssue)],
      ['Condition at return', humanize(r.condition)],
      ['Damage description', r.damageDescription],
      ['Remarks', r.remarks],
      ['Received by', r.receivedBy.fullName],
    ],
    signatures: [
      ['Returned by', a.staff?.fullName ?? `For ${a.department.name}`],
      ['Received by (storekeeper)', r.receivedBy.fullName],
    ],
  });
  await sendPdf(res, pdf, `${r.returnNumber}.pdf`);
});

// ─────────────────────────── /transfers ───────────────────────────

export const transfersRouter = Router();
transfersRouter.get('/', requirePermission('assets.transfer', 'assets.view_all', 'assets.view'), async (req, res) => {
  const { rows, meta } = await transfers.listTransfers(currentUser(req), parse(transfers.ListTransfersQuery, req.query));
  ok(res, rows, meta);
});

// ─────────────────────────── /maintenance ───────────────────────────

export const maintenanceRouter = Router();

maintenanceRouter.get('/', requirePermission('maintenance.view'), async (req, res) => {
  const { rows, meta } = await maintenance.listMaintenance(currentUser(req), parse(maintenance.ListMaintenanceQuery, req.query));
  ok(res, rows, meta);
});

maintenanceRouter.get('/:id', requirePermission('maintenance.view'), async (req, res) => {
  ok(res, await maintenance.getMaintenance(currentUser(req), idParam(req)));
});

maintenanceRouter.post('/', requirePermission('maintenance.manage'), async (req, res) => {
  const m = await maintenance.reportMaintenance(currentUser(req), parse(maintenance.ReportSchema, req.body));
  await logActivity(req, {
    action: 'MAINTENANCE_REPORTED',
    entityType: 'Asset',
    entityId: m.asset.id,
    description: `${currentUser(req).username} sent ${m.asset.assetCode} to maintenance (${m.maintenanceNumber})`,
  });
  created(res, m);
});

maintenanceRouter.patch('/:id', requirePermission('maintenance.manage'), async (req, res) => {
  const input = parse(maintenance.UpdateSchema, req.body);
  const m = await maintenance.updateMaintenance(currentUser(req), idParam(req), input);
  await logActivity(req, {
    action: input.status ? `MAINTENANCE_${input.status}` : 'MAINTENANCE_UPDATED',
    entityType: 'Asset',
    entityId: m.asset.id,
    description: `${currentUser(req).username} updated ${m.maintenanceNumber} for ${m.asset.assetCode}${input.status ? ` (${input.status.toLowerCase().replace('_', ' ')})` : ''}`,
  });
  ok(res, m);
});

// ─────────────────────────── /disposals ───────────────────────────

export const disposalsRouter = Router();

disposalsRouter.get('/', requirePermission('disposal.view'), async (req, res) => {
  const { rows, meta } = await disposals.listDisposals(currentUser(req), parse(disposals.ListDisposalsQuery, req.query));
  ok(res, rows, meta);
});

disposalsRouter.get('/:id', requirePermission('disposal.view'), async (req, res) => {
  ok(res, await disposals.getDisposal(currentUser(req), idParam(req)));
});

disposalsRouter.post('/', requirePermission('disposal.request'), async (req, res) => {
  const d = await disposals.proposeDisposal(currentUser(req), parse(disposals.ProposeSchema, req.body));
  await logActivity(req, {
    action: 'DISPOSAL_PROPOSED',
    entityType: 'Asset',
    entityId: d.asset.id,
    description: `${currentUser(req).username} proposed disposal of ${d.asset.assetCode} (${d.disposalNumber})`,
  });
  created(res, d);
});

disposalsRouter.post('/:id/approve', requirePermission('disposal.approve'), async (req, res) => {
  const d = await disposals.approveDisposal(currentUser(req), idParam(req), parse(disposals.ApproveSchema, req.body));
  await logActivity(req, { action: 'DISPOSED', entityType: 'Asset', entityId: d.asset.id, description: `${currentUser(req).username} approved disposal ${d.disposalNumber} of ${d.asset.assetCode}` });
  ok(res, d);
});

disposalsRouter.post('/:id/reject', requirePermission('disposal.approve'), async (req, res) => {
  const d = await disposals.rejectDisposal(currentUser(req), idParam(req), parse(disposals.RejectSchema, req.body));
  await logActivity(req, { action: 'DISPOSAL_REJECTED', entityType: 'Asset', entityId: d.asset.id, description: `${currentUser(req).username} rejected disposal ${d.disposalNumber} of ${d.asset.assetCode}` });
  ok(res, d);
});
