# Roles and permissions

Authorization is **permission-based**: each route checks one or more permission codes on the server (`requirePermission(...)` in `backend/src/middleware/auth.ts`). Roles are named bundles of permissions. The frontend reads the user's permission codes from `GET /auth/me` **only to hide UI**; hiding is never relied on for security.

The source of truth is `backend/src/auth/permissions.ts`. Regenerate the table below with `npx tsx scripts/permission-matrix.ts` (from `backend/`).

## Roles

| Role | Code | Purpose |
| --- | --- | --- |
| Administrator | `ADMIN` | Users, roles, departments, suppliers, categories, settings, approvals, reports, activity logs. Always holds every permission. |
| Storekeeper | `STOREKEEPER` | Registers assets, manages stock, prints QR labels, fulfils approved requests, issues, receives and transfers property. |
| Department Head | `DEPARTMENT_HEAD` | Views own department's property, submits requests, requests returns, views department reports. |
| Auditor | `AUDITOR` | Conducts physical audits by QR scan, verifies records, reports discrepancies, generates audit reports. |

## Department-level data restrictions

A permission with a `view_all` variant restricts data by department when only the narrower permission is held:

| Data | Without `*.view_all` | Enforcement |
| --- | --- | --- |
| Assets, dashboard figures | Only the user's own department | `departmentScope(user, 'assets.view_all')` in every query |
| Property requests | Only the user's own department | `departmentScope(user, 'requests.view_all')` |
| Reports (`reports.view_department`) | Department filter is forced to the user's department | Report service |

A user with neither a department nor a `view_all` permission sees no department data.

## Separation of duties

- Request **approval** (`requests.approve`) and disposal **approval** (`disposal.approve`) belong only to administrators by default. Storekeepers *fulfil* approved requests but cannot approve them.
- Auditors record discrepancies; only `audits.resolve` holders (administrators) can accept them into the official asset record.
- Administrators can re-assign permissions per role in *Roles and permissions*; re-running the seed does not overwrite customised roles.

## Matrix (default grants)

| Module | Permission | Code | Administrator | Storekeeper | Department Head | Auditor |
| --- | --- | --- | --- | --- | --- | --- |
| Dashboard | View dashboard | `dashboard.view` | ✔ | ✔ | ✔ | ✔ |
| Properties | View properties (own department) | `assets.view` | ✔ | ✔ | ✔ | ✔ |
| Properties | View properties of all departments | `assets.view_all` | ✔ | ✔ | — | ✔ |
| Properties | Register properties | `assets.create` | ✔ | ✔ | — | — |
| Properties | Edit properties | `assets.update` | ✔ | ✔ | — | — |
| Properties | Archive properties | `assets.archive` | ✔ | — | — | — |
| Properties | Generate and print QR labels | `assets.qr` | ✔ | ✔ | — | — |
| Properties | Scan QR codes | `assets.scan` | ✔ | ✔ | ✔ | ✔ |
| Operations | Issue properties | `assets.issue` | ✔ | ✔ | — | — |
| Operations | Receive property returns | `assets.return` | ✔ | ✔ | — | — |
| Operations | Request property return | `assets.request_return` | ✔ | — | ✔ | — |
| Operations | Transfer properties | `assets.transfer` | ✔ | ✔ | — | — |
| Operations | View maintenance records | `maintenance.view` | ✔ | ✔ | ✔ | ✔ |
| Operations | Manage maintenance | `maintenance.manage` | ✔ | ✔ | — | — |
| Operations | View disposals | `disposal.view` | ✔ | ✔ | — | ✔ |
| Operations | Propose disposals | `disposal.request` | ✔ | ✔ | — | — |
| Operations | Approve or reject disposals | `disposal.approve` | ✔ | — | — | — |
| Inventory | View stock items | `stock.view` | ✔ | ✔ | ✔ | ✔ |
| Inventory | Create and edit stock items | `stock.manage` | ✔ | ✔ | — | — |
| Inventory | Record stock-in and stock-out | `stock.transact` | ✔ | ✔ | — | — |
| Inventory | Record stock adjustments | `stock.adjust` | ✔ | ✔ | — | — |
| Requests | View own department requests | `requests.view` | ✔ | ✔ | ✔ | — |
| Requests | View all requests | `requests.view_all` | ✔ | ✔ | — | — |
| Requests | Create and submit requests | `requests.create` | ✔ | — | ✔ | — |
| Requests | Approve or reject requests | `requests.approve` | ✔ | — | — | — |
| Requests | Fulfil approved requests | `requests.fulfill` | ✔ | ✔ | — | — |
| Organization | View departments, staff, suppliers, categories and locations | `org.view` | ✔ | ✔ | ✔ | ✔ |
| Organization | Manage departments | `departments.manage` | ✔ | — | — | — |
| Organization | Manage staff members | `staff.manage` | ✔ | — | — | — |
| Organization | Manage suppliers | `suppliers.manage` | ✔ | — | — | — |
| Organization | Manage categories | `categories.manage` | ✔ | — | — | — |
| Organization | Manage locations | `locations.manage` | ✔ | ✔ | — | — |
| Audits | View physical audits | `audits.view` | ✔ | — | — | ✔ |
| Audits | Create audits and verify assets | `audits.conduct` | ✔ | — | — | ✔ |
| Audits | Review and resolve audit discrepancies | `audits.resolve` | ✔ | — | — | — |
| Reports | View institution-wide reports | `reports.view` | ✔ | ✔ | — | ✔ |
| Reports | View own department reports | `reports.view_department` | ✔ | — | ✔ | — |
| Reports | Export reports (PDF, Excel, CSV) | `reports.export` | ✔ | ✔ | ✔ | ✔ |
| Reports | View activity logs | `activity.view` | ✔ | — | — | — |
| Administration | Manage user accounts | `users.manage` | ✔ | — | — | — |
| Administration | Manage roles and permissions | `roles.manage` | ✔ | — | — | — |
| Administration | Manage system settings | `settings.manage` | ✔ | — | — | — |
