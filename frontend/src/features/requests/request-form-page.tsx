import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Controller, useFieldArray, useForm, type UseFormReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Boxes, Package, Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { FormError, FormField } from '@/components/common/form-field';
import { SelectField } from '@/components/common/select-field';
import { EmptyState, ErrorState, PageSpinner, errorMessage } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { useAuth } from '@/features/auth/api';
import { useStockOptions } from '@/features/stock/api';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useRequest, useRequestMutations, type RequestDetail } from './api';

const line = z
  .object({
    itemType: z.enum(['STOCK', 'ASSET']),
    stockItemId: z.string(),
    categoryId: z.string(),
    description: z.string().trim().max(200, 'At most 200 characters'),
    quantityRequested: z.string().trim().min(1, 'Enter a quantity').regex(/^\d{1,6}$/, 'Use a whole number'),
    remarks: z.string().trim().max(255, 'At most 255 characters'),
  })
  .superRefine((l, ctx) => {
    if (l.itemType === 'STOCK' && !l.stockItemId) ctx.addIssue({ code: 'custom', path: ['stockItemId'], message: 'Choose a stock item' });
    if (l.itemType === 'ASSET') {
      if (!l.categoryId) ctx.addIssue({ code: 'custom', path: ['categoryId'], message: 'Choose a property category' });
      if (!l.description) ctx.addIssue({ code: 'custom', path: ['description'], message: 'Describe what is needed' });
    }
    const q = Number(l.quantityRequested);
    if (/^\d+$/.test(l.quantityRequested) && q < 1) ctx.addIssue({ code: 'custom', path: ['quantityRequested'], message: 'At least 1' });
    if (l.itemType === 'ASSET' && q > 500) ctx.addIssue({ code: 'custom', path: ['quantityRequested'], message: 'At most 500' });
  });

const schema = z.object({
  purpose: z.string().trim().min(1, 'Explain what the items are needed for').max(2000),
  items: z.array(line).min(1, 'Add at least one item').max(30, 'At most 30 items per request'),
});
type Values = z.infer<typeof schema>;
type Line = Values['items'][number];

const blank = (itemType: Line['itemType']): Line => ({ itemType, stockItemId: '', categoryId: '', description: '', quantityRequested: '1', remarks: '' });

function toValues(r?: RequestDetail): Values {
  if (!r) return { purpose: '', items: [blank('STOCK')] };
  return {
    purpose: r.purpose,
    items: r.items.map((i) => ({
      itemType: i.itemType,
      stockItemId: i.stockItemId ? String(i.stockItemId) : '',
      categoryId: i.categoryId ? String(i.categoryId) : '',
      description: i.itemType === 'ASSET' ? i.description : '',
      quantityRequested: String(i.quantityRequested),
      remarks: i.remarks ?? '',
    })),
  };
}

export function RequestCreatePage() {
  const { user } = useAuth();
  if (!user?.department) {
    return (
      <EmptyState
        title="No department on your account"
        description="Requests are made on behalf of a department. Ask an administrator to link your account to one."
        className="min-h-[40vh]"
      />
    );
  }
  return <RequestForm />;
}

export function RequestEditPage() {
  const id = Number(useParams().id);
  const { data, isLoading, error, refetch } = useRequest(id);
  if (isLoading) return <PageSpinner />;
  if (error || !data) return <ErrorState error={error ?? new Error('Request not found.')} onRetry={() => void refetch()} />;
  if (!data.actions.includes('edit')) {
    return (
      <EmptyState
        title="This request can no longer be edited"
        description="Only draft requests of your own department can be changed."
        action={
          <Button asChild variant="outline" size="sm">
            <Link to={`/requests/${data.id}`}>Open request</Link>
          </Button>
        }
        className="min-h-[40vh]"
      />
    );
  }
  return <RequestForm request={data} />;
}

