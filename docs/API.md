# REST API specification — `/api/v1`

Interactive documentation (OpenAPI 3.1 / Swagger UI) is served by the backend at **`/api/docs`** (JSON at `/api/docs/openapi.json`) outside production, or when `EXPOSE_API_DOCS=true`. Endpoints are added to the OpenAPI document as each phase is implemented. This page is the full contract, including planned endpoints.

## Conventions

| Topic | Rule |
| --- | --- |
| Auth | Cookie session `dbptc.sid` (HTTP-only). `401 UNAUTHENTICATED` if missing or expired. |
| CSRF | `GET /auth/csrf` → token; send `X-CSRF-Token` on every POST/PUT/PATCH/DELETE. `403 CSRF_INVALID` otherwise. |
| Success | `200 { data }` · list `200 { data: [...], meta: { page, pageSize, total, totalPages } }` · `201 { data }` on create · `204` no body |
| Error | `{ error: { code, message, details? } }`. Codes: `VALIDATION_ERROR` (400, `details.fields`), `BAD_REQUEST` (400), `UNAUTHENTICATED` (401), `FORBIDDEN`/`CSRF_INVALID` (403), `NOT_FOUND` (404), `CONFLICT` (409), `BUSINESS_RULE` (422, e.g. "asset is under maintenance"), `PAYLOAD_TOO_LARGE` (413), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500, no internals exposed) |
| Lists | `?page=1&pageSize=20&search=&sortBy=&sortDir=asc|desc` plus resource filters |
| Money | Decimal **strings** in ETB, e.g. `"58500.00"` |
| Dates | ISO 8601 UTC timestamps; date-only fields as `YYYY-MM-DD` |
| Trust | Prices, quantities, roles and permissions sent by clients are re-validated server-side. Approved/fulfilled quantities and balances are computed by the server. |

Legend: ✅ implemented and tested · 🔜 planned (phase)

## Auth & profile
| Method | Path | Permission | Status |
| --- | --- | --- | --- |
| GET | `/auth/csrf` | public | ✅ |
| POST | `/auth/login` | public (rate-limited 10 / 15 min per IP+username; 5 failures lock 15 min) | ✅ |
| POST | `/auth/logout` | signed in | ✅ |
| GET | `/auth/me` | signed in | ✅ |
| PATCH | `/auth/profile` | signed in | ✅ |
| POST | `/auth/change-password` | signed in (revokes other sessions) | ✅ |

## System
| Method | Path | Permission | Status |
| --- | --- | --- | --- |
| GET | `/health` | public | ✅ |
| GET | `/settings/public` | public (branding only) | ✅ |
| GET | `/settings` | signed in | ✅ |
| PATCH | `/settings` | `settings.manage` | ✅ |
| POST | `/settings/logo` | `settings.manage` (multipart, PNG/JPEG/WebP ≤ 5 MB, content-sniffed) | 🔜 4 |
| GET | `/dashboard/summary` | `dashboard.view` (department-scoped without `assets.view_all`) | ✅ |

## Administration & organisation (Phase 4)
| Method | Path | Permission | Status |
| --- | --- | --- | --- |
| GET/POST | `/users` | `users.manage` | ✅ |
| GET | `/users/role-options` | `users.manage` | ✅ |
| GET/PATCH | `/users/:id` | `users.manage` (cannot change own role) | ✅ |
| POST | `/users/:id/activate`, `/users/:id/deactivate` | `users.manage` (deactivate revokes sessions; not yourself) | ✅ |
| POST | `/users/:id/reset-password` | `users.manage` (temporary password + `mustChangePassword`, unlocks, revokes sessions) | ✅ |
| GET/POST | `/roles` | `roles.manage` | ✅ |
| GET | `/roles/permissions` | `roles.manage` (grouped catalogue) | ✅ |
| PATCH/DELETE | `/roles/:id` | `roles.manage` (delete: custom roles without users only) | ✅ |
| PUT | `/roles/:id/permissions` | `roles.manage` (Administrator role locked → 422; last manager protected) | ✅ |
| GET, GET `/options`, GET `/:id` | `/departments`, `/categories`, `/locations`, `/suppliers`, `/staff` | `org.view` | ✅ |
| POST, PATCH `/:id`, POST `/:id/activate`, POST `/:id/deactivate` | same | `<resource>.manage` | ✅ |
| POST/DELETE | `/settings/logo` | `settings.manage` (multipart field `logo`; PNG/JPEG/WebP) | ✅ |
| GET | `/files/branding/:name` | public | ✅ |
| GET | `/files/assets/:name` | `assets.view` or `assets.view_all` | ✅ (used from Phase 5) |

