import * as React from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import type { ColumnDef } from '@tanstack/react-table';
import { toast } from 'sonner';
import { MoreHorizontal, Pencil, Plus, Power, PowerOff } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { DataTable, SearchInput, useTableParams } from '@/components/common/data-table';
import { FormError, FormField } from '@/components/common/form-field';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { StatusBadge } from '@/components/common/status-badge';
import { FilterSelect, SelectField, type StaticOption } from '@/components/common/select-field';
import { errorMessage } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/features/auth/api';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useResourceList, useResourceMutations, type ReferenceRow, type ResourceName } from './api';

export interface FieldDef {
  name: string;
  label: string;
  type: 'text' | 'code' | 'textarea' | 'email' | 'tel' | 'select';
  required?: boolean;
  /** Set once at creation (codes become part of other identifiers). */
  createOnly?: boolean;
  options?: StaticOption[];
  resource?: ResourceName;
  allowNone?: boolean;
  hint?: string;
  placeholder?: string;
  /** Span both columns of the form grid. */
  full?: boolean;
}

export interface FilterDef {
  key: string;
  allLabel: string;
  options?: StaticOption[];
  resource?: ResourceName;
}

export interface ResourceConfig {
  resource: ResourceName;
  title: string;
  singular: string;
  description: string;
  managePermission: string;
  schema: z.ZodType<Record<string, string>, Record<string, string>>;
  fields: FieldDef[];
  columns: ColumnDef<ReferenceRow, unknown>[];
  filters?: FilterDef[];
  defaultSort: string;
  searchPlaceholder: string;
  emptyDescription: string;
  /** Short name used in confirmation messages. */
  rowLabel: (row: ReferenceRow) => string;
  deactivateWarning?: string;
}

const STATUS_OPTIONS: StaticOption[] = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

function toFormValues(fields: FieldDef[], row?: ReferenceRow) {
  return Object.fromEntries(fields.map((f) => [f.name, row?.[f.name] == null ? '' : String(row[f.name])]));
}

// ─────────────────────────── Form dialog ───────────────────────────

