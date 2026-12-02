import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { Lock, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormError, FormField } from '@/components/common/form-field';
import { LogoMark } from '@/components/layout/logo';
import { PageSpinner, errorMessage } from '@/components/common/states';
import { publicSettingsQuery } from '@/features/settings/api';
import { useAuth, useLogin } from './api';

const schema = z.object({
  username: z.string().trim().min(1, 'Enter your username'),
  password: z.string().min(1, 'Enter your password'),
});
type FormValues = z.infer<typeof schema>;

/** Only same-site relative paths are accepted as a post-login destination (prevents open redirects). */
function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

export function LoginPage() {
  const { user, isLoading } = useAuth();
  const login = useLogin();
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const next = safeNext(sp.get('next'));
  const { data: branding } = useQuery(publicSettingsQuery);

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { username: '', password: '' } });

  if (isLoading) return <PageSpinner />;
  if (user) return <Navigate to={next} replace />;

  const onSubmit = form.handleSubmit((values) =>
    login.mutate(values, {
      onSuccess: () => navigate(next, { replace: true }),
      onError: () => form.setValue('password', ''),
    }),
  );

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)]">
      <section className="relative hidden flex-col justify-between bg-primary p-10 text-white lg:flex">
        <div className="flex items-center gap-3">
          <LogoMark className="size-11" logoUrl={branding?.logoUrl} />
          <div className="leading-tight">
            <p className="text-section font-semibold">{branding?.collegeName ?? 'Debre Berhan Polytechnic College'}</p>
            <p lang="am" className="text-label text-accent-gold">
              {branding?.collegeNameAmharic}
            </p>
          </div>
        </div>
        <div className="max-w-lg space-y-4">
          <div className="h-1 w-12 rounded-full bg-accent-gold" aria-hidden />
          <h1 className="text-[1.75rem] leading-9 font-semibold">DBPTC Smart Inventory</h1>
          <p className="text-body text-white/80">
            QR-code integrated property and inventory management: register and label college property, track stock,
            process departmental requests and conduct physical audits from one place.
          </p>
        </div>
        <p className="text-caption text-white/60">
          Academic year {branding?.academicYear.ethiopian ?? '2019'} E.C. · Property and Inventory Management Office
        </p>
      </section>

      <section className="flex items-center justify-center px-4 py-10 sm:px-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <LogoMark logoUrl={branding?.logoUrl} />
            <div className="leading-tight">
              <p className="text-body font-semibold">DBPTC Smart Inventory</p>
              <p className="text-caption text-muted-foreground">{branding?.collegeName ?? 'Debre Berhan Polytechnic College'}</p>
            </div>
          </div>
          <h2 className="text-page font-semibold">Sign in</h2>
          <p className="mt-1 mb-6 text-body text-muted-foreground">Use the account issued by the system administrator.</p>

          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <FormError message={login.error ? errorMessage(login.error) : null} />
            <FormField label="Username" htmlFor="username" error={form.formState.errors.username?.message} required>
              <Input icon={User} autoComplete="username" autoCapitalize="none" spellCheck={false} {...form.register('username')} />
            </FormField>
            <FormField label="Password" htmlFor="password" error={form.formState.errors.password?.message} required>
              <Input icon={Lock} type="password" autoComplete="current-password" {...form.register('password')} />
            </FormField>
            <Button type="submit" className="w-full" loading={login.isPending}>
              Sign in
            </Button>
          </form>
          <p className="mt-6 text-caption text-muted-foreground">
            Forgot your password? Ask the system administrator to reset it.
          </p>
        </div>
      </section>
    </div>
  );
}
