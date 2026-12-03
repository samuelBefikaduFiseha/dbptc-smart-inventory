import * as React from 'react';
import { Link } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowLeftRight, FileText, PackageCheck, Trash2, Wrench } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { DataTable, SearchInput, useTableParams } from '@/components/common/data-table';
import { FilterSelect } from '@/components/common/select-field';
import { StatusBadge } from '@/components/common/status-badge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/api';
import { CONDITION_LABELS, CONDITION_OPTIONS } from '@/features/assets/shared';
import { formatDate, formatETB } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Query } from '@/lib/api';
import {
  DISPOSAL_LABELS,
  MAINTENANCE_LABELS,
  METHOD_LABELS,
  receiptUrl,
  useAssignments,
  useDisposals,
  useMaintenance,
  useReturns,
  useTransfers,
  type Assignment,
  type DisposalRecord,
  type DisposalStatus,
  type MaintenanceRecord,
  type MaintenanceStatus,
  type ReturnRecord,
  type Transfer,
} from './api';
import {
  DisposalProposeDialog,
  DisposalReviewDialog,
  IssueDialog,
  MaintenanceReportDialog,
  MaintenanceUpdateDialog,
  RequestReturnDialog,
  ReturnDialog,
  TransferDialog,
  type MaintenanceStep,
} from './dialogs';

// ─────────────────────────── Shared bits ───────────────────────────

