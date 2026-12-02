import * as React from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { FormError, FormField } from '@/components/common/form-field';
import { SelectField } from '@/components/common/select-field';
import { errorMessage } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { useAuth } from '@/features/auth/api';
import { ApiError } from '@/lib/api';
import { useStockMutations, useStockOptions, TYPE_LABELS, type StockItem, type StockTransaction, type StockTransactionType } from './api';

const whole = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `Enter the ${label}`)
    .regex(/^\d{1,7}$/, 'Use a whole number');
const money = z
  .string()
  .trim()
  .refine((v) => v === '' || /^\d{1,12}(\.\d{1,2})?$/.test(v), 'Enter an amount in birr, e.g. 520 or 520.50');

function applyServerErrors(form: { setError: (name: never, e: { message: string }) => void }, e: unknown) {
  if (e instanceof ApiError) for (const [k, m] of Object.entries(e.fields)) form.setError(k as never, { message: m });
}
const formErrorOf = (e: unknown) => (e && !(e instanceof ApiError && Object.keys(e.fields).length) ? errorMessage(e) : null);

// ─────────────────────────── Stock item (create / edit) ───────────────────────────

const itemSchema = z.object({
  name: z.string().trim().min(1, 'Item name is required').max(160),
  categoryId: z.string().min(1, 'Choose a stock category'),
  unit: z.string().trim().min(1, 'Unit of measurement is required').max(30),
  minimumQuantity: whole('minimum stock level'),
  unitCost: money,
  supplierId: z.string(),
  locationId: z.string(),
  description: z.string().trim().max(2000),
  openingQuantity: z.string().trim().regex(/^\d{0,7}$/, 'Use a whole number'),
});
type ItemValues = z.infer<typeof itemSchema>;

