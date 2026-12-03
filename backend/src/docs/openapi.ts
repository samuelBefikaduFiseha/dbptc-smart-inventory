/**
 * OpenAPI 3.1 document served at /api/docs (Swagger UI) and /api/docs/openapi.json.
 * Each module adds its paths here as it is implemented.
 */
const errorRef = { $ref: '#/components/responses/Error' };
const stdErrors = { 400: errorRef, 401: errorRef, 403: errorRef, 422: errorRef };
const json = (schema: object) => ({ content: { 'application/json': { schema } } });
const csrf = [{ $ref: '#/components/parameters/CsrfToken' }];

const listParams = [
  { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1 } },
  { name: 'pageSize', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100 } },
  { name: 'search', in: 'query', schema: { type: 'string' } },
  { name: 'sortBy', in: 'query', schema: { type: 'string' } },
  { name: 'sortDir', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'] } },
  { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'inactive', 'all'] } },
];
const idPath = [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }];

/** Standard paths produced by lib/reference-router.ts. */
function referencePaths(base: string, tag: string, manage: string, fields: Record<string, object>, required: string[]) {
  const body = json({ type: 'object', required, properties: fields });
  return {
    [base]: {
      get: { tags: [tag], summary: `List ${tag.toLowerCase()} (org.view)`, parameters: listParams, responses: { 200: { description: 'Page of records' }, 401: errorRef, 403: errorRef } },
      post: { tags: [tag], summary: `Create (${manage})`, parameters: csrf, requestBody: body, responses: { 201: { description: 'Created' }, 409: errorRef, ...stdErrors } },
    },
    [`${base}/options`]: {
      get: { tags: [tag], summary: 'Active records as { id, label } for select boxes', responses: { 200: { description: 'Options' } } },
    },
    [`${base}/{id}`]: {
      get: { tags: [tag], summary: 'Read one', parameters: idPath, responses: { 200: { description: 'Record' }, 404: errorRef } },
      patch: { tags: [tag], summary: `Update (${manage}); the code is immutable`, parameters: [...idPath, ...csrf], requestBody: body, responses: { 200: { description: 'Updated' }, ...stdErrors } },
    },
    [`${base}/{id}/activate`]: { post: { tags: [tag], summary: `Activate (${manage})`, parameters: [...idPath, ...csrf], responses: { 200: { description: 'Activated' } } } },
    [`${base}/{id}/deactivate`]: {
      post: { tags: [tag], summary: `Deactivate (${manage}); records are never deleted`, parameters: [...idPath, ...csrf], responses: { 200: { description: 'Deactivated' }, 422: errorRef } },
    },
  };
}
const str = { type: 'string' };
const int = { type: 'integer' };

