/**
 * Permission catalog — single source of truth for backend checks, the seed script
 * and the role-permission matrix in docs/ROLES_AND_PERMISSIONS.md.
 * Codes are `<module>.<action>`. The frontend receives the user's codes from /auth/me
 * and only uses them to hide UI; every route re-checks on the server.
 */
export const PERMISSIONS = {
  // Overview
  'dashboard.view': { module: 'Dashboard', name: 'View dashboard' },

  // Property
  'assets.view': { module: 'Properties', name: 'View properties (own department)' },
  'assets.view_all': { module: 'Properties', name: 'View properties of all departments' },
  'assets.create': { module: 'Properties', name: 'Register properties' },
  'assets.update': { module: 'Properties', name: 'Edit properties' },
  'assets.archive': { module: 'Properties', name: 'Archive properties' },
  'assets.qr': { module: 'Properties', name: 'Generate and print QR labels' },
  'assets.scan': { module: 'Properties', name: 'Scan QR codes' },

  // Operations
  'assets.issue': { module: 'Operations', name: 'Issue properties' },
  'assets.return': { module: 'Operations', name: 'Receive property returns' },
  'assets.request_return': { module: 'Operations', name: 'Request property return' },
  'assets.transfer': { module: 'Operations', name: 'Transfer properties' },
  'maintenance.view': { module: 'Operations', name: 'View maintenance records' },
  'maintenance.manage': { module: 'Operations', name: 'Manage maintenance' },
  'disposal.view': { module: 'Operations', name: 'View disposals' },
  'disposal.request': { module: 'Operations', name: 'Propose disposals' },
  'disposal.approve': { module: 'Operations', name: 'Approve or reject disposals' },

  // Inventory
  'stock.view': { module: 'Inventory', name: 'View stock items' },
  'stock.manage': { module: 'Inventory', name: 'Create and edit stock items' },
  'stock.transact': { module: 'Inventory', name: 'Record stock-in and stock-out' },
  'stock.adjust': { module: 'Inventory', name: 'Record stock adjustments' },

  // Requests
  'requests.view': { module: 'Requests', name: 'View own department requests' },
  'requests.view_all': { module: 'Requests', name: 'View all requests' },
  'requests.create': { module: 'Requests', name: 'Create and submit requests' },
  'requests.approve': { module: 'Requests', name: 'Approve or reject requests' },
  'requests.fulfill': { module: 'Requests', name: 'Fulfil approved requests' },

  // Organization
  'org.view': { module: 'Organization', name: 'View departments, staff, suppliers, categories and locations' },
  'departments.manage': { module: 'Organization', name: 'Manage departments' },
  'staff.manage': { module: 'Organization', name: 'Manage staff members' },
  'suppliers.manage': { module: 'Organization', name: 'Manage suppliers' },
  'categories.manage': { module: 'Organization', name: 'Manage categories' },
  'locations.manage': { module: 'Organization', name: 'Manage locations' },

  // Auditing & reporting
  'audits.view': { module: 'Audits', name: 'View physical audits' },
  'audits.conduct': { module: 'Audits', name: 'Create audits and verify assets' },
  'audits.resolve': { module: 'Audits', name: 'Review and resolve audit discrepancies' },
  'reports.view': { module: 'Reports', name: 'View institution-wide reports' },
  'reports.view_department': { module: 'Reports', name: 'View own department reports' },
  'reports.export': { module: 'Reports', name: 'Export reports (PDF, Excel, CSV)' },
  'activity.view': { module: 'Reports', name: 'View activity logs' },

  // Administration
  'users.manage': { module: 'Administration', name: 'Manage user accounts' },
  'roles.manage': { module: 'Administration', name: 'Manage roles and permissions' },
  'settings.manage': { module: 'Administration', name: 'Manage system settings' },
} as const satisfies Record<string, { module: string; name: string }>;

export type PermissionCode = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as PermissionCode[];

export const ROLE_CODES = ['ADMIN', 'STOREKEEPER', 'DEPARTMENT_HEAD', 'AUDITOR'] as const;
export type RoleCode = (typeof ROLE_CODES)[number];

export const DEFAULT_ROLES: Record<RoleCode, { name: string; description: string; permissions: PermissionCode[] }> = {
  ADMIN: {
    name: 'Administrator',
    description: 'Full system administration, approvals, reports and activity logs.',
    permissions: ALL_PERMISSIONS,
  },
  STOREKEEPER: {
    name: 'Storekeeper',
    description: 'Registers assets, manages stock, prints QR labels and processes issuance, returns and transfers.',
    permissions: [
      'dashboard.view',
      'assets.view', 'assets.view_all', 'assets.create', 'assets.update', 'assets.qr', 'assets.scan',
      'assets.issue', 'assets.return', 'assets.transfer',
      'maintenance.view', 'maintenance.manage', 'disposal.view', 'disposal.request',
      'stock.view', 'stock.manage', 'stock.transact', 'stock.adjust',
      'requests.view', 'requests.view_all', 'requests.fulfill',
      'org.view', 'locations.manage',
      'reports.view', 'reports.export',
    ],
  },
  DEPARTMENT_HEAD: {
    name: 'Department Head',
    description: 'Views departmental assets, submits property requests and requests returns.',
    permissions: [
      'dashboard.view',
      'assets.view', 'assets.scan', 'assets.request_return',
      'stock.view',
      'requests.view', 'requests.create',
      'maintenance.view',
      'org.view',
      'reports.view_department', 'reports.export',
    ],
  },
  AUDITOR: {
    name: 'Auditor',
    description: 'Conducts physical audits, scans QR codes and reports discrepancies.',
    permissions: [
      'dashboard.view',
      'assets.view', 'assets.view_all', 'assets.scan',
      'stock.view',
      'maintenance.view', 'disposal.view',
      'audits.view', 'audits.conduct',
      'org.view',
      'reports.view', 'reports.export',
    ],
  },
};
