/** Display helpers. Timestamps are stored in UTC and always shown in Africa/Addis_Ababa (EAT, UTC+3). */
export const DISPLAY_TIMEZONE = 'Africa/Addis_Ababa';

const etb = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'ETB', currencyDisplay: 'code', minimumFractionDigits: 2 });
const integer = new Intl.NumberFormat('en-US');
const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: DISPLAY_TIMEZONE, day: '2-digit', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: DISPLAY_TIMEZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** Money arrives from the API as a decimal string (never a float) to avoid rounding errors. */
export function formatETB(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? etb.format(n) : '—';
}

const amount = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ETB amount without the currency code, for places whose label already says "(ETB)". */
export function formatAmount(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? amount.format(n) : '—';
}

export function formatNumber(value: number | null | undefined) {
  return value === null || value === undefined ? '—' : integer.format(value);
}

/** Gregorian calendar date; pass { gc: true } to label it explicitly. */
export function formatDate(value: string | Date | null | undefined, opts: { gc?: boolean } = {}) {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '—';
  return opts.gc ? `${dateFmt.format(d)} GC` : dateFmt.format(d);
}

export function formatDateTime(value: string | Date | null | undefined) {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  return Number.isNaN(d.getTime()) ? '—' : dateTimeFmt.format(d);
}

export function formatRelative(value: string | Date) {
  const d = typeof value === 'string' ? new Date(value) : value;
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} d ago`;
  return formatDate(d);
}

export function initials(name: string) {
  const clean = name.includes('—') ? name.split('—')[1]!.trim() : name;
  return clean
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

/** "UNDER_MAINTENANCE" → "Under maintenance" */
export function humanize(value: string) {
  const s = value.replace(/_/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
