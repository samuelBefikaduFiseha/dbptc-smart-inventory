# Implementation checklist

Updated at the end of every phase. ✅ done and verified · 🟡 partial · ⬜ not started.

## Phase 1 — Planning ✅
- ✅ Requirements analysis and phase plan — [ARCHITECTURE.md](ARCHITECTURE.md)
- ✅ Folder structure and system architecture diagram — [ARCHITECTURE.md](ARCHITECTURE.md)
- ✅ ER diagram and database design — [DATABASE.md](DATABASE.md)
- ✅ API specification — [API.md](API.md)
- ✅ Role-permission matrix — [ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md)
- ✅ Design system — [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)
- ✅ Acceptance criteria — below

## Phase 2 — Initialisation ✅
- ✅ npm-workspaces monorepo, root `package-lock.json`
- ✅ Backend: Node 22, Express 5, TypeScript strict, Zod-validated env
- ✅ Prisma schema for all 26 required models (+ `CodeSequence`, `RequestStatusHistory`), initial migration, CHECK-constraint migration
- ✅ Seed: permissions, roles, sample data (dev only), bootstrap admin (prod)
- ✅ Frontend: React 19, Vite 8, Tailwind 4 tokens, shadcn/ui primitives, React Router 7, TanStack Query/Table, RHF + Zod, Recharts, i18next
- ✅ `docker-compose.yml` (MySQL 8.4), `.env.example` files

## Phase 3 — Authentication & layout ✅
- ✅ Login, logout, session expiry (sliding 8 h), session regeneration, MySQL session store
- ✅ CSRF protection, Helmet, restricted CORS, rate limiting, account lockout
- ✅ Argon2id hashing; generic login error; timing-equalised unknown users
- ✅ `requirePermission`, department scoping helper, deactivated users blocked immediately
- ✅ Profile, change password (revokes other sessions), forced password change flag
- ✅ App layout: collapsible sidebar, mobile drawer, header, user menu, breadcrumbs, role-aware nav
- ✅ Shared components: DataTable, StatCard, StatusBadge, ChartCard, dialogs, form fields, states
- ✅ Dashboard (role-scoped, real data, 7 charts with table view)
- ✅ System settings page (college, public URL, QR label size, academic year, reports, notifications)
- ✅ Activity logging for sign-in/out, password, profile and settings changes
- 🟡 Quick-action buttons on the dashboard (Register property and Scan QR code added in Phase 5; more as modules land)
- ⬜ Notification dropdown in header (Phase 8)

## Phase 4 — Organisation ✅
- ✅ Generic reference-data API (list with search/filter/sort/pagination, options, detail, create, edit, activate/deactivate; codes immutable; no hard deletes; every change activity-logged)
- ✅ Departments (deactivation blocked while active accounts exist), categories (asset/stock kind locked once used), locations (optional responsible department), suppliers (digit-only TIN), staff (deactivation blocked while holding property)
- ✅ Duplicate codes reported on the offending field (P2002 → `details.fields`)
- ✅ User management: create with temporary password (forced change at first sign-in), edit, activate/deactivate (revokes sessions), admin password reset (unlocks, revokes sessions); cannot deactivate/reset/re-role yourself; last `users.manage` holder protected
- ✅ Roles & permissions editor: grouped catalogue, Administrator role locked, custom roles (create/rename/delete when unused), last `roles.manage`/`users.manage` holder protected
- ✅ College logo upload (PNG/JPEG/WebP by magic bytes, SVG rejected, random file names, path-traversal-safe file serving), shown in the sidebar
- ✅ Accessibility fix: form labels reach selects nested in react-hook-form `Controller` (field context)