## Properties & QR (Phase 5)
| Method | Path | Permission | Status |
| --- | --- | --- | --- |
| GET | `/assets` (filters: `search, categoryId, departmentId, locationId, custodianId, supplierId, status, condition, acquiredFrom, acquiredTo, archived` = `false`/`true`/`all`; `sortBy`: `assetCode, name, acquisitionDate, acquisitionPrice, createdAt, status, condition`) | `assets.view` (own department) / `assets.view_all` | ✅ |
| POST | `/assets` (server generates `assetCode` and `qrToken`; fields such as `assetCode` or `status` are rejected) | `assets.create` (own department unless `assets.view_all`) | ✅ |
| GET | `/assets/:id` (+ `activeAssignment`) | view, department-scoped (out of scope → 404) | ✅ |
| PATCH | `/assets/:id` (code, token, department, custodian and status are not editable) | `assets.update` | ✅ |
| POST | `/assets/:id/archive`, `/assets/:id/restore` | `assets.archive` | ✅ |
| POST/DELETE | `/assets/:id/photo` (multipart field `photo`, content-sniffed) | `assets.update` | ✅ |
| GET | `/assets/:id/history` | view | ✅ |
| GET | `/assets/scan/:token` → `{ access: full or limited, asset, actions[] }` | `assets.scan` | ✅ |
| GET | `/assets/lookup?code=` (same result, by printed asset code) | `assets.scan` | ✅ |
| GET | `/assets/:id/qr?format=png or svg&download=1` | `assets.qr` | ✅ |
| POST | `/assets/labels` `{ assetIds[] }` or `{ filters }` → A4 PDF (max 500) | `assets.qr` | ✅ |
| GET | `/files/assets/:name` (photos) | `assets.view` / `assets.view_all` | ✅ |
| GET | `/stock-items/scan/:token`, `/stock-items/lookup?code=` | `assets.scan` | ✅ (Phase 6) |

## Operations (Phase 7)
| Method | Path | Permission | Key rules |
| --- | --- | --- | --- |
| POST | `/assets/:id/issue` | `assets.issue` | Body `{ staffId?, expectedReturnAt?, purpose?, remarks? }`. Only AVAILABLE assets, issued to the asset's own department (transfer first otherwise); staff must be active and in that department; `expectedReturnAt` not in the past. Row lock + unique active assignment: a concurrent second issue gets 422. Sets ISSUED and custodian in the same transaction → 201 `ISS-<year>-NNNNN` |
| POST | `/assets/:id/return` | `assets.return` | Body `{ condition, returnedAt?, damageDescription?, remarks?, sendToMaintenance? }`. `damageDescription` required for DAMAGED/UNSERVICEABLE; closes the assignment, clears the custodian, status AVAILABLE or UNDER_MAINTENANCE (opens `MNT-…`); clears overdue/return-request notices → 201 `RET-…` |
| POST | `/assignments/:id/request-return` | `assets.request_return` | Own department, once per assignment; notifies `assets.return` holders (deduplicated) |
| POST | `/assets/:id/transfer` | `assets.transfer` | Body `{ toDepartmentId, toLocationId?, toCustodianId?, reason }`. Stores previous and new department, location and custodian, requester and approver; refused (422) for archived, disposed, under maintenance, pending disposal, no change; issued assets may only change location → 201 `TRF-…` |
| GET | `/assignments` (`status`, `overdue`, `returnRequested`, `departmentId`, `assetId`, `from`, `to`), `/returns`, `/transfers` | issue/return/request_return/view_all; transfers also `assets.view` | Department-scoped for users without store or institution-wide permissions; out-of-scope ids → 404 |
| GET | `/assignments/:id/receipt`, `/returns/:id/receipt` | same | A4 PDF receipt with signature lines |
| GET, POST; GET/PATCH `/:id` | `/maintenance` (`status`, `open=true`, `departmentId`, `assetId`) | `maintenance.view` / `maintenance.manage` | Only assets in the store (not issued); UNDER_MAINTENANCE blocks issuance; PATCH `status` IN_PROGRESS / COMPLETED (needs `finalCondition`) / CANCELLED restores `previousStatus`; `cost` in ETB, two decimals; closed records immutable |
| GET, POST; GET `/:id` | `/disposals` (`status`, `method`, `departmentId`) | `disposal.view` / `disposal.request` | AVAILABLE or MISSING assets; one pending proposal per asset; the asset is frozen while pending; approvers notified |
| POST | `/disposals/:id/approve` `{ disposalDate, comment? }`, `/disposals/:id/reject` `{ comment }` | `disposal.approve` | Not by the proposer; date not in the future; approval sets DISPOSED and clears the custodian; the record and asset are kept |

