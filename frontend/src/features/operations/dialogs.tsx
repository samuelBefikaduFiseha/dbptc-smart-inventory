import * as React from 'react';
import { toast } from 'sonner';
import { FileText, Search, X } from 'lucide-react';
import { FormError, FormField } from '@/components/common/form-field';
import { SelectField } from '@/components/common/select-field';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { StatusBadge } from '@/components/common/status-badge';
import { errorMessage } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/misc';
import { useAssets, type Asset, type AssetCondition, type AssetStatus } from '@/features/assets/api';
import { CONDITION_LABELS, CONDITION_OPTIONS, STATUS_LABELS } from '@/features/assets/shared';
import { ApiError } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { METHOD_LABELS, receiptUrl, useOperations, type DisposalMethod, type DisposalRecord, type MaintenanceRecord } from './api';

/** The minimum an operation needs to know about its asset. */
export interface AssetTarget {
  id: number;
  assetCode: string;
  name: string;
  status: AssetStatus;
  condition?: AssetCondition;
  departmentId: number;
  department: { id: number; code: string; name: string };
  locationId?: number | null;
  custodianId?: number | null;
}

export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Addis_Ababa' });
const METHOD_OPTIONS = (Object.keys(METHOD_LABELS) as DisposalMethod[]).map((m) => ({ value: m, label: METHOD_LABELS[m] }));

/** Field errors from the server plus a banner for everything else. */
function useFormErrors() {
  const [fields, setFields] = React.useState<Record<string, string>>({});
  const [banner, setBanner] = React.useState<string | null>(null);
  return {
    fields,
    banner,
    reset: () => (setFields({}), setBanner(null)),
    local: (f: Record<string, string>) => (setFields(f), setBanner(null), Object.keys(f).length === 0),
    server: (e: unknown) => {
      const f = e instanceof ApiError ? e.fields : {};
      setFields(f);
      setBanner(Object.keys(f).length ? null : errorMessage(e));
    },
  };
}

function useResetOnOpen(open: boolean, reset: () => void) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useEffect(() => void (open && reset()), [open]);
}

// ─────────────────────────── Asset picker ───────────────────────────

