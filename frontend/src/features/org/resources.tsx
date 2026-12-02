import { z } from 'zod';
import type { ColumnDef } from '@tanstack/react-table';
import { Badge } from '@/components/ui/badge';
import { formatNumber } from '@/lib/format';
import type { ReferenceRow } from './api';
import type { ResourceConfig } from './reference-page';

// ── Shared client-side rules (mirror the API; the server re-validates everything) ──
const code = (max: number) =>
  z
    .string()
    .trim()
    .min(2, 'At least 2 characters')
    .max(max, `At most ${max} characters`)
    .regex(/^[A-Za-z0-9][A-Za-z0-9-]*$/, 'Use letters, digits and hyphens');
const required = (label: string, max: number) => z.string().trim().min(1, `${label} is required`).max(max, `At most ${max} characters`);
const optional = (max: number) => z.string().trim().max(max, `At most ${max} characters`);
const phone = z.string().trim().max(30).regex(/^[+\d\s()-]*$/, 'Use digits, spaces, +, - or parentheses');
const email = z.union([z.email('Enter a valid email address'), z.literal('')]);

type Col = ColumnDef<ReferenceRow, unknown>;
const text = (key: string, header: string, opts: Partial<Col> = {}): Col => ({
  accessorKey: key,
  header,
  cell: ({ row }) => (row.original[key] as string | null) || <span className="text-muted-foreground">—</span>,
  ...opts,
});
const codeCol = (key = 'code', header = 'Code'): Col => ({
  accessorKey: key,
  header,
  cell: ({ row }) => <span className="font-mono text-label">{String(row.original[key])}</span>,
});
const nameCol = (key = 'name', header = 'Name'): Col => ({
  accessorKey: key,
  header,
  cell: ({ row }) => <span className="font-medium">{String(row.original[key])}</span>,
});
const countCol = (id: string, header: string, get: (r: ReferenceRow) => number): Col => ({
  id,
  header,
  enableSorting: false,
  cell: ({ row }) => <span className="tabular-nums">{formatNumber(get(row.original))}</span>,
});
const count = (r: ReferenceRow, key: string) => ((r._count as Record<string, number> | undefined)?.[key] ?? 0);
const deptCell: Col = {
  id: 'department',
  header: 'Department',
  enableSorting: false,
  cell: ({ row }) => {
    const d = row.original.department as { code: string; name: string } | null;
    return d ? <span title={d.name}>{d.code}</span> : <span className="text-muted-foreground">—</span>;
  },
};

// ─────────────────────────── Departments ───────────────────────────
export const departmentsConfig: ResourceConfig = {
  resource: 'departments',
  title: 'Departments',
  singular: 'Department',
  description: 'Academic and administrative departments that hold college property.',
  managePermission: 'departments.manage',
  schema: z.object({ code: code(12), name: required('Name', 120), description: optional(255), phone }),
  fields: [
    { name: 'code', label: 'Code', type: 'code', required: true, createOnly: true, placeholder: 'ICT', hint: 'Used in new asset codes, e.g. DBPTC-ICT-2019-0001.' },
    { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'Information and Communication Technology' },
    { name: 'phone', label: 'Phone', type: 'tel' },
    { name: 'description', label: 'Description', type: 'textarea' },
  ],
  columns: [
    codeCol(),
    nameCol(),
    countCol('staff', 'Staff', (r) => count(r, 'staff')),
    countCol('users', 'Users', (r) => count(r, 'users')),
    countCol('assets', 'Properties', (r) => count(r, 'assets')),
  ],
  defaultSort: 'name',
  searchPlaceholder: 'Search code or name…',
  emptyDescription: 'Add the college departments so property can be assigned to them.',
  rowLabel: (r) => `${r.name}`,
  deactivateWarning: 'Departments with active user accounts cannot be deactivated.',
};

// ─────────────────────────── Categories ───────────────────────────
const KIND_OPTIONS = [
  { value: 'ASSET', label: 'Fixed asset (individual QR)' },
  { value: 'STOCK', label: 'Stock item (by quantity)' },
];
export const categoriesConfig: ResourceConfig = {
  resource: 'categories',
  title: 'Property categories',
  singular: 'Category',
  description: 'Groups for fixed assets (computers, furniture …) and consumable stock (paper, toner …).',
  managePermission: 'categories.manage',
  schema: z.object({
    code: code(12),
    name: required('Name', 100),
    kind: z.enum(['ASSET', 'STOCK'], 'Choose the category type'),
    description: optional(255),
  }) as unknown as z.ZodType<Record<string, string>, Record<string, string>>,
  fields: [
    { name: 'code', label: 'Code', type: 'code', required: true, createOnly: true, placeholder: 'COMP' },
    { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'Computers and Laptops' },
    { name: 'kind', label: 'Type', type: 'select', required: true, options: KIND_OPTIONS, full: true, hint: 'Cannot change once records use the category.' },
    { name: 'description', label: 'Description', type: 'textarea' },
  ],
  columns: [
    codeCol(),
    nameCol(),
    {
      accessorKey: 'kind',
      header: 'Type',
      cell: ({ row }) =>
        row.original.kind === 'ASSET' ? <Badge tone="primary">Fixed asset</Badge> : <Badge tone="gold">Stock item</Badge>,
    },
    countCol('used', 'Records', (r) => count(r, 'assets') + count(r, 'stockItems')),
  ],
  filters: [{ key: 'kind', allLabel: 'All types', options: KIND_OPTIONS.map((o) => ({ ...o, label: o.label.split(' (')[0]! })) }],
  defaultSort: 'name',
  searchPlaceholder: 'Search code or name…',
  emptyDescription: 'Create categories before registering property or stock items.',
  rowLabel: (r) => `${r.name}`,
};

