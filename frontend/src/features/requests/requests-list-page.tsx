import * as React from 'react';
import { Link, useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { DataTable, SearchInput, useTableParams } from '@/components/common/data-table';
import { FilterSelect } from '@/components/common/select-field';
import { StatusBadge } from '@/components/common/status-badge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/api';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { STATUS_LABELS, STATUS_OPTIONS, useRequests, type RequestSummary } from './api';

function itemsSummary(r: RequestSummary) {
  const first = r.items[0];
  if (!first) return '—';
  const more = r.items.length - 1;
  return `${first.description} × ${first.quantityRequested}${more > 0 ? ` + ${more} more` : ''}`;
}

export function RequestsListPage() {
  const { can, user } = useAuth();
  const navigate = useNavigate();
  const allDepartments = can('requests.view_all');
  const table = useTableParams(['status', 'departmentId', 'mine'], { sortDir: 'desc' });
  const { filters } = table.params;
  const { data, isLoading, isFetching, error, refetch } = useRequests(table.query);
  const actionTab = filters.mine === 'action';

  const columns = React.useMemo<ColumnDef<RequestSummary, unknown>[]>(
    () => [
      {
        id: 'requestNumber',
        header: 'Request',
        enableSorting: false,
        cell: ({ row: { original: r } }) => (
          <div className="whitespace-nowrap">
            <Link to={`/requests/${r.id}`} className="font-mono font-medium hover:underline">
              {r.requestNumber}
            </Link>
            <span className="block text-caption text-muted-foreground">{formatDate(r.submittedAt ?? r.createdAt)}</span>
          </div>
        ),
      },
      ...(allDepartments
        ? [
            {
              id: 'department',
              header: 'Department',
              enableSorting: false,
              cell: ({ row }) => <span title={row.original.department.name}>{row.original.department.code}</span>,
            } satisfies ColumnDef<RequestSummary, unknown>,
          ]
        : []),
      {
        id: 'items',
        header: 'Items',
        enableSorting: false,
        cell: ({ row: { original: r } }) => (
          <div className="max-w-72 min-w-48">
            <span className="block truncate" title={r.items.map((i) => `${i.description} × ${i.quantityRequested}`).join('\n')}>
              {itemsSummary(r)}
            </span>
            <span className="block truncate text-caption text-muted-foreground" title={r.purpose}>
              {r.purpose}
            </span>
          </div>
        ),
      },
      { id: 'requestedBy', header: 'Requested by', enableSorting: false, cell: ({ row }) => <span className="whitespace-nowrap">{row.original.requestedBy.fullName}</span> },
      { id: 'status', header: 'Status', enableSorting: false, cell: ({ row }) => <StatusBadge value={row.original.status} label={STATUS_LABELS[row.original.status]} /> },
    ],
    [allDepartments],
  );

  const tab = (mine: boolean, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={actionTab === mine}
      onClick={() => table.update({ mine: mine ? 'action' : undefined, status: undefined })}
      className={cn(
        'rounded-md px-3 py-1.5 text-label font-medium transition-colors',
        actionTab === mine ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {label}
    </button>
  );

  return (
    <>
      <PageHeader
        title="Property requests"
        description={
          allDepartments
            ? 'Requests for supplies and property from every department, from submission to fulfilment.'
            : `Requests for supplies and property from ${user?.department?.name ?? 'your department'}.`
        }
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Property requests' }]}
        actions={
          can('requests.create') &&
          user?.department && (
            <Button asChild>
              <Link to="/requests/new">
                <Plus /> New request
              </Link>
            </Button>
          )
        }
      />
      <div role="tablist" aria-label="Request views" className="mb-3 inline-flex rounded-lg bg-muted p-1">
        {tab(false, 'All requests')}
        {tab(true, 'Needs my action')}
      </div>
      <DataTable
        columns={columns}
        data={data?.data}
        meta={data?.meta}
        isLoading={isLoading}
        error={error}
        onRetry={() => void refetch()}
        tableParams={table}
        getRowId={(r) => String(r.id)}
        onRowClick={(r) => navigate(`/requests/${r.id}`)}
        emptyTitle={actionTab ? 'Nothing is waiting for you' : 'No requests found'}
        emptyDescription={actionTab ? 'Requests that need your approval, fulfilment or submission appear here.' : 'Submitted requests appear here with their status.'}
        toolbar={
          <>
            <SearchInput value={table.params.search} onChange={(search) => table.update({ search })} placeholder="Search number or purpose…" label="Search requests" />
            {!actionTab && <FilterSelect aria-label="Status" allLabel="All statuses" value={filters.status ?? ''} onChange={(v) => table.update({ status: v })} options={STATUS_OPTIONS} className="sm:w-48" />}
            {allDepartments && (
              <FilterSelect aria-label="Department" allLabel="All departments" value={filters.departmentId ?? ''} onChange={(v) => table.update({ departmentId: v })} resource="departments" />
            )}
            {isFetching && !isLoading && (
              <span className="text-caption text-muted-foreground" aria-live="polite">
                Updating…
              </span>
            )}
          </>
        }
      />
    </>
  );
}
