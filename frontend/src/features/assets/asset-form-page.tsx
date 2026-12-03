import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { ImagePlus, X } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { FormError, FormField } from '@/components/common/form-field';
import { SelectField } from '@/components/common/select-field';
import { ErrorState, PageSpinner, errorMessage } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { useAuth } from '@/features/auth/api';
import { ApiError } from '@/lib/api';
import { useAsset, useAssetMutations, type AssetDetail } from './api';
import { CONDITION_OPTIONS, MAX_PHOTO_MB, PHOTO_TYPES, photoProblem } from './shared';

const today = () => new Date().toISOString().slice(0, 10);
const optional = (max: number) => z.string().trim().max(max, `At most ${max} characters`);

const schema = z
  .object({
    name: z.string().trim().min(1, 'Property name is required').max(160, 'At most 160 characters'),
    categoryId: z.string().min(1, 'Choose a category'),
    departmentId: z.string().min(1, 'Choose a department'),
    locationId: z.string(),
    supplierId: z.string(),
    brand: optional(80),
    model: optional(80),
    serialNumber: optional(100),
    acquisitionDate: z.string().refine((v) => !v || v <= today(), 'Acquisition date cannot be in the future'),
    acquisitionPrice: z
      .string()
      .trim()
      .refine((v) => v === '' || /^\d{1,12}(\.\d{1,2})?$/.test(v), 'Enter an amount in birr, e.g. 58500 or 58500.50'),
    warrantyExpiry: z.string(),
    condition: z.string().min(1, 'Choose the condition'),
    description: optional(2000),
    notes: optional(2000),
  })
  .refine((v) => !v.warrantyExpiry || !v.acquisitionDate || v.warrantyExpiry >= v.acquisitionDate, {
    path: ['warrantyExpiry'],
    message: 'Warranty cannot expire before the acquisition date',
  });

type FormValues = z.infer<typeof schema>;

function toValues(a?: AssetDetail, departmentId?: number | null): FormValues {
  const s = (v: string | number | null | undefined) => (v == null ? '' : String(v));
  return {
    name: s(a?.name),
    categoryId: s(a?.categoryId),
    departmentId: s(a?.departmentId ?? departmentId),
    locationId: s(a?.locationId),
    supplierId: s(a?.supplierId),
    brand: s(a?.brand),
    model: s(a?.model),
    serialNumber: s(a?.serialNumber),
    acquisitionDate: a?.acquisitionDate?.slice(0, 10) ?? '',
    acquisitionPrice: a ? String(Number(a.acquisitionPrice)) : '',
    warrantyExpiry: a?.warrantyExpiry?.slice(0, 10) ?? '',
    condition: a?.condition ?? 'NEW',
    description: s(a?.description),
    notes: s(a?.notes),
  };
}

/** Converts form strings to the API shape: blanks become null, ids become numbers. */
function toBody(v: FormValues, editing: boolean) {
  const nullable = (x: string) => (x === '' ? null : x);
  const id = (x: string) => (x === '' ? null : Number(x));
  return {
    name: v.name,
    categoryId: Number(v.categoryId),
    ...(editing ? {} : { departmentId: Number(v.departmentId) }),
    locationId: id(v.locationId),
    supplierId: id(v.supplierId),
    brand: nullable(v.brand),
    model: nullable(v.model),
    serialNumber: nullable(v.serialNumber),
    acquisitionDate: nullable(v.acquisitionDate),
    acquisitionPrice: v.acquisitionPrice === '' ? 0 : Number(v.acquisitionPrice),
    warrantyExpiry: nullable(v.warrantyExpiry),
    condition: v.condition,
    description: nullable(v.description),
    notes: nullable(v.notes),
  };
}

export function AssetCreatePage() {
  return <AssetForm />;
}

export function AssetEditPage() {
  const id = Number(useParams().id);
  const { data, isLoading, error, refetch } = useAsset(id);
  if (isLoading) return <PageSpinner />;
  if (error || !data) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (data.isArchived || data.status === 'DISPOSED') {
    return (
      <ErrorState
        error={new Error(data.isArchived ? 'Archived properties cannot be edited. Restore the property first.' : 'Disposed properties cannot be edited.')}
      />
    );
  }
  return <AssetForm asset={data} />;
}

