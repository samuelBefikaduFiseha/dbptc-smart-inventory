import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const TONE = {
  primary: 'bg-primary-soft text-primary',
  success: 'bg-success-soft text-success-strong',
  warning: 'bg-warning-soft text-warning-strong',
  danger: 'bg-danger-soft text-danger-strong',
  info: 'bg-info-soft text-info-strong',
  gold: 'bg-accent-gold-soft text-foreground',
} as const;

export function StatCard({
  label,
  value,
  icon: Icon,
  tone = 'primary',
  hint,
  to,
}: {
  label: string;
  value: React.ReactNode;
  icon: LucideIcon;
  tone?: keyof typeof TONE;
  hint?: React.ReactNode;
  to?: string;
}) {
  const body = (
    <Card className={cn('flex items-start gap-3 p-4', to && 'transition-colors hover:border-primary/30')}>
      <div className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg', TONE[tone])}>
        <Icon className="size-5" aria-hidden />
      </div>
      <div className="min-w-0">
        <p className="line-clamp-2 text-label text-muted-foreground">{label}</p>
        <p className="text-xl leading-7 font-semibold tabular-nums break-words text-foreground">{value}</p>
        {hint && <p className="text-caption text-muted-foreground">{hint}</p>}
      </div>
    </Card>
  );
  return to ? (
    <Link to={to} className="block rounded-lg">
      {body}
    </Link>
  ) : (
    body
  );
}
