import * as React from 'react';
import { useForm } from 'react-hook-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { LogoMark } from '@/components/layout/logo';
import { api } from '@/lib/api';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/page-header';
import { FormError, FormField } from '@/components/common/form-field';
import { ErrorState, PageSpinner, errorMessage } from '@/components/common/states';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/misc';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api';
import { useSettings, useUpdateSettings, type Settings } from './api';

const num = (min: number, max: number) => z.coerce.number<number>().min(min, `Minimum ${min}`).max(max, `Maximum ${max}`);

const schema = z.object({
  college: z.object({
    name: z.string().trim().min(2, 'Required').max(160),
    nameAmharic: z.string().trim().max(160),
    shortName: z.string().trim().min(2, 'Required').max(20),
    logoPath: z.string().nullable(),
    address: z.string().trim().max(255),
    phone: z.string().trim().max(40),
    email: z.union([z.email('Enter a valid email'), z.literal('')]),
    website: z.string().trim().max(160),
  }),
  application: z.object({
    publicUrl: z.url('Enter a full URL, e.g. https://inventory.dbptc.edu.et'),
    assetCodePrefix: z.string().trim().regex(/^[A-Z0-9]{2,10}$/, 'Use 2–10 uppercase letters or digits'),
  }),
  academicYear: z.object({
    ethiopian: z.string().regex(/^\d{4}$/, 'Four-digit year, e.g. 2019'),
    gregorianLabel: z.string().trim().max(20),
  }),
  reports: z.object({ headerSubtitle: z.string().trim().max(160), footerNote: z.string().trim().max(255) }),
  qrLabels: z.object({ widthMm: num(25, 120), heightMm: num(20, 100), columns: num(1, 6), gapMm: num(0, 10) }),
  notifications: z.object({
    lowStockEnabled: z.boolean(),
    overdueReturnsEnabled: z.boolean(),
    requestUpdatesEnabled: z.boolean(),
  }),
});

function SettingsForm({ initial }: { initial: Settings }) {
  const update = useUpdateSettings();
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), values: initial });
  const { errors, isDirty } = form.formState;
  const onSubmit = form.handleSubmit((values) =>
    update.mutate(values, {
      onSuccess: () => toast.success('Settings saved.'),
      onError: (e) => {
        if (e instanceof ApiError) for (const [k, m] of Object.entries(e.fields)) form.setError(k as never, { message: m });
      },
    }),
  );
  const publicUrl = form.watch('application.publicUrl');
  const looksLocal = /localhost|127\.0\.0\.1/.test(publicUrl ?? '');

  const toggle = (name: 'notifications.lowStockEnabled' | 'notifications.overdueReturnsEnabled' | 'notifications.requestUpdatesEnabled', label: string) => (
    <div className="flex items-center gap-2.5">
      <Checkbox
        id={name}
        checked={form.watch(name)}
        onCheckedChange={(v) => form.setValue(name, v === true, { shouldDirty: true })}
      />
      <Label htmlFor={name} className="font-normal">
        {label}
      </Label>
    </div>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <FormError message={update.error && !(update.error instanceof ApiError && update.error.code === 'VALIDATION_ERROR') ? errorMessage(update.error) : null} />

      <Card>
        <CardHeader>
          <CardTitle>Institution</CardTitle>
          <CardDescription>Shown in the application header, on QR labels and on every report.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField label="College name" htmlFor="college.name" error={errors.college?.name?.message} required>
            <Input {...form.register('college.name')} />
          </FormField>
          <FormField label="College name (Amharic)" htmlFor="college.nameAmharic" error={errors.college?.nameAmharic?.message}>
            <Input lang="am" {...form.register('college.nameAmharic')} />
          </FormField>
          <FormField label="Short name" htmlFor="college.shortName" error={errors.college?.shortName?.message} required>
            <Input {...form.register('college.shortName')} />
          </FormField>
          <FormField label="Address" htmlFor="college.address" error={errors.college?.address?.message}>
            <Input {...form.register('college.address')} />
          </FormField>
          <FormField label="Phone" htmlFor="college.phone" error={errors.college?.phone?.message}>
            <Input type="tel" {...form.register('college.phone')} />
          </FormField>
          <FormField label="Email" htmlFor="college.email" error={errors.college?.email?.message}>
            <Input type="email" {...form.register('college.email')} />
          </FormField>
          <FormField label="Website" htmlFor="college.website" error={errors.college?.website?.message}>
            <Input {...form.register('college.website')} />
          </FormField>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Application and QR codes</CardTitle>
            <CardDescription>QR labels encode this address followed by /scan/&lt;token&gt;.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <FormField
              label="Public application URL"
              htmlFor="application.publicUrl"
              error={errors.application?.publicUrl?.message}
              hint={looksLocal ? 'Warning: phones cannot open localhost. Use the server’s network address or domain (HTTPS for camera access).' : 'Must be reachable from staff phones; HTTPS is required for camera scanning.'}
              required
            >
              <Input type="url" {...form.register('application.publicUrl')} />
            </FormField>
            <FormField
              label="Asset code prefix"
              htmlFor="application.assetCodePrefix"
              error={errors.application?.assetCodePrefix?.message}
              hint="Applies to newly registered assets only; existing codes never change."
              required
            >
              <Input {...form.register('application.assetCodePrefix')} />
            </FormField>
            <div className="grid grid-cols-2 gap-4">
              <FormField label="Label width (mm)" htmlFor="qrLabels.widthMm" error={errors.qrLabels?.widthMm?.message} required>
                <Input type="number" step="0.1" {...form.register('qrLabels.widthMm')} />
              </FormField>
              <FormField label="Label height (mm)" htmlFor="qrLabels.heightMm" error={errors.qrLabels?.heightMm?.message} required>
                <Input type="number" step="0.1" {...form.register('qrLabels.heightMm')} />
              </FormField>
              <FormField label="Labels per row (A4)" htmlFor="qrLabels.columns" error={errors.qrLabels?.columns?.message} required>
                <Input type="number" {...form.register('qrLabels.columns')} />
              </FormField>
              <FormField label="Gap (mm)" htmlFor="qrLabels.gapMm" error={errors.qrLabels?.gapMm?.message} required>
                <Input type="number" step="0.1" {...form.register('qrLabels.gapMm')} />
              </FormField>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Academic year</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-4">
              <FormField label="Ethiopian year (E.C.)" htmlFor="academicYear.ethiopian" error={errors.academicYear?.ethiopian?.message} hint="Used in new asset codes" required>
                <Input inputMode="numeric" {...form.register('academicYear.ethiopian')} />
              </FormField>
              <FormField label="Gregorian label (G.C.)" htmlFor="academicYear.gregorianLabel" error={errors.academicYear?.gregorianLabel?.message}>
                <Input {...form.register('academicYear.gregorianLabel')} />
              </FormField>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Reports and notifications</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              <FormField label="Report header subtitle" htmlFor="reports.headerSubtitle" error={errors.reports?.headerSubtitle?.message}>
                <Input {...form.register('reports.headerSubtitle')} />
              </FormField>
              <FormField label="Report footer note" htmlFor="reports.footerNote" error={errors.reports?.footerNote?.message}>
                <Input {...form.register('reports.footerNote')} />
              </FormField>
              <fieldset className="grid gap-2.5">
                <legend className="mb-1 text-label font-medium">Notifications</legend>
                {toggle('notifications.lowStockEnabled', 'Low-stock alerts')}
                {toggle('notifications.overdueReturnsEnabled', 'Overdue property return alerts')}
                {toggle('notifications.requestUpdatesEnabled', 'Request status updates')}
              </fieldset>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardFooter className="justify-end border-t-0">
          <Button type="button" variant="outline" disabled={!isDirty || update.isPending} onClick={() => form.reset(initial)}>
            Discard changes
          </Button>
          <Button type="submit" loading={update.isPending} disabled={!isDirty}>
            Save settings
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}

