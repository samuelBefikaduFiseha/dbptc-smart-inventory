import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { toast } from 'sonner';
import {
  AlertTriangle, ArrowDownToLine, ArrowUpFromLine, Eye, MoreHorizontal, Pencil, Plus, Power, PowerOff, Printer, QrCode, SlidersHorizontal,
} from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { DataTable, SearchInput, useTableParams } from '@/components/common/data-table';
import { FilterSelect } from '@/components/common/select-field';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { StatusBadge } from '@/components/common/status-badge';
import { ErrorState, PageSpinner, errorMessage } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useAuth } from '@/features/auth/api';
import { formatAmount, formatDate, formatDateTime, formatETB, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  LEVEL_LABELS, LEVEL_TONE, TYPE_LABELS, stockQrUrl, useStockItem, useStockItems, useStockLabelDownload, useStockMutations, useStockTransactions,
  type StockItem, type StockTransaction, type StockTransactionType,
} from './api';
import { StockItemDialog, TransactionDialog, TransactionForm } from './stock-forms';

const dash = <span className="text-muted-foreground">—</span>;
const LEVEL_OPTIONS = [
  { value: 'attention', label: 'Low or out of stock' },
  { value: 'low', label: 'Low stock' },
  { value: 'out', label: 'Out of stock' },
  { value: 'ok', label: 'In stock' },
];
const ACTIVE_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];
const TYPE_OPTIONS = (Object.keys(TYPE_LABELS) as StockTransactionType[]).map((t) => ({ value: t, label: TYPE_LABELS[t] }));
const ADJUST_TYPES: StockTransactionType[] = ['ADJUSTMENT_IN', 'ADJUSTMENT_OUT'];

export function LevelBadge({ item }: { item: Pick<StockItem, 'level'> }) {
  return <StatusBadge value={LEVEL_TONE[item.level]} label={LEVEL_LABELS[item.level]} />;
}

type Movement = { item: StockItem; types: StockTransactionType[] };