## Phase 5 — Properties & QR ✅
- ✅ Asset registration: server-generated permanent code (`<prefix>-<dept>-<E.C. year>-NNNN`, concurrency-safe) and 128-bit random QR token; category must be a fixed-asset category; location must belong to the department (or be shared); no future acquisition dates; unique serial numbers reported on the field
- ✅ Editing: code, token, department, custodian and status are not editable directly (they change only through workflows); changed fields are activity-logged
- ✅ Detail page: details, placement and custody (active assignment), acquisition, photo, QR card, complete history (registration, edits, issues, returns, transfers, maintenance, disposal, audits, archive/restore, photo changes)
- ✅ Photos: PNG/JPEG/WebP checked by content, random names, served only to users who can view properties; replace/remove
- ✅ Archiving instead of deletion (no delete endpoint); blocked while issued, under maintenance or pending disposal; archived records are read-only and hidden by default
- ✅ List: server-side search (code, name, serial, brand, model), filters (category, department, location, status, condition, archive state, acquisition date range), sorting and pagination, all kept in the URL; department-scoped for department heads
- ✅ QR: PNG/SVG images encoding `<public URL>/assets/scan/<token>` only; individual download; A4 label PDF (college name, property name, asset code, QR) in the configured label size; bulk printing of selected properties or of all filter results (max 500); label sizes that do not fit A4 are rejected in settings
- ✅ Scanning: camera (phone or webcam) with camera selection and remembered choice, QR image upload, manual asset-code lookup, invalid/unknown code messages, camera-permission/HTTPS/no-camera messages, duplicate-scan guard (same code ignored for 4 s and while a lookup runs), camera released on stop and on leaving the page
- ✅ Scan landing page (`/assets/scan/:token`): requires sign-in and returns to the record afterwards; property of other departments shows a limited summary without actions; the server decides the allowed actions (issue/return/transfer/maintenance/audit buttons appear when those modules are built)
- ✅ Dashboard quick actions (Register property, Scan QR code) and links from recent properties
- ✅ Stock-item QR labels and `/stock-items/scan/:token` (delivered in Phase 6)
- Known limitation: label PDFs use the built-in Helvetica font, so Amharic (Ethiopic) property names do not render on labels yet; Ethiopic font embedding is planned with the PDF reports in Phase 8.

## Phase 6 — Inventory & requests ✅
- ✅ Stock items: server-generated code `STK-<category>-NNNN`, QR token, unit, minimum level, unit cost, supplier, store location; opening balance recorded as the first stock-in; balance never editable directly; deactivation blocked while the item is in an open request
- ✅ Ledger: stock-in, stock-out (to a department) and adjustments (+/−, reason required, `stock.adjust`); every entry stores quantity, balance before and after, date, type, reference, department and user; numbered `STK-<year>-NNNNN`
- ✅ Negative stock prevented: row lock (`SELECT … FOR UPDATE`) inside the transaction plus the DB check; 15 concurrent stock-outs against a balance of 10 → exactly 10 succeed and the ledger chain has no gaps
- ✅ Low-stock and out-of-stock alerts to storekeepers, deduplicated per item and level, re-armed when stock recovers; startup sweep; can be switched off in settings
- ✅ Requests: multi-item (supplies and fixed property), Draft → Pending → Approved/Rejected → Partially fulfilled/Fulfilled, cancellation before any fulfilment; approvers approve per-line quantities (≤ requested) or reject with a reason; self-approval blocked; storekeepers fulfil stock lines (stock-out) and property lines (issue specific available assets of the department, optional custodian); over-fulfilment and duplicate fulfilment prevented under concurrency; full status history; department, approvers and store notified at each step
- ✅ Notifications: header bell with unread count (polled every 60 s and on focus), latest items, mark one/all read; full notifications page with unread filter and pagination
- ✅ Screens: stock items, low-stock alerts, item detail with ledger and QR card, stock-in, stock-out, transactions ledger (filters: type, department, date range), requests list ("Needs my action" view), request form, request detail with approve/reject/cancel/fulfil dialogs; scanner resolves stock labels and `STK-…` codes
- ✅ Dashboard: pending requests and low-stock items link to their pages
- ✅ Polish: slim rounded scrollbars (light variant on the sidebar); dashboard and page grids fixed to one column on phones (a long request purpose had widened the dashboard and zoomed the page out); mobile drawer menu now scrolls inside the drawer

