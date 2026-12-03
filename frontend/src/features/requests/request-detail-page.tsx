import * as React from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { Ban, Check, CheckCheck, Pencil, PackageCheck, Send, X } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { FormError, FormField } from '@/components/common/form-field';
import { SelectField } from '@/components/common/select-field';
import { StatusBadge } from '@/components/common/status-badge';
import { ErrorState, PageSpinner, errorMessage } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError } from '@/lib/api';
import { formatDate, formatDateTime, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { STATUS_LABELS, remainingOf, useAssetCandidates, useRequest, useRequestMutations, type RequestDetail, type RequestItem } from './api';

type Dialogs = 'submit' | 'approve' | 'reject' | 'cancel' | 'fulfill' | null;

const fieldErrors = (e: unknown) => (e instanceof ApiError ? e.fields : {});
const errorBanner = (e: unknown) => (e ? errorMessage(e) : null);

function itemLabel(i: RequestItem) {
  if (i.itemType === 'STOCK' && i.stockItem) return { title: i.stockItem.name, sub: `${i.stockItem.itemCode} · supply`, unit: i.stockItem.unit };
  return { title: i.description, sub: `${i.category?.name ?? 'Property'} · fixed property`, unit: '' };
}

export function RequestDetailPage() {
  const id = Number(useParams().id);
  const { data: r, isLoading, error, refetch } = useRequest(id);
  const [open, setOpen] = React.useState<Dialogs>(null);

  if (isLoading) return <PageSpinner />;
  if (error || !r) {
    return (
      <Card>
        <ErrorState error={error ?? new Error('Request not found.')} onRetry={() => void refetch()} />
      </Card>
    );
  }

  const has = (a: RequestDetail['actions'][number]) => r.actions.includes(a);
  const showApproved = r.items.some((i) => i.quantityApproved !== null);

  return (
    <>
      <PageHeader
        title={r.requestNumber}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge value={r.status} label={STATUS_LABELS[r.status]} />
            <span>
              {r.department.name} · requested by {r.requestedBy.fullName}
            </span>
          </span>
        }
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Property requests', to: '/requests' }, { label: r.requestNumber }]}
        actions={
          <>
            {has('cancel') && (
              <Button variant="outline" onClick={() => setOpen('cancel')}>
                <Ban /> Cancel request
              </Button>
            )}
            {has('edit') && (
              <Button variant="outline" asChild>
                <Link to={`/requests/${r.id}/edit`}>
                  <Pencil /> Edit
                </Link>
              </Button>
            )}
            {has('submit') && (
              <Button onClick={() => setOpen('submit')}>
                <Send /> Submit
              </Button>
            )}
            {has('reject') && (
              <Button variant="outline" onClick={() => setOpen('reject')}>
                <X /> Reject
              </Button>
            )}
            {has('approve') && (
              <Button onClick={() => setOpen('approve')}>
                <Check /> Approve
              </Button>
            )}
            {has('fulfill') && (
              <Button onClick={() => setOpen('fulfill')}>
                <PackageCheck /> Fulfil
              </Button>
            )}
          </>
        }
      />

      {r.status === 'REJECTED' && r.reviewComment && (
        <p role="status" className="mb-4 rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-label text-danger-strong">
          Rejected by {r.reviewedBy?.fullName ?? 'an approver'}: {r.reviewComment}
        </p>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Purpose</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-body whitespace-pre-line">{r.purpose}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Items</CardTitle>
              <CardDescription>
                {r.items.length} {r.items.length === 1 ? 'line' : 'lines'}
              </CardDescription>
            </CardHeader>
            <div className="overflow-x-auto">
              <Table aria-label="Request items">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Item</TableHead>
                    <TableHead className="text-right">Requested</TableHead>
                    {showApproved && <TableHead className="text-right">Approved</TableHead>}
                    {showApproved && <TableHead className="text-right">Fulfilled</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.items.map((i) => {
                    const l = itemLabel(i);
                    return (
                      <TableRow key={i.id} className="align-top hover:bg-transparent">
                        <TableCell className="min-w-56">
                          {i.stockItem ? (
                            <Link to={`/stock/${i.stockItem.id}`} className="font-medium hover:underline">
                              {l.title}
                            </Link>
                          ) : (
                            <span className="font-medium">{l.title}</span>
                          )}
                          <span className="block text-caption text-muted-foreground">{l.sub}</span>
                          {i.remarks && <span className="block text-caption text-muted-foreground">Note: {i.remarks}</span>}
                          {i.fulfillments.length > 0 && (
                            <ul className="mt-2 space-y-1 text-caption text-muted-foreground">
                              {i.fulfillments.map((f) => (
                                <li key={f.id}>
                                  {formatDate(f.fulfilledAt)} ·{' '}
                                  {f.asset ? (
                                    <>
                                      <Link to={`/assets/${f.asset.id}`} className="font-mono text-foreground hover:underline">
                                        {f.asset.assetCode}
                                      </Link>
                                      {f.assignment?.staff ? ` issued to ${f.assignment.staff.fullName}` : ' issued to the department'}
                                    </>
                                  ) : (
                                    <>
                                      {formatNumber(f.quantity)} {l.unit} via <span className="font-mono">{f.stockTransaction?.transactionNumber}</span>
                                    </>
                                  )}{' '}
                                  by {f.fulfilledBy.fullName}
                                </li>
                              ))}
                            </ul>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatNumber(i.quantityRequested)} <span className="text-muted-foreground">{l.unit}</span>
                        </TableCell>
                        {showApproved && <TableCell className="text-right tabular-nums">{i.quantityApproved === null ? '—' : formatNumber(i.quantityApproved)}</TableCell>}
                        {showApproved && (
                          <TableCell className={cn('text-right tabular-nums', i.quantityApproved && i.quantityFulfilled >= i.quantityApproved && 'text-success-strong')}>
                            {formatNumber(i.quantityFulfilled)}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Summary</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-3 text-body">
                <div>
                  <dt className="text-caption text-muted-foreground">Department</dt>
                  <dd>{r.department.name}</dd>
                </div>
                <div>
                  <dt className="text-caption text-muted-foreground">Created</dt>
                  <dd>{formatDateTime(r.createdAt)}</dd>
                </div>
                {r.submittedAt && (
                  <div>
                    <dt className="text-caption text-muted-foreground">Submitted</dt>
                    <dd>{formatDateTime(r.submittedAt)}</dd>
                  </div>
                )}
                {r.reviewedAt && (
                  <div>
                    <dt className="text-caption text-muted-foreground">Reviewed</dt>
                    <dd>
                      {formatDateTime(r.reviewedAt)} by {r.reviewedBy?.fullName}
                      {r.reviewComment && r.status !== 'REJECTED' && <span className="block text-caption text-muted-foreground">“{r.reviewComment}”</span>}
                    </dd>
                  </div>
                )}
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>History</CardTitle>
            </CardHeader>
            <CardContent>
              <ol aria-label="Request history" className="relative space-y-4 border-l border-border pl-4">
                {r.history.map((h) => (
                  <li key={h.id} className="relative">
                    <span className="absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-card bg-primary" aria-hidden />
                    <p className="text-label font-medium">{STATUS_LABELS[h.toStatus]}</p>
                    <p className="text-caption text-muted-foreground">
                      {formatDateTime(h.createdAt)} · {h.changedBy.fullName}
                    </p>
                    {h.comment && <p className="mt-0.5 text-label whitespace-pre-line">{h.comment}</p>}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>
      </div>

      <SimpleActionDialogs request={r} open={open} setOpen={setOpen} />
      {open === 'approve' && <ApproveDialog request={r} onClose={() => setOpen(null)} />}
      {open === 'fulfill' && <FulfillDialog request={r} onClose={() => setOpen(null)} />}
    </>
  );
}

// ─────────────────────────── Submit / reject / cancel ───────────────────────────

function SimpleActionDialogs({ request: r, open, setOpen }: { request: RequestDetail; open: Dialogs; setOpen: (d: Dialogs) => void }) {
  const { submit, reject, cancel } = useRequestMutations();
  const [comment, setComment] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    setComment('');
    setError(null);
    submit.reset();
    reject.reset();
    cancel.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const run = (m: typeof submit, body: object | undefined, done: string) =>
    m.mutate(
      { id: r.id, body },
      {
        onSuccess: () => {
          toast.success(done);
          setOpen(null);
        },
        onError: (e) => setError(fieldErrors(e).comment ?? errorMessage(e)),
      },
    );

  return (
    <>
      <ConfirmDialog
        open={open === 'submit'}
        onOpenChange={(o) => !o && setOpen(null)}
        title={`Submit ${r.requestNumber}?`}
        description="The request goes to the approvers and can no longer be edited. It can still be cancelled until it is fulfilled."
        confirmLabel="Submit for approval"
        loading={submit.isPending}
        onConfirm={() => run(submit, undefined, `${r.requestNumber} submitted for approval.`)}
      >
        <FormError message={error} />
      </ConfirmDialog>
      <ConfirmDialog
        open={open === 'cancel'}
        onOpenChange={(o) => !o && setOpen(null)}
        title={`Cancel ${r.requestNumber}?`}
        description="A cancelled request cannot be reopened. The department can create a new one."
        confirmLabel="Cancel request"
        destructive
        loading={cancel.isPending}
        onConfirm={() => run(cancel, { comment: comment.trim() || null }, `${r.requestNumber} cancelled.`)}
      >
        <FormError message={error} />
        <FormField label="Reason (optional)" htmlFor="cancel-comment">
          <Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
        </FormField>
      </ConfirmDialog>
      <ConfirmDialog
        open={open === 'reject'}
        onOpenChange={(o) => !o && setOpen(null)}
        title={`Reject ${r.requestNumber}?`}
        description="The requesting department is notified with your reason."
        confirmLabel="Reject request"
        destructive
        loading={reject.isPending}
        onConfirm={() => {
          if (!comment.trim()) return setError('Give the reason for rejecting the request');
          run(reject, { comment: comment.trim() }, `${r.requestNumber} rejected.`);
        }}
      >
        <FormField label="Reason" htmlFor="reject-comment" required error={error ?? undefined}>
          <Textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
        </FormField>
      </ConfirmDialog>
    </>
  );
}

// ─────────────────────────── Approve ───────────────────────────

function ApproveDialog({ request: r, onClose }: { request: RequestDetail; onClose: () => void }) {
  const { approve } = useRequestMutations();
  const [qty, setQty] = React.useState<Record<number, string>>(() => Object.fromEntries(r.items.map((i) => [i.id, String(i.quantityRequested)])));
  const [comment, setComment] = React.useState('');
  const [local, setLocal] = React.useState<Record<string, string>>({});
  const server = fieldErrors(approve.error);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    for (const i of r.items) {
      const v = qty[i.id]?.trim() ?? '';
      if (!/^\d+$/.test(v)) errs[`items.${i.id}`] = 'Enter a whole number';
      else if (Number(v) > i.quantityRequested) errs[`items.${i.id}`] = `Cannot exceed the requested ${i.quantityRequested}`;
    }
    setLocal(errs);
    if (Object.keys(errs).length) return;
    approve.mutate(
      { id: r.id, body: { items: r.items.map((i) => ({ id: i.id, quantityApproved: Number(qty[i.id]) })), comment: comment.trim() || null } },
      {
        onSuccess: (res) => {
          toast.success(`${res.requestNumber} approved. The store has been notified.`);
          onClose();
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !approve.isPending && onClose()}>
      <DialogContent className="max-w-2xl">
        <form onSubmit={onSubmit} noValidate className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>Approve {r.requestNumber}</DialogTitle>
            <DialogDescription>Approve the full quantity, a smaller one, or 0 to decline a line.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {approve.error && !Object.keys(server).length ? <FormError message={errorBanner(approve.error)} /> : null}
            <ul className="space-y-3">
              {r.items.map((i) => {
                const l = itemLabel(i);
                const key = `items.${i.id}`;
                return (
                  <li key={i.id} className="grid items-start gap-2 sm:grid-cols-[minmax(0,1fr)_160px]">
                    <div className="min-w-0 pt-1">
                      <p className="truncate font-medium">{l.title}</p>
                      <p className="text-caption text-muted-foreground">
                        Requested {i.quantityRequested} {l.unit}
                        {i.stockItem ? ` · ${i.stockItem.quantity} in store` : ''}
                      </p>
                    </div>
                    <FormField label={`Approved quantity for ${l.title}`} htmlFor={`approve-${i.id}`} error={local[key] ?? server[key]}>
                      <Input inputMode="numeric" className="tabular-nums" value={qty[i.id] ?? ''} onChange={(e) => setQty((q) => ({ ...q, [i.id]: e.target.value }))} />
                    </FormField>
                  </li>
                );
              })}
            </ul>
            <FormField label="Comment (optional)" htmlFor="approve-comment">
              <Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={approve.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={approve.isPending}>
              <CheckCheck /> Approve request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────── Fulfil ───────────────────────────

function FulfillDialog({ request: r, onClose }: { request: RequestDetail; onClose: () => void }) {
  const { fulfill } = useRequestMutations();
  const open = r.items.filter((i) => remainingOf(i) > 0);
  const [stockQty, setStockQty] = React.useState<Record<number, string>>(() =>
    Object.fromEntries(open.filter((i) => i.itemType === 'STOCK').map((i) => [i.id, String(Math.min(remainingOf(i), i.stockItem?.quantity ?? 0))])),
  );
  const [picked, setPicked] = React.useState<Record<number, number[]>>({});
  const [staff, setStaff] = React.useState<Record<number, string>>({});
  const [remarks, setRemarks] = React.useState('');
  const [local, setLocal] = React.useState<Record<string, string>>({});
  const server = fieldErrors(fulfill.error);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const stock: { requestItemId: number; quantity: number }[] = [];
    const assets: { requestItemId: number; assetIds: number[]; staffId: number | null }[] = [];
    for (const i of open) {
      const key = `items.${i.id}`;
      if (i.itemType === 'STOCK') {
        const v = stockQty[i.id]?.trim() || '0';
        if (!/^\d+$/.test(v)) errs[key] = 'Enter a whole number';
        else if (Number(v) > remainingOf(i)) errs[key] = `Only ${remainingOf(i)} remain to be fulfilled`;
        else if (Number(v) > 0) stock.push({ requestItemId: i.id, quantity: Number(v) });
      } else if (picked[i.id]?.length) {
        assets.push({ requestItemId: i.id, assetIds: picked[i.id]!, staffId: staff[i.id] ? Number(staff[i.id]) : null });
      }
    }
    if (!Object.keys(errs).length && stock.length + assets.length === 0) errs.form = 'Enter a quantity or choose property for at least one line.';
    setLocal(errs);
    if (Object.keys(errs).length) return;
    fulfill.mutate(
      { id: r.id, body: { stock, assets, remarks: remarks.trim() || null } },
      {
        onSuccess: (res) => {
          toast.success(res.status === 'FULFILLED' ? `${res.requestNumber} fully fulfilled.` : `${res.requestNumber} partially fulfilled.`);
          onClose();
        },
      },
    );
  };

  const banner = local.form ?? (fulfill.error ? (server.quantity ?? (Object.keys(server).length ? null : errorBanner(fulfill.error))) : null);

  return (
    <Dialog open onOpenChange={(o) => !o && !fulfill.isPending && onClose()}>
      <DialogContent className="max-w-2xl">
        <form onSubmit={onSubmit} noValidate className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>Fulfil {r.requestNumber}</DialogTitle>
            <DialogDescription>
              Supplies are taken out of stock to {r.department.name}. Property is issued from what the department already holds as available.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <FormError message={banner} />
            <ul className="space-y-4">
              {open.map((i) => {
                const l = itemLabel(i);
                const key = `items.${i.id}`;
                return (
                  <li key={i.id} className="rounded-lg border border-border p-3">
                    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-medium">{l.title}</p>
                      <p className="text-caption text-muted-foreground">
                        {remainingOf(i)} of {i.quantityApproved} still to fulfil{i.stockItem ? ` · ${i.stockItem.quantity} ${l.unit} in store` : ''}
                      </p>
                    </div>
                    {i.itemType === 'STOCK' ? (
                      <FormField label={`Quantity to issue (${l.unit})`} htmlFor={`fulfil-${i.id}`} error={local[key] ?? server[key]} className="sm:max-w-56">
                        <Input inputMode="numeric" className="tabular-nums" value={stockQty[i.id] ?? ''} onChange={(e) => setStockQty((q) => ({ ...q, [i.id]: e.target.value }))} />
                      </FormField>
                    ) : (
                      <AssetPicker
                        request={r}
                        item={i}
                        value={picked[i.id] ?? []}
                        onChange={(ids) => setPicked((p) => ({ ...p, [i.id]: ids }))}
                        staff={staff[i.id] ?? ''}
                        onStaffChange={(s) => setStaff((p) => ({ ...p, [i.id]: s }))}
                        error={local[key] ?? server[key]}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
            <FormField label="Remarks (optional)" htmlFor="fulfil-remarks">
              <Input value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={fulfill.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={fulfill.isPending}>
              <PackageCheck /> Record fulfilment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AssetPicker({
  request,
  item,
  value,
  onChange,
  staff,
  onStaffChange,
  error,
}: {
  request: RequestDetail;
  item: RequestItem;
  value: number[];
  onChange: (ids: number[]) => void;
  staff: string;
  onStaffChange: (s: string) => void;
  error?: string;
}) {
  const { data, isLoading, error: loadError } = useAssetCandidates(request.id, item.id, true);
  const max = remainingOf(item);
  const toggle = (id: number, on: boolean) => onChange(on ? [...value, id].slice(0, max) : value.filter((v) => v !== id));

  if (isLoading) return <p className="text-label text-muted-foreground">Loading available property…</p>;
  if (loadError) return <FormError message={errorMessage(loadError)} />;
  if (!data?.length) {
    return (
      <p className="rounded-lg bg-muted px-3 py-2 text-label text-muted-foreground">
        {request.department.name} holds no available property in {item.category?.name ?? 'this category'}. Register it for the department (or transfer it in) first.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <fieldset>
        <legend className="mb-1.5 text-label font-medium">
          Choose up to {max} {max === 1 ? 'item' : 'items'} ({value.length} chosen)
        </legend>
        <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border p-1">
          {data.map((a) => {
            const checked = value.includes(a.id);
            const id = `pick-${item.id}-${a.id}`;
            return (
              <li key={a.id}>
                <label htmlFor={id} className={cn('flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 hover:bg-accent', checked && 'bg-primary-soft')}>
                  <Checkbox id={id} checked={checked} disabled={!checked && value.length >= max} onCheckedChange={(c) => toggle(a.id, c === true)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-label font-medium">{a.name}</span>
                    <span className="block truncate text-caption text-muted-foreground">
                      <span className="font-mono">{a.assetCode}</span>
                      {[a.brand, a.model, a.location?.name].filter(Boolean).length ? ` · ${[a.brand, a.model, a.location?.name].filter(Boolean).join(' · ')}` : ''}
                    </span>
                  </span>
                  <StatusBadge value={a.condition} />
                </label>
              </li>
            );
          })}
        </ul>
        {error && <p className="mt-1 text-caption text-danger">{error}</p>}
      </fieldset>
      <FormField label="Custodian (optional)" htmlFor={`staff-${item.id}`} hint="Leave empty to issue to the department itself." className="sm:max-w-80">
        <SelectField value={staff} onChange={onStaffChange} resource="staff" resourceParams={{ departmentId: request.departmentId }} allowNone noneLabel="The department" placeholder="The department" />
      </FormField>
    </div>
  );
}