function Tabs<T extends string>({ label, value, tabs, onChange }: { label: string; value: T; tabs: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div role="tablist" aria-label={label} className="mb-3 inline-flex max-w-full overflow-x-auto rounded-lg bg-muted p-1">
      {tabs.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={value === v}
          onClick={() => onChange(v)}
          className={cn(
            'whitespace-nowrap rounded-md px-3 py-1.5 text-label font-medium transition-colors',
            value === v ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

const AssetCell = ({ asset }: { asset: { id: number; assetCode: string; name: string } }) => (
  <div className="max-w-64 min-w-40">
    <Link to={`/assets/${asset.id}`} className="font-mono font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
      {asset.assetCode}
    </Link>
    <span className="block truncate text-caption text-muted-foreground" title={asset.name}>
      {asset.name}
    </span>
  </div>
);

const NumberCell = ({ number, date }: { number: string; date: string }) => (
  <div className="whitespace-nowrap">
    <span className="font-mono font-medium">{number}</span>
    <span className="block text-caption text-muted-foreground">{formatDate(date)}</span>
  </div>
);

const ReceiptButton = ({ kind, id, label }: { kind: 'assignments' | 'returns'; id: number; label: string }) => (
  <Button asChild variant="ghost" size="icon-sm">
    <a href={receiptUrl(kind, id)} target="_blank" rel="noreferrer" aria-label={label} title="Open printable receipt (PDF)">
      <FileText />
    </a>
  </Button>
);

const Updating = ({ show }: { show: boolean }) =>
  show ? (
    <span className="text-caption text-muted-foreground" aria-live="polite">
      Updating…
    </span>
  ) : null;

const holderOf = (a: { staff: { fullName: string } | null; department: { code: string; name: string } }) => (a.staff ? `${a.staff.fullName} (${a.department.code})` : a.department.name);

// ─────────────────────────── Issued property (issuance + returns share it) ───────────────────────────

type AssignmentDialog = { kind: 'return' | 'request'; row: Assignment } | null;

function AssignmentsTable({ query, emptyTitle, emptyDescription, table }: { query: Query; emptyTitle: string; emptyDescription: string; table: ReturnType<typeof useTableParams> }) {
  const { can } = useAuth();
  const { data, isLoading, isFetching, error, refetch } = useAssignments({ ...table.query, ...query });
  const [dialog, setDialog] = React.useState<AssignmentDialog>(null);
  const canReturn = can('assets.return');
  const canRequest = can('assets.request_return');

  const columns = React.useMemo<ColumnDef<Assignment, unknown>[]>(
    () => [
      { id: 'number', header: 'Issue record', cell: ({ row: { original: a } }) => <NumberCell number={a.assignmentNumber} date={a.issuedAt} /> },
      { id: 'asset', header: 'Property', cell: ({ row }) => <AssetCell asset={row.original.asset} /> },
      {
        id: 'holder',
        header: 'Issued to',
        cell: ({ row: { original: a } }) => (
          <div className="max-w-56 min-w-36">
            <span className="block truncate">{a.staff?.fullName ?? a.department.name}</span>
            <span className="block truncate text-caption text-muted-foreground">{a.staff ? a.department.name : 'Department'}</span>
          </div>
        ),
      },
      {
        id: 'due',
        header: 'Expected return',
        cell: ({ row: { original: a } }) =>
          a.status === 'RETURNED' ? (
            <span className="whitespace-nowrap text-muted-foreground">Returned {a.return ? formatDate(a.return.returnedAt) : ''}</span>
          ) : (
            <div className="whitespace-nowrap">
              <span className={cn(a.overdue && 'font-medium text-destructive')}>{a.expectedReturnAt ? formatDate(a.expectedReturnAt) : 'Not set'}</span>
              {a.overdue && <StatusBadge value="MISSING" label="Overdue" className="ml-2" />}
              {a.returnRequestedAt && (
                <span className="block text-caption text-muted-foreground" title={a.returnRequestNote ?? undefined}>
                  Return requested {formatDate(a.returnRequestedAt)}
                </span>
              )}
            </div>
          ),
      },
      { id: 'status', header: 'Status', cell: ({ row: { original: a } }) => <StatusBadge value={a.status} label={a.status === 'ACTIVE' ? 'Issued' : 'Returned'} /> },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row: { original: a } }) => (
          <div className="flex justify-end gap-1 whitespace-nowrap">
            <ReceiptButton kind="assignments" id={a.id} label={`Issue receipt ${a.assignmentNumber}`} />
            {a.status === 'ACTIVE' && canRequest && !canReturn && !a.returnRequestedAt && (
              <Button variant="outline" size="sm" onClick={() => setDialog({ kind: 'request', row: a })}>
                Request return
              </Button>
            )}
            {a.status === 'ACTIVE' && canReturn && (
              <Button variant="outline" size="sm" onClick={() => setDialog({ kind: 'return', row: a })}>
                Receive return
              </Button>
            )}
          </div>
        ),
      },
    ],
    [canRequest, canReturn],
  );

  return (
    <>
      <DataTable
        columns={columns}
        data={data?.data}
        meta={data?.meta}
        isLoading={isLoading}
        error={error}
        onRetry={() => void refetch()}
        tableParams={table}
        getRowId={(r) => String(r.id)}
        emptyTitle={emptyTitle}
        emptyDescription={emptyDescription}
        toolbar={
          <>
            <SearchInput value={table.params.search} onChange={(search) => table.update({ search })} placeholder="Search record, code or name…" label="Search issued property" />
            {can('assets.view_all', 'assets.issue') && (
              <FilterSelect aria-label="Department" allLabel="All departments" value={table.params.filters.departmentId ?? ''} onChange={(v) => table.update({ departmentId: v })} resource="departments" />
            )}
            <Updating show={isFetching && !isLoading} />
          </>
        }
      />
      {dialog?.kind === 'return' && (
        <ReturnDialog asset={dialog.row.asset} holder={holderOf(dialog.row)} open onOpenChange={(o) => !o && setDialog(null)} />
      )}
      {dialog?.kind === 'request' && (
        <RequestReturnDialog assignmentId={dialog.row.id} label={dialog.row.asset.assetCode} open onOpenChange={(o) => !o && setDialog(null)} />
      )}
    </>
  );
}

export function IssuancePage() {
  const table = useTableParams(['view', 'departmentId'], { sortDir: 'desc' });
  const view = (table.params.filters.view ?? 'active') as 'active' | 'overdue' | 'all';
  const [issuing, setIssuing] = React.useState(false);
  const query = view === 'active' ? { status: 'ACTIVE' } : view === 'overdue' ? { overdue: 'true' } : {};
  return (
    <>
      <PageHeader
        title="Property issuance"
        description="Hand property to departments and staff, track who holds it and when it is due back."
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Property issuance' }]}
        actions={
          <Button onClick={() => setIssuing(true)}>
            <PackageCheck /> Issue property
          </Button>
        }
      />
      <Tabs
        label="Issue views"
        value={view}
        tabs={[
          ['active', 'Currently issued'],
          ['overdue', 'Overdue'],
          ['all', 'All issue records'],
        ]}
        onChange={(v) => table.update({ view: v === 'active' ? undefined : v })}
      />
      <AssignmentsTable
        key={view}
        table={table}
        query={query}
        emptyTitle={view === 'overdue' ? 'Nothing is overdue' : 'No issued property'}
        emptyDescription={view === 'overdue' ? 'Property past its expected return date appears here.' : 'Issue property to a department or staff member to see it here.'}
      />
      <IssueDialog open={issuing} onOpenChange={setIssuing} />
    </>
  );
}

// ─────────────────────────── Returns ───────────────────────────

function ReturnsTable({ table }: { table: ReturnType<typeof useTableParams> }) {
  const { can } = useAuth();
  const { data, isLoading, isFetching, error, refetch } = useReturns(table.query);
  const columns = React.useMemo<ColumnDef<ReturnRecord, unknown>[]>(
    () => [
      { id: 'number', header: 'Return', cell: ({ row: { original: r } }) => <NumberCell number={r.returnNumber} date={r.returnedAt} /> },
      { id: 'asset', header: 'Property', cell: ({ row }) => <AssetCell asset={row.original.assignment.asset} /> },
      { id: 'from', header: 'Returned by', cell: ({ row }) => <span className="whitespace-nowrap">{holderOf(row.original.assignment)}</span> },
      {
        id: 'condition',
        header: 'Condition',
        cell: ({ row: { original: r } }) => (
          <div className="max-w-56">
            <StatusBadge value={r.condition} label={CONDITION_LABELS[r.condition]} />
            {r.damageDescription && (
              <span className="mt-0.5 block truncate text-caption text-muted-foreground" title={r.damageDescription}>
                {r.damageDescription}
              </span>
            )}
          </div>
        ),
      },
      { id: 'receivedBy', header: 'Received by', cell: ({ row }) => <span className="whitespace-nowrap">{row.original.receivedBy.fullName}</span> },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row: { original: r } }) => (
          <div className="flex justify-end">
            <ReceiptButton kind="returns" id={r.id} label={`Return receipt ${r.returnNumber}`} />
          </div>
        ),
      },
    ],
    [],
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
      getRowId={(r) => String(r.id)}
      emptyTitle="No returns recorded"
      emptyDescription="Property received back into the store appears here with its return receipt."
      toolbar={
        <>
          <SearchInput value={table.params.search} onChange={(search) => table.update({ search })} placeholder="Search return, code or name…" label="Search returns" />
          <FilterSelect aria-label="Condition" allLabel="All conditions" value={table.params.filters.condition ?? ''} onChange={(v) => table.update({ condition: v })} options={CONDITION_OPTIONS} className="sm:w-44" />
          {can('assets.view_all', 'assets.return') && (
            <FilterSelect aria-label="Department" allLabel="All departments" value={table.params.filters.departmentId ?? ''} onChange={(v) => table.update({ departmentId: v })} resource="departments" />
          )}
          <Updating show={isFetching && !isLoading} />
        </>
      }
    />
  );
}