const MAX_LOGO_MB = 5;

function LogoCard({ logoPath }: { logoPath: string | null }) {
  const qc = useQueryClient();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [confirmRemove, setConfirmRemove] = React.useState(false);
  const onDone = (data: Settings) => {
    qc.setQueryData(['settings', 'all'], data);
    void qc.invalidateQueries({ queryKey: ['settings', 'public'] });
  };
  const upload = useMutation({
    mutationFn: (file: File) => {
      const body = new FormData();
      body.append('logo', file);
      return api.post<Settings>('/settings/logo', body);
    },
    onSuccess: (d) => {
      onDone(d);
      toast.success('Logo updated.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: () => api.delete<Settings>('/settings/logo'),
    onSuccess: (d) => {
      onDone(d);
      setConfirmRemove(false);
      toast.success('Logo removed. The placeholder is shown again.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return void toast.error('Choose a PNG, JPEG or WebP image.');
    if (file.size > MAX_LOGO_MB * 1024 * 1024) return void toast.error(`The image must be smaller than ${MAX_LOGO_MB} MB.`);
    upload.mutate(file);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>College logo</CardTitle>
        <CardDescription>Shown in the sidebar and on the sign-in page. PNG, JPEG or WebP up to {MAX_LOGO_MB} MB; a square image works best.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-4">
        <LogoMark className="size-16" logoUrl={logoPath ? `/api/v1/files/${logoPath}` : null} />
        <p className="text-label text-muted-foreground">{logoPath ? 'Custom logo in use.' : 'Placeholder in use until the approved college logo is uploaded.'}</p>
        <div className="ml-auto flex gap-2">
          <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={onFile} aria-label="Choose logo image" tabIndex={-1} />
          {logoPath && (
            <Button type="button" variant="outline" onClick={() => setConfirmRemove(true)} disabled={upload.isPending}>
              Remove
            </Button>
          )}
          <Button type="button" variant="outline" loading={upload.isPending} onClick={() => inputRef.current?.click()}>
            <Upload /> {logoPath ? 'Replace logo' : 'Upload logo'}
          </Button>
        </div>
      </CardContent>
      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title="Remove the college logo?"
        description="The placeholder logo will be shown until a new logo is uploaded."
        confirmLabel="Remove logo"
        destructive
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </Card>
  );
}

export function SettingsPage() {
  const { data, isLoading, error, refetch } = useSettings();
  return (
    <>
      <PageHeader
        title="System settings"
        description="Institutional details, QR label layout, academic year and notification preferences."
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Administration' }, { label: 'System settings' }]}
      />
      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading || !data ? (
        <PageSpinner />
      ) : (
        <div className="space-y-5">
          <LogoCard logoPath={data.college.logoPath} />
          <SettingsForm initial={data} />
        </div>
      )}
    </>
  );
}
