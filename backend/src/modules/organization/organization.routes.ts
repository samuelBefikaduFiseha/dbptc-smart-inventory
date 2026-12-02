import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import {
  codeField,
  optionalEmail,
  optionalId,
  optionalPhone,
  optionalText,
  referenceRouter,
  requiredText,
} from '../../lib/reference-router.js';

/** A referenced department must exist and be active (unless it is unchanged on an existing record). */
async function assertActiveDepartment(id: unknown, current?: unknown) {
  if (typeof id !== 'number' || id === current) return;
  const d = await prisma.department.findUnique({ where: { id } });
  if (!d) throw new AppError(400, 'VALIDATION_ERROR', 'Department not found.', { fields: { departmentId: 'Choose a department' } });
  if (!d.isActive) {
    throw new AppError(400, 'VALIDATION_ERROR', 'This department is inactive.', { fields: { departmentId: 'This department is inactive' } });
  }
}

const idFilter = z.coerce.number().int().positive().optional();

// ── Departments ──────────────────────────────────────────────────────
const departmentBase = {
  name: requiredText(120, 'Name'),
  description: optionalText(255),
  phone: optionalPhone,
};
export const departmentsRouter = referenceRouter({
  entity: 'Department',
  delegate: prisma.department,
  managePermission: 'departments.manage',
  // The code is part of every asset code issued for the department, so it is fixed once created.
  createSchema: z.object({ code: codeField(12), ...departmentBase }),
  updateSchema: z.object(departmentBase).partial(),
  searchFields: ['code', 'name'],
  sortable: ['code', 'name', 'createdAt'],
  defaultSort: 'name',
  include: { _count: { select: { staff: true, assets: true, users: true } } },
  optionLabel: (r) => `${r.name} (${r.code})`,
  optionSelect: { code: true, name: true },
  describe: (r) => String(r.code),
  beforeDeactivate: async (row) => {
    const users = await prisma.user.count({ where: { departmentId: row.id, isActive: true } });
    if (users > 0) {
      throw AppError.rule(`${users} active user account(s) belong to this department. Move or deactivate them first.`);
    }
  },
});

// ── Categories ───────────────────────────────────────────────────────
const categoryBase = {
  name: requiredText(100, 'Name'),
  kind: z.enum(['ASSET', 'STOCK'], 'Choose fixed asset or stock item'),
  description: optionalText(255),
};
export const categoriesRouter = referenceRouter({
  entity: 'Category',
  delegate: prisma.category,
  managePermission: 'categories.manage',
  createSchema: z.object({ code: codeField(12), ...categoryBase }),
  updateSchema: z.object(categoryBase).partial(),
  searchFields: ['code', 'name'],
  sortable: ['code', 'name', 'kind', 'createdAt'],
  defaultSort: 'name',
  filters: { kind: z.enum(['ASSET', 'STOCK']).optional() },
  buildWhere: (f) => (f.kind ? { kind: f.kind } : {}),
  include: { _count: { select: { assets: true, stockItems: true } } },
  optionLabel: (r) => String(r.name),
  optionSelect: { code: true, name: true, kind: true },
  describe: (r) => String(r.code),
  validate: async (data, existing) => {
    // Changing kind would mis-classify existing records.
    if (existing && data.kind && data.kind !== existing.kind) {
      const used = await prisma.category.findUnique({
        where: { id: existing.id },
        select: { _count: { select: { assets: true, stockItems: true } } },
      });
      if (used && used._count.assets + used._count.stockItems > 0) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Category type cannot change once items use it.', {
          fields: { kind: 'Cannot change: records already use this category' },
        });
      }
    }
  },
});

