import * as React from 'react';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

interface FieldA11y {
  id: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  'aria-required'?: boolean;
}

/**
 * Field accessibility props are passed two ways: injected into a direct child control,
 * and published through context for controls nested inside wrappers such as
 * react-hook-form's <Controller> (see useFieldA11y in SelectField).
 */
const FieldContext = React.createContext<FieldA11y | null>(null);
export const useFieldA11y = () => React.useContext(FieldContext);

/** Label + control + hint/error, wired for accessibility (aria-invalid, aria-describedby). */
export function FormField({
  label,
  htmlFor,
  error,
  hint,
  required,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
  children: React.ReactElement<Record<string, unknown>>;
}) {
  const describedBy = error ? `${htmlFor}-error` : hint ? `${htmlFor}-hint` : undefined;
  const a11y: FieldA11y = {
    id: htmlFor,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
    'aria-required': required || undefined,
  };
  const control = React.cloneElement(children, a11y as unknown as Record<string, unknown>);
  return (
    <FieldContext.Provider value={a11y}>
      <div className={cn('flex flex-col gap-1.5', className)}>
        <Label htmlFor={htmlFor}>
          {label}
          {required && (
            <span className="ml-0.5 text-danger" aria-hidden>
              *
            </span>
          )}
        </Label>
        {control}
        {error ? (
          <p id={`${htmlFor}-error`} className="text-caption text-danger">
            {error}
          </p>
        ) : hint ? (
          <p id={`${htmlFor}-hint`} className="text-caption text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </div>
    </FieldContext.Provider>
  );
}

/** Banner for form-level (non-field) errors. */
export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-label text-danger-strong">
      {message}
    </div>
  );
}
