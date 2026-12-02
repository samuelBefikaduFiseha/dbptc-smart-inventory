import * as React from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { ColumnDef } from '@tanstack/react-table';
import { toast } from 'sonner';
import { KeyRound, Lock, MoreHorizontal, Pencil, Plus, Power, PowerOff } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { DataTable, SearchInput, useTableParams } from '@/components/common/data-table';
import { FormError, FormField } from '@/components/common/form-field';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { StatusBadge } from '@/components/common/status-badge';
import { FilterSelect, SelectField } from '@/components/common/select-field';
import { errorMessage } from '@/components/common/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useAuth } from '@/features/auth/api';
import type { Option } from '@/features/org/api';
import { api, ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

interface UserRow {
  id: number;
  username: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  role: { id: number; code: string; name: string };
  department: { id: number; code: string; name: string } | null;
  staff: { id: number; staffNumber: string; fullName: string } | null;
}

const password = z
  .string()
  .min(8, 'At least 8 characters')
  .max(128)
  .regex(/[A-Za-z]/, 'Include a letter')
  .regex(/\d/, 'Include a number');

const baseSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter the full name').max(120),
  email: z.union([z.email('Enter a valid email address'), z.literal('')]),
  phone: z.string().trim().max(30).regex(/^[+\d\s()-]*$/, 'Use digits, spaces, +, - or parentheses'),
  roleId: z.string().min(1, 'Choose a role'),
  departmentId: z.string(),
  staffId: z.string(),
});
const createSchema = baseSchema.extend({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9._-]{2,59}$/, '3–60 characters: letters, digits, dot, hyphen or underscore'),
  temporaryPassword: password,
});
type FormValues = z.infer<typeof createSchema>;

function useRoleOptions() {
  return useQuery({ queryKey: ['users', 'role-options'], queryFn: () => api.get<Option[]>('/users/role-options'), staleTime: 60_000 });
}

function useUserMutations() {
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['users'] });
    void qc.invalidateQueries({ queryKey: ['staff'] });
  };
  return {
    create: useMutation({ mutationFn: (body: object) => api.post<UserRow>('/users', body), onSuccess: invalidate }),
    update: useMutation({ mutationFn: ({ id, body }: { id: number; body: object }) => api.patch<UserRow>(`/users/${id}`, body), onSuccess: invalidate }),
    setActive: useMutation({
      mutationFn: ({ id, active }: { id: number; active: boolean }) => api.post<UserRow>(`/users/${id}/${active ? 'activate' : 'deactivate'}`),
      onSuccess: invalidate,
    }),
    reset: useMutation({
      mutationFn: ({ id, temporaryPassword }: { id: number; temporaryPassword: string }) =>
        api.post<UserRow>(`/users/${id}/reset-password`, { temporaryPassword }),
      onSuccess: invalidate,
    }),
  };
}

const applyFieldErrors = (e: unknown, setError: (k: never, v: { message: string }) => void) => {
  if (e instanceof ApiError) for (const [k, m] of Object.entries(e.fields)) setError(k as never, { message: m });
};

// ─────────────────────────── Create / edit dialog ───────────────────────────