function RequestForm({ request }: { request?: RequestDetail }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { create, update } = useRequestMutations();
  const mutation = request ? update : create;
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(request) });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'items' });
  const { errors } = form.formState;
  const [intent, setIntent] = React.useState<'draft' | 'submit'>('submit');

  const save = (submit: boolean) =>
    form.handleSubmit((v) => {
      setIntent(submit ? 'submit' : 'draft');
      const body = {
        purpose: v.purpose,
        submit,
        items: v.items.map((l) =>
          l.itemType === 'STOCK'
            ? { itemType: 'STOCK', stockItemId: Number(l.stockItemId), quantityRequested: Number(l.quantityRequested), remarks: l.remarks || null }
            : { itemType: 'ASSET', categoryId: Number(l.categoryId), description: l.description, quantityRequested: Number(l.quantityRequested), remarks: l.remarks || null },
        ),
      };
      const opts = {
        onSuccess: (r: RequestDetail) => {
          toast.success(submit ? `${r.requestNumber} submitted for approval.` : `${r.requestNumber} saved as a draft.`);
          navigate(`/requests/${r.id}`);
        },
        onError: (e: Error) => {
          if (e instanceof ApiError) for (const [k, m] of Object.entries(e.fields)) form.setError(k as never, { message: m });
        },
      };
      if (request) update.mutate({ id: request.id, body }, opts);
      else create.mutate(body, opts);
    });

  const formError = mutation.error && !(mutation.error instanceof ApiError && Object.keys(mutation.error.fields).length) ? errorMessage(mutation.error) : null;
  const title = request ? `Edit ${request.requestNumber}` : 'New property request';

  return (
    <>
      <PageHeader
        title={title}
        description={`On behalf of ${user?.department?.name ?? 'your department'}. Drafts stay private to your department until submitted.`}
        breadcrumbs={[
          { label: 'Dashboard', to: '/' },
          { label: 'Property requests', to: '/requests' },
          ...(request ? [{ label: request.requestNumber, to: `/requests/${request.id}` }] : []),
          { label: request ? 'Edit' : 'New request' },
        ]}
      />
      <form onSubmit={save(true)} noValidate className="space-y-5">
        <FormError message={formError} />
        <Card>
          <CardHeader>
            <CardTitle>Purpose</CardTitle>
          </CardHeader>
          <CardContent>
            <FormField label="What are the items needed for?" htmlFor="purpose" error={errors.purpose?.message} required>
              <Textarea rows={3} placeholder="e.g. Practical sessions for Level III ICT trainees, second semester" {...form.register('purpose')} />
            </FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3">
            <div>
              <CardTitle>Items</CardTitle>
              <CardDescription>Consumable supplies from the store, or fixed property such as equipment and furniture.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {errors.items?.root?.message || errors.items?.message ? <FormError message={errors.items.root?.message ?? errors.items.message} /> : null}
            <ol className="space-y-3" aria-label="Requested items">
              {fields.map((f, i) => (
                <LineEditor key={f.id} form={form} index={i} onRemove={fields.length > 1 ? () => remove(i) : undefined} />
              ))}
            </ol>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => append(blank('STOCK'))} disabled={fields.length >= 30}>
                <Plus /> Add supply item
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => append(blank('ASSET'))} disabled={fields.length >= 30}>
                <Plus /> Add property item
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" asChild>
            <Link to={request ? `/requests/${request.id}` : '/requests'}>Cancel</Link>
          </Button>
          <Button type="button" variant="outline" onClick={save(false)} loading={mutation.isPending && intent === 'draft'} disabled={mutation.isPending}>
            Save as draft
          </Button>
          <Button type="submit" loading={mutation.isPending && intent === 'submit'} disabled={mutation.isPending}>
            Submit for approval
          </Button>
        </div>
      </form>
    </>
  );
}

function LineEditor({ form, index: i, onRemove }: { form: UseFormReturn<Values>; index: number; onRemove?: () => void }) {
  const type = form.watch(`items.${i}.itemType`);
  const stockId = form.watch(`items.${i}.stockItemId`);
  const options = useStockOptions(type === 'STOCK');
  const chosen = options.data?.find((o) => String(o.id) === stockId);
  const err = form.formState.errors.items?.[i];
  const isStock = type === 'STOCK';
  const Icon = isStock ? Boxes : Package;

  return (
    <li className="rounded-lg border border-border p-3 sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-label font-medium">
          <Icon className="size-4 text-muted-foreground" aria-hidden />
          Item {i + 1} · {isStock ? 'Supply from store' : 'Fixed property'}
        </p>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              form.setValue(`items.${i}.itemType`, isStock ? 'ASSET' : 'STOCK');
              form.clearErrors(`items.${i}`);
            }}
          >
            Switch to {isStock ? 'property' : 'supply'}
          </Button>
          {onRemove && (
            <Button type="button" variant="ghost" size="icon-sm" onClick={onRemove} aria-label={`Remove item ${i + 1}`}>
              <Trash2 />
            </Button>
          )}
        </div>
      </div>
      <div className={cn('grid gap-3', 'sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]')}>
        {isStock ? (
          <FormField label="Stock item" htmlFor={`items-${i}-stockItemId`} error={err?.stockItemId?.message} required>
            <Controller
              control={form.control}
              name={`items.${i}.stockItemId`}
              render={({ field }) => (
                <SelectField
                  value={field.value}
                  onChange={field.onChange}
                  placeholder={options.isLoading ? 'Loading…' : 'Choose a stock item'}
                  options={(options.data ?? []).map((o) => ({ value: String(o.id), label: o.label }))}
                />
              )}
            />
          </FormField>
        ) : (
          <FormField label="Property category" htmlFor={`items-${i}-categoryId`} error={err?.categoryId?.message} required>
            <Controller
              control={form.control}
              name={`items.${i}.categoryId`}
              render={({ field }) => <SelectField value={field.value} onChange={field.onChange} resource="categories" resourceParams={{ kind: 'ASSET' }} placeholder="Choose a category" />}
            />
          </FormField>
        )}
        <FormField
          label={chosen ? `Quantity (${chosen.unit})` : 'Quantity'}
          htmlFor={`items-${i}-quantityRequested`}
          error={err?.quantityRequested?.message}
          hint={chosen ? `${chosen.quantity} ${chosen.unit} in store now` : undefined}
          required
        >
          <Input inputMode="numeric" className="tabular-nums" autoComplete="off" {...form.register(`items.${i}.quantityRequested`)} />
        </FormField>
        {!isStock && (
          <FormField label="Description" htmlFor={`items-${i}-description`} error={err?.description?.message} required className="sm:col-span-2">
            <Input placeholder="e.g. Desktop computer, Core i5, 8 GB RAM" autoComplete="off" {...form.register(`items.${i}.description`)} />
          </FormField>
        )}
        <FormField label="Remarks" htmlFor={`items-${i}-remarks`} error={err?.remarks?.message} className="sm:col-span-2">
          <Input autoComplete="off" {...form.register(`items.${i}.remarks`)} />
        </FormField>
      </div>
    </li>
  );
}