const phase4Paths = {
  ...referencePaths('/departments', 'Departments', 'departments.manage', { code: str, name: str, description: str, phone: str }, ['code', 'name']),
  ...referencePaths('/categories', 'Categories', 'categories.manage', { code: str, name: str, kind: { type: 'string', enum: ['ASSET', 'STOCK'] }, description: str }, ['code', 'name', 'kind']),
  ...referencePaths('/locations', 'Locations', 'locations.manage', { code: str, name: str, building: str, floor: str, room: str, departmentId: int }, ['code', 'name']),
  ...referencePaths('/suppliers', 'Suppliers', 'suppliers.manage', { code: str, name: str, contactPerson: str, phone: str, email: str, address: str, tinNumber: str }, ['code', 'name']),
  ...referencePaths('/staff', 'Staff', 'staff.manage', { staffNumber: str, fullName: str, position: str, departmentId: int, phone: str, email: str }, ['staffNumber', 'fullName', 'departmentId']),
  '/users': {
    get: { tags: ['Users'], summary: 'List users (users.manage)', parameters: [...listParams, { name: 'roleId', in: 'query', schema: int }, { name: 'departmentId', in: 'query', schema: int }], responses: { 200: { description: 'Page of users (no password data)' }, 403: errorRef } },
    post: {
      tags: ['Users'], summary: 'Create user with a temporary password (must change at first sign-in)', parameters: csrf,
      requestBody: json({ type: 'object', required: ['username', 'fullName', 'roleId', 'temporaryPassword'], properties: { username: str, fullName: str, email: str, phone: str, roleId: int, departmentId: int, staffId: int, temporaryPassword: { type: 'string', format: 'password' } } }),
      responses: { 201: { description: 'Created' }, 409: errorRef, ...stdErrors },
    },
  },
  '/users/{id}': {
    get: { tags: ['Users'], summary: 'Read user', parameters: idPath, responses: { 200: { description: 'User' }, 404: errorRef } },
    patch: { tags: ['Users'], summary: 'Update profile, role, department, staff link (not your own role)', parameters: [...idPath, ...csrf], responses: { 200: { description: 'Updated' }, ...stdErrors } },
  },
  '/users/{id}/activate': { post: { tags: ['Users'], summary: 'Activate account', parameters: [...idPath, ...csrf], responses: { 200: { description: 'Activated' } } } },
  '/users/{id}/deactivate': { post: { tags: ['Users'], summary: 'Deactivate account and revoke its sessions (not yourself; one manager must remain)', parameters: [...idPath, ...csrf], responses: { 200: { description: 'Deactivated' }, 422: errorRef } } },
  '/users/{id}/reset-password': { post: { tags: ['Users'], summary: 'Set a temporary password, unlock, force change, revoke sessions', parameters: [...idPath, ...csrf], responses: { 200: { description: 'Reset' }, ...stdErrors } } },
  '/roles': {
    get: { tags: ['Roles'], summary: 'Roles with permission codes and user counts (roles.manage)', responses: { 200: { description: 'Roles' } } },
    post: { tags: ['Roles'], summary: 'Create custom role', parameters: csrf, responses: { 201: { description: 'Created' }, ...stdErrors } },
  },
  '/roles/permissions': { get: { tags: ['Roles'], summary: 'Permission catalog grouped by module', responses: { 200: { description: 'Catalog' } } } },
  '/roles/{id}': {
    patch: { tags: ['Roles'], summary: 'Rename role', parameters: [...idPath, ...csrf], responses: { 200: { description: 'Updated' } } },
    delete: { tags: ['Roles'], summary: 'Delete a custom role with no users', parameters: [...idPath, ...csrf], responses: { 204: { description: 'Deleted' }, 422: errorRef } },
  },
  '/roles/{id}/permissions': {
    put: { tags: ['Roles'], summary: 'Replace the permission set (Administrator role is locked)', parameters: [...idPath, ...csrf], requestBody: json({ type: 'object', properties: { permissions: { type: 'array', items: str } } }), responses: { 200: { description: 'Updated' }, 422: errorRef } },
  },
  '/settings/logo': {
    post: { tags: ['Settings'], summary: 'Upload college logo (PNG/JPEG/WebP, content-checked)', parameters: csrf, requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { logo: { type: 'string', format: 'binary' } } } } } }, responses: { 200: { description: 'Updated settings' }, 413: errorRef, 415: errorRef } },
    delete: { tags: ['Settings'], summary: 'Remove college logo', parameters: csrf, responses: { 200: { description: 'Updated settings' } } },
  },
  '/files/branding/{name}': { get: { tags: ['System'], summary: 'Public branding image', security: [], responses: { 200: { description: 'Image' }, 404: errorRef } } },
};