function UserFormDialog({ user, open, onOpenChange }: { user: UserRow | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const editing = Boolean(user);
  const { user: me } = useAuth();
  const isSelf = user?.id === me?.id;
  const { create, update } = useUserMutations();
  const mutation = editing ? update : create;
  const roles = useRoleOptions();
  const form = useForm<FormValues>({
    resolver: zodResolver(editing ? (baseSchema as unknown as typeof createSchema) : createSchema),
    values: {
      username: user?.username ?? '',
      fullName: user?.fullName ?? '',
      email: user?.email ?? '',
      phone: user?.phone ?? '',
      roleId: user ? String(user.role.id) : '',
      departmentId: user?.department ? String(user.department.id) : '',
      staffId: user?.staff ? String(user.staff.id) : '',
      temporaryPassword: '',
    },
  });
  const { errors } = form.formState;
  const departmentId = form.watch('departmentId');
  const roleCode = roles.data?.find((r) => String(r.id) === form.watch('roleId'))?.code;

  React.useEffect(() => {
    if (!open) {
      create.reset();
      update.reset();
      form.clearErrors();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onSubmit = form.handleSubmit((v) => {
    const { username, temporaryPassword, ...profile } = v;
    const opts = {
      onSuccess: () => {
        toast.success(editing ? 'User updated.' : `Account ${username} created. Share the temporary password securely.`);
        onOpenChange(false);
      },
      onError: (e: Error) => applyFieldErrors(e, form.setError as never),
    };
    if (user) update.mutate({ id: user.id, body: profile }, opts);
    else create.mutate({ username, temporaryPassword, ...profile }, opts);
  });

  const formError = mutation.error && !(mutation.error instanceof ApiError && Object.keys(mutation.error.fields).length) ? errorMessage(mutation.error) : null;

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-2xl">
        <form onSubmit={onSubmit} noValidate className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${user!.username}` : 'Add user account'}</DialogTitle>
            <DialogDescription>
              {editing ? 'Role changes take effect on the user’s next action.' : 'The user must change the temporary password at first sign-in.'}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4 sm:grid-cols-2">
            {formError && (
              <div className="sm:col-span-2">
                <FormError message={formError} />
              </div>
            )}
            <FormField label="Username" htmlFor="u-username" error={errors.username?.message} required hint={editing ? 'Usernames cannot be changed.' : 'Lowercase, used to sign in.'}>
              <Input autoComplete="off" autoCapitalize="none" disabled={editing} className="font-mono" {...form.register('username')} />
            </FormField>
            <FormField label="Full name" htmlFor="u-fullName" error={errors.fullName?.message} required>
              <Input autoComplete="off" {...form.register('fullName')} />
            </FormField>
            <FormField label="Role" htmlFor="u-roleId" error={errors.roleId?.message} required hint={isSelf ? 'You cannot change your own role.' : undefined}>
              <Controller
                control={form.control}
                name="roleId"
                render={({ field }) => (
                  <SelectField
                    value={field.value}
                    onChange={field.onChange}
                    options={(roles.data ?? []).map((r) => ({ value: String(r.id), label: r.label }))}
                    placeholder={roles.isLoading ? 'Loading…' : 'Choose a role'}
                    disabled={isSelf}
                  />
                )}
              />
            </FormField>
            <FormField
              label="Department"
              htmlFor="u-departmentId"
              error={errors.departmentId?.message}
              required={roleCode === 'DEPARTMENT_HEAD'}
              hint={roleCode === 'DEPARTMENT_HEAD' ? 'Department heads only see this department’s data.' : 'Optional for institution-wide roles.'}
            >
              <Controller
                control={form.control}
                name="departmentId"
                render={({ field }) => (
                  <SelectField
                    value={field.value}
                    onChange={(v) => {
                      field.onChange(v);
                      form.setValue('staffId', '');
                    }}
                    resource="departments"
                    allowNone
                    noneLabel="No department"
                    placeholder="No department"
                  />
                )}
              />
            </FormField>
            <FormField label="Linked staff record" htmlFor="u-staffId" error={errors.staffId?.message} hint="Optional — links the account to an employee record.">
              <Controller
                control={form.control}
                name="staffId"
                render={({ field }) => (
                  <SelectField
                    value={field.value}
                    onChange={field.onChange}
                    resource="staff"
                    resourceParams={departmentId ? { departmentId } : undefined}
                    allowNone
                    noneLabel="Not linked"
                    placeholder="Not linked"
                  />
                )}
              />
            </FormField>
            <FormField label="Email" htmlFor="u-email" error={errors.email?.message}>
              <Input type="email" autoComplete="off" {...form.register('email')} />
            </FormField>
            <FormField label="Phone" htmlFor="u-phone" error={errors.phone?.message}>
              <Input type="tel" autoComplete="off" {...form.register('phone')} />
            </FormField>
            {!editing && (
              <FormField label="Temporary password" htmlFor="u-temporaryPassword" error={errors.temporaryPassword?.message} required hint="At least 8 characters with a letter and a number.">
                <Input type="password" autoComplete="new-password" {...form.register('temporaryPassword')} />
              </FormField>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              {editing ? 'Save changes' : 'Create account'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────── Reset password dialog ───────────────────────────

function ResetPasswordDialog({ user, onClose }: { user: UserRow | null; onClose: () => void }) {
  const { reset } = useUserMutations();
  const form = useForm<{ temporaryPassword: string }>({
    resolver: zodResolver(z.object({ temporaryPassword: password })),
    defaultValues: { temporaryPassword: '' },
  });
  React.useEffect(() => {
    if (user) {
      form.reset({ temporaryPassword: '' });
      reset.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);
  const onSubmit = form.handleSubmit(({ temporaryPassword }) =>
    reset.mutate(
      { id: user!.id, temporaryPassword },
      {
        onSuccess: () => {
          toast.success(`Password reset for ${user!.username}. They were signed out and must choose a new password.`);
          onClose();
        },
        onError: (e) => applyFieldErrors(e, form.setError as never),
      },
    ),
  );
  return (
    <Dialog open={Boolean(user)} onOpenChange={(o) => !o && !reset.isPending && onClose()}>
      <DialogContent className="max-w-md">
        <form onSubmit={onSubmit} noValidate className="flex flex-col">
          <DialogHeader>
            <DialogTitle>Reset password</DialogTitle>
            <DialogDescription>
              Set a temporary password for <strong>{user?.username}</strong>. All their sessions end, any lockout is cleared and they must choose a new password at next sign-in.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4">
            <FormError message={reset.error && !(reset.error instanceof ApiError && Object.keys(reset.error.fields).length) ? errorMessage(reset.error) : null} />
            <FormField label="Temporary password" htmlFor="reset-temporaryPassword" error={form.formState.errors.temporaryPassword?.message} required>
              <Input type="password" autoComplete="new-password" {...form.register('temporaryPassword')} />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={reset.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={reset.isPending}>
              Reset password
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────── Page ───────────────────────────

export function UsersPage() {
  const { user: me } = useAuth();
  const table = useTableParams(['status', 'roleId', 'departmentId'], { sortBy: 'fullName', sortDir: 'asc' });
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['users', 'list', table.query],
    queryFn: () => api.page<UserRow>('/users', table.query),
    placeholderData: keepPreviousData,
  });
  const roles = useRoleOptions();
  const { setActive } = useUserMutations();
  const [editing, setEditing] = React.useState<UserRow | null>(null);
  const [formOpen, setFormOpen] = React.useState(false);
  const [resetting, setResetting] = React.useState<UserRow | null>(null);
  const [toggling, setToggling] = React.useState<UserRow | null>(null);

  const columns = React.useMemo<ColumnDef<UserRow, unknown>[]>(
    () => [
      {
        accessorKey: 'fullName',
        header: 'User',
        cell: ({ row }) => (
          <div className="min-w-0">
            <p className="font-medium">{row.original.fullName}</p>
            <p className="font-mono text-caption text-muted-foreground">{row.original.username}</p>
          </div>
        ),
      },
      { id: 'role', header: 'Role', enableSorting: false, cell: ({ row }) => <Badge tone="primary">{row.original.role.name}</Badge> },
      {
        id: 'department',
        header: 'Department',
        enableSorting: false,
        cell: ({ row }) =>
          row.original.department ? <span title={row.original.department.name}>{row.original.department.code}</span> : <span className="text-muted-foreground">All</span>,
      },
      { accessorKey: 'lastLoginAt', header: 'Last sign-in', cell: ({ row }) => <span className="whitespace-nowrap">{formatDateTime(row.original.lastLoginAt)}</span> },
      {
        id: 'status',
        header: 'Status',
        enableSorting: false,
        cell: ({ row }) => {
          const u = row.original;
          const locked = u.lockedUntil && new Date(u.lockedUntil) > new Date();
          return (
            <div className="flex flex-wrap gap-1">
              <StatusBadge value={u.isActive ? 'ACTIVE' : 'INACTIVE'} label={u.isActive ? 'Active' : 'Inactive'} />
              {locked && (
                <Badge tone="danger">
                  <Lock className="size-3" aria-hidden /> Locked
                </Badge>
              )}
              {u.mustChangePassword && <Badge tone="warning">Password change due</Badge>}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        size: 48,
        cell: ({ row }) => {
          const u = row.original;
          const self = u.id === me?.id;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${u.username}`}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem
                  onSelect={() => {
                    setEditing(u);
                    setFormOpen(true);
                  }}
                >
                  <Pencil /> Edit
                </DropdownMenuItem>
                {!self && (
                  <>
                    <DropdownMenuItem onSelect={() => setResetting(u)}>
                      <KeyRound /> Reset password
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem destructive={u.isActive} onSelect={() => setToggling(u)}>
                      {u.isActive ? <PowerOff /> : <Power />} {u.isActive ? 'Deactivate' : 'Activate'}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [me?.id],
  );

  return (
    <>
      <PageHeader
        title="User management"
        description="Accounts, roles and access for system users."
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Administration' }, { label: 'User management' }]}
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus /> Add user
          </Button>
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
        emptyTitle="No user accounts"
        toolbar={
          <>
            <SearchInput value={table.params.search} onChange={(search) => table.update({ search })} placeholder="Search name, username or email…" label="Search users" />
            <FilterSelect
              aria-label="Role"
              allLabel="All roles"
              value={table.params.filters.roleId ?? ''}
              onChange={(v) => table.update({ roleId: v })}
              options={(roles.data ?? []).map((r) => ({ value: String(r.id), label: r.label }))}
            />
            <FilterSelect aria-label="Department" allLabel="All departments" value={table.params.filters.departmentId ?? ''} onChange={(v) => table.update({ departmentId: v })} resource="departments" />
            <FilterSelect
              aria-label="Status"
              allLabel="All statuses"
              className="sm:w-40"
              value={table.params.filters.status ?? ''}
              onChange={(v) => table.update({ status: v })}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'inactive', label: 'Inactive' },
              ]}
            />
          </>
        }
      />
      <UserFormDialog user={editing} open={formOpen} onOpenChange={setFormOpen} />
      <ResetPasswordDialog user={resetting} onClose={() => setResetting(null)} />
      <ConfirmDialog
        open={Boolean(toggling)}
        onOpenChange={(o) => !o && setToggling(null)}
        title={toggling?.isActive ? `Deactivate ${toggling?.username}?` : `Activate ${toggling?.username}?`}
        description={
          toggling?.isActive
            ? 'The user is signed out of every device immediately and cannot sign in until reactivated. Their records and history are kept.'
            : 'The user will be able to sign in again. Any lockout is cleared.'
        }
        confirmLabel={toggling?.isActive ? 'Deactivate' : 'Activate'}
        destructive={toggling?.isActive}
        loading={setActive.isPending}
        onConfirm={() =>
          toggling &&
          setActive.mutate(
            { id: toggling.id, active: !toggling.isActive },
            {
              onSuccess: () => {
                toast.success(`${toggling.username} ${toggling.isActive ? 'deactivated' : 'activated'}.`);
                setToggling(null);
              },
              onError: (e) => toast.error(errorMessage(e)),
            },
          )
        }
      />
    </>
  );
}
