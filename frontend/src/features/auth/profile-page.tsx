import * as React from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { KeyRound } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { FormError, FormField } from '@/components/common/form-field';
import { errorMessage } from '@/components/common/states';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useAuth, useChangePassword, useUpdateProfile } from './api';

const profileSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name').max(120),
  email: z.union([z.email('Enter a valid email address'), z.literal('')]),
  phone: z.string().trim().max(30).regex(/^[+\d\s()-]*$/, 'Use digits, spaces, +, - or parentheses'),
});

export const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: z
      .string()
      .min(8, 'At least 8 characters')
      .max(128)
      .regex(/[A-Za-z]/, 'Include at least one letter')
      .regex(/\d/, 'Include at least one number'),
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ['newPassword'], message: 'Choose a different password' });

function applyServerErrors(err: unknown, setError: (name: never, e: { message: string }) => void) {
  if (err instanceof ApiError) for (const [k, m] of Object.entries(err.fields)) setError(k as never, { message: m });
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="text-body font-medium">{children}</dd>
    </div>
  );
}

export function ProfilePage() {
  const { user } = useAuth();
  const update = useUpdateProfile();
  const navigate = useNavigate();
  const form = useForm<z.infer<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
    values: { fullName: user?.fullName ?? '', email: user?.email ?? '', phone: user?.phone ?? '' },
  });
  if (!user) return null;
  const onSubmit = form.handleSubmit((v) =>
    update.mutate(v, {
      onSuccess: () => toast.success('Profile updated.'),
      onError: (e) => applyServerErrors(e, form.setError as never),
    }),
  );
  const { errors } = form.formState;

  return (
    <>
      <PageHeader
        title="My profile"
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Profile' }]}
        actions={
          <Button variant="outline" onClick={() => navigate('/profile/password')}>
            <KeyRound /> Change password
          </Button>
        }
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Account</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4">
              <Detail label="Username">{user.username}</Detail>
              <Detail label="Role">
                <Badge tone="primary">{user.role.name}</Badge>
              </Detail>
              <Detail label="Department">{user.department ? `${user.department.name} (${user.department.code})` : 'All departments'}</Detail>
              {user.staff && <Detail label="Staff number">{user.staff.staffNumber}</Detail>}
              <Detail label="Last sign-in">{formatDateTime(user.lastLoginAt)}</Detail>
            </dl>
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <form onSubmit={onSubmit} noValidate>
            <CardHeader>
              <CardTitle>Personal details</CardTitle>
              <CardDescription>Your name appears on receipts, audit records and reports.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <FormError message={update.error && !(update.error instanceof ApiError && update.error.code === 'VALIDATION_ERROR') ? errorMessage(update.error) : null} />
              <FormField label="Full name" htmlFor="fullName" error={errors.fullName?.message} required className="sm:col-span-2">
                <Input autoComplete="name" {...form.register('fullName')} />
              </FormField>
              <FormField label="Email" htmlFor="email" error={errors.email?.message}>
                <Input type="email" autoComplete="email" {...form.register('email')} />
              </FormField>
              <FormField label="Phone" htmlFor="phone" error={errors.phone?.message}>
                <Input type="tel" autoComplete="tel" {...form.register('phone')} />
              </FormField>
            </CardContent>
            <CardFooter className="justify-end">
              <Button type="submit" loading={update.isPending} disabled={!form.formState.isDirty}>
                Save changes
              </Button>
            </CardFooter>
          </form>
        </Card>
      </div>
    </>
  );
}

export function ChangePasswordPage() {
  const { user } = useAuth();
  const change = useChangePassword();
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const required = sp.get('required') === '1' || user?.mustChangePassword;
  const form = useForm<z.infer<typeof passwordSchema>>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });
  const { errors } = form.formState;
  const onSubmit = form.handleSubmit(({ currentPassword, newPassword }) =>
    change.mutate(
      { currentPassword, newPassword },
      {
        onSuccess: (r) => {
          toast.success(r.message);
          form.reset();
          navigate('/profile', { replace: true });
        },
        onError: (e) => applyServerErrors(e, form.setError as never),
      },
    ),
  );

  return (
    <>
      <PageHeader
        title="Change password"
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Profile', to: '/profile' }, { label: 'Change password' }]}
      />
      <Card className="max-w-xl">
        <form onSubmit={onSubmit} noValidate>
          <CardHeader>
            <CardTitle>{required ? 'Set a new password to continue' : 'Update your password'}</CardTitle>
            <CardDescription>
              At least 8 characters with a letter and a number. Other devices signed in to your account will be signed out.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <FormError message={change.error && !(change.error instanceof ApiError && change.error.code === 'VALIDATION_ERROR') ? errorMessage(change.error) : null} />
            <FormField label="Current password" htmlFor="currentPassword" error={errors.currentPassword?.message} required>
              <Input type="password" autoComplete="current-password" {...form.register('currentPassword')} />
            </FormField>
            <FormField label="New password" htmlFor="newPassword" error={errors.newPassword?.message} required>
              <Input type="password" autoComplete="new-password" {...form.register('newPassword')} />
            </FormField>
            <FormField label="Confirm new password" htmlFor="confirmPassword" error={errors.confirmPassword?.message} required>
              <Input type="password" autoComplete="new-password" {...form.register('confirmPassword')} />
            </FormField>
          </CardContent>
          <CardFooter className="justify-end">
            {!required && (
              <Button type="button" variant="outline" onClick={() => navigate(-1)}>
                Cancel
              </Button>
            )}
            <Button type="submit" loading={change.isPending}>
              Change password
            </Button>
          </CardFooter>
        </form>
      </Card>
    </>
  );
}