export function ReturnsPage() {
  const { can, user } = useAuth();
  const table = useTableParams(['view', 'departmentId', 'condition'], { sortDir: 'desc' });
  const store = can('assets.return');
  const view = (table.params.filters.view ?? (store ? 'requested' : 'issued')) as 'requested' | 'issued' | 'returned';
  const tabs: ['requested' | 'issued' | 'returned', string][] = [
    ['requested', 'Return requests'],
    ['issued', store ? 'All issued property' : 'Issued to my department'],
    ['returned', 'Returned'],
  ];
  return (
    <>
      <PageHeader
        title="Property returns"
        description={
          store
            ? 'Receive issued property back into the store, record its condition and print the return receipt.'
            : `Ask the store to take back property issued to ${user?.department?.name ?? 'your department'} and follow its returns.`
        }
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Property returns' }]}
      />
      <Tabs label="Return views" value={view} tabs={tabs} onChange={(v) => table.update({ view: v, condition: undefined })} />
      {view === 'returned' ? (
        <ReturnsTable table={table} />
      ) : (
        <AssignmentsTable
          key={view}
          table={table}
          query={view === 'requested' ? { returnRequested: 'true' } : { status: 'ACTIVE' }}
          emptyTitle={view === 'requested' ? 'No return requests' : 'No issued property'}
          emptyDescription={view === 'requested' ? 'When a department asks to hand property back, the request appears here.' : 'Property currently issued appears here.'}
        />
      )}
    </>
  );
}