const assetBody = {
  type: 'object',
  properties: {
    name: str, categoryId: int, departmentId: int, locationId: int, supplierId: int, description: str, brand: str, model: str,
    serialNumber: str, acquisitionDate: { type: 'string', format: 'date' }, acquisitionPrice: { type: 'number' },
    warrantyExpiry: { type: 'string', format: 'date' }, condition: { type: 'string', enum: ['NEW', 'GOOD', 'FAIR', 'DAMAGED', 'UNSERVICEABLE'] }, notes: str,
  },
};
const q = (name: string, schema: object = int) => ({ name, in: 'query', schema });
const phase5Paths = {
  '/assets': {
    get: {
      tags: ['Properties'], summary: 'List properties (assets.view = own department, assets.view_all = all)',
      parameters: [
        ...listParams, q('categoryId'), q('departmentId'), q('locationId'), q('custodianId'), q('supplierId'),
        q('status', { type: 'string', enum: ['AVAILABLE', 'ISSUED', 'UNDER_MAINTENANCE', 'MISSING', 'DISPOSED'] }),
        q('condition', { type: 'string', enum: ['NEW', 'GOOD', 'FAIR', 'DAMAGED', 'UNSERVICEABLE'] }),
        q('acquiredFrom', { type: 'string', format: 'date' }), q('acquiredTo', { type: 'string', format: 'date' }),
        q('archived', { type: 'string', enum: ['false', 'true', 'all'] }),
      ],
      responses: { 200: { description: 'Page of properties' }, 401: errorRef, 403: errorRef },
    },
    post: {
      tags: ['Properties'], summary: 'Register property (assets.create); the server generates assetCode and qrToken', parameters: csrf,
      requestBody: json({ ...assetBody, required: ['name', 'categoryId', 'departmentId'] }), responses: { 201: { description: 'Registered' }, 409: errorRef, ...stdErrors },
    },
  },
  '/assets/scan/{token}': { get: { tags: ['Properties'], summary: 'Resolve a scanned QR token (assets.scan) → { access: full|limited, asset, actions[] }', parameters: [{ name: 'token', in: 'path', required: true, schema: str }], responses: { 200: { description: 'Scan result' }, 401: errorRef, 404: errorRef } } },
  '/assets/lookup': { get: { tags: ['Properties'], summary: 'Manual lookup by asset code (assets.scan); same result as a scan', parameters: [q('code', str)], responses: { 200: { description: 'Scan result' }, 404: errorRef } } },
  '/assets/labels': {
    post: {
      tags: ['Properties'], summary: 'A4 PDF of QR labels (assets.qr) for assetIds[] or list filters (max 500)', parameters: csrf,
      requestBody: json({ type: 'object', properties: { assetIds: { type: 'array', items: int }, filters: { type: 'object' } } }),
      responses: { 200: { description: 'PDF', content: { 'application/pdf': {} } }, ...stdErrors },
    },
  },
  '/assets/{id}': {
    get: { tags: ['Properties'], summary: 'Property detail (department-scoped) with the active assignment', parameters: idPath, responses: { 200: { description: 'Property' }, 404: errorRef } },
    patch: { tags: ['Properties'], summary: 'Edit (assets.update); code, token, department, custodian and status are not editable here', parameters: [...idPath, ...csrf], requestBody: json(assetBody), responses: { 200: { description: 'Updated' }, ...stdErrors } },
  },
  '/assets/{id}/archive': { post: { tags: ['Properties'], summary: 'Archive (assets.archive); not while issued, under maintenance or pending disposal', parameters: [...idPath, ...csrf], responses: { 200: { description: 'Archived' }, 422: errorRef } } },
  '/assets/{id}/restore': { post: { tags: ['Properties'], summary: 'Restore an archived property (assets.archive)', parameters: [...idPath, ...csrf], responses: { 200: { description: 'Restored' }, 422: errorRef } } },
  '/assets/{id}/photo': {
    post: { tags: ['Properties'], summary: 'Upload photo (assets.update; PNG/JPEG/WebP, content-checked)', parameters: [...idPath, ...csrf], requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { photo: { type: 'string', format: 'binary' } } } } } }, responses: { 200: { description: 'Updated' }, 413: errorRef, 415: errorRef } },
    delete: { tags: ['Properties'], summary: 'Remove photo (assets.update)', parameters: [...idPath, ...csrf], responses: { 200: { description: 'Updated' } } },
  },
  '/assets/{id}/history': { get: { tags: ['Properties'], summary: 'Complete history: registration, edits, issues, returns, transfers, maintenance, disposal, audits', parameters: idPath, responses: { 200: { description: 'Events, newest first' } } } },
  '/assets/{id}/qr': { get: { tags: ['Properties'], summary: 'QR image (assets.qr) encoding <publicUrl>/assets/scan/<token>', parameters: [...idPath, q('format', { type: 'string', enum: ['png', 'svg'] }), q('download', { type: 'string', enum: ['0', '1'] })], responses: { 200: { description: 'Image', content: { 'image/png': {}, 'image/svg+xml': {} } } } } },
  '/files/assets/{name}': { get: { tags: ['System'], summary: 'Property photo (assets.view or assets.view_all)', responses: { 200: { description: 'Image' }, 404: errorRef } } },
};