/** Row and header actions shared by the list and the detail page. */
function useItemActions() {
  const { can } = useAuth();
  const { setActive } = useStockMutations();
  const labels = useStockLabelDownload();
  const [editing, setEditing] = React.useState<StockItem | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [movement, setMovement] = React.useState<Movement | null>(null);
  const [toggling, setToggling] = React.useState<StockItem | null>(null);

  const downloadLabels = (items: StockItem[]) =>
    labels.mutate(
      items.map((i) => i.id),
      {
        onSuccess: () => toast.success(items.length === 1 ? `QR label for ${items[0]!.itemCode} downloaded.` : `QR labels for ${items.length} items downloaded.`),
        onError: (e) => toast.error(errorMessage(e)),
      },
    );

  const confirmToggle = () => {
    if (!toggling) return;
    const active = !toggling.isActive;
    setActive.mutate(
      { id: toggling.id, active },
      {
        onSuccess: () => {
          toast.success(`${toggling.itemCode} ${active ? 'activated' : 'deactivated'}.`);
          setToggling(null);
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    );
  };

  const dialogs = (
    <>
      <StockItemDialog item={editing} open={creating || Boolean(editing)} onOpenChange={(o) => !o && (setEditing(null), setCreating(false))} />
      <TransactionDialog item={movement?.item ?? null} types={movement?.types ?? ['STOCK_IN']} open={Boolean(movement)} onOpenChange={(o) => !o && setMovement(null)} />
      <ConfirmDialog
        open={Boolean(toggling)}
        onOpenChange={(o) => !o && setToggling(null)}
        title={toggling?.isActive ? `Deactivate ${toggling.itemCode}?` : `Activate ${toggling?.itemCode ?? ''}?`}
        description={
          toggling?.isActive
            ? 'An inactive item cannot be requested or moved in or out of stock. Its ledger is kept and it can be activated again.'
            : 'The item can be requested and moved in and out of stock again.'
        }
        confirmLabel={toggling?.isActive ? 'Deactivate' : 'Activate'}
        destructive={Boolean(toggling?.isActive)}
        loading={setActive.isPending}
        onConfirm={confirmToggle}
      />
    </>
  );

  return {
    can,
    dialogs,
    labelsPending: labels.isPending,
    create: () => setCreating(true),
    edit: setEditing,
    move: (item: StockItem, types: StockTransactionType[]) => setMovement({ item, types }),
    toggle: setToggling,
    downloadLabels,
  };
}

// ─────────────────────────── Items list (and the low-stock preset) ───────────────────────────

export function StockItemsPage({ lowOnly = false }: { lowOnly?: boolean }) {
  const navigate = useNavigate();
  const table = useTableParams(['categoryId', 'locationId', 'level', 'status'], { sortBy: lowOnly ? 'quantity' : 'name', sortDir: 'asc' });
  const { filters } = table.params;
  const query = lowOnly ? { ...table.query, level: filters.level || 'attention', status: 'active' } : table.query;
  const { data, isLoading, isFetching, error, refetch } = useStockItems(query);
  const actions = useItemActions();
  const { can } = actions;

  const columns = React.useMemo<ColumnDef<StockItem, unknown>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Item',
        cell: ({ row: { original: s } }) => (
          <div className="min-w-48">
            <Link to={`/stock/${s.id}`} className="block truncate font-medium hover:underline">
              {s.name}
            </Link>
            <p className="truncate text-caption text-muted-foreground">{s.category.name}</p>
          </div>
        ),
      },
      { accessorKey: 'itemCode', header: 'Item code', cell: ({ row }) => <span className="font-mono text-label whitespace-nowrap">{row.original.itemCode}</span> },
      {
        accessorKey: 'quantity',
        header: () => <span className="block text-right">Balance</span>,
        cell: ({ row: { original: s } }) => (
          <span className={cn('block text-right whitespace-nowrap tabular-nums', s.level !== 'ok' && 'font-semibold', s.level === 'out' && 'text-danger-strong')}>
            {formatNumber(s.quantity)} <span className="font-normal text-muted-foreground">{s.unit}</span>
          </span>
        ),
      },
      {
        id: 'minimum',
        header: () => <span className="block text-right">Minimum</span>,
        enableSorting: false,
        cell: ({ row }) => <span className="block text-right tabular-nums">{formatNumber(row.original.minimumQuantity)}</span>,
      },
      {
        id: 'level',
        header: 'Level',
        enableSorting: false,
        cell: ({ row: { original: s } }) => (
          <span className="inline-flex flex-col items-start gap-1">
            <LevelBadge item={s} />
            {!s.isActive && <StatusBadge value="INACTIVE" label="Inactive" />}
          </span>
        ),
      },
      {
        id: 'location',
        header: 'Store location',
        enableSorting: false,
        cell: ({ row }) => (row.original.location ? <span className="block max-w-40 truncate">{row.original.location.name}</span> : dash),
      },
      {
        accessorKey: 'unitCost',
        header: () => <span className="block text-right">Unit cost (ETB)</span>,
        cell: ({ row }) => <span className="block text-right whitespace-nowrap tabular-nums">{formatAmount(row.original.unitCost)}</span>,
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        size: 48,
        enableSorting: false,
        cell: ({ row: { original: s } }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${s.itemCode}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => navigate(`/stock/${s.id}`)}>
                <Eye /> View ledger
              </DropdownMenuItem>
              {s.isActive && can('stock.transact') && (
                <>
                  <DropdownMenuItem onSelect={() => actions.move(s, ['STOCK_IN'])}>
                    <ArrowDownToLine /> Stock-in
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => actions.move(s, ['STOCK_OUT'])} disabled={s.quantity === 0}>
                    <ArrowUpFromLine /> Stock-out
                  </DropdownMenuItem>
                </>
              )}
              {s.isActive && can('stock.adjust') && (
                <DropdownMenuItem onSelect={() => actions.move(s, ADJUST_TYPES)}>
                  <SlidersHorizontal /> Adjust balance
                </DropdownMenuItem>
              )}
              {can('stock.manage') && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => actions.edit(s)}>
                    <Pencil /> Edit details
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => actions.downloadLabels([s])}>
                    <Printer /> Download label (PDF)
                  </DropdownMenuItem>
                  <DropdownMenuItem destructive={s.isActive} onSelect={() => actions.toggle(s)}>
                    {s.isActive ? <PowerOff /> : <Power />} {s.isActive ? 'Deactivate' : 'Activate'}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [can, navigate],
  );

  const rows = data?.data ?? [];
  return (
    <>
      <PageHeader
        title={lowOnly ? 'Low-stock alerts' : 'Stock items'}
        description={
          lowOnly
            ? 'Active consumables at or below their minimum level. Restock them with a stock-in.'
            : 'Consumable supplies held in the store. Balances change only through recorded transactions.'
        }
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, ...(lowOnly ? [{ label: 'Stock items', to: '/stock' }, { label: 'Low-stock alerts' }] : [{ label: 'Stock items' }])]}
        actions={
          <>
            {can('stock.manage') && rows.length > 0 && (
              <Button variant="outline" loading={actions.labelsPending} onClick={() => actions.downloadLabels(rows)}>
                <QrCode /> Labels for this page
              </Button>
            )}
            {can('stock.manage') && !lowOnly && (
              <Button onClick={actions.create}>
                <Plus /> Add stock item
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
        getRowId={(s) => String(s.id)}
        onRowClick={(s) => navigate(`/stock/${s.id}`)}
        emptyTitle={lowOnly ? 'No low-stock items' : 'No stock items yet'}
        emptyDescription={lowOnly ? 'Every active item is above its minimum stock level.' : 'Add consumable items to start recording stock-in and stock-out.'}
        emptyAction={
          can('stock.manage') && !lowOnly && !table.hasFilters ? (
            <Button size="sm" onClick={actions.create}>
              <Plus /> Add stock item
            </Button>
          ) : undefined
        }
        toolbar={
          <>
            <SearchInput value={table.params.search} onChange={(search) => table.update({ search })} placeholder="Search code or name…" label="Search stock items" />
            <FilterSelect aria-label="Category" allLabel="All categories" value={filters.categoryId ?? ''} onChange={(v) => table.update({ categoryId: v })} resource="categories" resourceParams={{ kind: 'STOCK' }} />
            <FilterSelect
              aria-label="Stock level"
              allLabel={lowOnly ? 'Low or out of stock' : 'All levels'}
              value={filters.level ?? ''}
              onChange={(v) => table.update({ level: v })}
              options={lowOnly ? LEVEL_OPTIONS.filter((o) => o.value === 'low' || o.value === 'out') : LEVEL_OPTIONS}
              className="sm:w-48"
            />
            {!lowOnly && <FilterSelect aria-label="Status" allLabel="Active and inactive" value={filters.status ?? ''} onChange={(v) => table.update({ status: v })} options={ACTIVE_OPTIONS} className="sm:w-48" />}
            {isFetching && !isLoading && (
              <span className="text-caption text-muted-foreground" aria-live="polite">
                Updating…
              </span>
            )}
          </>
        }
      />
      {actions.dialogs}
    </>
  );
}

// ─────────────────────────── Ledger table ───────────────────────────

function TransactionsTable({ fixedItemId }: { fixedItemId?: number }) {
  const { can } = useAuth();
  const table = useTableParams(['type', 'departmentId', 'from', 'to', ...(fixedItemId ? [] : ['stockItemId'])], { pageSize: fixedItemId ? 10 : 20 });
  const { filters } = table.params;
  const { data, isLoading, isFetching, error, refetch } = useStockTransactions({ ...table.query, stockItemId: fixedItemId ?? filters.stockItemId });

  const columns = React.useMemo<ColumnDef<StockTransaction, unknown>[]>(
    () => [
      {
        id: 'date',
        header: 'Date',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <span className="block">{formatDateTime(row.original.transactionDate)}</span>
            <span className="font-mono text-caption text-muted-foreground">{row.original.transactionNumber}</span>
          </div>
        ),
      },
      ...(fixedItemId
        ? []
        : [
            {
              id: 'item',
              header: 'Item',
              enableSorting: false,
              cell: ({ row: { original: t } }) => (
                <div className="min-w-40">
                  <Link to={`/stock/${t.stockItem.id}`} className="block truncate font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                    {t.stockItem.name}
                  </Link>
                  <span className="font-mono text-caption text-muted-foreground">{t.stockItem.itemCode}</span>
                </div>
              ),
            } satisfies ColumnDef<StockTransaction, unknown>,
          ]),
      { id: 'type', header: 'Type', enableSorting: false, cell: ({ row }) => <StatusBadge value={row.original.type} label={TYPE_LABELS[row.original.type]} /> },
      {
        id: 'quantity',
        header: () => <span className="block text-right">Quantity</span>,
        enableSorting: false,
        cell: ({ row: { original: t } }) => {
          const out = t.type === 'STOCK_OUT' || t.type === 'ADJUSTMENT_OUT';
          return (
            <span className={cn('block text-right font-medium whitespace-nowrap tabular-nums', out ? 'text-danger-strong' : 'text-success-strong')}>
              {out ? '−' : '+'}
              {formatNumber(t.quantity)}
            </span>
          );
        },
      },
      {
        id: 'balance',
        header: () => <span className="block text-right">Balance</span>,
        enableSorting: false,
        cell: ({ row: { original: t } }) => (
          <span className="block text-right whitespace-nowrap tabular-nums" title={`Before: ${t.balanceBefore}`}>
            <span className="text-muted-foreground">{formatNumber(t.balanceBefore)} → </span>
            {formatNumber(t.balanceAfter)}
          </span>
        ),
      },
      {
        id: 'reference',
        header: 'Reference',
        enableSorting: false,
        cell: ({ row: { original: t } }) => {
          const req = t.fulfillment?.requestItem.request;
          return (
            <div className="max-w-56 min-w-32">
              {req ? (
                <Link to={`/requests/${req.id}`} className="font-mono text-label hover:underline" onClick={(e) => e.stopPropagation()}>
                  {req.requestNumber}
                </Link>
              ) : (
                <span className="block truncate">{t.reference ?? dash}</span>
              )}
              {t.department && <span className="block truncate text-caption text-muted-foreground">To {t.department.name}</span>}
              {t.remarks && (
                <span className="block truncate text-caption text-muted-foreground" title={t.remarks}>
                  {t.remarks}
                </span>
              )}
            </div>
          );
        },
      },
      { id: 'by', header: 'Recorded by', enableSorting: false, cell: ({ row }) => <span className="block max-w-44 truncate" title={row.original.performedBy.fullName}>{row.original.performedBy.fullName}</span> },
    ],
    [fixedItemId],
  );

  return (
    <DataTable
      columns={columns}
      data={data?.data}
      meta={data?.meta}
      isLoading={isLoading}
      error={error}
      onRetry={() => void refetch()}
      tableParams={table}
      getRowId={(t) => String(t.id)}
      emptyTitle={table.hasFilters ? 'No transactions match these filters' : 'No transactions recorded yet'}
      emptyDescription="Stock-in, stock-out and adjustments appear here as they are recorded."
      toolbar={
        <>
          <FilterSelect aria-label="Transaction type" allLabel="All types" value={filters.type ?? ''} onChange={(v) => table.update({ type: v })} options={TYPE_OPTIONS} className="sm:w-44" />
          {!fixedItemId && can('stock.view') && (
            <FilterSelect aria-label="Department" allLabel="All departments" value={filters.departmentId ?? ''} onChange={(v) => table.update({ departmentId: v })} resource="departments" />
          )}
          <div className="flex items-center gap-2">
            <Input type="date" aria-label="From date" title="From date" value={filters.from ?? ''} max={filters.to || undefined} onChange={(e) => table.update({ from: e.target.value })} className="h-9 w-full sm:w-40" />
            <span className="text-caption text-muted-foreground">to</span>
            <Input type="date" aria-label="To date" title="To date" value={filters.to ?? ''} min={filters.from || undefined} onChange={(e) => table.update({ to: e.target.value })} className="h-9 w-full sm:w-40" />
          </div>
          {table.hasFilters && (
            <Button variant="ghost" size="sm" onClick={table.clearFilters}>
              Clear filters
            </Button>
          )}
          {isFetching && !isLoading && (
            <span className="text-caption text-muted-foreground" aria-live="polite">
              Updating…
            </span>
          )}
        </>
      }
    />
  );
}

