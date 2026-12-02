import { Router, type Request } from 'express';
import { z } from 'zod';
import { currentUser, requirePermission } from '../middleware/auth.js';
import { parse } from '../middleware/error-handler.js';
import type { PermissionCode } from '../auth/permissions.js';
import { AppError } from './errors.js';
import { created, ok } from './http.js';
import { pageArgs, pageMeta, paginationQuery } from './pagination.js';
import { logActivity } from './activity.js';

/**
 * Minimal structural view of a Prisma model delegate. Method shorthand keeps parameters
 * bivariant so every concrete delegate (prisma.department, prisma.staff …) is assignable.
 */
interface Delegate {
  findMany(args: object): Promise<object[]>;
  findUnique(args: object): Promise<object | null>;
  count(args: object): Promise<number>;
  create(args: object): Promise<object>;
  update(args: object): Promise<object>;
}

type Row = { id: number; isActive: boolean } & Record<string, unknown>;

/** Shape guaranteed by ListQuery at runtime (generic Zod spreads are too deep for TypeScript to infer). */
type ListQueryResult = {
  page: number;
  pageSize: number;
  search?: string;
  sortBy: string;
  sortDir: 'asc' | 'desc';
  status: 'active' | 'inactive' | 'all';
} & Record<string, unknown>;

export interface ReferenceConfig<C extends z.ZodType, U extends z.ZodType, F extends z.ZodRawShape> {
  /** Human name used in messages and the activity log, e.g. "Department". */
  entity: string;
  delegate: Delegate;
  managePermission: PermissionCode;
  viewPermission?: PermissionCode;
  createSchema: C;
  updateSchema: U;
  /** Text columns searched with LIKE. */
  searchFields: string[];
  sortable: string[];
  defaultSort: string;
  /** Extra list filters (validated from the query string) and how they map to a Prisma where clause. */
  filters?: F;
  buildWhere?: (filters: z.infer<z.ZodObject<F>>) => Record<string, unknown>;
  include?: Record<string, unknown>;
  /** Label for /options (select boxes), e.g. (r) => `${r.code} — ${r.name}`. */
  optionLabel: (row: Row) => string;
  optionSelect: Record<string, true>;
  /** Short identifier shown in log messages. */
  describe: (row: Row) => string;
  /** Rejects inputs that need cross-table checks (e.g. a referenced department must be active). */
  validate?: (data: Record<string, unknown>, existing?: Row) => Promise<void>;
  /** Called before deactivation; throw AppError.rule(...) to block it. */
  beforeDeactivate?: (row: Row) => Promise<void>;
}

const statusFilter = z.enum(['active', 'inactive', 'all']).default('all');