## Phase 7 — Operations ✅
- ✅ Issuance: property, receiving department (the asset's own) and optional staff member, issuing user, issue date, expected return (not in the past), condition at issue, purpose, remarks; status → Issued and custodian set in the same transaction; numbered `ISS-<year>-NNNNN`
- ✅ No double issuance: row lock plus the single-active-assignment unique index; the transaction runs at READ COMMITTED so a waiting request sees the first issue and gets 422 (MariaDB's default REPEATABLE READ had given it a stale snapshot)
- ✅ Assets under maintenance, disposed, archived or with a pending disposal cannot be issued
- ✅ Returns: original assignment, return date, condition, receiving storekeeper, damage description (required for Damaged/Unserviceable), remarks; the assignment is closed, custodian cleared, status → Available, or straight into maintenance when requested; numbered `RET-<year>-NNNNN`
- ✅ Return requests from departments (`assets.request_return`, own department, once per issue), shown to the store under "Return requests"
- ✅ Printable A4 issuance and return receipts (PDF) with college header, details table and signature lines
- ✅ Transfers between departments, locations and custodians with previous and new values, reason, date, requester and approver; asset code unchanged; issued property can only change location until it is returned; both departments notified
- ✅ Maintenance: asset, problem, request date, technician, cost in ETB (two decimals), status Reported → In progress → Completed/Cancelled, completion date, final condition, remarks; the previous status is restored on closing; closed records are immutable
- ✅ Disposal: proposal with reason, method, expected value and supporting information; approval by a different user with `disposal.approve` (date, comment) or rejection with a reason; the asset is frozen while pending; disposed assets stay on record
- ✅ Notifications: overdue returns (startup + hourly sweep, once per assignment, cleared on return; can be switched off in settings), return requests, maintenance updates, transfers, disposal decisions
- ✅ Screens: Property issuance (currently issued / overdue / all), Property returns (return requests / issued property / returned), Property transfers, Maintenance (open / all), Disposal (status filter); operations card and state banners on the property page; scanner offers the same actions and opens the matching dialog (`?action=`)

## Phase 8 — Audits & reporting ⬜
Audit sessions with snapshot · QR verification · duplicate prevention (DB guard done ✅) · progress · close with confirmation · discrepancy review · 16 reports · PDF/Excel/CSV/print · notifications · activity log viewer

## Phase 9 — QA ⬜
## Phase 10 — Documentation & deployment ⬜
Installation guide (initial version in README ✅) · user manual · deployment guide (nginx + HTTPS + PM2/systemd) · use-case documentation

---

## Acceptance criteria and test status

Status reflects tests **actually executed** on 3 Dec 2026 (MariaDB 10.4.32, Node 22.14, Windows 11).

| # | Workflow | Automated test | Status |
| --- | --- | --- | --- |
| 1 | Login and logout | API: `auth.api.test.ts`; E2E: `auth.spec.ts` | ✅ passed |
| 2 | Role-based access restrictions | API (403 on settings/users/roles/org writes for non-admins; dashboard scoping); E2E (nav hidden, `/settings` and `/users` forbidden, read-only staff list for dept head) | ✅ passed |
| 3 | Asset registration | API: `assets.api.test.ts` (registration, validation, scope, edit, archive, photos); E2E: register with photo, edit, history | ✅ passed |
| 4 | Unique asset code generation | Unit: 50 concurrent sequence calls unique and contiguous; rollback test; API: 8 concurrent registrations get distinct consecutive codes | ✅ passed |
| 5 | Automatic QR generation | Unit: 2,000 tokens unique, URL-safe; API: QR PNG byte-identical to the expected public-URL encoding, SVG download, A4 label PDF; E2E: label PDF downloads; a rendered label PDF inspected manually | ✅ passed |
| 6 | Correct QR record retrieval | API: token → live record + allowed actions, limited view for other departments, unknown/malformed tokens, 401 when signed out; E2E: QR image from the API decoded by the scanner, label link → sign-in → record | ✅ passed |
| 7 | Mobile and webcam scanning | E2E: Chromium fake camera starts and is released on leaving the page; image-upload decoding; scanner layout on Pixel 7 | 🟡 automated parts passed; **decoding from a live camera on a real phone over HTTPS still needs manual verification** |
| 8 | Asset issuance | API: `operations.api.test.ts` (issue with staff and due date, status and custodian, validation, scope, blocked states); E2E: issue from the issuance page, receipt PDF | ✅ passed |
| 9 | Duplicate issuance prevention | Unit: DB rejects a second active assignment; API: two concurrent issues → one 201, one 422, one active assignment | ✅ passed |
| 10 | Asset return | API: return request, return with condition, damaged → maintenance, receipts, overdue sweep; E2E: department requests return, store receives it damaged into maintenance, repair completed | ✅ passed |
| 11 | Stock-in and stock-out | API: `inventory.api.test.ts` (creation with opening balance, ledger balances, adjustments, permissions); E2E: add item, stock-out, ledger and low-stock alert | ✅ passed |
| 12 | Negative stock prevention | Unit: DB rejects `quantity = -1`; API: overdraw → 422 with available balance, 15 concurrent stock-outs → exactly 10 succeed; E2E: overdraw message on the field | ✅ passed |
| 13 | Request approval and rejection | API: approve with reduced quantities, reject needs a reason, self-approval blocked, department scope; E2E: department head → approver → storekeeper, and rejection seen by the department | ✅ passed |
| 14 | Partial request fulfilment | API: partial then full fulfilment, rollback on insufficient stock, two concurrent fulfilments → one succeeds; E2E: fulfil dialog, no second fulfilment offered | ✅ passed |
| 15 | Asset transfers | API: department/location transfer with previous and new values, refusals for issued, maintenance and no-change; E2E: transfer from the property page via `?action=transfer`, listed in transfers | ✅ passed |
| 16 | Physical audit verification | — | ⬜ Phase 8 |
| 17 | Duplicate audit scan prevention | — | ⬜ Phase 8 |
| 18 | PDF and Excel exports | — | ⬜ Phase 8 |
| 19 | Unauthorized API access prevention | API: anonymous 401, CSRF 403, permission 403, deactivated user 401/403, lockout 423 | ✅ passed |
| 20 | Responsive layouts | E2E (Pixel 7 profile): drawer navigation; scanner and property pages without horizontal scroll; screenshots reviewed manually | ✅ passed (current pages) |

### Latest run
| Suite | Command | Result |
| --- | --- | --- |
| Backend unit + API (Vitest + Supertest) | `npm test -w backend` | **99 passed**, 0 failed, 0 skipped |
| Frontend unit (Vitest + Testing Library) | `npm test -w frontend` | **20 passed**, 0 failed, 0 skipped |
| End-to-end (Playwright, Chromium desktop + Pixel 7) | `npm run test:e2e -w frontend` | **26 passed**, 0 failed, 0 skipped |
| Type checks | `npm run typecheck` | passed (backend and frontend) |
| Production build | `npm run build` | passed |
| Known quirk | `npm test -w backend` launched from **Git Bash** on Windows | Vitest reports "failed to find the runner" (environment issue). The same command passes from PowerShell/cmd, and `npx vitest run` inside `backend/` passes in any shell. |
| Manual | Screenshots of login, admin dashboard, department-head dashboard, settings, mobile drawer reviewed | layout issues found and fixed (stat-card truncation, legend text colour, axis label wrapping) |
| Manual (Phase 5) | Screenshots of property list, form, detail, QR management, scanner (desktop and Pixel 7) and a rendered label PDF reviewed | fixed: list columns wrapping, scan result off-screen on phones |
| Manual (Phase 6) | Screenshots of stock list, item detail, stock-in, ledger, requests (desktop and Pixel 7), request form, notification bell and scrollbars reviewed | fixed: dashboard overflow on phones, drawer menu not scrolling, page-size selector truncated, long names clipping in the ledger |
| Manual (Phase 7) | Screenshots of issuance, returns (store and department head), transfers, maintenance, disposal, issue and transfer dialogs and the property operations card (desktop and Pixel 7) reviewed | fixed: action column clipped at 1440 px (receipt button now icon-only); E2E found the "Send to maintenance" checkbox's accessible name included its whole hint (now `aria-describedby`) |
| Manual (Phase 4) | Screenshots of departments, users and roles pages reviewed | duplicate browser clear button on search fields found and removed |
