import * as React from 'react';
import { Link, useSearchParams } from 'react-router';
import type { LucideIcon } from 'lucide-react';
import { ArrowLeftRight, BellRing, PackageCheck, Trash2, Undo2, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { AssetDetail, ScanAction } from '@/features/assets/api';
import { formatDate } from '@/lib/format';
import { MAINTENANCE_LABELS } from './api';
import { DisposalProposeDialog, IssueDialog, MaintenanceReportDialog, RequestReturnDialog, ReturnDialog, TransferDialog } from './dialogs';

/** Workflow actions that have a dialog, in the order they are offered. */
export const OPERATION_ACTIONS: { action: ScanAction; label: string; icon: LucideIcon }[] = [
  { action: 'issue', label: 'Issue', icon: PackageCheck },
  { action: 'return', label: 'Receive return', icon: Undo2 },
  { action: 'request_return', label: 'Request return', icon: BellRing },
  { action: 'transfer', label: 'Transfer', icon: ArrowLeftRight },
  { action: 'report_maintenance', label: 'Send to maintenance', icon: Wrench },
  { action: 'propose_disposal', label: 'Propose disposal', icon: Trash2 },
];
export const OPERATION_ACTION_NAMES = OPERATION_ACTIONS.map((a) => a.action);

/**
 * The operations card on a property's page. Only actions the server allows for this user and
 * this asset's state are shown. `?action=issue` (from the scanner) opens the matching dialog.
 */
export function AssetOperations({ asset }: { asset: AssetDetail }) {
  const [sp, setSp] = useSearchParams();
  const requested = sp.get('action') as ScanAction | null;
  const [open, setOpen] = React.useState<ScanAction | null>(null);
  const allowed = OPERATION_ACTIONS.filter((a) => asset.actions.includes(a.action));
  // Return requests are for departments; the store receives directly.
  const shown = allowed.filter((a) => !(a.action === 'request_return' && (asset.actions.includes('return') || asset.activeAssignment?.returnRequestedAt)));

  React.useEffect(() => {
    if (!requested) return;
    if (shown.some((a) => a.action === requested)) setOpen(requested);
    setSp(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('action');
        return next;
      },
      { replace: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requested]);

  const close = (o: boolean) => !o && setOpen(null);
  const assignment = asset.activeAssignment;

  return (
    <>
      {(shown.length > 0 || assignment?.returnRequestedAt) && (
        <Card>
          <CardHeader>
            <CardTitle>Operations</CardTitle>
            <CardDescription>Actions available for this property in its current state.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {shown.map(({ action, label, icon: Icon }) => (
              <Button key={action} variant={action === 'propose_disposal' ? 'outline' : 'secondary'} className="w-full justify-start" onClick={() => setOpen(action)}>
                <Icon /> {label}
              </Button>
            ))}
            {assignment?.returnRequestedAt && (
              <p className="rounded-lg bg-muted px-3 py-2 text-caption text-muted-foreground">Return requested on {formatDate(assignment.returnRequestedAt)}; the store has been notified.</p>
            )}
          </CardContent>
        </Card>
      )}

      <IssueDialog asset={asset} open={open === 'issue'} onOpenChange={close} />
      <TransferDialog asset={asset} open={open === 'transfer'} onOpenChange={close} />
      <MaintenanceReportDialog asset={asset} open={open === 'report_maintenance'} onOpenChange={close} />
      <DisposalProposeDialog asset={asset} open={open === 'propose_disposal'} onOpenChange={close} />
      {assignment && (
        <>
          <ReturnDialog
            asset={asset}
            holder={assignment.staff ? `${assignment.staff.fullName} (${assignment.department.code})` : assignment.department.name}
            open={open === 'return'}
            onOpenChange={close}
          />
          <RequestReturnDialog assignmentId={assignment.id} label={asset.assetCode} open={open === 'request_return'} onOpenChange={close} />
        </>
      )}
    </>
  );
}

/** Banners for states that block normal use: open maintenance and a pending disposal. */
export function AssetStateBanners({ asset }: { asset: AssetDetail }) {
  const m = asset.openMaintenance;
  const d = asset.pendingDisposal;
  if (!m && !d) return null;
  return (
    <div className="mb-4 space-y-2">
      {m && (
        <p role="status" className="flex flex-wrap items-center gap-x-2 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-label">
          <Wrench className="size-4 text-warning-strong" aria-hidden />
          <span>
            Under maintenance since {formatDate(m.requestedAt)} ({MAINTENANCE_LABELS[m.status].toLowerCase()}): {m.problem}
            {m.technician ? ` · technician: ${m.technician}` : ''}
          </span>
          <Link to={`/maintenance?search=${encodeURIComponent(m.maintenanceNumber)}`} className="font-medium underline">
            {m.maintenanceNumber}
          </Link>
        </p>
      )}
      {d && (
        <p role="status" className="flex flex-wrap items-center gap-x-2 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-label">
          <Trash2 className="size-4 text-danger" aria-hidden />
          <span>Disposal proposed on {formatDate(d.createdAt)} and awaiting approval. The property cannot be issued, moved or repaired meanwhile.</span>
          <Link to={`/disposals?search=${encodeURIComponent(d.disposalNumber)}`} className="font-medium underline">
            {d.disposalNumber}
          </Link>
        </p>
      )}
    </div>
  );
}
