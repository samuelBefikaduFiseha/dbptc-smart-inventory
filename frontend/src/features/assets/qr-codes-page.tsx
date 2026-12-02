import * as React from 'react';
import { Link } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { toast } from 'sonner';
import { Printer, Settings2, X } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { DataTable, SearchInput, useTableParams } from '@/components/common/data-table';
import { FilterSelect } from '@/components/common/select-field';
import { StatusBadge } from '@/components/common/status-badge';
import { errorMessage } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/misc';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/api';
import { useSettings } from '@/features/settings/api';
import { formatNumber } from '@/lib/format';
import { qrImageUrl, useAssets, useLabelDownload, type Asset } from './api';
import { STATUS_LABELS } from './shared';

const MAX_LABELS = 500;

/** Same A4 grid calculation as the server's label generator. */
export function labelLayout(l: { widthMm: number; heightMm: number; columns: number; gapMm: number }) {
  const rows = Math.max(0, Math.floor((297 - 10 + l.gapMm) / (l.heightMm + l.gapMm)));
  const fits = l.columns * l.widthMm + (l.columns - 1) * l.gapMm <= 200 && rows > 0;
  return { rows, perPage: rows * l.columns, fits };
}

function LayoutSummary() {
  const { can } = useAuth();
  const { data } = useSettings();
  if (!data) return <Skeleton className="h-16" />;
  const l = data.qrLabels;
  const { rows, perPage, fits } = labelLayout(l);
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center">
        <div
          aria-hidden
          className="grid w-16 shrink-0 gap-0.5 rounded border border-border bg-card p-1"
          style={{ gridTemplateColumns: `repeat(${l.columns}, 1fr)`, aspectRatio: '210 / 297' }}
        >
          {Array.from({ length: Math.min(perPage, 60) }).map((_, i) => (
            <span key={i} className="rounded-[1px] bg-primary/20" />
          ))}
        </div>
        <div className="flex-1 text-label">
          <p className="font-medium">
            A4 sheets · {formatNumber(perPage)} labels per page ({l.columns} × {rows})
          </p>
          <p className="text-muted-foreground">
            Each label {l.widthMm} × {l.heightMm} mm with {l.gapMm} mm gaps. It shows the college name, the property name, the asset code and the QR code.
          </p>
          {!fits && <p className="text-danger">The configured size does not fit on A4. Adjust it in System settings.</p>}
        </div>
        {can('settings.manage') && (
          <Button variant="outline" size="sm" asChild>
            <Link to="/settings">
              <Settings2 /> Label size
            </Link>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export function QrCodesPage() {
  const { can } = useAuth();
  const allDepartments = can('assets.view_all');
  const table = useTableParams(['categoryId', 'departmentId', 'locationId'], { sortBy: 'assetCode', sortDir: 'asc' });
  const { filters } = table.params;
  const { data, isLoading, isFetching, error, refetch } = useAssets(table.query);
  const labels = useLabelDownload();
  const [selection, setSelection] = React.useState<Record<string, boolean>>({});
  const selectedIds = Object.keys(selection).filter((k) => selection[k]).map(Number);
  const total = data?.meta.total ?? 0;

  const download = (body: Parameters<typeof labels.mutate>[0], count: number) =>
    labels.mutate(body, {
      onSuccess: () => toast.success(`${formatNumber(count)} QR ${count === 1 ? 'label' : 'labels'} downloaded. Print at 100% scale (no “fit to page”).`),
      onError: (e) => toast.error(errorMessage(e)),
    });

  const columns = React.useMemo<ColumnDef<Asset, unknown>[]>(
    () => [
      {
        id: 'select',
        size: 40,
        enableSorting: false,
        header: ({ table: t }) => (
          <Checkbox
            aria-label="Select all on this page"
            checked={t.getIsAllPageRowsSelected() ? true : t.getIsSomePageRowsSelected() ? 'indeterminate' : false}
            onCheckedChange={(v) => t.toggleAllPageRowsSelected(Boolean(v))}
          />
        ),
        cell: ({ row }) => (
          <Checkbox aria-label={`Select ${row.original.assetCode}`} checked={row.getIsSelected()} onCheckedChange={(v) => row.toggleSelected(Boolean(v))} />
        ),
      },
      {
        id: 'qr',
        header: 'QR',
        size: 64,
        enableSorting: false,
        cell: ({ row }) => (
          <img src={qrImageUrl(row.original.id, 'svg')} alt={`QR code for ${row.original.assetCode}`} className="size-12 rounded border border-border bg-white" loading="lazy" />
        ),
      },
      {
        accessorKey: 'assetCode',
        header: 'Asset code',
        cell: ({ row }) => (
          <Link to={`/assets/${row.original.id}`} className="font-mono text-label font-medium text-primary hover:underline">
            {row.original.assetCode}
          </Link>
        ),
      },
      { accessorKey: 'name', header: 'Property', cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
      { id: 'department', header: 'Department', enableSorting: false, cell: ({ row }) => row.original.department.code },
      { id: 'location', header: 'Location', enableSorting: false, cell: ({ row }) => row.original.location?.name ?? '—' },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge value={row.original.status} label={STATUS_LABELS[row.original.status]} /> },
    ],
    [],
  );

  const { page: _p, pageSize: _s, sortBy: _b, sortDir: _d, ...labelFilters } = table.query;

  return (
    <>
      <PageHeader
        title="QR code management"
        description="Generate printable QR labels in bulk. Each property keeps the same QR code for its whole life."
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'QR code management' }]}
        actions={
          <>
            <Button
              variant="outline"
              disabled={total === 0 || total > MAX_LABELS || labels.isPending}
              title={total > MAX_LABELS ? `Narrow the filters to ${MAX_LABELS} properties or fewer` : undefined}
              onClick={() => download({ filters: labelFilters }, total)}
            >
              <Printer /> All {formatNumber(total)} results
            </Button>
            <Button disabled={selectedIds.length === 0 || labels.isPending} loading={labels.isPending} onClick={() => download({ assetIds: selectedIds }, selectedIds.length)}>
              <Printer /> Print {selectedIds.length ? formatNumber(selectedIds.length) : ''} selected
            </Button>
          </>
        }
      />
      <div className="space-y-4">
        <LayoutSummary />
        {selectedIds.length > 0 && (
          <div className="flex items-center justify-between rounded-lg border border-primary/20 bg-primary-soft px-3 py-2 text-label">
            <span>
              <strong>{formatNumber(selectedIds.length)}</strong> selected (across pages)
            </span>
            <Button variant="ghost" size="sm" onClick={() => setSelection({})}>
              <X /> Clear selection
            </Button>
          </div>
        )}
        <DataTable
          columns={columns}
          data={data?.data}
          meta={data?.meta}
          isLoading={isLoading}
          error={error}
          onRetry={() => void refetch()}
          tableParams={table}
          getRowId={(a) => String(a.id)}
          rowSelection={selection}
          onRowSelectionChange={setSelection}
          emptyTitle="No properties registered yet"
          emptyDescription="Register properties to generate their QR labels."
          toolbar={
            <>
              <SearchInput value={table.params.search} onChange={(search) => table.update({ search })} placeholder="Search code, name, serial…" label="Search properties" />
              <FilterSelect aria-label="Category" allLabel="All categories" value={filters.categoryId ?? ''} onChange={(v) => table.update({ categoryId: v })} resource="categories" resourceParams={{ kind: 'ASSET' }} />
              {allDepartments && (
                <FilterSelect aria-label="Department" allLabel="All departments" value={filters.departmentId ?? ''} onChange={(v) => table.update({ departmentId: v, locationId: undefined })} resource="departments" />
              )}
              <FilterSelect
                aria-label="Location"
                allLabel="All locations"
                value={filters.locationId ?? ''}
                onChange={(v) => table.update({ locationId: v })}
                resource="locations"
                resourceParams={filters.departmentId ? { departmentId: filters.departmentId } : undefined}
              />
              {isFetching && !isLoading && <span className="text-caption text-muted-foreground" aria-live="polite">Updating…</span>}
            </>
          }
        />
      </div>
    </>
  );
}
