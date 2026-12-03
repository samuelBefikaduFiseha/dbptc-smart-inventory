import * as React from 'react';
import { useSearchParams } from 'react-router';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { PageMeta } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { EmptyState, ErrorState, TableSkeleton } from './states';

// ─────────────────────────── URL-synced table state ───────────────────────────

export interface TableParams {
  page: number;
  pageSize: number;
  search: string;
  sortBy?: string;
  sortDir: 'asc' | 'desc';
  filters: Record<string, string>;
}

/**
 * Keeps pagination, search, sorting and filters in the URL so that views can be
 * bookmarked, shared and restored with the browser's back button.
 */
export function useTableParams(filterKeys: string[] = [], defaults: { pageSize?: number; sortBy?: string; sortDir?: 'asc' | 'desc' } = {}) {
  const [sp, setSp] = useSearchParams();
  const params: TableParams = {
    page: Math.max(1, Number(sp.get('page')) || 1),
    pageSize: Number(sp.get('pageSize')) || defaults.pageSize || 20,
    search: sp.get('search') ?? '',
    sortBy: sp.get('sortBy') ?? defaults.sortBy,
    sortDir: (sp.get('sortDir') as 'asc' | 'desc' | null) ?? defaults.sortDir ?? 'desc',
    filters: Object.fromEntries(filterKeys.map((k) => [k, sp.get(k) ?? '']).filter(([, v]) => v)),
  };

  const update = React.useCallback(
    (patch: Record<string, string | number | undefined | null>, resetPage = true) => {
      setSp(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v === undefined || v === null || v === '') next.delete(k);
            else next.set(k, String(v));
          }
          if (resetPage && !('page' in patch)) next.delete('page');
          return next;
        },
        { replace: true },
      );
    },
    [setSp],
  );

  const clearFilters = React.useCallback(() => {
    update(Object.fromEntries([...filterKeys, 'search'].map((k) => [k, undefined])));
  }, [filterKeys, update]);

  /** Flat query object to pass to the API. */
  const query = {
    page: params.page,
    pageSize: params.pageSize,
    search: params.search || undefined,
    sortBy: params.sortBy,
    sortDir: params.sortDir,
    ...params.filters,
  };

  return { params, query, update, clearFilters, hasFilters: Boolean(params.search) || Object.keys(params.filters).length > 0 };
}

