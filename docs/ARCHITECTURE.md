# Architecture and implementation plan

**Project:** Design and Development of a QR-Code Integrated Web-Based College Property and Inventory Management System: A Case Study of Debre Berhan Polytechnic College (*DBPTC Smart Inventory*). Level V — Web Development and Database Administration, academic year 2019 E.C. / 2026–27 G.C.

## 1. System architecture

```mermaid
flowchart LR
    subgraph Clients
        PC[Desktop browser]
        Phone[Phone browser<br/>camera QR scan]
    end
    subgraph Server["Application server (HTTPS)"]
        Proxy[nginx reverse proxy<br/>TLS, static files]
        subgraph SPA["React SPA (Vite build)"]
            UI[Pages · shadcn/ui components<br/>TanStack Query · React Hook Form + Zod]
        end
        subgraph API["Node.js 22 · Express 5 · /api/v1"]
            MW[Helmet · CORS · rate limit<br/>session · CSRF · loadUser]
            Routes[Routes → Controllers]
            Services[Services<br/>business rules, transactions]
            Prisma[Prisma ORM]
        end
        Files[(uploads/<br/>asset photos, logo)]
    end
    DB[(MySQL 8<br/>data + sessions)]

    PC -- HTTPS --> Proxy
    Phone -- "HTTPS (scan URL)" --> Proxy
    Proxy -- "/" --> SPA
    Proxy -- "/api" --> MW --> Routes --> Services --> Prisma --> DB
    Services --> Files
```

### Request flow
1. The browser loads the SPA and calls `GET /api/v1/auth/csrf`. The server stores a CSRF token in the server-side session and returns it, and the SPA keeps it in memory only.
2. `POST /auth/login` (rate-limited) verifies the Argon2id hash, **regenerates the session id**, rotates the CSRF token and sets the `dbptc.sid` cookie (HTTP-only, SameSite=Lax, Secure under HTTPS).
3. Every request passes through `loadUser`, which re-reads the user, role and permissions from MySQL. Deactivation or permission changes therefore apply immediately.
4. Routes call `requirePermission(...)`. Services apply department scoping and run state changes inside `prisma.$transaction`, writing an `activity_logs` row in the same transaction.
5. Responses use one envelope: `{ data, meta? }` on success and `{ error: { code, message, details? } }` on failure. Stack traces are never returned.

### QR code flow (Phase 5)
`asset.qrToken` is a permanent 128-bit random identifier, never a credential. The label encodes `${settings.application.publicUrl}/scan/${qrToken}`. Opening it on a phone loads the SPA, which requires sign-in (preserving `?next=`). It then calls `GET /api/v1/assets/scan/:token` and shows live data with only the actions the user is permitted. Because the QR holds no mutable data, it never needs reprinting when location, custodian or condition change.

## 2. Folder structure

```
.
├── package.json                 npm workspaces (backend, frontend) + root lockfile
├── docker-compose.yml           MySQL 8.4 for dev/staging
├── docs/                        architecture, database, API, roles, design system, checklist
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma        all models
│   │   ├── migrations/          SQL migrations (incl. CHECK constraints)
│   │   └── seed.ts              roles/permissions (+ sample data outside production)
│   ├── src/
│   │   ├── app.ts / server.ts   Express app factory / process entry
│   │   ├── config/env.ts        Zod-validated environment
│   │   ├── auth/                permission catalog, password hashing
│   │   ├── session/             express-session + MySQL (Prisma) session store
│   │   ├── middleware/          auth, CSRF, rate limits, error handler
│   │   ├── lib/                 prisma client, logger, errors, sequences, activity log
│   │   ├── docs/openapi.ts      OpenAPI 3.1 (served at /api/docs)
│   │   └── modules/<feature>/   *.routes.ts → *.controller.ts → *.service.ts (+ *.schemas.ts)
│   ├── scripts/                 permission-matrix generator
│   └── tests/                   Vitest unit + Supertest API tests (test database)
└── frontend/
    ├── src/
    │   ├── app/                 router, navigation config
    │   ├── components/ui/       shadcn/ui primitives (button, dialog, select, table…)
    │   ├── components/common/   PageHeader, DataTable, StatCard, StatusBadge, charts, states…
    │   ├── components/layout/   AppLayout, Sidebar, logo placeholder
    │   ├── features/<feature>/  api.ts (TanStack Query hooks) + pages/components
    │   ├── lib/                 API client (CSRF), formatters (ETB, EAT), query client
    │   ├── i18n/                i18next; en.json active, am.json prepared
    │   └── styles/index.css     design tokens (single source of colours)
    └── e2e/                     Playwright tests
```