export function StockItemDialog({ item, open, onOpenChange }: { item: StockItem | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const editing = Boolean(item);
  const { create, update } = useStockMutations();
  const mutation = editing ? update : create;
  const values: ItemValues = {
    name: item?.name ?? '',
    categoryId: item ? String(item.categoryId) : '',
    unit: item?.unit ?? '',
    minimumQuantity: String(item?.minimumQuantity ?? 0),
    unitCost: item ? String(Number(item.unitCost)) : '',
    supplierId: item?.supplierId ? String(item.supplierId) : '',
    locationId: item?.locationId ? String(item.locationId) : '',
    description: item?.description ?? '',
    openingQuantity: '0',
  };
  const form = useForm<ItemValues>({ resolver: zodResolver(itemSchema), values });
  const { errors } = form.formState;

  React.useEffect(() => {
    if (!open) {
      form.clearErrors();
      create.reset();
      update.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onSubmit = form.handleSubmit((v) => {
    const body = {
      name: v.name,
      categoryId: Number(v.categoryId),
      unit: v.unit,
      minimumQuantity: Number(v.minimumQuantity),
      unitCost: v.unitCost === '' ? 0 : Number(v.unitCost),
      supplierId: v.supplierId ? Number(v.supplierId) : null,
      locationId: v.locationId ? Number(v.locationId) : null,
      description: v.description || null,
      ...(editing ? {} : { openingQuantity: Number(v.openingQuantity || 0) }),
    };
    const done = {
      onSuccess: (saved: StockItem) => {
        toast.success(editing ? `${saved.itemCode} updated.` : `Created ${saved.itemCode}.`);
        onOpenChange(false);
      },
      onError: (e: Error) => applyServerErrors(form, e),
    };
    if (item) update.mutate({ id: item.id, body }, done);
    else create.mutate(body, done);
  });

  const select = (name: keyof ItemValues, props: Omit<React.ComponentProps<typeof SelectField>, 'value' | 'onChange'>) => (
    <Controller control={form.control} name={name} render={({ field }) => <SelectField value={field.value} onChange={field.onChange} {...props} />} />
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-2xl">
        <form onSubmit={onSubmit} noValidate className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>{item ? `Edit ${item.itemCode}` : 'Add stock item'}</DialogTitle>
            <DialogDescription>
              {editing ? 'The balance changes only through stock-in, stock-out and adjustments.' : 'The item code is generated automatically. Fields marked * are required.'}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4 sm:grid-cols-2">
            {formErrorOf(mutation.error) && (
              <div className="sm:col-span-2">
                <FormError message={formErrorOf(mutation.error)} />
              </div>
            )}
            <FormField label="Item name" htmlFor="stock-name" error={errors.name?.message} required className="sm:col-span-2">
              <Input placeholder="A4 Photocopy Paper (80 gsm)" autoComplete="off" {...form.register('name')} />
            </FormField>
            <FormField label="Category" htmlFor="stock-categoryId" error={errors.categoryId?.message} required>
              {select('categoryId', { resource: 'categories', resourceParams: { kind: 'STOCK' }, placeholder: 'Choose a category' })}
            </FormField>
            <FormField label="Unit of measurement" htmlFor="stock-unit" error={errors.unit?.message} required hint="e.g. Piece, Ream, Box of 50, Litre">
              <Input autoComplete="off" {...form.register('unit')} />
            </FormField>
            <FormField label="Minimum stock level" htmlFor="stock-minimumQuantity" error={errors.minimumQuantity?.message} required hint="A low-stock alert is raised at or below this level.">
              <Input inputMode="numeric" className="tabular-nums" {...form.register('minimumQuantity')} />
            </FormField>
            <FormField label="Unit cost (ETB)" htmlFor="stock-unitCost" error={errors.unitCost?.message}>
              <Input inputMode="decimal" placeholder="0.00" className="tabular-nums" {...form.register('unitCost')} />
            </FormField>
            {!editing && (
              <FormField label="Opening quantity" htmlFor="stock-openingQuantity" error={errors.openingQuantity?.message} hint="Recorded as the first stock-in.">
                <Input inputMode="numeric" className="tabular-nums" {...form.register('openingQuantity')} />
              </FormField>
            )}
            <FormField label="Supplier" htmlFor="stock-supplierId" error={errors.supplierId?.message}>
              {select('supplierId', { resource: 'suppliers', allowNone: true, noneLabel: 'Not recorded', placeholder: 'Not recorded' })}
            </FormField>
            <FormField label="Store location" htmlFor="stock-locationId" error={errors.locationId?.message}>
              {select('locationId', { resource: 'locations', allowNone: true, noneLabel: 'Not set', placeholder: 'Not set' })}
            </FormField>
            <FormField label="Description" htmlFor="stock-description" error={errors.description?.message} className="sm:col-span-2">
              <Textarea rows={3} {...form.register('description')} />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              {editing ? 'Save changes' : 'Add stock item'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────── Transactions ───────────────────────────

const txSchema = z
  .object({
    stockItemId: z.string().min(1, 'Choose a stock item'),
    type: z.enum(['STOCK_IN', 'STOCK_OUT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT']),
    quantity: whole('quantity').refine((v) => Number(v) > 0, 'Must be at least 1'),
    unitCost: money,
    departmentId: z.string(),
    reference: z.string().trim().max(120),
    remarks: z.string().trim().max(255),
  })
  .superRefine((v, ctx) => {
    if (v.type === 'STOCK_OUT' && !v.departmentId) ctx.addIssue({ code: 'custom', path: ['departmentId'], message: 'Choose the department receiving the items' });
    if (v.type.startsWith('ADJUSTMENT') && !v.remarks) ctx.addIssue({ code: 'custom', path: ['remarks'], message: 'Give the reason for the adjustment' });
  });
type TxValues = z.infer<typeof txSchema>;

/**
 * Records one ledger movement. `types` limits the movement kinds offered (e.g. only
 * stock-out on the stock-out page); `item` fixes the item when opened from an item.
 */
export function TransactionForm({
  types,
  item,
  onDone,
  onCancel,
  submitLabel,
}: {
  types: StockTransactionType[];
  item?: StockItem;
  onDone?: (t: StockTransaction) => void;
  onCancel?: () => void;
  submitLabel?: string;
}) {
  const { can } = useAuth();
  const allowed = types.filter((t) => (t.startsWith('ADJUSTMENT') ? can('stock.adjust') : can('stock.transact')));
  const { transact } = useStockMutations();
  const options = useStockOptions(!item);
  const form = useForm<TxValues>({
    resolver: zodResolver(txSchema),
    defaultValues: { stockItemId: item ? String(item.id) : '', type: allowed[0] ?? types[0], quantity: '', unitCost: '', departmentId: '', reference: '', remarks: '' },
  });
  const { errors } = form.formState;
  const type = form.watch('type');
  const chosenId = form.watch('stockItemId');
  const chosen = item ?? options.data?.find((o) => String(o.id) === chosenId);
  const removing = type === 'STOCK_OUT' || type === 'ADJUSTMENT_OUT';

  const onSubmit = form.handleSubmit((v) => {
    transact.mutate(
      {
        stockItemId: Number(v.stockItemId),
        type: v.type,
        quantity: Number(v.quantity),
        ...(v.type === 'STOCK_IN' && v.unitCost ? { unitCost: Number(v.unitCost) } : {}),
        ...(v.type === 'STOCK_OUT' ? { departmentId: Number(v.departmentId) } : {}),
        reference: v.reference || null,
        remarks: v.remarks || null,
      },
      {
        onSuccess: (t) => {
          toast.success(`${TYPE_LABELS[t.type]} ${t.transactionNumber} recorded. New balance: ${t.balanceAfter} ${t.stockItem.unit}.`);
          form.reset({ ...form.getValues(), quantity: '', unitCost: '', reference: '', remarks: '' });
          onDone?.(t);
        },
        onError: (e) => applyServerErrors(form, e),
      },
    );
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      {formErrorOf(transact.error) && (
        <div className="sm:col-span-2">
          <FormError message={formErrorOf(transact.error)} />
        </div>
      )}
      {!item && (
        <FormField label="Stock item" htmlFor="tx-stockItemId" error={errors.stockItemId?.message} required className="sm:col-span-2">
          <Controller
            control={form.control}
            name="stockItemId"
            render={({ field }) => (
              <SelectField
                value={field.value}
                onChange={field.onChange}
                placeholder={options.isLoading ? 'Loading…' : 'Choose a stock item'}
                options={(options.data ?? []).map((o) => ({ value: String(o.id), label: `${o.name} (${o.itemCode}) — ${o.quantity} ${o.unit}` }))}
              />
            )}
          />
        </FormField>
      )}
      {allowed.length > 1 && (
        <FormField label="Movement" htmlFor="tx-type" error={errors.type?.message} required className="sm:col-span-2">
          <Controller
            control={form.control}
            name="type"
            render={({ field }) => (
              <SelectField value={field.value} onChange={field.onChange} options={allowed.map((t) => ({ value: t, label: TYPE_LABELS[t] }))} />
            )}
          />
        </FormField>
      )}
      <FormField
        label="Quantity"
        htmlFor="tx-quantity"
        error={errors.quantity?.message}
        required
        hint={chosen ? `Current balance: ${chosen.quantity} ${chosen.unit}${removing ? '' : ''}` : undefined}
      >
        <Input inputMode="numeric" className="tabular-nums" autoComplete="off" {...form.register('quantity')} />
      </FormField>
      {type === 'STOCK_IN' && (
        <FormField label="Unit cost (ETB)" htmlFor="tx-unitCost" error={errors.unitCost?.message} hint="Updates the item’s unit cost.">
          <Input inputMode="decimal" placeholder="0.00" className="tabular-nums" {...form.register('unitCost')} />
        </FormField>
      )}
      {type === 'STOCK_OUT' && (
        <FormField label="Issued to department" htmlFor="tx-departmentId" error={errors.departmentId?.message} required>
          <Controller
            control={form.control}
            name="departmentId"
            render={({ field }) => <SelectField value={field.value} onChange={field.onChange} resource="departments" placeholder="Choose a department" />}
          />
        </FormField>
      )}
      <FormField
        label="Reference"
        htmlFor="tx-reference"
        error={errors.reference?.message}
        hint={type === 'STOCK_IN' ? 'Purchase order, delivery note or invoice number' : 'Request or voucher number'}
        className={type.startsWith('ADJUSTMENT') ? 'sm:col-span-2' : undefined}
      >
        <Input autoComplete="off" {...form.register('reference')} />
      </FormField>
      <FormField
        label={type.startsWith('ADJUSTMENT') ? 'Reason' : 'Remarks'}
        htmlFor="tx-remarks"
        error={errors.remarks?.message}
        required={type.startsWith('ADJUSTMENT')}
        className="sm:col-span-2"
      >
        <Textarea rows={2} placeholder={type.startsWith('ADJUSTMENT') ? 'e.g. Physical count correction, damaged in storage, expired' : undefined} {...form.register('remarks')} />
      </FormField>
      <div className="flex flex-col-reverse gap-2 sm:col-span-2 sm:flex-row sm:justify-end">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={transact.isPending}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={transact.isPending}>
          {submitLabel ?? `Record ${TYPE_LABELS[type].toLowerCase()}`}
        </Button>
      </div>
    </form>
  );
}

export function TransactionDialog({
  item,
  types,
  open,
  onOpenChange,
}: {
  item: StockItem | null;
  types: StockTransactionType[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const title = types.length === 1 ? TYPE_LABELS[types[0]!] : 'Adjust stock';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {title}
            {item ? ` — ${item.name}` : ''}
          </DialogTitle>
          <DialogDescription>
            {item ? `${item.itemCode} · balance ${item.quantity} ${item.unit}. ` : ''}Every movement is recorded in the stock ledger and cannot be edited.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {item && open && <TransactionForm key={`${item.id}-${types.join()}`} item={item} types={types} onDone={() => onOpenChange(false)} onCancel={() => onOpenChange(false)} />}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