/** Searchable picker for starting an operation from a list page. Only assets in the allowed statuses can be chosen. */
export function AssetPicker({
  value,
  onChange,
  statuses,
  error,
  label = 'Property',
}: {
  value: AssetTarget | null;
  onChange: (a: AssetTarget | null) => void;
  statuses: AssetStatus[];
  error?: string;
  label?: string;
}) {
  const [search, setSearch] = React.useState('');
  const [debounced, setDebounced] = React.useState('');
  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);
  const { data, isFetching } = useAssets({ search: debounced || undefined, status: statuses.length === 1 ? statuses[0] : undefined, pageSize: 8, sortBy: 'assetCode', sortDir: 'asc' });
  const rows = (data?.data ?? []).filter((a) => statuses.includes(a.status));

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2">
        <div className="min-w-0">
          <p className="truncate font-medium">{value.name}</p>
          <p className="truncate text-caption text-muted-foreground">
            <span className="font-mono">{value.assetCode}</span> · {value.department.name}
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
          <X /> Change
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <FormField label={label} htmlFor="asset-search" error={error} required>
        <Input icon={Search} placeholder="Search code, name or serial number…" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" />
      </FormField>
      <ul className="max-h-56 overflow-y-auto rounded-lg border border-border p-1" aria-label="Matching properties" aria-busy={isFetching}>
        {rows.length === 0 ? (
          <li className="px-3 py-4 text-center text-label text-muted-foreground">
            {isFetching ? 'Searching…' : `No ${statuses.map((s) => STATUS_LABELS[s].toLowerCase()).join(' or ')} property matches.`}
          </li>
        ) : (
          rows.map((a: Asset) => (
            <li key={a.id}>
              <button type="button" onClick={() => onChange(a)} className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-label font-medium">{a.name}</span>
                  <span className="block truncate text-caption text-muted-foreground">
                    <span className="font-mono">{a.assetCode}</span> · {a.department.code}
                    {a.location ? ` · ${a.location.name}` : ''}
                  </span>
                </span>
                <StatusBadge value={a.condition} label={CONDITION_LABELS[a.condition]} />
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

function OpDialog({
  open,
  onOpenChange,
  title,
  description,
  pending,
  submitLabel,
  onSubmit,
  banner,
  children,
  destructive,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: React.ReactNode;
  pending: boolean;
  submitLabel: string;
  onSubmit: () => void;
  banner: string | null;
  children: React.ReactNode;
  destructive?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <DialogContent className="max-w-xl">
        <form
          noValidate
          className="flex min-h-0 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <DialogBody className="space-y-4">
            <FormError message={banner} />
            {children}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant={destructive ? 'destructive' : 'default'} loading={pending}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const ReceiptLink = ({ kind, id, label }: { kind: 'assignments' | 'returns'; id: number; label: string }) => (
  <a href={receiptUrl(kind, id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline">
    <FileText className="size-3.5" aria-hidden /> {label}
  </a>
);

// ─────────────────────────── Issue ───────────────────────────

export function IssueDialog({ asset, open, onOpenChange }: { asset?: AssetTarget | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { issue } = useOperations();
  const err = useFormErrors();
  const [picked, setPicked] = React.useState<AssetTarget | null>(null);
  const [staffId, setStaffId] = React.useState('');
  const [due, setDue] = React.useState('');
  const [purpose, setPurpose] = React.useState('');
  const [remarks, setRemarks] = React.useState('');
  useResetOnOpen(open, () => {
    err.reset();
    setPicked(null);
    setStaffId('');
    setDue('');
    setPurpose('');
    setRemarks('');
  });
  const target = asset ?? picked;

  const submit = () => {
    if (!err.local(target ? {} : { assetId: 'Choose the property to issue' }) || !target) return;
    issue.mutate(
      { assetId: target.id, body: { staffId: staffId ? Number(staffId) : null, expectedReturnAt: due || null, purpose: purpose.trim() || null, remarks: remarks.trim() || null } },
      {
        onSuccess: (a) => {
          toast.success(
            <span>
              {a.asset.assetCode} issued ({a.assignmentNumber}). <ReceiptLink kind="assignments" id={a.id} label="Open receipt" />
            </span>,
          );
          onOpenChange(false);
        },
        onError: err.server,
      },
    );
  };

  return (
    <OpDialog
      open={open}
      onOpenChange={onOpenChange}
      title={asset ? `Issue ${asset.assetCode}` : 'Issue property'}
      description="The property is handed to its department, optionally to a named staff member. Status and custodian update together."
      pending={issue.isPending}
      submitLabel="Issue property"
      onSubmit={submit}
      banner={err.banner}
    >
      {!asset && <AssetPicker value={picked} onChange={(a) => (setPicked(a), setStaffId(''))} statuses={['AVAILABLE']} error={err.fields.assetId} label="Property to issue" />}
      {target && (
        <>
          <p className="text-label text-muted-foreground">
            Receiving department: <span className="font-medium text-foreground">{target.department.name}</span>
          </p>
          <FormField label="Receiving staff member" htmlFor="issue-staff" error={err.fields.staffId} hint="Leave empty to issue to the department itself.">
            <SelectField value={staffId} onChange={setStaffId} resource="staff" resourceParams={{ departmentId: target.departmentId }} allowNone noneLabel="The department" placeholder="The department" />
          </FormField>
        </>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Expected return date" htmlFor="issue-due" error={err.fields.expectedReturnAt}>
          <Input type="date" min={today()} value={due} onChange={(e) => setDue(e.target.value)} />
        </FormField>
        <FormField label="Purpose" htmlFor="issue-purpose" error={err.fields.purpose}>
          <Input value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="e.g. Lab teaching" />
        </FormField>
      </div>
      <FormField label="Remarks" htmlFor="issue-remarks" error={err.fields.remarks}>
        <Input value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      </FormField>
    </OpDialog>
  );
}

// ─────────────────────────── Return ───────────────────────────

export function ReturnDialog({
  asset,
  holder,
  open,
  onOpenChange,
}: {
  asset: { id: number; assetCode: string; name: string; condition?: AssetCondition };
  holder?: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { receive } = useOperations();
  const err = useFormErrors();
  const [condition, setCondition] = React.useState<string>('');
  const [returnedAt, setReturnedAt] = React.useState(today());
  const [damage, setDamage] = React.useState('');
  const [remarks, setRemarks] = React.useState('');
  const [toMaintenance, setToMaintenance] = React.useState(false);
  useResetOnOpen(open, () => {
    err.reset();
    setCondition(asset.condition ?? '');
    setReturnedAt(today());
    setDamage('');
    setRemarks('');
    setToMaintenance(false);
  });
  const damaged = condition === 'DAMAGED' || condition === 'UNSERVICEABLE';

  const submit = () => {
    const f: Record<string, string> = {};
    if (!condition) f.condition = 'Choose the condition at return';
    if (damaged && !damage.trim()) f.damageDescription = 'Describe the damage';
    if (!err.local(f)) return;
    receive.mutate(
      {
        assetId: asset.id,
        body: { condition, returnedAt, damageDescription: damage.trim() || null, remarks: remarks.trim() || null, sendToMaintenance: damaged && toMaintenance },
      },
      {
        onSuccess: (r) => {
          toast.success(
            <span>
              {asset.assetCode} received back ({r.returnNumber}){r.maintenanceId ? ' and sent to maintenance' : ''}. <ReceiptLink kind="returns" id={r.id} label="Open receipt" />
            </span>,
          );
          onOpenChange(false);
        },
        onError: err.server,
      },
    );
  };

  return (
    <OpDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Receive ${asset.assetCode} back`}
      description={holder ? `Returned by ${holder}. The issue record is closed and the property returns to the store.` : 'The issue record is closed and the property returns to the store.'}
      pending={receive.isPending}
      submitLabel="Record return"
      onSubmit={submit}
      banner={err.banner}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Condition at return" htmlFor="return-condition" error={err.fields.condition} required>
          <SelectField value={condition} onChange={setCondition} options={CONDITION_OPTIONS} placeholder="Choose the condition" />
        </FormField>
        <FormField label="Return date" htmlFor="return-date" error={err.fields.returnedAt} required>
          <Input type="date" max={today()} value={returnedAt} onChange={(e) => setReturnedAt(e.target.value)} />
        </FormField>
      </div>
      <FormField label="Damage description" htmlFor="return-damage" error={err.fields.damageDescription} required={damaged}>
        <Textarea rows={2} value={damage} onChange={(e) => setDamage(e.target.value)} placeholder={damaged ? 'What is damaged and how' : 'Only needed for damaged property'} />
      </FormField>
      {damaged && (
        <div className="flex items-start gap-2.5 rounded-lg border border-border p-3">
          <Checkbox id="return-maintenance" aria-describedby="return-maintenance-hint" checked={toMaintenance} onCheckedChange={(c) => setToMaintenance(c === true)} className="mt-0.5" />
          <div>
            <label htmlFor="return-maintenance" className="block cursor-pointer text-label font-medium">
              Send to maintenance now
            </label>
            <p id="return-maintenance-hint" className="text-caption text-muted-foreground">
              Opens a maintenance record with the damage description; the property cannot be issued until it is repaired.
            </p>
          </div>
        </div>
      )}
      <FormField label="Remarks" htmlFor="return-remarks" error={err.fields.remarks}>
        <Input value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      </FormField>
    </OpDialog>
  );
}

// ─────────────────────────── Request return (department) ───────────────────────────

export function RequestReturnDialog({ assignmentId, label, open, onOpenChange }: { assignmentId: number; label: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { requestReturn } = useOperations();
  const [note, setNote] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  useResetOnOpen(open, () => (setNote(''), setError(null)));
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Request the return of ${label}?`}
      description="The store is notified and will arrange to receive the property back."
      confirmLabel="Request return"
      loading={requestReturn.isPending}
      onConfirm={() =>
        requestReturn.mutate(
          { assignmentId, note: note.trim() || null },
          {
            onSuccess: () => {
              toast.success('Return requested. The store has been notified.');
              onOpenChange(false);
            },
            onError: (e) => setError(errorMessage(e)),
          },
        )
      }
    >
      <FormError message={error} />
      <FormField label="Note for the store (optional)" htmlFor="return-note">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </FormField>
    </ConfirmDialog>
  );
}

// ─────────────────────────── Transfer ───────────────────────────

export function TransferDialog({ asset, open, onOpenChange }: { asset?: AssetTarget | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { transfer } = useOperations();
  const err = useFormErrors();
  const [picked, setPicked] = React.useState<AssetTarget | null>(null);
  const [dept, setDept] = React.useState('');
  const [loc, setLoc] = React.useState('');
  const [reason, setReason] = React.useState('');
  const target = asset ?? picked;
  const issued = target?.status === 'ISSUED';
  useResetOnOpen(open, () => {
    err.reset();
    setPicked(null);
    setDept(asset ? String(asset.departmentId) : '');
    setLoc('');
    setReason('');
  });

  const submit = () => {
    const f: Record<string, string> = {};
    if (!target) f.assetId = 'Choose the property to transfer';
    if (!dept) f.toDepartmentId = 'Choose the receiving department';
    if (!reason.trim()) f.reason = 'Give the reason for the transfer';
    if (!err.local(f) || !target) return;
    transfer.mutate(
      {
        assetId: target.id,
        // Custody of issued property is kept; it changes only through return and issue.
        body: { toDepartmentId: Number(dept), toLocationId: loc ? Number(loc) : null, toCustodianId: issued ? (target.custodianId ?? null) : null, reason: reason.trim() },
      },
      {
        onSuccess: (t) => {
          toast.success(`${t.asset.assetCode} transferred to ${t.toDepartment.name}${t.toLocation ? `, ${t.toLocation.name}` : ''} (${t.transferNumber}).`);
          onOpenChange(false);
        },
        onError: err.server,
      },
    );
  };

  return (
    <OpDialog
      open={open}
      onOpenChange={onOpenChange}
      title={asset ? `Transfer ${asset.assetCode}` : 'Transfer property'}
      description="The asset code stays the same; the previous and new placement are kept in the transfer history."
      pending={transfer.isPending}
      submitLabel="Transfer"
      onSubmit={submit}
      banner={err.banner}
    >
      {!asset && (
        <AssetPicker
          value={picked}
          onChange={(a) => (setPicked(a), setDept(a ? String(a.departmentId) : ''), setLoc(''))}
          statuses={['AVAILABLE', 'ISSUED', 'MISSING']}
          error={err.fields.assetId}
          label="Property to transfer"
        />
      )}
      {target && (
        <p className="text-label text-muted-foreground">
          Now in <span className="font-medium text-foreground">{target.department.name}</span>
          {issued && ' · issued: only its location can change until it is returned'}
        </p>
      )}
      <FormField label="Receiving department" htmlFor="transfer-dept" error={err.fields.toDepartmentId} required>
        <SelectField value={dept} onChange={(v) => (setDept(v), setLoc(''))} resource="departments" placeholder="Choose a department" disabled={issued} />
      </FormField>
      <FormField label="New location" htmlFor="transfer-loc" error={err.fields.toLocationId} hint="Locations of the receiving department and shared locations.">
        <SelectField value={loc} onChange={setLoc} resource="locations" resourceParams={dept ? { departmentId: dept } : undefined} allowNone noneLabel="No specific location" placeholder="No specific location" disabled={!dept} />
      </FormField>
      <FormField label="Reason" htmlFor="transfer-reason" error={err.fields.reason} required>
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
    </OpDialog>
  );
}

// ─────────────────────────── Maintenance ───────────────────────────

export function MaintenanceReportDialog({ asset, open, onOpenChange }: { asset?: AssetTarget | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { reportMaintenance } = useOperations();
  const err = useFormErrors();
  const [picked, setPicked] = React.useState<AssetTarget | null>(null);
  const [problem, setProblem] = React.useState('');
  const [technician, setTechnician] = React.useState('');
  useResetOnOpen(open, () => (err.reset(), setPicked(null), setProblem(''), setTechnician('')));
  const target = asset ?? picked;

  const submit = () => {
    const f: Record<string, string> = {};
    if (!target) f.assetId = 'Choose the property';
    if (!problem.trim()) f.problem = 'Describe the problem';
    if (!err.local(f) || !target) return;
    reportMaintenance.mutate(
      { assetId: target.id, problem: problem.trim(), technician: technician.trim() || null },
      {
        onSuccess: (m) => {
          toast.success(`${m.asset.assetCode} sent to maintenance (${m.maintenanceNumber}).`);
          onOpenChange(false);
        },
        onError: err.server,
      },
    );
  };
  return (
    <OpDialog
      open={open}
      onOpenChange={onOpenChange}
      title={asset ? `Send ${asset.assetCode} to maintenance` : 'Report for maintenance'}
      description="Property under maintenance cannot be issued. Its previous status is restored when the record is closed."
      pending={reportMaintenance.isPending}
      submitLabel="Send to maintenance"
      onSubmit={submit}
      banner={err.banner}
    >
      {!asset && <AssetPicker value={picked} onChange={setPicked} statuses={['AVAILABLE', 'MISSING']} error={err.fields.assetId} />}
      <FormField label="Reported problem" htmlFor="mnt-problem" error={err.fields.problem} required>
        <Textarea rows={3} value={problem} onChange={(e) => setProblem(e.target.value)} />
      </FormField>
      <FormField label="Assigned technician" htmlFor="mnt-tech" error={err.fields.technician}>
        <Input value={technician} onChange={(e) => setTechnician(e.target.value)} />
      </FormField>
    </OpDialog>
  );
}

export type MaintenanceStep = 'start' | 'complete' | 'cancel' | 'edit';

export function MaintenanceUpdateDialog({ record, step, onClose }: { record: MaintenanceRecord; step: MaintenanceStep; onClose: () => void }) {
  const { updateMaintenance } = useOperations();
  const err = useFormErrors();
  const [technician, setTechnician] = React.useState(record.technician ?? '');
  const [cost, setCost] = React.useState(record.cost ? String(Number(record.cost)) : '');
  const [condition, setCondition] = React.useState('');
  const [completedAt, setCompletedAt] = React.useState(today());
  const [remarks, setRemarks] = React.useState(record.remarks ?? '');

  const submit = () => {
    const f: Record<string, string> = {};
    if (step === 'complete' && !condition) f.finalCondition = 'Choose the condition after repair';
    if (cost && !/^\d{1,12}(\.\d{1,2})?$/.test(cost.trim())) f.cost = 'Enter an amount in birr, e.g. 1250 or 1250.50';
    if (!err.local(f)) return;
    const status = step === 'start' ? 'IN_PROGRESS' : step === 'complete' ? 'COMPLETED' : step === 'cancel' ? 'CANCELLED' : undefined;
    updateMaintenance.mutate(
      {
        id: record.id,
        body: {
          ...(status ? { status } : {}),
          technician: technician.trim() || null,
          cost: cost.trim() ? Number(cost) : null,
          remarks: remarks.trim() || null,
          ...(step === 'complete' ? { finalCondition: condition, completedAt } : {}),
        },
      },
      {
        onSuccess: (m) => {
          toast.success(`${m.maintenanceNumber} ${step === 'start' ? 'started' : step === 'complete' ? 'completed' : step === 'cancel' ? 'cancelled' : 'updated'}.`);
          onClose();
        },
        onError: err.server,
      },
    );
  };

  const titles: Record<MaintenanceStep, string> = { start: 'Start repair', complete: 'Complete maintenance', cancel: 'Cancel maintenance', edit: 'Update maintenance' };
  return (
    <OpDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${titles[step]} · ${record.maintenanceNumber}`}
      description={
        <>
          {record.asset.name} (<span className="font-mono">{record.asset.assetCode}</span>)
          {step === 'complete' && '. The property returns to its previous status with the condition you record.'}
          {step === 'cancel' && '. The property returns to its previous status unchanged.'}
        </>
      }
      pending={updateMaintenance.isPending}
      submitLabel={titles[step]}
      onSubmit={submit}
      banner={err.banner}
      destructive={step === 'cancel'}
    >
      {step !== 'cancel' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Technician" htmlFor="mnt-tech-u" error={err.fields.technician}>
            <Input value={technician} onChange={(e) => setTechnician(e.target.value)} />
          </FormField>
          <FormField label="Repair cost (ETB)" htmlFor="mnt-cost" error={err.fields.cost}>
            <Input inputMode="decimal" className="tabular-nums" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0.00" />
          </FormField>
        </div>
      )}
      {step === 'complete' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Final condition" htmlFor="mnt-condition" error={err.fields.finalCondition} required>
            <SelectField value={condition} onChange={setCondition} options={CONDITION_OPTIONS} placeholder="Choose the condition" />
          </FormField>
          <FormField label="Completion date" htmlFor="mnt-done" error={err.fields.completedAt} required>
            <Input type="date" max={today()} value={completedAt} onChange={(e) => setCompletedAt(e.target.value)} />
          </FormField>
        </div>
      )}
      <FormField label="Remarks" htmlFor="mnt-remarks" error={err.fields.remarks}>
        <Textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      </FormField>
    </OpDialog>
  );
}

// ─────────────────────────── Disposal ───────────────────────────

export function DisposalProposeDialog({ asset, open, onOpenChange }: { asset?: AssetTarget | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { proposeDisposal } = useOperations();
  const err = useFormErrors();
  const [picked, setPicked] = React.useState<AssetTarget | null>(null);
  const [reason, setReason] = React.useState('');
  const [method, setMethod] = React.useState('');
  const [value, setValue] = React.useState('');
  const [info, setInfo] = React.useState('');
  useResetOnOpen(open, () => (err.reset(), setPicked(null), setReason(''), setMethod(''), setValue(''), setInfo('')));
  const target = asset ?? picked;

  const submit = () => {
    const f: Record<string, string> = {};
    if (!target) f.assetId = 'Choose the property';
    if (!reason.trim()) f.reason = 'Give the reason for disposal';
    if (!method) f.method = 'Choose a disposal method';
    if (value && !/^\d{1,12}(\.\d{1,2})?$/.test(value.trim())) f.disposalValue = 'Enter an amount in birr';
    if (!err.local(f) || !target) return;
    proposeDisposal.mutate(
      { assetId: target.id, reason: reason.trim(), method, disposalValue: value.trim() ? Number(value) : null, supportingInfo: info.trim() || null },
      {
        onSuccess: (d) => {
          toast.success(`Disposal ${d.disposalNumber} proposed. An administrator will review it.`);
          onOpenChange(false);
        },
        onError: err.server,
      },
    );
  };
  return (
    <OpDialog
      open={open}
      onOpenChange={onOpenChange}
      title={asset ? `Propose disposal of ${asset.assetCode}` : 'Propose disposal'}
      description="An administrator approves or rejects the proposal. Disposed property stays in the records for reporting."
      pending={proposeDisposal.isPending}
      submitLabel="Propose disposal"
      onSubmit={submit}
      banner={err.banner}
    >
      {!asset && <AssetPicker value={picked} onChange={setPicked} statuses={['AVAILABLE', 'MISSING']} error={err.fields.assetId} />}
      <FormField label="Reason" htmlFor="dsp-reason" error={err.fields.reason} required>
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Beyond economical repair" />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Method" htmlFor="dsp-method" error={err.fields.method} required>
          <SelectField value={method} onChange={setMethod} options={METHOD_OPTIONS} placeholder="Choose a method" />
        </FormField>
        <FormField label="Expected value (ETB)" htmlFor="dsp-value" error={err.fields.disposalValue}>
          <Input inputMode="decimal" className="tabular-nums" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0.00" />
        </FormField>
      </div>
      <FormField label="Supporting information" htmlFor="dsp-info" error={err.fields.supportingInfo} hint="Committee decision, inspection report reference, etc.">
        <Textarea rows={2} value={info} onChange={(e) => setInfo(e.target.value)} />
      </FormField>
    </OpDialog>
  );
}

export function DisposalReviewDialog({ record, approve, onClose }: { record: DisposalRecord; approve: boolean; onClose: () => void }) {
  const { approveDisposal, rejectDisposal } = useOperations();
  const mutation = approve ? approveDisposal : rejectDisposal;
  const err = useFormErrors();
  const [date, setDate] = React.useState(today());
  const [comment, setComment] = React.useState('');

  const submit = () => {
    const f: Record<string, string> = {};
    if (!approve && !comment.trim()) f.comment = 'Give the reason for rejecting';
    if (approve && !date) f.disposalDate = 'Enter the disposal date';
    if (!err.local(f)) return;
    mutation.mutate(
      { id: record.id, body: approve ? { disposalDate: date, comment: comment.trim() || null } : { comment: comment.trim() } },
      {
        onSuccess: (d) => {
          toast.success(approve ? `${d.asset.assetCode} recorded as disposed.` : `Disposal ${d.disposalNumber} rejected.`);
          onClose();
        },
        onError: err.server,
      },
    );
  };
  return (
    <OpDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${approve ? 'Approve' : 'Reject'} disposal ${record.disposalNumber}`}
      description={
        <>
          {record.asset.name} (<span className="font-mono">{record.asset.assetCode}</span>) · {METHOD_LABELS[record.method]}. {record.reason}
        </>
      }
      pending={mutation.isPending}
      submitLabel={approve ? 'Approve disposal' : 'Reject proposal'}
      onSubmit={submit}
      banner={err.banner}
      destructive={approve}
    >
      {approve && (
        <FormField label="Disposal date" htmlFor="dsp-date" error={err.fields.disposalDate} required>
          <Input type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} className={cn('sm:max-w-56')} />
        </FormField>
      )}
      <FormField label={approve ? 'Comment (optional)' : 'Reason'} htmlFor="dsp-comment" error={err.fields.comment} required={!approve}>
        <Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
      </FormField>
      {approve && <p className="text-caption text-muted-foreground">Proposed by {record.requestedBy.fullName} on {formatDate(record.createdAt)}. The asset becomes Disposed and leaves circulation; its records are kept.</p>}
    </OpDialog>
  );
}