function ResourceFormDialog({
  config,
  row,
  open,
  onOpenChange,
}: {
  config: ResourceConfig;
  row: ReferenceRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const editing = Boolean(row);
  const { create, update } = useResourceMutations(config.resource);
  const mutation = editing ? update : create;
  const form = useForm<Record<string, string>>({
    resolver: zodResolver(config.schema),
    values: toFormValues(config.fields, row ?? undefined),
  });
  const { errors } = form.formState;

  React.useEffect(() => {
    if (!open) {
      form.clearErrors();
      create.reset();
      update.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onSubmit = form.handleSubmit((values) => {
    const body = Object.fromEntries(
      Object.entries(values).filter(([k]) => !(editing && config.fields.find((f) => f.name === k)?.createOnly)),
    );
    const done = {
      onSuccess: () => {
        toast.success(`${config.singular} ${editing ? 'updated' : 'created'}.`);
        onOpenChange(false);
      },
      onError: (e: Error) => {
        if (e instanceof ApiError) for (const [k, m] of Object.entries(e.fields)) form.setError(k, { message: m });
      },
    };
    if (row) update.mutate({ id: row.id, body }, done);
    else create.mutate(body, done);
  });

  const formError =
    mutation.error && !(mutation.error instanceof ApiError && Object.keys(mutation.error.fields).length) ? errorMessage(mutation.error) : null;

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-2xl">
        <form onSubmit={onSubmit} noValidate className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${config.singular.toLowerCase()}` : `Add ${config.singular.toLowerCase()}`}</DialogTitle>
            <DialogDescription>Fields marked * are required.</DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4 sm:grid-cols-2">
            {formError && (
              <div className="sm:col-span-2">
                <FormError message={formError} />
              </div>
            )}
            {config.fields.map((f) => {
              const disabled = editing && f.createOnly;
              const hint = disabled ? 'Cannot be changed after creation.' : f.hint;
              return (
                <FormField
                  key={f.name}
                  label={f.label}
                  htmlFor={`${config.resource}-${f.name}`}
                  error={errors[f.name]?.message}
                  hint={hint}
                  required={f.required}
                  className={cn((f.full || f.type === 'textarea') && 'sm:col-span-2')}
                >
                  {f.type === 'select' ? (
                    <Controller
                      control={form.control}
                      name={f.name}
                      render={({ field }) => (
                        <SelectField
                          value={field.value ?? ''}
                          onChange={field.onChange}
                          options={f.options}
                          resource={f.resource}
                          allowNone={f.allowNone}
                          placeholder={f.placeholder}
                          disabled={disabled}
                        />
                      )}
                    />
                  ) : f.type === 'textarea' ? (
                    <Textarea placeholder={f.placeholder} {...form.register(f.name)} />
                  ) : (
                    <Input
                      type={f.type === 'email' ? 'email' : f.type === 'tel' ? 'tel' : 'text'}
                      placeholder={f.placeholder}
                      disabled={disabled}
                      className={cn(f.type === 'code' && 'font-mono uppercase')}
                      autoComplete="off"
                      {...form.register(f.name)}
                    />
                  )}
                </FormField>
              );
            })}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              {editing ? 'Save changes' : `Add ${config.singular.toLowerCase()}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────── List page ───────────────────────────

export function ReferencePage({ config }: { config: ResourceConfig }) {
  const { can } = useAuth();
  const canManage = can(config.managePermission);
  const filterKeys = ['status', ...(config.filters ?? []).map((f) => f.key)];
  const table = useTableParams(filterKeys, { sortBy: config.defaultSort, sortDir: 'asc' });
  const { data, isLoading, isFetching, error, refetch } = useResourceList(config.resource, table.query);
  const { setActive } = useResourceMutations(config.resource);

  const [editing, setEditing] = React.useState<ReferenceRow | null>(null);
  const [formOpen, setFormOpen] = React.useState(false);
  const [toggling, setToggling] = React.useState<ReferenceRow | null>(null);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const columns = React.useMemo<ColumnDef<ReferenceRow, unknown>[]>(
    () => [
      ...config.columns,
      {
        id: 'status',
        header: 'Status',
        enableSorting: false,
        cell: ({ row }) => <StatusBadge value={row.original.isActive ? 'ACTIVE' : 'INACTIVE'} label={row.original.isActive ? 'Active' : 'Inactive'} />,
      },
      ...(canManage
        ? [
            {
              id: 'actions',
              header: () => <span className="sr-only">Actions</span>,
              size: 48,
              enableSorting: false,
              cell: ({ row }) => (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${config.rowLabel(row.original)}`}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem
                      onSelect={() => {
                        setEditing(row.original);
                        setFormOpen(true);
                      }}
                    >
                      <Pencil /> Edit
                    </DropdownMenuItem>
                    <DropdownMenuItem destructive={row.original.isActive} onSelect={() => setToggling(row.original)}>
                      {row.original.isActive ? <PowerOff /> : <Power />}
                      {row.original.isActive ? 'Deactivate' : 'Activate'}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ),
            } satisfies ColumnDef<ReferenceRow, unknown>,
          ]
        : []),
    ],
    [config, canManage],
  );

  const confirmToggle = () => {
    if (!toggling) return;
    const active = !toggling.isActive;
    setActive.mutate(
      { id: toggling.id, active },
      {
        onSuccess: () => {
          toast.success(`${config.rowLabel(toggling)} ${active ? 'activated' : 'deactivated'}.`);
          setToggling(null);
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    );
  };

  return (
    <>
      <PageHeader
        title={config.title}
        description={config.description}
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: config.title }]}
        actions={
          canManage && (
            <Button onClick={openCreate}>
              <Plus /> Add {config.singular.toLowerCase()}
            </Button>
          )
        }
      />
      <DataTable
        columns={columns}
        data={data?.data}
        meta={data?.meta}
        isLoading={isLoading}
        error={error}
        onRetry={() => void refetch()}
        tableParams={table}
        getRowId={(r) => String(r.id)}
        emptyTitle={`No ${config.title.toLowerCase()} yet`}
        emptyDescription={config.emptyDescription}
        emptyAction={
          canManage ? (
            <Button size="sm" onClick={openCreate}>
              <Plus /> Add {config.singular.toLowerCase()}
            </Button>
          ) : undefined
        }
        toolbar={
          <>
            <SearchInput
              value={table.params.search}
              onChange={(search) => table.update({ search })}
              placeholder={config.searchPlaceholder}
              label={`Search ${config.title.toLowerCase()}`}
            />
            {(config.filters ?? []).map((f) => (
              <FilterSelect
                key={f.key}
                aria-label={f.allLabel}
                allLabel={f.allLabel}
                value={table.params.filters[f.key] ?? ''}
                onChange={(v) => table.update({ [f.key]: v })}
                options={f.options}
                resource={f.resource}
              />
            ))}
            <FilterSelect
              aria-label="Status"
              allLabel="All statuses"
              value={table.params.filters.status ?? ''}
              onChange={(v) => table.update({ status: v })}
              options={STATUS_OPTIONS}
              className="sm:w-40"
            />
            {isFetching && !isLoading && <span className="text-caption text-muted-foreground" aria-live="polite">Updating…</span>}
          </>
        }
      />
      <ResourceFormDialog config={config} row={editing} open={formOpen} onOpenChange={setFormOpen} />
      <ConfirmDialog
        open={Boolean(toggling)}
        onOpenChange={(o) => !o && setToggling(null)}
        title={toggling?.isActive ? `Deactivate ${config.singular.toLowerCase()}?` : `Activate ${config.singular.toLowerCase()}?`}
        description={
          toggling?.isActive
            ? `${toggling ? config.rowLabel(toggling) : ''} will no longer appear in selection lists. Existing records and history are kept. ${config.deactivateWarning ?? ''}`
            : `${toggling ? config.rowLabel(toggling) : ''} will be available for selection again.`
        }
        confirmLabel={toggling?.isActive ? 'Deactivate' : 'Activate'}
        destructive={toggling?.isActive}
        loading={setActive.isPending}
        onConfirm={confirmToggle}
      />
    </>
  );
}
