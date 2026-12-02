import { Badge, type BadgeProps } from '@/components/ui/badge';
import { humanize } from '@/lib/format';

type Tone = NonNullable<BadgeProps['tone']>;

/** One mapping for every status value in the system, so colours mean the same thing on every page. */
const TONES: Record<string, Tone> = {
  // Asset availability
  AVAILABLE: 'success',
  ISSUED: 'info',
  UNDER_MAINTENANCE: 'warning',
  MISSING: 'danger',
  DISPOSED: 'neutral',
  // Asset condition
  NEW: 'primary',
  GOOD: 'success',
  FAIR: 'warning',
  DAMAGED: 'danger',
  UNSERVICEABLE: 'danger',
  // Requests
  DRAFT: 'neutral',
  PENDING: 'warning',
  APPROVED: 'info',
  REJECTED: 'danger',
  PARTIALLY_FULFILLED: 'gold',
  FULFILLED: 'success',
  CANCELLED: 'neutral',
  // Assignments, maintenance, audits, transfers
  ACTIVE: 'info',
  RETURNED: 'success',
  REPORTED: 'warning',
  IN_PROGRESS: 'info',
  COMPLETED: 'success',
  VERIFIED: 'success',
  INCORRECT_LOCATION: 'warning',
  INCORRECT_CUSTODIAN: 'warning',
  UNEXPECTED: 'gold',
  UNRESOLVED: 'warning',
  ACCEPTED: 'success',
  DISMISSED: 'neutral',
  // Stock
  STOCK_IN: 'success',
  STOCK_OUT: 'info',
  ADJUSTMENT_IN: 'primary',
  ADJUSTMENT_OUT: 'warning',
  LOW: 'warning',
  OUT: 'danger',
  OK: 'success',
  // Users
  INACTIVE: 'neutral',
};

export function StatusBadge({ value, label, className }: { value: string; label?: string; className?: string }) {
  return (
    <Badge tone={TONES[value] ?? 'neutral'} dot className={className}>
      {label ?? humanize(value)}
    </Badge>
  );
}
