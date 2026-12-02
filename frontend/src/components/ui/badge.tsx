import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

export const badgeVariants = cva(
  'inline-flex items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-0.5 text-caption font-medium',
  {
    variants: {
      tone: {
        neutral: 'border-border bg-muted text-muted-foreground',
        primary: 'border-primary/15 bg-primary-soft text-primary',
        success: 'border-success/20 bg-success-soft text-success-strong',
        warning: 'border-warning/25 bg-warning-soft text-warning-strong',
        danger: 'border-danger/20 bg-danger-soft text-danger-strong',
        info: 'border-info/20 bg-info-soft text-info-strong',
        gold: 'border-accent-gold/40 bg-accent-gold-soft text-foreground',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {
  dot?: boolean;
}

export function Badge({ className, tone, dot, children, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ tone }), className)} {...props}>
      {dot && <span aria-hidden className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}
