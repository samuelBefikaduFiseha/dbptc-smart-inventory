import { Link } from 'react-router';
import { Archive, ImageOff } from 'lucide-react';
import type { StaticOption } from '@/components/common/select-field';
import { StatusBadge } from '@/components/common/status-badge';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { Asset, AssetCondition, AssetStatus } from './api';

export const STATUS_LABELS: Record<AssetStatus, string> = {
  AVAILABLE: 'Available',
  ISSUED: 'Issued',
  UNDER_MAINTENANCE: 'Under maintenance',
  MISSING: 'Missing',
  DISPOSED: 'Disposed',
};

export const CONDITION_LABELS: Record<AssetCondition, string> = {
  NEW: 'New',
  GOOD: 'Good',
  FAIR: 'Fair',
  DAMAGED: 'Damaged',
  UNSERVICEABLE: 'Unserviceable',
};

export const STATUS_OPTIONS: StaticOption[] = Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }));
export const CONDITION_OPTIONS: StaticOption[] = Object.entries(CONDITION_LABELS).map(([value, label]) => ({ value, label }));
export const ARCHIVE_OPTIONS: StaticOption[] = [
  { value: 'true', label: 'Archived only' },
  { value: 'all', label: 'Active and archived' },
];

export const MAX_PHOTO_MB = 5;
export const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/** Client-side pre-check; the server re-checks the real file content. */
export function photoProblem(file: File) {
  if (!PHOTO_TYPES.includes(file.type)) return 'Choose a PNG, JPEG or WebP image.';
  if (file.size > MAX_PHOTO_MB * 1024 * 1024) return `The image must be smaller than ${MAX_PHOTO_MB} MB.`;
  return null;
}

/** Availability (operational) and condition (physical) are separate facts and always shown separately. */
export function AssetBadges({ asset, className }: { asset: Pick<Asset, 'status' | 'isArchived'> & { condition?: AssetCondition }; className?: string }) {
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1.5', className)}>
      <StatusBadge value={asset.status} label={STATUS_LABELS[asset.status]} />
      {asset.condition && <StatusBadge value={asset.condition} label={`Condition: ${CONDITION_LABELS[asset.condition]}`} />}
      {asset.isArchived && (
        <Badge tone="neutral">
          <Archive className="size-3" aria-hidden /> Archived
        </Badge>
      )}
    </span>
  );
}

export function AssetThumb({ url, name, className }: { url: string | null; name: string; className?: string }) {
  return url ? (
    <img src={url} alt={`Photo of ${name}`} className={cn('size-10 shrink-0 rounded-lg border border-border object-cover', className)} loading="lazy" />
  ) : (
    <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground', className)}>
      <ImageOff className="size-4" aria-hidden />
      <span className="sr-only">No photo</span>
    </span>
  );
}

export function AssetCodeLink({ asset }: { asset: Pick<Asset, 'id' | 'assetCode'> }) {
  return (
    <Link to={`/assets/${asset.id}`} className="font-mono text-label font-medium whitespace-nowrap text-primary hover:underline">
      {asset.assetCode}
    </Link>
  );
}