function AssetForm({ asset }: { asset?: AssetDetail }) {
  const editing = Boolean(asset);
  const navigate = useNavigate();
  const { user, can } = useAuth();
  const ownDepartmentOnly = !can('assets.view_all');
  const { create, update, uploadPhoto } = useAssetMutations();
  const mutation = editing ? update : create;
  const [photo, setPhoto] = React.useState<File | null>(null);
  const preview = React.useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  React.useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: toValues(asset, user?.department?.id) });
  const { errors } = form.formState;
  const departmentId = form.watch('departmentId');
  // A location chosen for one department is not valid for another.
  React.useEffect(() => {
    const sub = form.watch((_, { name }) => {
      if (name === 'departmentId') form.setValue('locationId', '');
    });
    return () => sub.unsubscribe();
  }, [form]);

  const applyServerErrors = (e: unknown) => {
    if (e instanceof ApiError) for (const [k, m] of Object.entries(e.fields)) form.setError(k as keyof FormValues, { message: m });
  };

  const onSubmit = form.handleSubmit((values) => {
    const body = toBody(values, editing);
    if (asset) {
      update.mutate(
        { id: asset.id, body },
        {
          onSuccess: () => {
            toast.success(`${asset.assetCode} updated.`);
            navigate(`/assets/${asset.id}`);
          },
          onError: applyServerErrors,
        },
      );
      return;
    }
    create.mutate(body, {
      onSuccess: async (created) => {
        toast.success(`Registered as ${created.assetCode}. Its QR code is ready to print.`);
        if (photo) {
          try {
            await uploadPhoto.mutateAsync({ id: created.id, file: photo });
          } catch (e) {
            toast.error(`The property was registered, but the photo could not be saved: ${errorMessage(e)}`);
          }
        }
        navigate(`/assets/${created.id}`);
      },
      onError: applyServerErrors,
    });
  });

  const onPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const problem = photoProblem(file);
    if (problem) return void toast.error(problem);
    setPhoto(file);
  };

  const formError =
    mutation.error && !(mutation.error instanceof ApiError && Object.keys(mutation.error.fields).length) ? errorMessage(mutation.error) : null;
  const busy = mutation.isPending || uploadPhoto.isPending;
  const title = asset ? `Edit ${asset.assetCode}` : 'Register property';

  const select = (name: keyof FormValues, props: Omit<React.ComponentProps<typeof SelectField>, 'value' | 'onChange'>) => (
    <Controller control={form.control} name={name} render={({ field }) => <SelectField value={field.value} onChange={field.onChange} {...props} />} />
  );

  return (
    <>
      <PageHeader
        title={title}
        description={asset ? asset.name : 'The asset code and QR code are generated automatically when you save.'}
        breadcrumbs={[
          { label: 'Dashboard', to: '/' },
          { label: 'Properties', to: '/assets' },
          ...(asset ? [{ label: asset.assetCode, to: `/assets/${asset.id}` }] : []),
          { label: asset ? 'Edit' : 'Register' },
        ]}
      />
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {formError && <FormError message={formError} />}

        <Card>
          <CardHeader>
            <CardTitle>Identification</CardTitle>
            <CardDescription>What the property is. Fields marked * are required.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <FormField label="Property name" htmlFor="name" error={errors.name?.message} required className="sm:col-span-2 lg:col-span-1">
              <Input placeholder="Desktop Computer" autoComplete="off" {...form.register('name')} />
            </FormField>
            <FormField label="Category" htmlFor="categoryId" error={errors.categoryId?.message} required>
              {select('categoryId', { resource: 'categories', resourceParams: { kind: 'ASSET' }, placeholder: 'Choose a category' })}
            </FormField>
            <FormField label="Condition" htmlFor="condition" error={errors.condition?.message} required hint="Physical state, separate from availability.">
              {select('condition', { options: CONDITION_OPTIONS })}
            </FormField>
            <FormField label="Brand" htmlFor="brand" error={errors.brand?.message}>
              <Input placeholder="HP" autoComplete="off" {...form.register('brand')} />
            </FormField>
            <FormField label="Model" htmlFor="model" error={errors.model?.message}>
              <Input placeholder="ProDesk 400 G9" autoComplete="off" {...form.register('model')} />
            </FormField>
            <FormField label="Serial number" htmlFor="serialNumber" error={errors.serialNumber?.message} hint="Must be unique if entered.">
              <Input className="font-mono" autoComplete="off" {...form.register('serialNumber')} />
            </FormField>
            <FormField label="Description" htmlFor="description" error={errors.description?.message} className="sm:col-span-2 lg:col-span-3">
              <Textarea rows={3} placeholder="Specifications, accessories included…" {...form.register('description')} />
            </FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Placement</CardTitle>
            <CardDescription>
              {editing
                ? 'The department and custodian change only through transfer and issuance, so every move is recorded.'
                : 'The department becomes part of the permanent asset code.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Department"
              htmlFor="departmentId"
              error={errors.departmentId?.message}
              required
              hint={editing ? 'Use a transfer to move property to another department.' : ownDepartmentOnly ? 'You can register property for your own department only.' : undefined}
            >
              {select('departmentId', { resource: 'departments', placeholder: 'Choose a department', disabled: editing || ownDepartmentOnly })}
            </FormField>
            <FormField label="Location" htmlFor="locationId" error={errors.locationId?.message} hint="Rooms of the department and shared locations.">
              {select('locationId', {
                resource: 'locations',
                resourceParams: departmentId ? { departmentId } : undefined,
                allowNone: true,
                noneLabel: 'Not set',
                placeholder: 'Not set',
                disabled: !departmentId,
              })}
            </FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Acquisition</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <FormField label="Supplier" htmlFor="supplierId" error={errors.supplierId?.message}>
              {select('supplierId', { resource: 'suppliers', allowNone: true, noneLabel: 'Not recorded', placeholder: 'Not recorded' })}
            </FormField>
            <FormField label="Acquisition date" htmlFor="acquisitionDate" error={errors.acquisitionDate?.message} hint="Gregorian calendar (G.C.)">
              <Input type="date" max={today()} {...form.register('acquisitionDate')} />
            </FormField>
            <FormField label="Acquisition price (ETB)" htmlFor="acquisitionPrice" error={errors.acquisitionPrice?.message}>
              <Input inputMode="decimal" placeholder="0.00" className="tabular-nums" {...form.register('acquisitionPrice')} />
            </FormField>
            <FormField label="Warranty expires" htmlFor="warrantyExpiry" error={errors.warrantyExpiry?.message} hint="Gregorian calendar (G.C.)">
              <Input type="date" {...form.register('warrantyExpiry')} />
            </FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Notes{editing ? '' : ' and photo'}</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_auto]">
            <FormField label="Additional notes" htmlFor="notes" error={errors.notes?.message}>
              <Textarea rows={4} {...form.register('notes')} />
            </FormField>
            {!editing && (
              <div className="flex flex-col gap-1.5">
                <span className="text-label font-medium">Photo</span>
                <div className="flex items-center gap-3">
                  {preview ? (
                    <img src={preview} alt="Selected photo preview" className="size-24 rounded-lg border border-border object-cover" />
                  ) : (
                    <div className="flex size-24 items-center justify-center rounded-lg border border-dashed border-border bg-muted text-muted-foreground">
                      <ImagePlus className="size-6" aria-hidden />
                    </div>
                  )}
                  <div className="flex flex-col gap-2">
                    <Button type="button" variant="outline" size="sm" asChild>
                      <label className="cursor-pointer">
                        <ImagePlus /> {photo ? 'Change photo' : 'Choose photo'}
                        <input type="file" accept={PHOTO_TYPES.join(',')} className="sr-only" onChange={onPhoto} aria-label="Property photo" />
                      </label>
                    </Button>
                    {photo && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => setPhoto(null)}>
                        <X /> Remove
                      </Button>
                    )}
                  </div>
                </div>
                <p className="text-caption text-muted-foreground">PNG, JPEG or WebP up to {MAX_PHOTO_MB} MB.</p>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" asChild>
            <Link to={asset ? `/assets/${asset.id}` : '/assets'}>Cancel</Link>
          </Button>
          <Button type="submit" loading={busy}>
            {editing ? 'Save changes' : 'Register property'}
          </Button>
        </div>
      </form>
    </>
  );
}
