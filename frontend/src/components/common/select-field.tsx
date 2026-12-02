import * as React from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useOptions, type ResourceName } from '@/features/org/api';
import type { Query } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useFieldA11y } from './form-field';

/** Radix Select forbids empty item values, so "nothing selected" uses this sentinel internally. */
const NONE = '__none__';

export interface StaticOption {
  value: string;
  label: string;
}

export interface SelectFieldProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options?: StaticOption[];
  /** Load options from GET /<resource>/options. */
  resource?: ResourceName;
  resourceParams?: Query;
  placeholder?: string;
  /** Adds a "none" entry (for optional fields). */
  allowNone?: boolean;
  noneLabel?: string;
  disabled?: boolean;
  className?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  'aria-label'?: string;
  'aria-required'?: boolean;
}

export const SelectField = React.forwardRef<HTMLButtonElement, SelectFieldProps>(function SelectField(
  { id, value, onChange, options, resource, resourceParams, placeholder = 'Select…', allowNone, noneLabel = 'None', disabled, className, ...aria },
  ref,
) {
  // Inside a FormField, take its id and ARIA wiring unless given explicitly.
  const field = useFieldA11y();
  const a11y = { ...(field ?? {}), ...Object.fromEntries(Object.entries(aria).filter(([, v]) => v !== undefined)) };
  id ??= field?.id;
  const remote = useOptions(resource ?? 'departments', resourceParams, Boolean(resource));
  const items: StaticOption[] = options ?? (remote.data ?? []).map((o) => ({ value: String(o.id), label: o.label }));
  // Keep showing a current value that is no longer an active option (e.g. an inactive department on an old record).
  const known = items.some((i) => i.value === value);

  return (
    <Select value={value === '' ? (allowNone ? NONE : '') : value} onValueChange={(v) => onChange(v === NONE ? '' : v)} disabled={disabled}>
      <SelectTrigger ref={ref} className={cn(className)} {...a11y} id={id}>
        <SelectValue placeholder={resource && remote.isLoading ? 'Loading…' : placeholder} />
      </SelectTrigger>
      <SelectContent>
        {allowNone && <SelectItem value={NONE}>{noneLabel}</SelectItem>}
        {!known && value !== '' && <SelectItem value={value}>Current value (inactive)</SelectItem>}
        {items.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
});

/** Compact select for list toolbars: "All" maps to an empty filter. */
export function FilterSelect(props: Omit<SelectFieldProps, 'allowNone' | 'noneLabel'> & { allLabel: string }) {
  const { allLabel, className, ...rest } = props;
  return <SelectField {...rest} allowNone noneLabel={allLabel} placeholder={allLabel} className={cn('h-9 w-full sm:w-52', className)} />;
}