// ─────────────────────────── Locations ───────────────────────────
export const locationsConfig: ResourceConfig = {
  resource: 'locations',
  title: 'Property locations',
  singular: 'Location',
  description: 'Rooms, labs, workshops and stores where property is kept.',
  managePermission: 'locations.manage',
  schema: z.object({
    code: code(20),
    name: required('Name', 120),
    building: optional(80),
    floor: optional(20),
    room: optional(40),
    departmentId: z.string(),
  }),
  fields: [
    { name: 'code', label: 'Code', type: 'code', required: true, createOnly: true, placeholder: 'ICT-LAB1' },
    { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'ICT Computer Lab 1' },
    { name: 'building', label: 'Building', type: 'text', placeholder: 'Block A' },
    { name: 'floor', label: 'Floor', type: 'text', placeholder: 'G, 1, 2…' },
    { name: 'room', label: 'Room', type: 'text', placeholder: 'A-101' },
    { name: 'departmentId', label: 'Responsible department', type: 'select', resource: 'departments', allowNone: true, placeholder: 'None' },
  ],
  columns: [
    codeCol(),
    nameCol(),
    text('building', 'Building'),
    text('room', 'Room', { enableSorting: false }),
    deptCell,
    countCol('assets', 'Properties', (r) => count(r, 'assets')),
  ],
  filters: [{ key: 'departmentId', allLabel: 'All departments', resource: 'departments' }],
  defaultSort: 'name',
  searchPlaceholder: 'Search code, name, building or room…',
  emptyDescription: 'Add the rooms and stores where property is kept.',
  rowLabel: (r) => `${r.name}`,
};

// ─────────────────────────── Suppliers ───────────────────────────
export const suppliersConfig: ResourceConfig = {
  resource: 'suppliers',
  title: 'Suppliers',
  singular: 'Supplier',
  description: 'Vendors that supply college property and consumables.',
  managePermission: 'suppliers.manage',
  schema: z.object({
    code: code(20),
    name: required('Name', 160),
    contactPerson: optional(120),
    phone,
    email,
    address: optional(255),
    tinNumber: z.string().trim().regex(/^\d{0,20}$/, 'TIN must contain digits only'),
  }),
  fields: [
    { name: 'code', label: 'Code', type: 'code', required: true, createOnly: true, placeholder: 'SUP-005' },
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'contactPerson', label: 'Contact person', type: 'text' },
    { name: 'tinNumber', label: 'TIN', type: 'text', hint: 'Taxpayer identification number (digits)' },
    { name: 'phone', label: 'Phone', type: 'tel' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'address', label: 'Address', type: 'textarea' },
  ],
  columns: [
    codeCol(),
    nameCol(),
    text('contactPerson', 'Contact', { enableSorting: false }),
    text('phone', 'Phone', { enableSorting: false }),
    text('tinNumber', 'TIN', { enableSorting: false }),
    countCol('supplied', 'Records', (r) => count(r, 'assets') + count(r, 'stockItems')),
  ],
  defaultSort: 'name',
  searchPlaceholder: 'Search code, name, contact or TIN…',
  emptyDescription: 'Add suppliers to record where property was acquired from.',
  rowLabel: (r) => `${r.name}`,
};

// ─────────────────────────── Staff ───────────────────────────
export const staffConfig: ResourceConfig = {
  resource: 'staff',
  title: 'Staff members',
  singular: 'Staff member',
  description: 'College employees who can receive and hold property as custodians.',
  managePermission: 'staff.manage',
  schema: z.object({
    staffNumber: code(30),
    fullName: required('Full name', 120),
    position: optional(100),
    departmentId: z.string().min(1, 'Choose a department'),
    phone,
    email,
  }),
  fields: [
    { name: 'staffNumber', label: 'Staff number', type: 'code', required: true, createOnly: true, placeholder: 'DBPTC-STF-019' },
    { name: 'fullName', label: 'Full name', type: 'text', required: true },
    { name: 'departmentId', label: 'Department', type: 'select', resource: 'departments', required: true, placeholder: 'Choose a department' },
    { name: 'position', label: 'Position', type: 'text', placeholder: 'Instructor, Lab Technician…' },
    { name: 'phone', label: 'Phone', type: 'tel' },
    { name: 'email', label: 'Email', type: 'email' },
  ],
  columns: [
    codeCol('staffNumber', 'Staff no.'),
    nameCol('fullName', 'Full name'),
    text('position', 'Position', { enableSorting: false }),
    deptCell,
    {
      id: 'account',
      header: 'Account',
      enableSorting: false,
      cell: ({ row }) => {
        const u = row.original.user as { username: string } | null;
        return u ? <span className="font-mono text-label">{u.username}</span> : <span className="text-muted-foreground">—</span>;
      },
    },
    countCol('custody', 'Custody', (r) => count(r, 'custodianOf')),
  ],
  filters: [{ key: 'departmentId', allLabel: 'All departments', resource: 'departments' }],
  defaultSort: 'fullName',
  searchPlaceholder: 'Search name, staff number, position…',
  emptyDescription: 'Add staff so property can be issued to individual custodians.',
  rowLabel: (r) => `${r.fullName}`,
  deactivateWarning: 'Staff who still hold property cannot be deactivated.',
};