// ── Locations ────────────────────────────────────────────────────────
const locationBase = {
  name: requiredText(120, 'Name'),
  building: optionalText(80),
  floor: optionalText(20),
  room: optionalText(40),
  departmentId: optionalId,
};
export const locationsRouter = referenceRouter({
  entity: 'Location',
  delegate: prisma.location,
  managePermission: 'locations.manage',
  createSchema: z.object({ code: codeField(20), ...locationBase }),
  updateSchema: z.object(locationBase).partial(),
  searchFields: ['code', 'name', 'building', 'room'],
  sortable: ['code', 'name', 'building', 'createdAt'],
  defaultSort: 'name',
  filters: { departmentId: idFilter },
  buildWhere: (f) => (f.departmentId ? { departmentId: f.departmentId } : {}),
  include: { department: { select: { id: true, code: true, name: true } }, _count: { select: { assets: true } } },
  optionLabel: (r) => `${r.name} (${r.code})`,
  optionSelect: { code: true, name: true, departmentId: true },
  describe: (r) => String(r.code),
  validate: (data, existing) => assertActiveDepartment(data.departmentId, existing?.departmentId),
});

// ── Suppliers ────────────────────────────────────────────────────────
const supplierBase = {
  name: requiredText(160, 'Name'),
  contactPerson: optionalText(120),
  phone: optionalPhone,
  email: optionalEmail,
  address: optionalText(255),
  tinNumber: z
    .string()
    .trim()
    .regex(/^\d{0,20}$/, 'TIN must contain digits only')
    .optional()
    .nullable()
    .transform((v) => (v === undefined ? undefined : v ? v : null)),
};
export const suppliersRouter = referenceRouter({
  entity: 'Supplier',
  delegate: prisma.supplier,
  managePermission: 'suppliers.manage',
  createSchema: z.object({ code: codeField(20), ...supplierBase }),
  updateSchema: z.object(supplierBase).partial(),
  searchFields: ['code', 'name', 'contactPerson', 'tinNumber'],
  sortable: ['code', 'name', 'createdAt'],
  defaultSort: 'name',
  include: { _count: { select: { assets: true, stockItems: true } } },
  optionLabel: (r) => String(r.name),
  optionSelect: { code: true, name: true },
  describe: (r) => String(r.code),
});

// ── Staff ────────────────────────────────────────────────────────────
const staffBase = {
  fullName: requiredText(120, 'Full name'),
  position: optionalText(100),
  departmentId: z.coerce.number({ error: 'Choose a department' }).int().positive('Choose a department'),
  phone: optionalPhone,
  email: optionalEmail,
};
export const staffRouter = referenceRouter({
  entity: 'Staff member',
  delegate: prisma.staff,
  managePermission: 'staff.manage',
  createSchema: z.object({ staffNumber: codeField(30), ...staffBase }),
  updateSchema: z.object(staffBase).partial(),
  searchFields: ['staffNumber', 'fullName', 'position', 'email'],
  sortable: ['staffNumber', 'fullName', 'createdAt'],
  defaultSort: 'fullName',
  filters: { departmentId: idFilter },
  buildWhere: (f) => (f.departmentId ? { departmentId: f.departmentId } : {}),
  include: {
    department: { select: { id: true, code: true, name: true } },
    user: { select: { id: true, username: true } },
    _count: { select: { custodianOf: true } },
  },
  optionLabel: (r) => `${r.fullName} (${r.staffNumber})`,
  optionSelect: { staffNumber: true, fullName: true, departmentId: true },
  describe: (r) => `${r.fullName} (${r.staffNumber})`,
  validate: (data, existing) => assertActiveDepartment(data.departmentId, existing?.departmentId),
  beforeDeactivate: async (row) => {
    const [custody, assignments] = await Promise.all([
      prisma.asset.count({ where: { custodianId: row.id, status: { not: 'DISPOSED' } } }),
      prisma.assetAssignment.count({ where: { staffId: row.id, status: 'ACTIVE' } }),
    ]);
    if (custody + assignments > 0) {
      throw AppError.rule('This staff member still holds college property. Record its return or transfer first.');
    }
  },
});

export const organizationRouter = Router();
organizationRouter.use('/departments', departmentsRouter);
organizationRouter.use('/categories', categoriesRouter);
organizationRouter.use('/locations', locationsRouter);
organizationRouter.use('/suppliers', suppliersRouter);
organizationRouter.use('/staff', staffRouter);
