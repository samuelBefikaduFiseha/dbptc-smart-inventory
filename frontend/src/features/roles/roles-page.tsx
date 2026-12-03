import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Lock, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { FormError, FormField } from '@/components/common/form-field';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { ErrorState, PageSpinner, errorMessage } from '@/components/common/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/misc';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { meKey } from '@/features/auth/api';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';

interface Role {
  id: number;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isLocked: boolean;
  userCount: number;
  permissions: string[];
}
interface PermissionGroup {
  module: string;
  permissions: { code: string; name: string }[];
}

function useRoleMutations() {
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['roles'] });
    // The signed-in user's own permissions may have changed.
    void qc.invalidateQueries({ queryKey: meKey });
  };
  return {
    create: useMutation({ mutationFn: (body: object) => api.post<Role>('/roles', body), onSuccess: invalidate }),
    savePermissions: useMutation({
      mutationFn: ({ id, permissions }: { id: number; permissions: string[] }) => api.put<Role>(`/roles/${id}/permissions`, { permissions }),
      onSuccess: invalidate,
    }),
    remove: useMutation({ mutationFn: (id: number) => api.delete<void>(`/roles/${id}`), onSuccess: invalidate }),
  };
}

const roleSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z][A-Za-z0-9_ -]{1,39}$/, '2–40 letters, digits or underscores, starting with a letter'),
  name: z.string().trim().min(1, 'Name is required').max(80),
  description: z.string().trim().max(255),
});

function NewRoleDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (r: Role) => void }) {
  const { create } = useRoleMutations();
  const form = useForm<z.infer<typeof roleSchema>>({ resolver: zodResolver(roleSchema), defaultValues: { code: '', name: '', description: '' } });
  React.useEffect(() => {
    if (open) {
      form.reset();
      create.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const onSubmit = form.handleSubmit((v) =>
    create.mutate(v, {
      onSuccess: (role) => {
        toast.success(`Role ${role.name} created. Now choose its permissions.`);
        onOpenChange(false);
        onCreated(role);
      },
      onError: (e) => {
        if (e instanceof ApiError) for (const [k, m] of Object.entries(e.fields)) form.setError(k as never, { message: m });
      },
    }),
  );
  const { errors } = form.formState;
  return (
    <Dialog open={open} onOpenChange={(o) => !create.isPending && onOpenChange(o)}>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate className="flex flex-col">
          <DialogHeader>
            <DialogTitle>New role</DialogTitle>
            <DialogDescription>Custom roles start with no permissions.</DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4">
            <FormError message={create.error && !(create.error instanceof ApiError && Object.keys(create.error.fields).length) ? errorMessage(create.error) : null} />
            <FormField label="Code" htmlFor="role-code" error={errors.code?.message} required hint="e.g. FINANCE_OFFICER — cannot be changed later.">
              <Input className="font-mono uppercase" autoComplete="off" {...form.register('code')} />
            </FormField>
            <FormField label="Name" htmlFor="role-name" error={errors.name?.message} required>
              <Input autoComplete="off" {...form.register('name')} />
            </FormField>
            <FormField label="Description" htmlFor="role-description" error={errors.description?.message}>
              <Textarea {...form.register('description')} />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={create.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Create role
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RolesPage() {
  const roles = useQuery({ queryKey: ['roles', 'list'], queryFn: () => api.get<Role[]>('/roles') });
  const catalog = useQuery({ queryKey: ['roles', 'permissions'], queryFn: () => api.get<PermissionGroup[]>('/roles/permissions'), staleTime: Infinity });
  const { savePermissions, remove } = useRoleMutations();
  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const [draft, setDraft] = React.useState<Set<string>>(new Set());
  const [newOpen, setNewOpen] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  const selected = roles.data?.find((r) => r.id === selectedId) ?? roles.data?.[0];
  React.useEffect(() => {
    if (selected) setDraft(new Set(selected.permissions));
  }, [selected]);

  if (roles.error || catalog.error) return <ErrorState error={roles.error ?? catalog.error} onRetry={() => void roles.refetch()} />;
  if (!roles.data || !catalog.data || !selected) return <PageSpinner />;

  const dirty = draft.size !== selected.permissions.length || selected.permissions.some((p) => !draft.has(p));
  const toggle = (code: string, on: boolean) =>
    setDraft((d) => {
      const next = new Set(d);
      if (on) next.add(code);
      else next.delete(code);
      return next;
    });
  const toggleGroup = (codes: string[], on: boolean) =>
    setDraft((d) => {
      const next = new Set(d);
      codes.forEach((c) => (on ? next.add(c) : next.delete(c)));
      return next;
    });

  const save = () =>
    savePermissions.mutate(
      { id: selected.id, permissions: [...draft] },
      { onSuccess: () => toast.success(`Permissions for ${selected.name} saved.`), onError: (e) => toast.error(errorMessage(e)) },
    );

  return (
    <>
      <PageHeader
        title="Roles and permissions"
        description="Choose what each role may see and do. The server enforces these permissions on every request."
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Administration' }, { label: 'Roles and permissions' }]}
        actions={
          <Button onClick={() => setNewOpen(true)}>
            <Plus /> New role
          </Button>
        }
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-body font-semibold">Roles</CardTitle>
          </CardHeader>
          <ul className="p-2" aria-label="Roles">
            {roles.data.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  aria-current={r.id === selected.id ? 'true' : undefined}
                  onClick={() => {
                    if (dirty && !window.confirm('Discard unsaved permission changes?')) return;
                    setSelectedId(r.id);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left hover:bg-accent',
                    r.id === selected.id && 'bg-primary-soft',
                  )}
                >
                  <span className="min-w-0">
                    <span className={cn('block truncate font-medium', r.id === selected.id && 'text-primary')}>{r.name}</span>
                    <span className="block text-caption text-muted-foreground">
                      {r.userCount} user{r.userCount === 1 ? '' : 's'} · {r.permissions.length} permissions
                    </span>
                  </span>
                  {r.isLocked ? <Lock className="size-4 shrink-0 text-muted-foreground" aria-label="Locked" /> : !r.isSystem && <Badge>Custom</Badge>}
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
            <div className="min-w-0 space-y-1">
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="size-5 text-primary" aria-hidden /> {selected.name}
                <span className="font-mono text-caption font-normal text-muted-foreground">{selected.code}</span>
              </CardTitle>
              <CardDescription>
                {selected.isLocked
                  ? 'The Administrator role always holds every permission and cannot be changed.'
                  : (selected.description ?? 'Custom role.')}
              </CardDescription>
            </div>
            {!selected.isSystem && (
              <Button variant="outline" size="sm" onClick={() => setConfirmDelete(true)}>
                <Trash2 /> Delete role
              </Button>
            )}
          </CardHeader>
          <CardContent className="grid gap-5 md:grid-cols-2">
            {catalog.data.map((group) => {
              const codes = group.permissions.map((p) => p.code);
              const checked = codes.filter((c) => draft.has(c)).length;
              const groupId = `grp-${group.module}`;
              return (
                <fieldset key={group.module} className="rounded-lg border border-border p-4">
                  <legend className="sr-only">{group.module}</legend>
                  <div className="mb-3 flex items-center gap-2.5 border-b border-border pb-2.5">
                    <Checkbox
                      id={groupId}
                      disabled={selected.isLocked}
                      checked={checked === codes.length ? true : checked > 0 ? 'indeterminate' : false}
                      onCheckedChange={(v) => toggleGroup(codes, v === true)}
                    />
                    <Label htmlFor={groupId} className="text-body font-semibold">
                      {group.module}
                    </Label>
                    <span className="ml-auto text-caption text-muted-foreground tabular-nums">
                      {checked}/{codes.length}
                    </span>
                  </div>
                  <div className="grid gap-2">
                    {group.permissions.map((p) => {
                      const id = `perm-${p.code}`;
                      return (
                        <div key={p.code} className="flex items-start gap-2.5">
                          <Checkbox
                            id={id}
                            className="mt-0.5"
                            disabled={selected.isLocked}
                            checked={draft.has(p.code)}
                            onCheckedChange={(v) => toggle(p.code, v === true)}
                          />
                          <Label htmlFor={id} className="font-normal">
                            {p.name}
                            <span className="block font-mono text-caption text-muted-foreground">{p.code}</span>
                          </Label>
                        </div>
                      );
                    })}
                  </div>
                </fieldset>
              );
            })}
          </CardContent>
          {!selected.isLocked && (
            <CardFooter className="sticky bottom-0 justify-end bg-card">
              {dirty && <span className="mr-auto text-label text-warning-strong">Unsaved changes</span>}
              <Button variant="outline" disabled={!dirty || savePermissions.isPending} onClick={() => setDraft(new Set(selected.permissions))}>
                Discard
              </Button>
              <Button disabled={!dirty} loading={savePermissions.isPending} onClick={save}>
                Save permissions
              </Button>
            </CardFooter>
          )}
        </Card>
      </div>

      <NewRoleDialog open={newOpen} onOpenChange={setNewOpen} onCreated={(r) => setSelectedId(r.id)} />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete role ${selected.name}?`}
        description={
          selected.userCount > 0
            ? `${selected.userCount} user(s) still have this role. Assign them another role before deleting it.`
            : 'This custom role will be removed permanently.'
        }
        confirmLabel="Delete role"
        destructive
        loading={remove.isPending}
        onConfirm={() =>
          remove.mutate(selected.id, {
            onSuccess: () => {
              toast.success('Role deleted.');
              setConfirmDelete(false);
              setSelectedId(null);
            },
            onError: (e) => {
              toast.error(errorMessage(e));
              setConfirmDelete(false);
            },
          })
        }
      />
    </>
  );
}
