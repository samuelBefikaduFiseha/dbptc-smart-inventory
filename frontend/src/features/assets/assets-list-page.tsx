import * as React from 'react';
import { Link, useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { toast } from 'sonner';
import { Archive, ArchiveRestore, Download, Eye, MoreHorizontal, Pencil, Plus, Printer, QrCode } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { DataTable, SearchInput, useTableParams } from '@/components/common/data-table';
import { FilterSelect } from '@/components/common/select-field';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { StatusBadge } from '@/components/common/status-badge';
import { errorMessage } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useAuth } from '@/features/auth/api';
import { formatAmount, formatDate } from '@/lib/format';
import { useAssetMutations, useAssets, useLabelDownload, qrImageUrl, type Asset } from './api';
import { ARCHIVE_OPTIONS, AssetCodeLink, AssetThumb, CONDITION_LABELS, CONDITION_OPTIONS, STATUS_LABELS, STATUS_OPTIONS } from './shared';

const FILTER_KEYS = ['categoryId', 'departmentId', 'locationId', 'status', 'condition', 'archived', 'acquiredFrom', 'acquiredTo'];
const dash = <span className="text-muted-foreground">—</span>;

export function AssetsListPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const allDepartments = can('assets.view_all');
  const table = useTableParams(FILTER_KEYS, { sortBy: 'createdAt', sortDir: 'desc' });
  const { filters } = table.params;
  const { data, isLoading, isFetching, error, refetch } = useAssets(table.query);
  const { archive } = useAssetMutations();
  const labels = useLabelDownload();
  const [archiving, setArchiving] = React.useState<Asset | null>(null);

  const printLabels = (body: Parameters<typeof labels.mutate>[0], what: string) =>
    labels.mutate(body, {
      onSuccess: () => toast.success(`QR labels for ${what} downloaded.`),
      onError: (e) => toast.error(errorMessage(e)),
    });

  const columns = React.useMemo<ColumnDef<Asset, unknown>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Property',
        cell: ({ row: { original: a } }) => (
          <div className="flex min-w-52 items-center gap-3">
            <AssetThumb url={a.photoUrl} name={a.name} />
            <div className="min-w-0">
              <Link to={`/assets/${a.id}`} className="block truncate font-medium hover:underline">
                {a.name}
              </Link>
              <p className="truncate text-caption text-muted-foreground">{[a.brand, a.model].filter(Boolean).join(' · ') || a.category.name}</p>
            </div>
          </div>
        ),
      },
      { accessorKey: 'assetCode', header: 'Asset code', cell: ({ row }) => <AssetCodeLink asset={row.original} /> },
      {
        id: 'category',
        header: 'Category',
        enableSorting: false,
        cell: ({ row }) => (
          <span className="block max-w-40 truncate" title={row.original.category.name}>
            {row.original.category.name}
          </span>
        ),
      },
      ...(allDepartments
        ? [
            {
              id: 'department',
              header: 'Department',
              enableSorting: false,
              cell: ({ row }) => <span title={row.original.department.name}>{row.original.department.code}</span>,
            } satisfies ColumnDef<Asset, unknown>,
          ]
        : []),
      {
        id: 'location',
        header: 'Location',
        enableSorting: false,
        cell: ({ row }) =>
          row.original.location ? (
            <span className="block max-w-40 truncate" title={row.original.location.name}>
              {row.original.location.name}
            </span>
          ) : (
            dash
          ),
      },
      {
        id: 'custodian',
        header: 'Custodian',
        enableSorting: false,
        cell: ({ row }) =>
          row.original.custodian ? (
            <span className="block max-w-40 truncate" title={row.original.custodian.fullName}>
              {row.original.custodian.fullName}
            </span>
          ) : (
            dash
          ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row: { original: a } }) => (
          <span className="inline-flex flex-col items-start gap-1">
            <StatusBadge value={a.status} label={STATUS_LABELS[a.status]} />
            {a.isArchived && <StatusBadge value="INACTIVE" label="Archived" />}
          </span>
        ),
      },
      { accessorKey: 'condition', header: 'Condition', cell: ({ row }) => <StatusBadge value={row.original.condition} label={CONDITION_LABELS[row.original.condition]} /> },
      { accessorKey: 'acquisitionDate', header: 'Acquired', cell: ({ row }) => (row.original.acquisitionDate ? <span className="whitespace-nowrap">{formatDate(row.original.acquisitionDate)}</span> : dash) },
      {
        accessorKey: 'acquisitionPrice',
        header: () => <span className="block text-right">Value (ETB)</span>,
        cell: ({ row }) => <span className="block text-right whitespace-nowrap tabular-nums">{formatAmount(row.original.acquisitionPrice)}</span>,
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        size: 48,
        enableSorting: false,
        cell: ({ row: { original: a } }) => {
          const editable = !a.isArchived && a.status !== 'DISPOSED';
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${a.assetCode}`}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onSelect={() => navigate(`/assets/${a.id}`)}>
                  <Eye /> View details
                </DropdownMenuItem>
                {can('assets.update') && editable && (
                  <DropdownMenuItem onSelect={() => navigate(`/assets/${a.id}/edit`)}>
                    <Pencil /> Edit
                  </DropdownMenuItem>
                )}
                {can('assets.qr') && (
                  <>
                    <DropdownMenuItem onSelect={() => printLabels({ assetIds: [a.id] }, a.assetCode)}>
                      <Printer /> Download label (PDF)
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <a href={qrImageUrl(a.id, 'png', true)} download>
                        <QrCode /> Download QR (PNG)
                      </a>
                    </DropdownMenuItem>
                  </>
                )}
                {can('assets.archive') && (
                  <DropdownMenuItem destructive={!a.isArchived} onSelect={() => setArchiving(a)}>
                    {a.isArchived ? <ArchiveRestore /> : <Archive />}
                    {a.isArchived ? 'Restore' : 'Archive'}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allDepartments, can, navigate],
  );

  const confirmArchive = () => {
    if (!archiving) return;
    const archived = !archiving.isArchived;
    archive.mutate(
      { id: archiving.id, archived },
      {
        onSuccess: () => {
          toast.success(`${archiving.assetCode} ${archived ? 'archived' : 'restored'}.`);
          setArchiving(null);
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    );
  };

  const total = data?.meta.total ?? 0;
  const { page: _p, pageSize: _s, sortBy: _b, sortDir: _d, ...labelFilters } = table.query;

  return (
    <>
      <PageHeader
        title="All properties"
        description={allDepartments ? 'Fixed assets of every department, each with its own QR code.' : 'Fixed assets held by your department.'}
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Properties' }]}
        actions={
          <>
            {can('assets.qr') && (
              <Button
                variant="outline"
                disabled={total === 0 || total > 500}
                title={total > 500 ? 'Narrow the filters to 500 properties or fewer' : undefined}
                loading={labels.isPending}
                onClick={() => printLabels({ filters: labelFilters }, `${total} ${total === 1 ? 'property' : 'properties'}`)}
              >
                <Download /> Labels for these results
              </Button>
            )}
            {can('assets.create') && (
              <Button asChild>
                <Link to="/assets/new">
                  <Plus /> Register property
                </Link>
              </Button>
            )}
          </>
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
        getRowId={(a) => String(a.id)}
        onRowClick={(a) => navigate(`/assets/${a.id}`)}
        emptyTitle="No properties registered yet"
        emptyDescription="Registered fixed assets appear here with their QR codes."
        emptyAction={
          can('assets.create') ? (
            <Button size="sm" asChild>
              <Link to="/assets/new">
                <Plus /> Register property
              </Link>
            </Button>
          ) : undefined
        }
        toolbar={
          <>
            <SearchInput
              value={table.params.search}
              onChange={(search) => table.update({ search })}
              placeholder="Search code, name, serial, brand…"
              label="Search properties"
              className="sm:w-80"
            />
            <FilterSelect aria-label="Category" allLabel="All categories" value={filters.categoryId ?? ''} onChange={(v) => table.update({ categoryId: v })} resource="categories" resourceParams={{ kind: 'ASSET' }} />
            {allDepartments && (
              <FilterSelect
                aria-label="Department"
                allLabel="All departments"
                value={filters.departmentId ?? ''}
                onChange={(v) => table.update({ departmentId: v, locationId: undefined })}
                resource="departments"
              />
            )}
            <FilterSelect
              aria-label="Location"
              allLabel="All locations"
              value={filters.locationId ?? ''}
              onChange={(v) => table.update({ locationId: v })}
              resource="locations"
              resourceParams={filters.departmentId ? { departmentId: filters.departmentId } : undefined}
            />
            <FilterSelect aria-label="Status" allLabel="All statuses" value={filters.status ?? ''} onChange={(v) => table.update({ status: v })} options={STATUS_OPTIONS} className="sm:w-44" />
            <FilterSelect aria-label="Condition" allLabel="All conditions" value={filters.condition ?? ''} onChange={(v) => table.update({ condition: v })} options={CONDITION_OPTIONS} className="sm:w-44" />
            <FilterSelect aria-label="Archive" allLabel="Not archived" value={filters.archived ?? ''} onChange={(v) => table.update({ archived: v })} options={ARCHIVE_OPTIONS} className="sm:w-48" />
            <div className="flex items-center gap-2">
              <Input type="date" aria-label="Acquired from" title="Acquired from" value={filters.acquiredFrom ?? ''} max={filters.acquiredTo || undefined} onChange={(e) => table.update({ acquiredFrom: e.target.value })} className="h-9 w-full sm:w-40" />
              <span className="text-caption text-muted-foreground">to</span>
              <Input type="date" aria-label="Acquired to" title="Acquired to" value={filters.acquiredTo ?? ''} min={filters.acquiredFrom || undefined} onChange={(e) => table.update({ acquiredTo: e.target.value })} className="h-9 w-full sm:w-40" />
            </div>
            {isFetching && !isLoading && <span className="text-caption text-muted-foreground" aria-live="polite">Updating…</span>}
          </>
        }
      />
      <ConfirmDialog
        open={Boolean(archiving)}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={archiving?.isArchived ? `Restore ${archiving.assetCode}?` : `Archive ${archiving?.assetCode ?? ''}?`}
        description={
          archiving?.isArchived
            ? 'The property returns to the active list and can be edited and issued again.'
            : 'Archived property is hidden from the active list and cannot be edited. Its records and history are kept, and it can be restored at any time.'
        }
        confirmLabel={archiving?.isArchived ? 'Restore' : 'Archive'}
        destructive={!archiving?.isArchived}
        loading={archive.isPending}
        onConfirm={confirmArchive}
      />
    </>
  );
}
