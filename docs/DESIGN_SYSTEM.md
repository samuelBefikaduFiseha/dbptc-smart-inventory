# Design system

One visual language for every page and every role. **All colours are defined once** in [`frontend/src/styles/index.css`](../frontend/src/styles/index.css) as CSS custom properties and exposed to Tailwind as semantic tokens. Components never use hex values or arbitrary colours.

## Colour tokens

| Role | Value | Tailwind token(s) | Use |
| --- | --- | --- | --- |
| Primary navy | `#193354` | `bg-primary`, `text-primary`, `bg-primary-soft` | Sidebar, primary buttons, headings accents, focus ring |
| Primary hover | `#28496E` | `bg-primary-hover` | Hover state of primary actions |
| Gold accent | `#C6A43B` | `bg-accent-gold`, `border-accent-gold`, `bg-accent-gold-soft` | Institutional accent only: active-nav indicator, logo border, text **on navy** |
| Background | `#F5F7FA` | `bg-background` | Application canvas |
| Card | `#FFFFFF` | `bg-card` | Cards, tables, dialogs |
| Border | `#E2E8F0` | `border-border` | All borders, grid lines |
| Text | `#0F172A` | `text-foreground` | Body text |
| Secondary text | `#64748B` | `text-muted-foreground` | Labels, captions |
| Success | `#16A34A` | `success`, `success-soft`, `success-strong` | Available, good, fulfilled, verified |
| Warning | `#D97706` | `warning`, `warning-soft`, `warning-strong` | Pending, maintenance, low stock |
| Danger | `#DC2626` | `danger`, `danger-soft`, `danger-strong` | Missing, damaged, rejected, destructive actions |
| Info | `#2563EB` | `info`, `info-soft`, `info-strong` | Issued, approved, in progress |

`*-soft` and `*-strong` are derived with `color-mix()` from the same base values, so they are not new colours. Soft tints are used as badge backgrounds and strong shades for badge text, which keeps contrast at or above 4.5:1.

### Contrast rules
- Navy on white is 12.9:1 and slate on white is 4.8:1; both pass for any text.
- **Gold on white is 2.4:1 and is never used for text on white.** Gold on navy is 5.4:1, so the gold college name in the sidebar is acceptable.
- Status is never conveyed by colour alone: badges always include a text label and a dot.

### Status → colour (one mapping app-wide)
Defined once in `components/common/status-badge.tsx` (badges) and `components/common/charts.tsx` (charts).

| Tone | Values |
| --- | --- |
| success | AVAILABLE, GOOD, FULFILLED, RETURNED, COMPLETED, VERIFIED, STOCK_IN, ACCEPTED |
| info | ISSUED, APPROVED, ACTIVE, IN_PROGRESS, STOCK_OUT |
| warning | UNDER_MAINTENANCE, FAIR, PENDING, REPORTED, LOW, INCORRECT_LOCATION/CUSTODIAN, UNRESOLVED |
| danger | MISSING, DAMAGED, UNSERVICEABLE, REJECTED, OUT (of stock) |
| primary | NEW, ADJUSTMENT_IN |
| gold | PARTIALLY_FULFILLED, UNEXPECTED |
| neutral | DRAFT, CANCELLED, DISPOSED, DISMISSED, INACTIVE |

## Typography

Inter Variable for Latin script and Noto Sans Ethiopic for Amharic (`lang="am"`); both are self-hosted via `@fontsource`, so no external font requests are made.

| Token | Size / line | Use |
| --- | --- | --- |
| `text-page` | 24 / 32 px, semibold | Page titles |
| `text-section` | 18 / 26 px, semibold | Card and section titles |
| `text-body` | 14 / 22 px | Body text, table cells, inputs, buttons |
| `text-label` | 13 / 20 px, medium | Form labels, secondary lines |
| `text-caption` | 12 / 16 px | Captions, hints, breadcrumbs, badges |

## Layout and spacing
- 4 px spacing scale (Tailwind default). Page padding is 16 px on mobile and 24 px from `sm`. Cards use 20 × 16 px padding and grids use 16–20 px gaps.
- **One radius: 8 px** (`rounded-lg`, `--radius`). Only checkboxes use 4 px.
- Subtle borders and one minimal shadow (`shadow-card`); `shadow-popover` is used for floating menus and dialogs only. No gradients.
- Desktop sidebar is 256 px and collapses to 68 px with tooltips; the preference is stored in `localStorage` (non-sensitive). Below `lg`, a navigation drawer replaces it.
- Content max width is 1440 px.

## Components (use these, do not re-style ad hoc)

| Need | Component |
| --- | --- |
| Page title, breadcrumbs, actions | `PageHeader`, `Breadcrumbs`, `SectionTitle` |
| Buttons | `Button` (variants: default, outline, secondary, ghost, destructive, link; `loading` prop) |
| Inputs | `Input` (optional `icon`), `Textarea`, `Select`, `Checkbox` |
| Form layout & errors | `FormField` (wires `aria-invalid` / `aria-describedby`), `FormError` |
| Lists | `DataTable` (TanStack Table, server-side paging and sorting) + `useTableParams` (URL-synced) + `SearchInput` + `Pagination` |
| Status | `StatusBadge` |
| Figures | `StatCard` |
| Charts | `ChartCard` (chart ⇄ table toggle), `HorizontalBars`, `MonthlyBars` |
| Dialogs | `Dialog`, `ConfirmDialog` (required before destructive or irreversible actions) |
| Feedback | `toast` (sonner), `EmptyState`, `ErrorState` (with retry), `TableSkeleton`, `CardsSkeleton`, `PageSpinner` |
| Menus | `DropdownMenu` |

## Charts
- Single-hue navy bars for magnitude per category (departments, categories) mean no false colour coding.
- Semantic status colours appear only where bars *are* states (condition, availability, request status), and each bar is labelled.
- Two-series charts use navy then gold in fixed order, with a legend whose text uses the text colour.
- Palette validation (dataviz validator): navy and gold separate strongly for all colour-vision types (ΔE ≥ 42). Navy is flagged as very dark and gold below 3:1 on white. Both are brand-mandated, so every chart provides direct labels or a legend **and** a table view.
- No dual axes; values are shown in tooltips, and entry animation is off.

## Accessibility checklist
- Visible focus ring on every interactive element (`:focus-visible`, 2 px navy).
- Skip-to-content link, landmark roles (`nav`, `main`, `header`), `aria-current` in breadcrumbs and navigation.
- All icon-only buttons have `aria-label`; decorative icons are `aria-hidden`.
- Forms: visible labels, required markers, errors announced via `aria-describedby`, and server validation errors mapped to fields.
- `prefers-reduced-motion` disables animations.
- Print stylesheet hides navigation (`.no-print`).