## Inventory & requests (Phase 6)
| Method | Path | Permission | Key rules |
| --- | --- | --- | --- |
| GET/POST, GET/PATCH `/:id` | `/stock-items` | `stock.view` / `stock.manage` | Filters: `level=low|out|ok|attention`, `status`, category, location; quantity is not editable |
| GET | `/stock-items/options` | `stock.view` | Active items with balances, for forms |
| POST | `/stock-items/:id/activate`, `/deactivate` | `stock.manage` | Deactivation refused while in an open request |
| GET | `/stock-items/:id/qr`, POST `/stock-items/labels` `{ stockItemIds[] }` | `stock.manage` | QR image / A4 label PDF |
| GET | `/stock-transactions` | `stock.view` | Ledger with balances |
| POST | `/stock-transactions` `{ stockItemId, type, quantity, reference }` | `stock.transact` (IN/OUT), `stock.adjust` (ADJUSTMENT_*) | Conditional atomic update; never below zero; low-stock notification deduplicated |
| GET/POST | `/requests` | `requests.view(_all)` / `requests.create` | Department-scoped |
| GET/PUT | `/requests/:id` | view / own department while DRAFT | Response includes `actions[]` the caller may take |
| GET | `/requests?mine=action` | view | Requests waiting for the caller (approve, fulfil or submit) |
| GET | `/requests/:id/items/:itemId/candidates` | `requests.fulfill` | Available property of the department for a property line |
| POST | `/requests/:id/submit` | `requests.create` | DRAFT → PENDING |
| POST | `/requests/:id/approve` `{ items: [{ id, quantityApproved }], comment }` | `requests.approve` | |
| POST | `/requests/:id/reject` `{ comment }` | `requests.approve` | |
| POST | `/requests/:id/fulfill` `{ stock: [{ requestItemId, quantity }], assets: [{ requestItemId, assetIds[], staffId? }], remarks }` | `requests.fulfill` | Never above approved; partial → PARTIALLY_FULFILLED; row-locked to prevent double fulfilment |
| POST | `/requests/:id/cancel` | owner or approver, before fulfilment | |

## Audits, reports, notifications, logs (Phase 8)
| Method | Path | Permission | Key rules |
| --- | --- | --- | --- |
| GET/POST | `/audits` | `audits.view` / `audits.conduct` | Snapshot of expected assets at creation |
| GET | `/audits/:id` | `audits.view` | Progress: expected, verified, discrepancies, % complete |
| POST | `/audits/:id/verify` `{ qrToken | assetCode, result, observedCondition, observedLocationId, remarks }` | `audits.conduct` | Duplicate scan → 409 (unique per audit) |
| POST | `/audits/:id/close` | `audits.conduct` | Requires confirmation; unscanned expected → MISSING |
| GET | `/audits/discrepancies` | `audits.view` | |
| POST | `/audit-items/:id/resolve` `{ resolution: ACCEPTED|DISMISSED, note }` | `audits.resolve` | Only ACCEPTED changes the official asset record |
| GET | `/reports/:type` (`register, department, stock-balance, stock-transactions, issued, returned, transfers, damaged, missing, low-stock, maintenance, disposal, suppliers, valuation, audit-discrepancies, user-activity`) | `reports.view` / `reports.view_department` | Filters: date range, department, category, condition, status |
| GET | `/reports/:type/export?format=pdf|xlsx|csv` | `reports.export` | Same filters and authorization as the on-screen report |
| GET | `/notifications`, `/notifications/unread-count` | signed in | |
| POST | `/notifications/:id/read`, `/notifications/read-all` | signed in | |
| GET | `/activity-logs` | `activity.view` | |