// ─────────────────────────── Search input ───────────────────────────

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search…',
  className,
  label = 'Search',
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  label?: string;
}) {
  const [text, setText] = React.useState(value);
  React.useEffect(() => setText(value), [value]);
  React.useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => onChange(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text, value, onChange]);

  return (
    <div className={cn('relative w-full sm:w-72', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input
        type="search"
        aria-label={label}
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        className="pr-8 pl-9"
      />
      {text && (
        <button
          type="button"
          onClick={() => setText('')}
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
          aria-label="Clear search"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

// ─────────────────────────── Pagination ───────────────────────────

export function Pagination({
  meta,
  onPageChange,
  onPageSizeChange,
}: {
  meta: PageMeta;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
}) {
  const from = meta.total === 0 ? 0 : (meta.page - 1) * meta.pageSize + 1;
  const to = Math.min(meta.total, meta.page * meta.pageSize);
  return (
    <div className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-label text-muted-foreground" aria-live="polite">
        Showing <span className="font-medium text-foreground">{formatNumber(from)}</span>–
        <span className="font-medium text-foreground">{formatNumber(to)}</span> of{' '}
        <span className="font-medium text-foreground">{formatNumber(meta.total)}</span>
      </p>
      <div className="flex items-center gap-2">
        {onPageSizeChange && (
          <Select value={String(meta.pageSize)} onValueChange={(v) => onPageSizeChange(Number(v))}>
            <SelectTrigger className="h-8 w-[124px]" aria-label="Rows per page">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[10, 20, 50, 100].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n} / page
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Button variant="outline" size="icon-sm" disabled={meta.page <= 1} onClick={() => onPageChange(meta.page - 1)} aria-label="Previous page">
          <ChevronLeft />
        </Button>
        <span className="min-w-20 text-center text-label tabular-nums">
          Page {meta.page} of {meta.totalPages}
        </span>
        <Button
          variant="outline"
          size="icon-sm"
          disabled={meta.page >= meta.totalPages}
          onClick={() => onPageChange(meta.page + 1)}
          aria-label="Next page"
        >
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}

// ─────────────────────────── Data table ───────────────────────────

export interface DataTableProps<T> {
  columns: ColumnDef<T, unknown>[];
  data: T[] | undefined;
  meta?: PageMeta;
  isLoading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  /** Server-side state from useTableParams(). Omit for small client-side tables. */
  tableParams?: ReturnType<typeof useTableParams>;
  getRowId?: (row: T) => string;
  onRowClick?: (row: T) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  toolbar?: React.ReactNode;
  rowSelection?: Record<string, boolean>;
  onRowSelectionChange?: (s: Record<string, boolean>) => void;
}

export function DataTable<T>({
  columns,
  data,
  meta,
  isLoading,
  error,
  onRetry,
  tableParams,
  getRowId,
  onRowClick,
  emptyTitle = 'No records found',
  emptyDescription,
  emptyAction,
  toolbar,
  rowSelection,
  onRowSelectionChange,
}: DataTableProps<T>) {
  const sorting: SortingState = tableParams?.params.sortBy
    ? [{ id: tableParams.params.sortBy, desc: tableParams.params.sortDir === 'desc' }]
    : [];

  const table = useReactTable({
    data: data ?? [],
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
    getRowId: getRowId ? (row) => getRowId(row) : undefined,
    state: { sorting, rowSelection: rowSelection ?? {} },
    enableRowSelection: Boolean(onRowSelectionChange),
    onRowSelectionChange: (updater) => {
      if (!onRowSelectionChange) return;
      onRowSelectionChange(typeof updater === 'function' ? updater(rowSelection ?? {}) : updater);
    },
    onSortingChange: (updater) => {
      if (!tableParams) return;
      const next = typeof updater === 'function' ? updater(sorting) : updater;
      const s = next[0];
      tableParams.update({ sortBy: s?.id, sortDir: s ? (s.desc ? 'desc' : 'asc') : undefined });
    },
  });

  const colCount = table.getVisibleLeafColumns().length;

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card shadow-card">
      {toolbar && <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:flex-wrap sm:items-center">{toolbar}</div>}
      {error ? (
        <ErrorState error={error} onRetry={onRetry} />
      ) : isLoading ? (
        <TableSkeleton columns={Math.min(colCount, 6)} />
      ) : (
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id} className="hover:bg-transparent">
                {hg.headers.map((header) => {
                  const canSort = header.column.getCanSort() && Boolean(tableParams);
                  const dir = header.column.getIsSorted();
                  return (
                    <TableHead
                      key={header.id}
                      style={{ width: header.column.columnDef.size !== 150 ? header.column.columnDef.size : undefined }}
                      aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    >
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          className="-ml-1 inline-flex items-center gap-1 rounded-sm px-1 hover:text-foreground"
                          onClick={header.column.getToggleSortingHandler()}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {dir === 'asc' ? <ArrowUp className="size-3.5" /> : dir === 'desc' ? <ArrowDown className="size-3.5" /> : <ArrowUpDown className="size-3.5 opacity-50" />}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={colCount} className="p-0">
                  <EmptyState
                    title={tableParams?.hasFilters ? 'No records match your filters' : emptyTitle}
                    description={tableParams?.hasFilters ? 'Try a different search term or clear the filters.' : emptyDescription}
                    action={
                      tableParams?.hasFilters ? (
                        <Button variant="outline" size="sm" onClick={tableParams.clearFilters}>
                          Clear filters
                        </Button>
                      ) : (
                        emptyAction
                      )
                    }
                  />
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  data-state={row.getIsSelected() ? 'selected' : undefined}
                  className={cn(onRowClick && 'cursor-pointer')}
                  onClick={onRowClick ? (e) => {
                    if ((e.target as HTMLElement).closest('button,a,input,[role="checkbox"],[role="menuitem"]')) return;
                    onRowClick(row.original);
                  } : undefined}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      )}
      {meta && tableParams && !error && !isLoading && meta.total > 0 && (
        <Pagination
          meta={meta}
          onPageChange={(page) => tableParams.update({ page }, false)}
          onPageSizeChange={(pageSize) => tableParams.update({ pageSize })}
        />
      )}
    </div>
  );
}