export function StockTransactionsPage() {
  const { can } = useAuth();
  return (
    <>
      <PageHeader
        title="Stock transactions"
        description="The complete stock ledger: every movement with the balance before and after it."
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Stock items', to: '/stock' }, { label: 'Transactions' }]}
        actions={
          can('stock.transact') && (
            <>
              <Button variant="outline" asChild>
                <Link to="/stock/in">
                  <ArrowDownToLine /> Stock-in
                </Link>
              </Button>
              <Button variant="outline" asChild>
                <Link to="/stock/out">
                  <ArrowUpFromLine /> Stock-out
                </Link>
              </Button>
            </>
          )
        }
      />
      <TransactionsTable />
    </>
  );
}

// ─────────────────────────── Stock-in / stock-out pages ───────────────────────────

export function StockMovementPage({ direction }: { direction: 'in' | 'out' }) {
  const { can } = useAuth();
  const [last, setLast] = React.useState<StockTransaction | null>(null);
  const isIn = direction === 'in';
  const types: StockTransactionType[] = isIn ? ['STOCK_IN', ...(can('stock.adjust') ? (['ADJUSTMENT_IN'] as const) : [])] : ['STOCK_OUT', ...(can('stock.adjust') ? (['ADJUSTMENT_OUT'] as const) : [])];
  return (
    <>
      <PageHeader
        title={isIn ? 'Stock-in' : 'Stock-out'}
        description={isIn ? 'Record supplies received into the store.' : 'Record supplies issued from the store to a department.'}
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Stock items', to: '/stock' }, { label: isIn ? 'Stock-in' : 'Stock-out' }]}
        actions={
          <Button variant="outline" asChild>
            <Link to="/stock/transactions">View ledger</Link>
          </Button>
        }
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader>
            <CardTitle>{isIn ? 'Receive stock' : 'Issue stock'}</CardTitle>
            <CardDescription>
              {isIn
                ? 'The balance rises by the quantity entered. A unit cost, if given, becomes the item’s current cost.'
                : 'The balance falls by the quantity entered. A stock-out larger than the balance is refused.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TransactionForm key={direction} types={types} onDone={setLast} />
          </CardContent>
        </Card>
        <Card className="self-start">
          <CardHeader>
            <CardTitle>Last recorded</CardTitle>
          </CardHeader>
          <CardContent>
            {last ? (
              <dl className="grid gap-3 text-body">
                <div>
                  <dt className="text-caption text-muted-foreground">Transaction</dt>
                  <dd className="font-mono">{last.transactionNumber}</dd>
                </div>
                <div>
                  <dt className="text-caption text-muted-foreground">Item</dt>
                  <dd>
                    <Link to={`/stock/${last.stockItem.id}`} className="font-medium hover:underline">
                      {last.stockItem.name}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt className="text-caption text-muted-foreground">{TYPE_LABELS[last.type]}</dt>
                  <dd className="tabular-nums">
                    {formatNumber(last.quantity)} {last.stockItem.unit} · balance {formatNumber(last.balanceBefore)} → <strong>{formatNumber(last.balanceAfter)}</strong>
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-label text-muted-foreground">Transactions recorded here are summarised in this panel and added to the ledger.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

// ─────────────────────────── Item detail ───────────────────────────

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-body break-words">{children ?? dash}</dd>
    </div>
  );
}

export function StockItemDetailPage() {
  const id = Number(useParams().id);
  const { data: item, isLoading, error, refetch } = useStockItem(id);
  const actions = useItemActions();
  const { can } = actions;

  if (isLoading) return <PageSpinner />;
  if (error || !item) {
    return (
      <Card>
        <ErrorState error={error ?? new Error('Stock item not found.')} onRetry={() => void refetch()} />
      </Card>
    );
  }

  return (
    <>
      <PageHeader
        title={item.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono font-medium text-foreground">{item.itemCode}</span>
            <LevelBadge item={item} />
            {!item.isActive && <StatusBadge value="INACTIVE" label="Inactive" />}
          </span>
        }
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Stock items', to: '/stock' }, { label: item.itemCode }]}
        actions={
          <>
            {item.isActive && can('stock.transact') && (
              <>
                <Button variant="outline" onClick={() => actions.move(item, ['STOCK_IN'])}>
                  <ArrowDownToLine /> Stock-in
                </Button>
                <Button variant="outline" onClick={() => actions.move(item, ['STOCK_OUT'])} disabled={item.quantity === 0}>
                  <ArrowUpFromLine /> Stock-out
                </Button>
              </>
            )}
            {item.isActive && can('stock.adjust') && (
              <Button variant="outline" onClick={() => actions.move(item, ADJUST_TYPES)}>
                <SlidersHorizontal /> Adjust
              </Button>
            )}
            {can('stock.manage') && (
              <>
                <Button variant="outline" onClick={() => actions.toggle(item)}>
                  {item.isActive ? <PowerOff /> : <Power />} {item.isActive ? 'Deactivate' : 'Activate'}
                </Button>
                <Button onClick={() => actions.edit(item)}>
                  <Pencil /> Edit
                </Button>
              </>
            )}
          </>
        }
      />

      {item.level !== 'ok' && item.isActive && (
        <p role="status" className={cn('mb-4 flex items-center gap-2 rounded-lg border px-3 py-2 text-label', item.level === 'out' ? 'border-danger/20 bg-danger-soft text-danger-strong' : 'border-warning/20 bg-warning-soft text-warning-strong')}>
          <AlertTriangle className="size-4 shrink-0" aria-hidden />
          {item.level === 'out' ? 'Out of stock.' : `Low stock: ${item.quantity} ${item.unit} left, minimum ${item.minimumQuantity}.`} Record a stock-in when new supplies arrive.
        </p>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Item details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Current balance">
                  <span className="text-section font-semibold tabular-nums">{formatNumber(item.quantity)}</span> {item.unit}
                </Field>
                <Field label="Minimum level">
                  <span className="tabular-nums">{formatNumber(item.minimumQuantity)}</span> {item.unit}
                </Field>
                <Field label="Unit cost"><span className="tabular-nums">{formatETB(item.unitCost)}</span></Field>
                <Field label="Stock value"><span className="tabular-nums">{formatETB(Number(item.unitCost) * item.quantity)}</span></Field>
                <Field label="Category">{item.category.name}</Field>
                <Field label="Supplier">{item.supplier?.name}</Field>
                <Field label="Store location">{item.location?.name}</Field>
                <Field label="Added">{formatDate(item.createdAt)}</Field>
                <Field label="Description" className="sm:col-span-2 lg:col-span-4">{item.description && <span className="whitespace-pre-line">{item.description}</span>}</Field>
              </dl>
            </CardContent>
          </Card>
          <section aria-labelledby="ledger-title" className="space-y-3">
            <h2 id="ledger-title" className="text-section font-semibold">
              Stock ledger
            </h2>
            <TransactionsTable fixedItemId={item.id} />
          </section>
        </div>
        {can('stock.manage') && item.qrToken && (
          <Card className="self-start">
            <CardHeader>
              <CardTitle>QR code</CardTitle>
              <CardDescription>Scan to open this item and record a movement.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-center gap-3">
              <img src={stockQrUrl(item.id)} alt={`QR code for ${item.itemCode}`} className="size-44 rounded-lg border border-border bg-white p-2" />
              <div className="flex w-full flex-col gap-2">
                <Button variant="outline" onClick={() => actions.downloadLabels([item])} loading={actions.labelsPending}>
                  <Printer /> Label (PDF)
                </Button>
                <Button variant="ghost" asChild>
                  <a href={stockQrUrl(item.id, 'png', true)} download>
                    <QrCode /> Download PNG
                  </a>
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
      {actions.dialogs}
    </>
  );
}