**Layering rule (backend):** routes declare URL + permission; controllers parse input with Zod and shape responses; services hold business rules and transactions; Prisma is the data-access layer. Raw SQL is limited to atomic counters and reporting aggregates, and always uses parameterised tagged templates.

## 3. Development phases

| Phase | Scope | Status |
| --- | --- | --- |
| 1 Planning | This document, ER diagram, API spec, role matrix, design system, acceptance criteria | **Done** |
| 2 Initialisation | Monorepo, TypeScript strict, Vite + Tailwind 4 + shadcn/ui, Express 5, Prisma + MySQL, migrations, seed | **Done** |
| 3 Auth & layout | Sessions, CSRF, RBAC, lockout, login/logout/profile/password, layout, shared components, dashboard, settings | **Done** (admin user management moves to Phase 4) |
| 4 Organisation | Departments, categories, locations, staff, suppliers, users (activation, admin password reset), roles editor, logo upload | **Done** |
| 5 Properties & QR | Asset CRUD/archive/photos/history, QR generation, labels (A4), scanning (camera/upload/manual) | **Done** |
| 6 Inventory & requests | Stock items, stock-in/out/adjust ledger, low-stock alerts, request workflow, notifications UI | **Done** |
| 7 Operations | Issue, return, transfer, maintenance, disposal, receipts | **Done** |
| 8 Audits & reporting | Audit sessions, discrepancy review, reports (PDF/Excel/CSV/print), notifications, activity log | Next |
| 9 QA | Security review, concurrency tests, accessibility, responsive checks | Planned |
| 10 Docs & deployment | User manual, deployment guide, use cases, final diagrams | Planned |

Progress is tracked item-by-item in [IMPLEMENTATION_CHECKLIST.md](IMPLEMENTATION_CHECKLIST.md).

## 4. Decisions

| Decision | Reason |
| --- | --- |
| Server-side sessions in MySQL, not JWT | Instant revocation (logout, deactivation, password change); nothing sensitive in the browser. |
| Synchronizer CSRF token in a header | `csurf` is deprecated; header tokens cannot be sent cross-site by forms. SameSite=Lax adds a second layer. |
| Argon2id (19 MiB, t=2) | OWASP-recommended baseline. |
| Permission codes, not role checks, in routes | Administrators can re-shape roles without code changes. |
| `activeAssetId` unique column | Enforces "one active assignment per asset" in the database itself, immune to race conditions. |
| Counter table with `LAST_INSERT_ID(expr)` | Gap-free, collision-free codes inside the same transaction as the insert; portable across MySQL and MariaDB. |
| Prisma 6 (not 7/8) | Stable `prisma-client-js` generator and MySQL support; upgrade is isolated to `lib/prisma.ts` and the config file. |
| TanStack Table v8 (not v9) | Mature, well-documented API; v9 is a rewrite. |
| Navigation items carry a `ready` flag | The sidebar never shows a link to an unfinished module. |
| Recharts with navy/gold + semantic status colours | Brand palette is mandated. The validator flags navy as very dark and gold as low-contrast on white, so every chart has a legend or direct labels and a table view. |

## 5. Assumptions

- The college runs a single campus instance; multi-campus tenancy is out of scope.
- Fixed-asset codes use the **department code at registration** and the **Ethiopian academic year**: `DBPTC-ICT-2019-0001`. Codes never change afterwards.
- Dates are shown in the Gregorian calendar and labelled "GC" where ambiguity matters; Ethiopian-calendar display is a future extension.
- Department heads have `stock.view` so they can choose stock items when requesting consumables.

## 6. Known limitations (current state)

- Phases 4–10 are not implemented yet; their navigation items are hidden.
- The development database runs on MariaDB 10.4 (XAMPP binary, separate data directory on port 3307). MySQL 8.4 is provided via `docker-compose.yml` and is the production target.
- The main JS bundle is about 740 kB (gzip about 230 kB); further code-splitting is planned in Phase 9.
- Amharic UI translations are scaffolded only (`am.json`); they need review by a qualified Amharic speaker before the language is enabled.
- The institutional logo is a placeholder until the approved logo is uploaded.