// ─────────────────────────── Transfers ───────────────────────────

const placement = (d: { code: string }, l: { name: string } | null, c: { fullName: string } | null) => [d.code, l?.name, c?.fullName].filter(Boolean).join(' · ');

export function TransfersPage() {
  const { can } = useAuth();
  const table = useTableParams(['departmentId'], { sortDir: 'desc' });
  const { data, isLoading, isFetching, error, refetch } = useTransfers(table.query);
  const [open, setOpen] = React.useState(false);
  const columns = React.useMemo<ColumnDef<Transfer, unknown>[]>(
    () => [
      { id: 'number', header: 'Transfer', cell: ({ row: { original: t } }) => <NumberCell number={t.transferNumber} date={t.transferDate} /> },
      { id: 'asset', header: 'Property', cell: ({ row }) => <AssetCell asset={row.original.asset} /> },
      {
        id: 'move',
        header: 'From → to',
        cell: ({ row: { original: t } }) => (
          <div className="min-w-48 text-label">
            <span className="block text-muted-foreground">{placement(t.fromDepartment, t.fromLocation, t.fromCustodian)}</span>
            <span className="block font-medium">→ {placement(t.toDepartment, t.toLocation, t.toCustodian)}</span>
          </div>
        ),
      },
      {
        id: 'reason',
        header: 'Reason',
        cell: ({ row }) => (
          <span className="block max-w-64 min-w-40 truncate" title={row.original.reason}>
            {row.original.reason}
          </span>
        ),
      },
      {
        id: 'by',
        header: 'Approved by',
        cell: ({ row: { original: t } }) => <span className="whitespace-nowrap">{(t.approvedBy ?? t.requestedBy).fullName}</span>,
      },
    ],
    [],
  );
  return (
    <>
      <PageHeader
        title="Property transfers"
        description="Move property between departments, locations and custodians. Asset codes never change; every move is kept."
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Property transfers' }]}
        actions={
          can('assets.transfer') && (
            <Button onClick={() => setOpen(true)}>
              <ArrowLeftRight /> Transfer property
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
        emptyTitle="No transfers yet"
        emptyDescription="Transfers between departments and locations appear here."
        toolbar={
          <>
            <SearchInput value={table.params.search} onChange={(search) => table.update({ search })} placeholder="Search transfer, code or reason…" label="Search transfers" />
            {can('assets.view_all', 'assets.transfer') && (
              <FilterSelect aria-label="Department" allLabel="All departments" value={table.params.filters.departmentId ?? ''} onChange={(v) => table.update({ departmentId: v })} resource="departments" />
            )}
            <Updating show={isFetching && !isLoading} />
          </>
        }
      />
      <TransferDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

// ─────────────────────────── Maintenance ───────────────────────────

const MAINTENANCE_OPTIONS = (Object.keys(MAINTENANCE_LABELS) as MaintenanceStatus[]).map((s) => ({ value: s, label: MAINTENANCE_LABELS[s] }));

export function MaintenancePage() {
  const { can } = useAuth();
  const manage = can('maintenance.manage');
  const table = useTableParams(['view', 'status', 'departmentId'], { sortDir: 'desc' });
  const view = (table.params.filters.view ?? 'open') as 'open' | 'all';
  const { view: _v, ...rest } = table.query as Query;
  const { data, isLoading, isFetching, error, refetch } = useMaintenance(view === 'open' ? { ...rest, open: 'true', status: undefined } : rest);
  const [reporting, setReporting] = React.useState(false);
  const [step, setStep] = React.useState<{ record: MaintenanceRecord; step: MaintenanceStep } | null>(null);

  const columns = React.useMemo<ColumnDef<MaintenanceRecord, unknown>[]>(
    () => [
      { id: 'number', header: 'Record', cell: ({ row: { original: m } }) => <NumberCell number={m.maintenanceNumber} date={m.requestedAt} /> },
      { id: 'asset', header: 'Property', cell: ({ row }) => <AssetCell asset={row.original.asset} /> },
      {
        id: 'problem',
        header: 'Problem',
        cell: ({ row: { original: m } }) => (
          <div className="max-w-64 min-w-40">
            <span className="block truncate" title={m.problem}>
              {m.problem}
            </span>
            <span className="block truncate text-caption text-muted-foreground">{m.technician ? `Technician: ${m.technician}` : 'No technician assigned'}</span>
          </div>
        ),
      },
      { id: 'cost', header: () => <span className="block text-right">Cost</span>, cell: ({ row }) => <span className="block whitespace-nowrap text-right tabular-nums">{row.original.cost ? formatETB(row.original.cost) : '—'}</span> },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row: { original: m } }) => (
          <div className="whitespace-nowrap">
            <StatusBadge value={m.status} label={MAINTENANCE_LABELS[m.status]} />
            {m.completedAt && <span className="block text-caption text-muted-foreground">{formatDate(m.completedAt)}</span>}
          </div>
        ),
      },
      ...(manage
        ? [
            {
              id: 'actions',
              header: () => <span className="sr-only">Actions</span>,
              cell: ({ row: { original: m } }) =>
                m.status === 'REPORTED' || m.status === 'IN_PROGRESS' ? (
                  <div className="flex justify-end gap-1 whitespace-nowrap">
                    {m.status === 'REPORTED' && (
                      <Button variant="ghost" size="sm" onClick={() => setStep({ record: m, step: 'start' })}>
                        Start
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => setStep({ record: m, step: 'cancel' })}>
                      Cancel
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setStep({ record: m, step: 'complete' })}>
                      Complete
                    </Button>
                  </div>
                ) : null,
            } satisfies ColumnDef<MaintenanceRecord, unknown>,
          ]
        : []),
    ],
    [manage],
  );

  return (
    <>
      <PageHeader
        title="Maintenance"
        description="Repairs from report to completion, with technician, cost and final condition. Property under maintenance cannot be issued."
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Maintenance' }]}
        actions={
          manage && (
            <Button onClick={() => setReporting(true)}>
              <Wrench /> Report for maintenance
            </Button>
          )
        }
      />
      <Tabs
        label="Maintenance views"
        value={view}
        tabs={[
          ['open', 'Open'],
          ['all', 'All records'],
        ]}
        onChange={(v) => table.update({ view: v === 'open' ? undefined : v, status: undefined })}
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
        emptyTitle={view === 'open' ? 'Nothing is under maintenance' : 'No maintenance records'}
        emptyDescription="Property reported for repair appears here until the record is closed."
        toolbar={
          <>
            <SearchInput value={table.params.search} onChange={(search) => table.update({ search })} placeholder="Search record, problem or code…" label="Search maintenance" />
            {view === 'all' && <FilterSelect aria-label="Status" allLabel="All statuses" value={table.params.filters.status ?? ''} onChange={(v) => table.update({ status: v })} options={MAINTENANCE_OPTIONS} className="sm:w-44" />}
            {can('assets.view_all', 'maintenance.manage') && (
              <FilterSelect aria-label="Department" allLabel="All departments" value={table.params.filters.departmentId ?? ''} onChange={(v) => table.update({ departmentId: v })} resource="departments" />
            )}
            <Updating show={isFetching && !isLoading} />
          </>
        }
      />
      <MaintenanceReportDialog open={reporting} onOpenChange={setReporting} />
      {step && <MaintenanceUpdateDialog record={step.record} step={step.step} onClose={() => setStep(null)} />}
    </>
  );
}

// ─────────────────────────── Disposal ───────────────────────────

const DISPOSAL_OPTIONS = (Object.keys(DISPOSAL_LABELS) as DisposalStatus[]).map((s) => ({ value: s, label: DISPOSAL_LABELS[s] }));

export function DisposalsPage() {
  const { can, user } = useAuth();
  const approver = can('disposal.approve');
  const table = useTableParams(['status', 'departmentId'], { sortDir: 'desc' });
  const { data, isLoading, isFetching, error, refetch } = useDisposals(table.query);
  const [proposing, setProposing] = React.useState(false);
  const [review, setReview] = React.useState<{ record: DisposalRecord; approve: boolean } | null>(null);

  const columns = React.useMemo<ColumnDef<DisposalRecord, unknown>[]>(
    () => [
      { id: 'number', header: 'Disposal', cell: ({ row: { original: d } }) => <NumberCell number={d.disposalNumber} date={d.createdAt} /> },
      { id: 'asset', header: 'Property', cell: ({ row }) => <AssetCell asset={row.original.asset} /> },
      {
        id: 'reason',
        header: 'Reason and method',
        cell: ({ row: { original: d } }) => (
          <div className="max-w-64 min-w-40">
            <span className="block truncate" title={d.reason}>
              {d.reason}
            </span>
            <span className="block truncate text-caption text-muted-foreground">
              {METHOD_LABELS[d.method]}
              {d.disposalValue ? ` · ${formatETB(d.disposalValue)}` : ''}
            </span>
          </div>
        ),
      },
      { id: 'requestedBy', header: 'Proposed by', cell: ({ row }) => <span className="whitespace-nowrap">{row.original.requestedBy.fullName}</span> },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row: { original: d } }) => (
          <div className="max-w-48 whitespace-nowrap">
            <StatusBadge value={d.status} label={DISPOSAL_LABELS[d.status]} />
            {d.status !== 'PENDING' && (
              <span className="block truncate text-caption text-muted-foreground" title={d.reviewComment ?? undefined}>
                {d.approvedBy?.fullName} · {formatDate(d.disposalDate ?? d.approvedAt)}
              </span>
            )}
          </div>
        ),
      },
      ...(approver
        ? [
            {
              id: 'actions',
              header: () => <span className="sr-only">Actions</span>,
              cell: ({ row: { original: d } }) =>
                d.status === 'PENDING' && d.requestedBy.id !== user?.id ? (
                  <div className="flex justify-end gap-1 whitespace-nowrap">
                    <Button variant="ghost" size="sm" onClick={() => setReview({ record: d, approve: false })}>
                      Reject
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setReview({ record: d, approve: true })}>
                      Approve
                    </Button>
                  </div>
                ) : d.status === 'PENDING' ? (
                  <span className="block text-right text-caption text-muted-foreground">Awaiting another approver</span>
                ) : null,
            } satisfies ColumnDef<DisposalRecord, unknown>,
          ]
        : []),
    ],
    [approver, user?.id],
  );

  return (
    <>
      <PageHeader
        title="Disposal"
        description="Controlled retirement of property. Each disposal is approved by an administrator; disposed property stays on record."
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Disposal' }]}
        actions={
          can('disposal.request') && (
            <Button onClick={() => setProposing(true)}>
              <Trash2 /> Propose disposal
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
        emptyTitle={table.params.filters.status === 'PENDING' ? 'No disposals awaiting approval' : 'No disposal records'}
        emptyDescription="Proposed and completed disposals appear here."
        toolbar={
          <>
            <SearchInput value={table.params.search} onChange={(search) => table.update({ search })} placeholder="Search disposal, code or reason…" label="Search disposals" />
            <FilterSelect aria-label="Status" allLabel="All statuses" value={table.params.filters.status ?? ''} onChange={(v) => table.update({ status: v })} options={DISPOSAL_OPTIONS} className="sm:w-48" />
            {can('assets.view_all', 'disposal.approve') && (
              <FilterSelect aria-label="Department" allLabel="All departments" value={table.params.filters.departmentId ?? ''} onChange={(v) => table.update({ departmentId: v })} resource="departments" />
            )}
            <Updating show={isFetching && !isLoading} />
          </>
        }
      />
      <DisposalProposeDialog open={proposing} onOpenChange={setProposing} />
      {review && <DisposalReviewDialog record={review.record} approve={review.approve} onClose={() => setReview(null)} />}
    </>
  );
}
