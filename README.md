# DBPTC Smart Inventory

QR-code integrated web-based college property and inventory management system: a case study of **Debre Berhan Polytechnic College**, Ethiopia.
Level V — Web Development and Database Administration · Academic year 2019 E.C. (2026/27 G.C.)

It replaces paper-based property registers with a central system: every fixed asset gets a permanent institutional code (e.g. `DBPTC-ICT-2019-0001`) and a QR label. Staff scan labels with a phone to see live records, and stock, requests, issuance, transfers, maintenance, audits and reports are tracked in one MySQL database.

> **Status:** Phases 1–7 are complete (planning, project setup, authentication, layout, dashboard, settings, organisation data, user management, roles editor, logo upload, property registration and history, QR codes, A4 labels and scanning, stock ledger, low-stock alerts, the request approval workflow and notifications, issuance and returns with printable receipts, transfers, maintenance and disposal). See [docs/IMPLEMENTATION_CHECKLIST.md](docs/IMPLEMENTATION_CHECKLIST.md) for progress and test results.

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript (strict), Vite, Tailwind CSS 4, shadcn/ui (Radix), React Router 7, TanStack Query + Table, React Hook Form + Zod, Recharts, Lucide, i18next |
| Backend | Node.js 22 LTS, Express 5, TypeScript, Prisma 6, Zod, Argon2id, express-session (MySQL store), Helmet, express-rate-limit, Multer, Pino |
| Database | MySQL 8.0.16+ (MariaDB 10.4+ also works) |
| Documents | qrcode, html5-qrcode, PDFKit, ExcelJS |
| Tests | Vitest, Supertest, Testing Library, Playwright |

## Documentation
- [Architecture, folder structure, phases, decisions](docs/ARCHITECTURE.md)
- [Database design and ER diagram](docs/DATABASE.md)
- [REST API specification](docs/API.md) · interactive Swagger UI at `http://localhost:4000/api/docs`
- [Roles and permissions matrix](docs/ROLES_AND_PERMISSIONS.md)
- [Design system](docs/DESIGN_SYSTEM.md)
- [Implementation checklist and acceptance tests](docs/IMPLEMENTATION_CHECKLIST.md)

## Installation (development)

**Prerequisites:** Node.js ≥ 22.12, and MySQL 8 (Docker) *or* MariaDB 10.4+.

```bash
# 1. Install dependencies (one lockfile for both apps)
npm install

# 2. Start a database — EITHER Docker:
docker compose up -d
#    OR use an existing MySQL/MariaDB server and create two databases:
#    dbptc_inventory and dbptc_inventory_test (utf8mb4), plus a user with access to both.

# 3. Configure the backend
cp backend/.env.example backend/.env            # set DATABASE_URL and SESSION_SECRET
cp backend/.env.test.example backend/.env.test  # must point at a *_test database

# 4. Create tables and sample data
npm run db:migrate          # applies migrations, generates Prisma Client
npm run db:seed             # roles + permissions; sample data when SEED_DEMO_DATA=true

# 5. Run (two terminals)
npm run dev:backend         # http://localhost:4000  (API docs at /api/docs)
npm run dev:frontend        # http://localhost:5173
```

### Development-only demo accounts
Created only when `NODE_ENV` is not `production` and `SEED_DEMO_DATA=true`. **Never enable these in production.**

| Role | Username | Password |
| --- | --- | --- |
| Administrator | `admin` | `Admin@2019` |
| Storekeeper | `storekeeper` | `Store@2019` |
| Department Head (ICT) | `depthead.ict` | `Head@2019` |
| Department Head (EET) | `depthead.eet` | `Head@2019` |
| Auditor | `auditor` | `Audit@2019` |

All demo records are labelled `Sample …` or `[SAMPLE DATA]`.

### Testing QR scanning on a phone
Browsers only allow camera access on HTTPS (or `localhost`). For LAN testing, create a trusted certificate (e.g. with `mkcert`) and save it as `frontend/certs/cert.pem` and `frontend/certs/key.pem`. Vite then serves HTTPS on your LAN address. In **System settings**, set *Public application URL* to that address so printed QR labels point to it, never to `localhost`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run typecheck` | Type-check backend and frontend |
| `npm test` | Backend unit + API tests (test DB) and frontend unit tests |
| `npm run test:e2e -w frontend` | Playwright end-to-end tests (starts its own API and web servers on ports 4100/5174 against the test DB; run `npx playwright install chromium` once) |
| `npm run build` | Production builds (`backend/dist`, `frontend/dist`) |
| `npm run db:migrate` / `db:seed` | Prisma migrations / seed |

## Production notes (full deployment guide in Phase 10)
- `NODE_ENV=production`, `COOKIE_SECURE=true` (the API refuses to start otherwise), a long random `SESSION_SECRET`, `TRUST_PROXY=true` behind nginx.
- Run `npm run db:deploy -w backend` (never `migrate dev`) and seed with `ADMIN_INITIAL_PASSWORD` to create the first administrator.
- Serve `frontend/dist` and proxy `/api` to the Node process from the same HTTPS origin.

## License and data
Academic project. Sample data is fictional. Replace the logo placeholder with the approved college logo via System settings.
