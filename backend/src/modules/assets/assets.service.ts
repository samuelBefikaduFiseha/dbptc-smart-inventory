import { z } from 'zod';
import { AssetCondition, AssetStatus, Prisma } from '@prisma/client';
import { prisma, type Tx } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { pageArgs, pageMeta, paginationQuery } from '../../lib/pagination.js';
import { generateQrToken } from '../../lib/tokens.js';
import { nextAssetCode } from '../../lib/sequence.js';
import { optionalId, optionalText, requiredText } from '../../lib/reference-router.js';
import { departmentScope, hasPermission, type AuthUser } from '../../middleware/auth.js';
import { getSettings } from '../settings/settings.service.js';

// ─────────────────────────── Shapes ───────────────────────────

export const assetInclude = {
  category: { select: { id: true, code: true, name: true } },
  department: { select: { id: true, code: true, name: true } },
  location: { select: { id: true, code: true, name: true, building: true, room: true } },
  custodian: { select: { id: true, staffNumber: true, fullName: true } },
  supplier: { select: { id: true, code: true, name: true } },
  registeredBy: { select: { id: true, username: true, fullName: true } },
} satisfies Prisma.AssetInclude;

export type AssetRow = Prisma.AssetGetPayload<{ include: typeof assetInclude }>;

/** The QR token is never sent in list responses; it is only exposed to users who may print labels. */
export function present(asset: AssetRow, user: AuthUser) {
  const { qrToken, photoPath, ...rest } = asset;
  return {
    ...rest,
    photoUrl: photoPath ? `/api/v1/files/${photoPath}` : null,
    qrToken: hasPermission(user, 'assets.qr') ? qrToken : undefined,
  };
}

// ─────────────────────────── Validation ───────────────────────────

const dateOnly = z.iso.date('Use a valid date (YYYY-MM-DD)');
const optionalDate = z
  .union([dateOnly, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v === undefined ? undefined : v ? new Date(`${v}T00:00:00.000Z`) : null));
const id = z.coerce.number().int().positive();
const price = z.coerce
  .number('Enter the price in birr')
  .min(0, 'Price cannot be negative')
  .max(999_999_999_999.99, 'Price is too large')
  .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, 'Use at most two decimal places');

const editable = {
  name: requiredText(160, 'Property name'),
  categoryId: id,
  locationId: optionalId,
  supplierId: optionalId,
  description: optionalText(2000),
  brand: optionalText(80),
  model: optionalText(80),
  serialNumber: optionalText(100),
  acquisitionDate: optionalDate,
  acquisitionPrice: price,
  warrantyExpiry: optionalDate,
  condition: z.enum(AssetCondition),
  notes: optionalText(2000),
};

export const CreateAssetSchema = z
  .object({ ...editable, departmentId: id, acquisitionPrice: price.default(0), condition: z.enum(AssetCondition).default('NEW') })
  .strict();

/**
 * Department, custodian and status are not editable here: they change only through
 * the transfer, issuance, return, maintenance, disposal and audit workflows so that
 * every change leaves a record. The asset code and QR token never change.
 */
export const UpdateAssetSchema = z.object(editable).partial().strict();

export type CreateAssetInput = z.infer<typeof CreateAssetSchema>;
export type UpdateAssetInput = z.infer<typeof UpdateAssetSchema>;

const idFilter = z.coerce.number().int().positive().optional();
export const ListAssetsQuery = z.object({
  ...paginationQuery,
  sortBy: z.enum(['assetCode', 'name', 'acquisitionDate', 'acquisitionPrice', 'createdAt', 'status', 'condition']).default('createdAt'),
  categoryId: idFilter,
  departmentId: idFilter,
  locationId: idFilter,
  custodianId: idFilter,
  supplierId: idFilter,
  status: z.enum(AssetStatus).optional(),
  condition: z.enum(AssetCondition).optional(),
  acquiredFrom: dateOnly.optional(),
  acquiredTo: dateOnly.optional(),
  archived: z.enum(['false', 'true', 'all']).default('false'),
});
export type ListAssetsQuery = z.infer<typeof ListAssetsQuery>;

/** Filters accepted when printing labels for "everything that matches". */
export const LabelFilters = ListAssetsQuery.omit({ page: true, pageSize: true, sortBy: true, sortDir: true });