const reqId = [{ name: 'id', in: 'path', required: true, schema: int }];
const phase6Paths = {
  '/stock-items': {
    get: {
      tags: ['Stock'], summary: 'List stock items (stock.view) with level ok|low|out',
      parameters: [
        ...listParams, q('categoryId'), q('locationId'),
        q('level', { type: 'string', enum: ['low', 'out', 'ok', 'attention'] }), q('status', { type: 'string', enum: ['active', 'inactive'] }),
      ],
      responses: { 200: { description: 'Page of stock items' }, 401: errorRef, 403: errorRef },
    },
    post: { tags: ['Stock'], summary: 'Create stock item (stock.manage); openingQuantity is recorded as the first stock-in', parameters: csrf, responses: { 201: { description: 'Created' }, ...stdErrors } },
  },
  '/stock-items/options': { get: { tags: ['Stock'], summary: 'Active items with current balance, for forms', responses: { 200: { description: 'Options' } } } },
  '/stock-items/scan/{token}': { get: { tags: ['Stock'], summary: 'Resolve a scanned stock label (assets.scan)', parameters: [{ name: 'token', in: 'path', required: true, schema: str }], responses: { 200: { description: 'Stock item' }, 404: errorRef } } },
  '/stock-items/lookup': { get: { tags: ['Stock'], summary: 'Look up by item code (assets.scan)', parameters: [q('code', str)], responses: { 200: { description: 'Stock item' }, 404: errorRef } } },
  '/stock-items/labels': { post: { tags: ['Stock'], summary: 'A4 PDF of QR labels for stockItemIds[] (stock.manage)', parameters: csrf, responses: { 200: { description: 'PDF', content: { 'application/pdf': {} } }, ...stdErrors } } },
  '/stock-items/{id}': {
    get: { tags: ['Stock'], summary: 'Stock item detail', parameters: idPath, responses: { 200: { description: 'Stock item' }, 404: errorRef } },
    patch: { tags: ['Stock'], summary: 'Edit details (stock.manage); the balance changes only through transactions', parameters: [...idPath, ...csrf], responses: { 200: { description: 'Updated' }, ...stdErrors } },
  },
  '/stock-items/{id}/activate': { post: { tags: ['Stock'], summary: 'Activate (stock.manage)', parameters: [...idPath, ...csrf], responses: { 200: { description: 'Activated' } } } },
  '/stock-items/{id}/deactivate': { post: { tags: ['Stock'], summary: 'Deactivate (stock.manage); refused while the item is in an open request', parameters: [...idPath, ...csrf], responses: { 200: { description: 'Deactivated' }, 422: errorRef } } },
  '/stock-items/{id}/qr': { get: { tags: ['Stock'], summary: 'QR image (format=png|svg, download=1)', parameters: idPath, responses: { 200: { description: 'Image' } } } },
  '/stock-transactions': {
    get: {
      tags: ['Stock'], summary: 'Stock ledger (stock.view): quantity, balance before and after, reference, user',
      parameters: [...listParams, q('stockItemId'), q('departmentId'), q('type', { type: 'string', enum: ['STOCK_IN', 'STOCK_OUT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT'] }), q('from', { type: 'string', format: 'date' }), q('to', { type: 'string', format: 'date' })],
      responses: { 200: { description: 'Page of transactions' } },
    },
    post: {
      tags: ['Stock'], summary: 'Record a movement (stock.transact; adjustments need stock.adjust and a reason). Row-locked; a negative balance is refused with 422', parameters: csrf,
      responses: { 201: { description: 'Recorded' }, ...stdErrors },
    },
  },
  '/requests': {
    get: {
      tags: ['Requests'], summary: 'List requests (department-scoped unless requests.view_all); mine=action lists those waiting for you',
      parameters: [...listParams, q('status', { type: 'string', enum: ['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'PARTIALLY_FULFILLED', 'FULFILLED', 'CANCELLED'] }), q('departmentId'), q('mine', { type: 'string', enum: ['action'] })],
      responses: { 200: { description: 'Page of requests, each with the actions allowed to you' } },
    },
    post: { tags: ['Requests'], summary: 'Create a request for your department (requests.create); submit=true sends it for approval', parameters: csrf, responses: { 201: { description: 'Created' }, ...stdErrors } },
  },
  '/requests/{id}': {
    get: { tags: ['Requests'], summary: 'Request with items, fulfilments, history and allowed actions', parameters: reqId, responses: { 200: { description: 'Request' }, 404: errorRef } },
    put: { tags: ['Requests'], summary: 'Replace a draft (own department)', parameters: [...reqId, ...csrf], responses: { 200: { description: 'Updated' }, ...stdErrors } },
  },
  '/requests/{id}/submit': { post: { tags: ['Requests'], summary: 'Draft → Pending; approvers are notified', parameters: [...reqId, ...csrf], responses: { 200: { description: 'Submitted' }, ...stdErrors } } },
  '/requests/{id}/approve': { post: { tags: ['Requests'], summary: 'Approve with per-item quantities ≤ requested (requests.approve; not your own request)', parameters: [...reqId, ...csrf], responses: { 200: { description: 'Approved' }, ...stdErrors } } },
  '/requests/{id}/reject': { post: { tags: ['Requests'], summary: 'Reject with a required reason (requests.approve)', parameters: [...reqId, ...csrf], responses: { 200: { description: 'Rejected' }, ...stdErrors } } },
  '/requests/{id}/cancel': { post: { tags: ['Requests'], summary: 'Cancel before anything is fulfilled', parameters: [...reqId, ...csrf], responses: { 200: { description: 'Cancelled' }, ...stdErrors } } },
  '/requests/{id}/fulfill': { post: { tags: ['Requests'], summary: 'Fulfil stock quantities and/or issue specific properties (requests.fulfill); locked against duplicate fulfilment', parameters: [...reqId, ...csrf], responses: { 200: { description: 'Partially fulfilled or fulfilled' }, ...stdErrors } } },
  '/requests/{id}/items/{itemId}/candidates': { get: { tags: ['Requests'], summary: 'Available properties the department holds for a property line', parameters: [...reqId, { name: 'itemId', in: 'path', required: true, schema: int }], responses: { 200: { description: 'Assets' } } } },
  '/notifications': { get: { tags: ['Notifications'], summary: 'Your notifications (unread=true to filter); meta.unread is the unread count', parameters: [q('page'), q('pageSize'), q('unread', { type: 'string', enum: ['true', 'false'] })], responses: { 200: { description: 'Page of notifications' } } } },
  '/notifications/unread-count': { get: { tags: ['Notifications'], summary: 'Unread count for the header badge', responses: { 200: { description: '{ unread }' } } } },
  '/notifications/read-all': { post: { tags: ['Notifications'], summary: 'Mark all your notifications read', parameters: csrf, responses: { 200: { description: '{ updated }' } } } },
  '/notifications/{id}/read': { post: { tags: ['Notifications'], summary: 'Mark one of your notifications read', parameters: [...reqId, ...csrf], responses: { 200: { description: 'Read' }, 404: errorRef } } },
};

const date = { type: 'string', format: 'date' };
const pdf = { 200: { description: 'PDF receipt', content: { 'application/pdf': {} } }, 404: errorRef };
const phase7Paths = {
  '/assets/{id}/issue': {
    post: {
      tags: ['Operations'], summary: 'Issue an available asset to its department, optionally a staff member (assets.issue). Row-locked: one active assignment per asset; maintenance, disposed, archived or pending-disposal assets are refused (422)',
      parameters: [...idPath, ...csrf], requestBody: json({ type: 'object', properties: { staffId: int, expectedReturnAt: date, purpose: str, remarks: str } }),
      responses: { 201: { description: 'Assignment (ISS-…)' }, ...stdErrors },
    },
  },
  '/assets/{id}/return': {
    post: {
      tags: ['Operations'], summary: 'Receive an issued asset back (assets.return); closes the assignment. DAMAGED/UNSERVICEABLE need damageDescription; sendToMaintenance opens a maintenance record',
      parameters: [...idPath, ...csrf], requestBody: json({ type: 'object', required: ['condition'], properties: { condition: str, returnedAt: date, damageDescription: str, remarks: str, sendToMaintenance: { type: 'boolean' } } }),
      responses: { 201: { description: 'Return (RET-…)' }, ...stdErrors },
    },
  },
  '/assets/{id}/transfer': {
    post: {
      tags: ['Operations'], summary: 'Transfer to another department, location or custodian (assets.transfer); records previous and new values. Issued assets may only change location',
      parameters: [...idPath, ...csrf], requestBody: json({ type: 'object', required: ['toDepartmentId', 'reason'], properties: { toDepartmentId: int, toLocationId: int, toCustodianId: int, reason: str } }),
      responses: { 201: { description: 'Transfer (TRF-…)' }, ...stdErrors },
    },
  },
  '/assignments': {
    get: {
      tags: ['Operations'], summary: 'Issue records (department-scoped unless assets.issue/return/view_all); each has overdue and its return',
      parameters: [...listParams, q('status', { type: 'string', enum: ['ACTIVE', 'RETURNED'] }), q('overdue', { type: 'string', enum: ['true'] }), q('returnRequested', { type: 'string', enum: ['true'] }), q('departmentId'), q('assetId'), q('from', date), q('to', date)],
      responses: { 200: { description: 'Page of assignments' } },
    },
  },
  '/assignments/{id}': { get: { tags: ['Operations'], summary: 'Issue record', parameters: idPath, responses: { 200: { description: 'Assignment' }, 404: errorRef } } },
  '/assignments/{id}/receipt': { get: { tags: ['Operations'], summary: 'Printable issuance receipt', parameters: idPath, responses: pdf } },
  '/assignments/{id}/request-return': {
    post: { tags: ['Operations'], summary: 'Ask the store to take the asset back (assets.request_return, own department); notifies assets.return holders once', parameters: [...idPath, ...csrf], requestBody: json({ type: 'object', properties: { note: str } }), responses: { 200: { description: 'Assignment' }, ...stdErrors } },
  },
  '/returns': {
    get: { tags: ['Operations'], summary: 'Return records', parameters: [...listParams, q('departmentId'), q('condition', str), q('from', date), q('to', date)], responses: { 200: { description: 'Page of returns' } } },
  },
  '/returns/{id}': { get: { tags: ['Operations'], summary: 'Return record', parameters: idPath, responses: { 200: { description: 'Return' }, 404: errorRef } } },
  '/returns/{id}/receipt': { get: { tags: ['Operations'], summary: 'Printable return receipt', parameters: idPath, responses: pdf } },
  '/transfers': {
    get: { tags: ['Operations'], summary: 'Transfer history (viewers outside the store see transfers into or out of their department)', parameters: [...listParams, q('departmentId'), q('assetId'), q('from', date), q('to', date)], responses: { 200: { description: 'Page of transfers' } } },
  },
  '/maintenance': {
    get: {
      tags: ['Operations'], summary: 'Maintenance records (maintenance.view)',
      parameters: [...listParams, q('status', { type: 'string', enum: ['REPORTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] }), q('open', { type: 'string', enum: ['true'] }), q('departmentId'), q('assetId'), q('from', date), q('to', date)],
      responses: { 200: { description: 'Page of maintenance records' } },
    },
    post: {
      tags: ['Operations'], summary: 'Send an asset in the store to maintenance (maintenance.manage); it cannot be issued until closed',
      parameters: csrf, requestBody: json({ type: 'object', required: ['assetId', 'problem'], properties: { assetId: int, problem: str, technician: str, remarks: str } }),
      responses: { 201: { description: 'Record (MNT-…)' }, ...stdErrors },
    },
  },
  '/maintenance/{id}': {
    get: { tags: ['Operations'], summary: 'Maintenance record', parameters: idPath, responses: { 200: { description: 'Record' }, 404: errorRef } },
    patch: {
      tags: ['Operations'], summary: 'Progress a record (maintenance.manage): IN_PROGRESS, COMPLETED (finalCondition required; restores the previous status) or CANCELLED. Closed records are immutable',
      parameters: [...idPath, ...csrf], requestBody: json({ type: 'object', properties: { status: str, technician: str, cost: { type: 'number' }, finalCondition: str, completedAt: date, remarks: str } }),
      responses: { 200: { description: 'Record' }, ...stdErrors },
    },
  },
  '/disposals': {
    get: { tags: ['Operations'], summary: 'Disposal records (disposal.view)', parameters: [...listParams, q('status', { type: 'string', enum: ['PENDING', 'APPROVED', 'REJECTED'] }), q('method', str), q('departmentId')], responses: { 200: { description: 'Page of disposals' } } },
    post: {
      tags: ['Operations'], summary: 'Propose disposal of an available or missing asset (disposal.request); approvers are notified and the asset is frozen',
      parameters: csrf, requestBody: json({ type: 'object', required: ['assetId', 'reason', 'method'], properties: { assetId: int, reason: str, method: { type: 'string', enum: ['AUCTION', 'DONATION', 'SCRAP', 'RECYCLE', 'OTHER'] }, disposalValue: { type: 'number' }, supportingInfo: str } }),
      responses: { 201: { description: 'Disposal (DSP-…)' }, ...stdErrors },
    },
  },
  '/disposals/{id}': { get: { tags: ['Operations'], summary: 'Disposal record', parameters: idPath, responses: { 200: { description: 'Record' }, 404: errorRef } } },
  '/disposals/{id}/approve': {
    post: { tags: ['Operations'], summary: 'Approve (disposal.approve, not the proposer): the asset becomes DISPOSED and stays on record', parameters: [...idPath, ...csrf], requestBody: json({ type: 'object', required: ['disposalDate'], properties: { disposalDate: date, comment: str } }), responses: { 200: { description: 'Record' }, ...stdErrors } },
  },
  '/disposals/{id}/reject': {
    post: { tags: ['Operations'], summary: 'Reject with a reason (disposal.approve)', parameters: [...idPath, ...csrf], requestBody: json({ type: 'object', required: ['comment'], properties: { comment: str } }), responses: { 200: { description: 'Record' }, ...stdErrors } },
  },
};

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'DBPTC Smart Inventory API',
    version: '1.0.0',
    description:
      'REST API of the QR-code integrated property and inventory management system of Debre Berhan Polytechnic College.\n\n' +
      '**Authentication:** cookie session (`dbptc.sid`, HTTP-only). Call `GET /auth/csrf`, then send the token in the ' +
      '`X-CSRF-Token` header on every POST/PUT/PATCH/DELETE.\n\n' +
      '**Envelope:** success → `{ data, meta? }`; failure → `{ error: { code, message, details? } }`.',
  },
  servers: [{ url: '/api/v1' }],
  tags: ['Auth', 'Dashboard', 'Departments', 'Categories', 'Locations', 'Suppliers', 'Staff', 'Properties', 'Stock', 'Requests', 'Operations', 'Notifications', 'Users', 'Roles', 'Settings', 'System'].map((name) => ({ name })),
  components: {
    securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'dbptc.sid' } },
    parameters: {
      CsrfToken: { name: 'X-CSRF-Token', in: 'header', required: true, schema: { type: 'string' } },
    },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              message: { type: 'string' },
              details: { type: 'object', additionalProperties: true },
            },
          },
        },
      },
      Profile: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          username: { type: 'string' },
          fullName: { type: 'string' },
          email: { type: ['string', 'null'] },
          role: { type: 'object', properties: { id: { type: 'integer' }, code: { type: 'string' }, name: { type: 'string' } } },
          department: { type: ['object', 'null'] },
          permissions: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    responses: { Error: { description: 'Error', ...json({ $ref: '#/components/schemas/Error' }) } },
  },
  security: [{ session: [] }],
  paths: {
    '/health': {
      get: { tags: ['System'], summary: 'Liveness and database check', security: [], responses: { 200: { description: 'OK' } } },
    },
    '/auth/csrf': {
      get: { tags: ['Auth'], summary: 'Issue CSRF token for the current session', security: [], responses: { 200: { description: 'Token' } } },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Sign in (rate limited; regenerates session)',
        security: [],
        parameters: csrf,
        requestBody: json({
          type: 'object',
          required: ['username', 'password'],
          properties: { username: { type: 'string' }, password: { type: 'string', format: 'password' } },
        }),
        responses: { 200: { description: 'Signed in; returns profile and a new CSRF token' }, 429: errorRef, ...stdErrors },
      },
    },
    '/auth/logout': { post: { tags: ['Auth'], summary: 'Sign out and destroy session', parameters: csrf, responses: { 204: { description: 'Signed out' } } } },
    '/auth/me': {
      get: { tags: ['Auth'], summary: 'Current user profile and permissions', responses: { 200: { description: 'Profile', ...json({ $ref: '#/components/schemas/Profile' }) }, 401: errorRef } },
    },
    '/auth/profile': { patch: { tags: ['Auth'], summary: 'Update own profile', parameters: csrf, responses: { 200: { description: 'Updated' }, ...stdErrors } } },
    '/auth/change-password': {
      post: { tags: ['Auth'], summary: 'Change own password (revokes other sessions)', parameters: csrf, responses: { 200: { description: 'Changed' }, ...stdErrors } },
    },
    '/dashboard/summary': {
      get: {
        tags: ['Dashboard'],
        summary: 'Role-scoped dashboard figures, chart series and lists (dashboard.view)',
        description: 'Users without assets.view_all receive figures for their own department only.',
        responses: { 200: { description: 'Dashboard data' }, 401: errorRef, 403: errorRef },
      },
    },
    '/settings/public': { get: { tags: ['Settings'], summary: 'Public branding for the sign-in page', security: [], responses: { 200: { description: 'Branding' } } } },
    '/settings': {
      get: { tags: ['Settings'], summary: 'All system settings', responses: { 200: { description: 'Settings' }, 401: errorRef } },
      patch: { tags: ['Settings'], summary: 'Update settings (settings.manage)', parameters: csrf, responses: { 200: { description: 'Updated' }, ...stdErrors } },
    },
    ...phase4Paths,
    ...phase5Paths,
    ...phase6Paths,
    ...phase7Paths,
  } as Record<string, unknown>,
};