/** Builds list / options / read / create / update / activate / deactivate routes. Records are never hard-deleted. */
export function referenceRouter<C extends z.ZodType, U extends z.ZodType, F extends z.ZodRawShape>(
  cfg: ReferenceConfig<C, U, F>,
) {
  const router = Router();
  const view = requirePermission(cfg.viewPermission ?? 'org.view');
  const manage = requirePermission(cfg.managePermission);
  const ListQuery = z.object({
    ...paginationQuery,
    sortBy: z.enum(cfg.sortable as [string, ...string[]]).default(cfg.defaultSort),
    sortDir: z.enum(['asc', 'desc']).default('asc'),
    status: statusFilter,
    ...(cfg.filters ?? ({} as F)),
  });
  const entityType = cfg.entity.replace(/\s+/g, '');

  const load = async (id: number) => {
    const row = (await cfg.delegate.findUnique({ where: { id }, include: cfg.include })) as Row | null;
    if (!row) throw AppError.notFound(cfg.entity);
    return row;
  };
  const idParam = (req: Request) => parse(z.coerce.number().int().positive(), req.params.id);

  router.get('/', view, async (req, res) => {
    const q = parse(ListQuery, req.query) as unknown as ListQueryResult;
    const where: Record<string, unknown> = {
      ...(q.status === 'active' ? { isActive: true } : q.status === 'inactive' ? { isActive: false } : {}),
      ...(q.search ? { OR: cfg.searchFields.map((f) => ({ [f]: { contains: q.search } })) } : {}),
      ...(cfg.buildWhere ? cfg.buildWhere(q as never) : {}),
    };
    const [rows, total] = await Promise.all([
      cfg.delegate.findMany({ where, include: cfg.include, orderBy: { [q.sortBy]: q.sortDir }, ...pageArgs(q.page, q.pageSize) }),
      cfg.delegate.count({ where }),
    ]);
    ok(res, rows, pageMeta(q.page, q.pageSize, total));
  });

  /** Active records for select boxes (any signed-in user with view permission). */
  router.get('/options', view, async (req, res) => {
    const q = parse(z.object({ includeInactive: z.enum(['true', 'false']).optional(), ...(cfg.filters ?? ({} as F)) }), req.query) as unknown as { includeInactive?: 'true' | 'false' } & Record<string, unknown>;
    const rows = (await cfg.delegate.findMany({
      where: {
        ...(q.includeInactive === 'true' ? {} : { isActive: true }),
        ...(cfg.buildWhere ? cfg.buildWhere(q as never) : {}),
      },
      select: { id: true, isActive: true, ...cfg.optionSelect },
      orderBy: { [cfg.defaultSort]: 'asc' },
      take: 1000,
    })) as Row[];
    ok(res, rows.map((r) => ({ id: r.id, label: cfg.optionLabel(r), isActive: r.isActive, ...pick(r, Object.keys(cfg.optionSelect)) })));
  });

  router.get('/:id', view, async (req, res) => {
    ok(res, await load(idParam(req)));
  });

  router.post('/', manage, async (req, res) => {
    const data = parse(cfg.createSchema, req.body) as Record<string, unknown>;
    await cfg.validate?.(data);
    const row = (await cfg.delegate.create({ data, include: cfg.include })) as Row;
    await logActivity(req, {
      action: 'CREATED',
      entityType,
      entityId: row.id,
      description: `${currentUser(req).username} created ${cfg.entity.toLowerCase()} ${cfg.describe(row)}`,
    });
    created(res, row);
  });

  router.patch('/:id', manage, async (req, res) => {
    const id = idParam(req);
    const existing = await load(id);
    const data = parse(cfg.updateSchema, req.body) as Record<string, unknown>;
    await cfg.validate?.(data, existing);
    const row = (await cfg.delegate.update({ where: { id }, data, include: cfg.include })) as Row;
    const changed = Object.keys(data).filter((k) => String(existing[k] ?? '') !== String(data[k] ?? ''));
    await logActivity(req, {
      action: 'UPDATED',
      entityType,
      entityId: id,
      description: `${currentUser(req).username} updated ${cfg.entity.toLowerCase()} ${cfg.describe(row)}${changed.length ? ` (${changed.join(', ')})` : ''}`,
      metadata: { changed },
    });
    ok(res, row);
  });

  for (const action of ['activate', 'deactivate'] as const) {
    router.post(`/:id/${action}`, manage, async (req, res) => {
      const id = idParam(req);
      const existing = await load(id);
      if (action === 'deactivate') await cfg.beforeDeactivate?.(existing);
      const row = (await cfg.delegate.update({ where: { id }, data: { isActive: action === 'activate' }, include: cfg.include })) as Row;
      await logActivity(req, {
        action: action === 'activate' ? 'ACTIVATED' : 'DEACTIVATED',
        entityType,
        entityId: id,
        description: `${currentUser(req).username} ${action}d ${cfg.entity.toLowerCase()} ${cfg.describe(row)}`,
      });
      ok(res, row);
    });
  }

  return router;
}

function pick(row: Record<string, unknown>, keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, row[k]]));
}

// ── Shared field schemas ──────────────────────────────────────────────

/** Optional text: trims, turns "" into null. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters`)
    .optional()
    .nullable()
    .transform((v) => (v === undefined ? undefined : v ? v : null));

export const requiredText = (max: number, label = 'This field') =>
  z.string().trim().min(1, `${label} is required`).max(max, `At most ${max} characters`);

export const codeField = (max: number) =>
  z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9-]*$/, 'Use letters, digits and hyphens')
    .min(2, 'At least 2 characters')
    .max(max, `At most ${max} characters`);

export const optionalEmail = z
  .union([z.email('Enter a valid email address').max(160), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v === undefined ? undefined : v ? v : null));

export const optionalPhone = z
  .string()
  .trim()
  .max(30)
  .regex(/^[+\d\s()-]*$/, 'Use digits, spaces, +, - or parentheses')
  .optional()
  .nullable()
  .transform((v) => (v === undefined ? undefined : v ? v : null));

export const optionalId = z
  .union([z.coerce.number().int().positive(), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v === undefined ? undefined : typeof v === "number" ? v : null));