// ─────────────────────────── Scope ───────────────────────────

export function scopeOf(user: AuthUser) {
  return departmentScope(user, 'assets.view_all');
}

export function buildWhere(q: Omit<Partial<ListAssetsQuery>, 'page' | 'pageSize' | 'sortBy' | 'sortDir'>, scope: number | null) {
  const and: Prisma.AssetWhereInput[] = [];
  if (scope !== null) and.push({ departmentId: scope });
  if (q.search) {
    const s = q.search;
    and.push({
      OR: [
        { assetCode: { contains: s } },
        { name: { contains: s } },
        { serialNumber: { contains: s } },
        { brand: { contains: s } },
        { model: { contains: s } },
      ],
    });
  }
  for (const key of ['categoryId', 'departmentId', 'locationId', 'custodianId', 'supplierId', 'status', 'condition'] as const) {
    if (q[key] !== undefined) and.push({ [key]: q[key] });
  }
  if (q.acquiredFrom || q.acquiredTo) {
    and.push({
      acquisitionDate: {
        ...(q.acquiredFrom ? { gte: new Date(`${q.acquiredFrom}T00:00:00.000Z`) } : {}),
        ...(q.acquiredTo ? { lte: new Date(`${q.acquiredTo}T00:00:00.000Z`) } : {}),
      },
    });
  }
  if ((q.archived ?? 'false') !== 'all') and.push({ isArchived: q.archived === 'true' });
  return { AND: and } satisfies Prisma.AssetWhereInput;
}

/** Loads an asset the user may see. Out-of-scope assets are reported as "not found" so their existence is not disclosed. */
export async function findVisible(user: AuthUser, assetId: number, db: Tx = prisma) {
  const asset = await db.asset.findUnique({ where: { id: assetId }, include: assetInclude });
  const scope = scopeOf(user);
  if (!asset || (scope !== null && asset.departmentId !== scope)) throw AppError.notFound('Property');
  return asset;
}

// ─────────────────────────── Queries ───────────────────────────

