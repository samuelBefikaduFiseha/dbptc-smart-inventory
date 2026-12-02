import * as React from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export const inputClass =
  'flex h-9 w-full min-w-0 rounded-lg border border-input bg-card px-3 py-1 text-body text-foreground placeholder:text-muted-foreground transition-colors focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-primary/25 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-70 aria-invalid:border-danger aria-invalid:outline-danger/25';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Optional leading icon; id/aria props still land on the <input>. */
  icon?: LucideIcon;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(({ className, type = 'text', icon: Icon, ...props }, ref) => {
  const input = (
    <input
      ref={ref}
      type={type}
      className={cn(inputClass, 'file:border-0 file:bg-transparent file:text-label file:font-medium', Icon && 'pl-9', className)}
      {...props}
    />
  );
  if (!Icon) return input;
  return (
    <div className="relative w-full">
      <Icon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      {input}
    </div>
  );
});
Input.displayName = 'Input';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, rows = 3, ...props }, ref) => (
    <textarea ref={ref} rows={rows} className={cn(inputClass, 'h-auto min-h-20 py-2', className)} {...props} />
  ),
);
Textarea.displayName = 'Textarea';
