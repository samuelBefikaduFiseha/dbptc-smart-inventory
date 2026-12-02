# Database design

**Engine:** MySQL 8.0.16+ (or MariaDB 10.4+) · **ORM:** Prisma 6 · **Schema:** [`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma) · **Migrations:** [`backend/prisma/migrations/`](../backend/prisma/migrations)

## Conventions

| Topic | Rule |
| --- | --- |
| Keys | `INT AUTO_INCREMENT` surrogate primary keys; business codes (`assetCode`, `requestNumber` …) are separate `UNIQUE` columns. |
| Names | Prisma models in PascalCase, tables in snake_case via `@@map`. |
| Time | `DATETIME(3)` stored in **UTC**; displayed in `Africa/Addis_Ababa` (UTC+3). Calendar-only fields (acquisition date, warranty) use `DATE`. |
| Money | `DECIMAL(14,2)` in Ethiopian Birr; serialised to the client as strings, never floats. |
| Status values | Prisma enums → MySQL `ENUM` columns (controlled vocabularies). |
| Character set | `utf8mb4` / `utf8mb4_unicode_ci` (Amharic text supported). |
| Deletion | Records with history are never hard-deleted: assets are archived (`isArchived`), reference data is deactivated (`isActive`), disposed assets stay in the database. Foreign keys default to `RESTRICT`. |

## Integrity guarantees enforced by the database

| Rule | Mechanism |
| --- | --- |
| Asset code, QR token, serial number unique | `UNIQUE` indexes |
| Codes never collide under concurrency | `code_sequences` row + `INSERT … ON DUPLICATE KEY UPDATE value = LAST_INSERT_ID(value+1)` inside the caller's transaction (row-locked; rolls back with it). Tested with 50 parallel transactions. |
| One active assignment per asset | `asset_assignments.activeAssetId` is `UNIQUE`; it equals `assetId` while active and `NULL` after return, plus `CHECK (activeAssetId IS NULL OR activeAssetId = assetId)` |
| Stock never negative | `CHECK (quantity >= 0)` on `stock_items`; services also use a conditional `UPDATE … WHERE quantity >= ?` in a transaction |
| Ledger quantities positive, balances non-negative | `CHECK` constraints on `stock_transactions` |
| Never fulfil more than approved | `CHECK (quantityFulfilled <= quantityApproved)` on `request_items` |
| One verification per asset per audit | `UNIQUE (auditId, assetId)` on `audit_items` |
| No duplicate notification for an unchanged condition | `UNIQUE (userId, dedupeKey)` on `notifications` |

The CHECK constraints live in migration `20261202041200_integrity_checks` because Prisma cannot express them in the schema.

## Entity-relationship diagram

Cardinality notation: `||` exactly one, `o|` zero or one, `}o` zero or more, `}|` one or more.

```mermaid
erDiagram
    ROLE ||--o{ ROLE_PERMISSION : grants
    PERMISSION ||--o{ ROLE_PERMISSION : "granted by"
    ROLE ||--o{ USER : has
    DEPARTMENT |o--o{ USER : "belongs to"
    STAFF |o--o| USER : "linked account"
    USER ||--o{ SESSION : "signed in via"

    DEPARTMENT ||--o{ STAFF : employs
    DEPARTMENT |o--o{ LOCATION : owns
    CATEGORY ||--o{ ASSET : classifies
    CATEGORY ||--o{ STOCK_ITEM : classifies
    SUPPLIER |o--o{ ASSET : supplied
    SUPPLIER |o--o{ STOCK_ITEM : supplies
    DEPARTMENT ||--o{ ASSET : "currently holds"
    LOCATION |o--o{ ASSET : "located at"
    STAFF |o--o{ ASSET : "custodian of"
    USER ||--o{ ASSET : registered

    STOCK_ITEM ||--o{ STOCK_TRANSACTION : ledger
    USER ||--o{ STOCK_TRANSACTION : performed
    LOCATION |o--o{ STOCK_ITEM : "stored at"

    DEPARTMENT ||--o{ PROPERTY_REQUEST : submits
    USER ||--o{ PROPERTY_REQUEST : "requested / reviewed"
    PROPERTY_REQUEST ||--|{ REQUEST_ITEM : contains
    PROPERTY_REQUEST ||--o{ REQUEST_STATUS_HISTORY : "status trail"
    REQUEST_ITEM ||--o{ REQUEST_FULFILLMENT : "fulfilled by"
    STOCK_ITEM |o--o{ REQUEST_ITEM : "requested stock"
    REQUEST_FULFILLMENT |o--o| STOCK_TRANSACTION : "stock-out"
    REQUEST_FULFILLMENT |o--o| ASSET_ASSIGNMENT : "asset issue"

    ASSET ||--o{ ASSET_ASSIGNMENT : "issued as"
    DEPARTMENT ||--o{ ASSET_ASSIGNMENT : receives
    STAFF |o--o{ ASSET_ASSIGNMENT : receives
    ASSET_ASSIGNMENT ||--o| ASSET_RETURN : "closed by"
    ASSET ||--o{ ASSET_TRANSFER : "moved by"
    ASSET ||--o{ MAINTENANCE_RECORD : "repaired in"
    ASSET ||--o{ DISPOSAL_RECORD : "disposed via"

    AUDIT ||--o{ AUDIT_ITEM : "expects / finds"
    ASSET ||--o{ AUDIT_ITEM : "audited in"
    DEPARTMENT |o--o{ AUDIT : scope
    LOCATION |o--o{ AUDIT : scope
    CATEGORY |o--o{ AUDIT : scope

    USER ||--o{ NOTIFICATION : receives
    USER |o--o{ ACTIVITY_LOG : performed
    USER |o--o{ SETTING : "last updated"
```

Supporting tables not drawn: `code_sequences` (atomic counters).

## Main tables

| Table | Purpose | Notable columns |
| --- | --- | --- |
| `roles`, `permissions`, `role_permissions` | RBAC | `permissions.code` e.g. `assets.issue` |
| `users` | Accounts | Argon2id `passwordHash`, `isActive`, `mustChangePassword`, lockout (`failedLoginCount`, `lockedUntil`) |
| `sessions` | Server-side session store | `id` (cookie value), `userId` (for revocation), `expiresAt` |
| `departments`, `staff`, `locations`, `categories`, `suppliers` | Organisation and reference data | `categories.kind` = `ASSET` or `STOCK` |
| `assets` | Individually tracked fixed assets | `assetCode` (permanent), `qrToken` (permanent, 128-bit random), `condition` vs `status` kept separate |
| `stock_items` | Quantity-based consumables | `quantity`, `minimumQuantity`, own `qrToken` |
| `stock_transactions` | Immutable stock ledger | `type`, `quantity`, `balanceBefore`, `balanceAfter`, `reference`, `performedById` |
| `property_requests`, `request_items`, `request_fulfillments`, `request_status_history` | Request workflow DRAFT → PENDING → APPROVED/REJECTED → PARTIALLY_FULFILLED/FULFILLED (or CANCELLED) | requested / approved / fulfilled quantities per item |
| `asset_assignments`, `asset_returns` | Issuance and returns | `activeAssetId` uniqueness trick, return condition and damage |
| `asset_transfers` | Department / location / custodian moves | from/to values, approval fields |
| `maintenance_records` | Repairs | `previousStatus` restored on completion, cost in ETB |
| `disposal_records` | Controlled disposal | approval fields; asset row remains |
| `audits`, `audit_items` | Physical audits | snapshot of expected department/location/custodian/condition at audit start; `result`, `resolution` |
| `notifications` | In-app notifications | `dedupeKey` |
| `activity_logs` | Audit trail | `action`, `entityType`, `entityId`, `metadata` JSON, IP, user agent |
| `settings` | Key → JSON configuration | college details, public URL, QR label size, academic year |

## Seed data

`npm run db:seed` (from the repository root) always installs the permission catalog and the four roles. Outside production, with `SEED_DEMO_DATA=true`, it also installs **clearly labelled sample data**: names prefixed `Sample …` or `[SAMPLE DATA]` in descriptions. It covers 8 departments, 18 staff, 38 assets, 7 stock items, one pending request and the demo accounts. Production seeding creates only a bootstrap administrator from `ADMIN_INITIAL_PASSWORD`, who must change the password at first sign-in.