export async function listAssets(user: AuthUser, q: ListAssetsQuery) {
  const where = buildWhere(q, scopeOf(user));
  const [rows, total] = await prisma.$transaction([
    prisma.asset.findMany({
      where,
      include: assetInclude,
      orderBy: [{ [q.sortBy]: q.sortDir }, { id: q.sortDir }],
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.asset.count({ where }),
  ]);
  return { rows: rows.map((r) => present(r, user)), meta: pageMeta(q.page, q.pageSize, total) };
}

export async function getAsset(user: AuthUser, assetId: number) {
  const asset = await findVisible(user, assetId);
  const activeAssignment = await prisma.assetAssignment.findFirst({
    where: { assetId, status: 'ACTIVE' },
    select: {
      id: true, assignmentNumber: true, issuedAt: true, expectedReturnAt: true, purpose: true, returnRequestedAt: true,
      department: { select: { id: true, code: true, name: true } },
      staff: { select: { id: true, staffNumber: true, fullName: true } },
    },
  });
  const [openMaintenance, pendingDisposal] = await Promise.all([
    prisma.maintenanceRecord.findFirst({
      where: { assetId, status: { in: ['REPORTED', 'IN_PROGRESS'] } },
      select: { id: true, maintenanceNumber: true, status: true, problem: true, technician: true, requestedAt: true },
    }),
    prisma.disposalRecord.findFirst({ where: { assetId, status: 'PENDING' }, select: { id: true, disposalNumber: true, createdAt: true } }),
  ]);
  // A pending disposal freezes the asset: no workflow actions until it is decided.
  const actions = allowedActions(user, asset).filter((a) => !pendingDisposal || ['view', 'edit', 'print_label', 'audit_verify'].includes(a));
  return { ...present(asset, user), activeAssignment, openMaintenance, pendingDisposal, actions };
}

// ─────────────────────────── Commands ───────────────────────────

async function validateRefs(
  tx: Tx,
  input: { categoryId?: number; locationId?: number | null; supplierId?: number | null },
  departmentId: number,
  current?: { categoryId: number; locationId: number | null; supplierId: number | null },
) {
  const fields: Record<string, string> = {};
  // Unchanged references are accepted even if they have since been deactivated.
  if (input.categoryId !== undefined && input.categoryId !== current?.categoryId) {
    const c = await tx.category.findUnique({ where: { id: input.categoryId } });
    if (!c || !c.isActive) fields.categoryId = 'Choose an active category';
    else if (c.kind !== 'ASSET') fields.categoryId = 'This is a stock category; choose a fixed-asset category';
  }
  if (input.locationId && input.locationId !== current?.locationId) {
    const l = await tx.location.findUnique({ where: { id: input.locationId } });
    if (!l || !l.isActive) fields.locationId = 'Choose an active location';
    else if (l.departmentId !== null && l.departmentId !== departmentId)
      fields.locationId = 'This location belongs to another department';
  }
  if (input.supplierId && input.supplierId !== current?.supplierId) {
    const s = await tx.supplier.findUnique({ where: { id: input.supplierId } });
    if (!s || !s.isActive) fields.supplierId = 'Choose an active supplier';
  }
  if (Object.keys(fields).length) throw AppError.rule('Please correct the highlighted fields.', { fields });
}

function checkDates(input: { acquisitionDate?: Date | null; warrantyExpiry?: Date | null }, acquisitionDate?: Date | null) {
  const fields: Record<string, string> = {};
  const today = new Date();
  today.setUTCHours(23, 59, 59, 999);
  if (input.acquisitionDate && input.acquisitionDate > today) fields.acquisitionDate = 'Acquisition date cannot be in the future';
  const acquired = input.acquisitionDate !== undefined ? input.acquisitionDate : acquisitionDate;
  if (input.warrantyExpiry && acquired && input.warrantyExpiry < acquired)
    fields.warrantyExpiry = 'Warranty cannot expire before the acquisition date';
  if (Object.keys(fields).length) throw AppError.rule('Please correct the highlighted fields.', { fields });
}

export async function createAsset(user: AuthUser, input: CreateAssetInput) {
  checkDates(input);
  const scope = scopeOf(user);
  if (scope !== null && input.departmentId !== scope)
    throw AppError.rule('You can only register property for your own department.', { fields: { departmentId: 'Choose your own department' } });

  const settings = await getSettings();
  return prisma.$transaction(async (tx) => {
    const department = await tx.department.findUnique({ where: { id: input.departmentId } });
    if (!department || !department.isActive)
      throw AppError.rule('Please correct the highlighted fields.', { fields: { departmentId: 'Choose an active department' } });
    await validateRefs(tx, input, department.id);

    // The code embeds the registering department but never changes afterwards, even after a transfer.
    const assetCode = await nextAssetCode(tx, settings.application.assetCodePrefix, department.code, settings.academicYear.ethiopian);
    return tx.asset.create({
      data: {
        ...input,
        assetCode,
        qrToken: generateQrToken(),
        status: 'AVAILABLE',
        registeredById: user.id,
      },
      include: assetInclude,
    });
  });
}

function assertEditable(asset: { isArchived: boolean; status: AssetStatus }) {
  if (asset.isArchived) throw AppError.rule('Archived properties cannot be changed. Restore the property first.');
  if (asset.status === 'DISPOSED') throw AppError.rule('Disposed properties cannot be changed.');
}

export async function updateAsset(user: AuthUser, assetId: number, input: UpdateAssetInput) {
  return prisma.$transaction(async (tx) => {
    const current = await findVisible(user, assetId, tx);
    assertEditable(current);
    checkDates(input, current.acquisitionDate);
    await validateRefs(tx, input, current.departmentId, current);
    const changed = (Object.keys(input) as (keyof UpdateAssetInput)[]).filter((k) => {
      const a = input[k] as unknown;
      const b = current[k] as unknown;
      if (a instanceof Date || b instanceof Date) return (a as Date | null)?.getTime() !== (b as Date | null)?.getTime();
      if (b instanceof Prisma.Decimal) return !b.equals(a as number);
      return a !== b;
    });
    const asset = await tx.asset.update({ where: { id: assetId }, data: input, include: assetInclude });
    return { asset, changed };
  });
}

export async function setArchived(user: AuthUser, assetId: number, archived: boolean) {
  return prisma.$transaction(async (tx) => {
    const asset = await findVisible(user, assetId, tx);
    if (asset.isArchived === archived)
      throw AppError.rule(archived ? 'This property is already archived.' : 'This property is not archived.');
    if (archived) {
      if (asset.status === 'ISSUED') throw AppError.rule('Issued property cannot be archived. Record its return first.');
      if (asset.status === 'UNDER_MAINTENANCE') throw AppError.rule('Property under maintenance cannot be archived.');
      const pending = await tx.disposalRecord.count({ where: { assetId, status: 'PENDING' } });
      if (pending) throw AppError.rule('This property has a pending disposal request.');
    }
    return tx.asset.update({
      where: { id: assetId },
      data: { isArchived: archived, archivedAt: archived ? new Date() : null },
      include: assetInclude,
    });
  });
}

export async function setPhoto(user: AuthUser, assetId: number, photoPath: string | null) {
  const current = await findVisible(user, assetId);
  assertEditable(current);
  const asset = await prisma.asset.update({ where: { id: assetId }, data: { photoPath }, include: assetInclude });
  return { asset, previous: current.photoPath };
}

// ─────────────────────────── History ───────────────────────────

export interface HistoryEvent {
  at: Date;
  type: string;
  title: string;
  detail?: string | null;
  by?: string | null;
  reference?: string | null;
}

/**
 * Complete property history, assembled from the workflow records themselves (so the
 * timeline cannot drift from the data) plus activity-log entries for direct edits.
 */
export async function getHistory(user: AuthUser, assetId: number): Promise<HistoryEvent[]> {
  const asset = await findVisible(user, assetId);
  const who = { select: { fullName: true, username: true } } as const;
  const [assignments, transfers, maintenance, disposals, audits, logs] = await Promise.all([
    prisma.assetAssignment.findMany({
      where: { assetId },
      include: { department: true, staff: true, issuedBy: who, return: { include: { receivedBy: who } } },
    }),
    prisma.assetTransfer.findMany({
      where: { assetId },
      include: { fromDepartment: true, toDepartment: true, fromLocation: true, toLocation: true, requestedBy: who },
    }),
    prisma.maintenanceRecord.findMany({ where: { assetId }, include: { reportedBy: who } }),
    prisma.disposalRecord.findMany({ where: { assetId }, include: { requestedBy: who, approvedBy: who } }),
    prisma.auditItem.findMany({ where: { assetId, verifiedAt: { not: null } }, include: { audit: true, verifiedBy: who } }),
    prisma.activityLog.findMany({
      where: { entityType: 'Asset', entityId: String(assetId), action: { in: ['UPDATED', 'ARCHIVED', 'RESTORED', 'PHOTO_UPDATED', 'PHOTO_REMOVED'] } },
      include: { user: who },
    }),
  ]);

  const name = (u: { fullName: string } | null | undefined) => u?.fullName ?? null;
  const human = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
  const events: HistoryEvent[] = [
    {
      at: asset.createdAt,
      type: 'REGISTERED',
      title: 'Registered',
      detail: `Registered to ${asset.department.name} as ${asset.assetCode}`,
      by: name(asset.registeredBy),
    },
  ];
  for (const a of assignments) {
    events.push({
      at: a.issuedAt,
      type: 'ISSUED',
      title: 'Issued',
      detail: `To ${a.staff?.fullName ?? a.department.name}${a.purpose ? ` — ${a.purpose}` : ''}`,
      by: name(a.issuedBy),
      reference: a.assignmentNumber,
    });
    if (a.return) {
      events.push({
        at: a.return.returnedAt,
        type: 'RETURNED',
        title: 'Returned',
        detail: `Condition on return: ${human(a.return.condition)}${a.return.damageDescription ? ` — ${a.return.damageDescription}` : ''}`,
        by: name(a.return.receivedBy),
        reference: a.return.returnNumber,
      });
    }
  }
  for (const t of transfers) {
    events.push({
      at: t.transferDate,
      type: 'TRANSFERRED',
      title: t.status === 'COMPLETED' ? 'Transferred' : `Transfer ${human(t.status)}`,
      detail: `${t.fromDepartment.name}${t.fromLocation ? ` (${t.fromLocation.name})` : ''} → ${t.toDepartment.name}${t.toLocation ? ` (${t.toLocation.name})` : ''}. ${t.reason}`,
      by: name(t.requestedBy),
      reference: t.transferNumber,
    });
  }
  for (const m of maintenance) {
    events.push({ at: m.requestedAt, type: 'MAINTENANCE', title: 'Maintenance reported', detail: m.problem, by: name(m.reportedBy), reference: m.maintenanceNumber });
    if (m.completedAt) {
      events.push({
        at: m.completedAt,
        type: 'MAINTENANCE',
        title: `Maintenance ${human(m.status)}`,
        detail: m.finalCondition ? `Condition after maintenance: ${human(m.finalCondition)}` : m.remarks,
        reference: m.maintenanceNumber,
      });
    }
  }
  for (const d of disposals) {
    events.push({ at: d.createdAt, type: 'DISPOSAL', title: 'Disposal proposed', detail: `${human(d.method)} — ${d.reason}`, by: name(d.requestedBy), reference: d.disposalNumber });
    if (d.approvedAt) {
      events.push({ at: d.approvedAt, type: 'DISPOSAL', title: `Disposal ${human(d.status)}`, detail: d.reviewComment, by: name(d.approvedBy), reference: d.disposalNumber });
    }
  }
  for (const i of audits) {
    events.push({
      at: i.verifiedAt!,
      type: 'AUDIT',
      title: `Audit: ${human(i.result)}`,
      detail: `${i.audit.title}${i.remarks ? ` — ${i.remarks}` : ''}`,
      by: name(i.verifiedBy),
      reference: i.audit.auditNumber,
    });
  }
  for (const l of logs) {
    events.push({ at: l.createdAt, type: l.action, title: human(l.action), detail: l.description, by: name(l.user) });
  }
  return events.sort((a, b) => b.at.getTime() - a.at.getTime());
}

// ─────────────────────────── Scan ───────────────────────────

export const QR_TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

/** Actions the scanning user may take on this asset right now (permission and state). */
export function allowedActions(user: AuthUser, asset: { status: AssetStatus; isArchived: boolean }) {
  const can = (p: Parameters<typeof hasPermission>[1]) => hasPermission(user, p);
  const live = !asset.isArchived && asset.status !== 'DISPOSED';
  const actions: string[] = ['view'];
  if (can('assets.update') && live) actions.push('edit');
  if (can('assets.qr')) actions.push('print_label');
  if (can('assets.issue') && live && asset.status === 'AVAILABLE') actions.push('issue');
  if (can('assets.return') && asset.status === 'ISSUED') actions.push('return');
  if (can('assets.request_return') && asset.status === 'ISSUED') actions.push('request_return');
  if (can('assets.transfer') && live && asset.status !== 'ISSUED') actions.push('transfer');
  if (can('maintenance.manage') && live && asset.status !== 'UNDER_MAINTENANCE' && asset.status !== 'ISSUED') actions.push('report_maintenance');
  if (can('disposal.request') && live && (asset.status === 'AVAILABLE' || asset.status === 'MISSING')) actions.push('propose_disposal');
  if (can('audits.conduct') && !asset.isArchived) actions.push('audit_verify');
  return actions;
}

/**
 * Resolves a scanned QR token (or a typed asset code). The token only identifies the
 * asset: the caller must be signed in, and users outside the asset's department see a
 * limited summary with no actions.
 */
export async function resolveScan(user: AuthUser, where: { qrToken: string } | { assetCode: string }) {
  const asset = await prisma.asset.findUnique({ where: where as Prisma.AssetWhereUniqueInput, include: assetInclude });
  if (!asset) {
    throw 'qrToken' in where
      ? new AppError(404, 'NOT_FOUND', 'This QR code is not registered in the property system.')
      : new AppError(404, 'NOT_FOUND', `No property has the code ${where.assetCode}.`);
  }
  const scope = scopeOf(user);
  if (scope !== null && asset.departmentId !== scope) {
    return {
      access: 'limited' as const,
      asset: {
        id: asset.id,
        assetCode: asset.assetCode,
        name: asset.name,
        category: asset.category,
        department: asset.department,
        status: asset.status,
        isArchived: asset.isArchived,
      },
      actions: [] as string[],
    };
  }
  return { access: 'full' as const, asset: present(asset, user), actions: allowedActions(user, asset) };
}
