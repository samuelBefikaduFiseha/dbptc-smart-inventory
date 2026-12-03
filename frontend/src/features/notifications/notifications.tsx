import * as React from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import type { LucideIcon } from 'lucide-react';
import { AlertTriangle, Bell, BellOff, CheckCheck, ClipboardCheck, ClipboardList, PackageCheck, Undo2, Wrench, XCircle, Info } from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { Pagination } from '@/components/common/data-table';
import { EmptyState, ErrorState, TableSkeleton, errorMessage } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { formatDateTime, formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useNotificationMutations, useNotifications, useUnreadCount, type AppNotification } from './api';

const ICONS: Record<string, { icon: LucideIcon; tone: string }> = {
  REQUEST_PENDING: { icon: ClipboardList, tone: 'bg-warning-soft text-warning-strong' },
  REQUEST_APPROVED: { icon: ClipboardCheck, tone: 'bg-info-soft text-info-strong' },
  REQUEST_REJECTED: { icon: XCircle, tone: 'bg-danger-soft text-danger-strong' },
  REQUEST_FULFILLED: { icon: PackageCheck, tone: 'bg-success-soft text-success-strong' },
  LOW_STOCK: { icon: AlertTriangle, tone: 'bg-warning-soft text-warning-strong' },
  OVERDUE_RETURN: { icon: Undo2, tone: 'bg-danger-soft text-danger-strong' },
  RETURN_REQUESTED: { icon: Undo2, tone: 'bg-info-soft text-info-strong' },
  MAINTENANCE_UPDATE: { icon: Wrench, tone: 'bg-info-soft text-info-strong' },
  AUDIT_DISCREPANCY: { icon: AlertTriangle, tone: 'bg-danger-soft text-danger-strong' },
};

function NotificationRow({ n, onOpen, compact }: { n: AppNotification; onOpen: (n: AppNotification) => void; compact?: boolean }) {
  const { icon: Icon, tone } = ICONS[n.type] ?? { icon: Info, tone: 'bg-muted text-muted-foreground' };
  return (
    <button
      type="button"
      onClick={() => onOpen(n)}
      className={cn('flex w-full items-start gap-3 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none', !n.isRead && 'bg-primary-soft/40')}
    >
      <span className={cn('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg', tone)}>
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className={cn('text-label', n.isRead ? 'text-foreground' : 'font-semibold text-foreground')}>{n.title}</span>
          {!n.isRead && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-accent-gold" aria-label="Unread" />}
        </span>
        <span className={cn('block text-caption text-muted-foreground', compact && 'line-clamp-2')}>{n.message}</span>
        <span className="mt-0.5 block text-caption text-muted-foreground" title={formatDateTime(n.createdAt)}>
          {formatRelative(n.createdAt)}
        </span>
      </span>
    </button>
  );
}

function useOpenNotification() {
  const navigate = useNavigate();
  const { markRead } = useNotificationMutations();
  return (n: AppNotification, after?: () => void) => {
    if (!n.isRead) markRead.mutate(n.id);
    after?.();
    if (n.link) navigate(n.link);
  };
}

/** Header bell: unread badge (polled), latest items, mark all read. */
export function NotificationBell() {
  const [open, setOpen] = React.useState(false);
  const { data: count } = useUnreadCount();
  const { data, isLoading } = useNotifications({ page: 1, pageSize: 8 }, open);
  const { markAll } = useNotificationMutations();
  const openOne = useOpenNotification();
  const unread = count?.unread ?? 0;

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
          <Bell />
          {unread > 0 && (
            <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] leading-none font-semibold text-white">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(380px,calc(100vw-2rem))] p-0">
        <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
          <p className="text-label font-semibold">Notifications</p>
          <Button variant="ghost" size="sm" disabled={!unread || markAll.isPending} onClick={() => markAll.mutate(undefined, { onError: (e) => toast.error(errorMessage(e)) })}>
            <CheckCheck /> Mark all read
          </Button>
        </div>
        <div className="max-h-[min(420px,60vh)] overflow-y-auto p-1">
          {isLoading ? (
            <p className="px-3 py-6 text-center text-label text-muted-foreground">Loading…</p>
          ) : data?.data.length ? (
            data.data.map((n) => <NotificationRow key={n.id} n={n} compact onOpen={(x) => openOne(x, () => setOpen(false))} />)
          ) : (
            <div className="flex flex-col items-center gap-2 px-3 py-8 text-center text-label text-muted-foreground">
              <BellOff className="size-5" aria-hidden /> You have no notifications.
            </div>
          )}
        </div>
        <div className="border-t border-border p-1">
          <Link to="/notifications" onClick={() => setOpen(false)} className="block rounded-md px-3 py-2 text-center text-label font-medium text-primary hover:bg-accent">
            View all notifications
          </Link>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function NotificationsPage() {
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(20);
  const [unreadOnly, setUnreadOnly] = React.useState(false);
  const { data, isLoading, error, refetch } = useNotifications({ page, pageSize, unread: unreadOnly });
  const { markAll } = useNotificationMutations();
  const openOne = useOpenNotification();
  const unread = data?.meta.unread ?? 0;

  const filterButton = (only: boolean, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={unreadOnly === only}
      onClick={() => {
        setUnreadOnly(only);
        setPage(1);
      }}
      className={cn('rounded-md px-3 py-1.5 text-label font-medium transition-colors', unreadOnly === only ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground')}
    >
      {label}
    </button>
  );

  return (
    <>
      <PageHeader
        title="Notifications"
        description={unread ? `${unread} unread` : 'You are all caught up.'}
        breadcrumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Notifications' }]}
        actions={
          <Button variant="outline" disabled={!unread} loading={markAll.isPending} onClick={() => markAll.mutate(undefined, { onSuccess: () => toast.success('All notifications marked as read.') })}>
            <CheckCheck /> Mark all read
          </Button>
        }
      />
      <div role="tablist" aria-label="Notification filter" className="mb-3 inline-flex rounded-lg bg-muted p-1">
        {filterButton(false, 'All')}
        {filterButton(true, 'Unread')}
      </div>
      <Card className="overflow-hidden">
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : isLoading ? (
          <TableSkeleton rows={5} columns={2} />
        ) : data?.data.length ? (
          <>
            <ul className="divide-y divide-border p-1" aria-label="Notifications">
              {data.data.map((n) => (
                <li key={n.id} className="py-0.5">
                  <NotificationRow n={n} onOpen={(x) => openOne(x)} />
                </li>
              ))}
            </ul>
            <Pagination meta={data.meta} onPageChange={setPage} onPageSizeChange={(s) => (setPageSize(s), setPage(1))} />
          </>
        ) : (
          <EmptyState icon={BellOff} title={unreadOnly ? 'No unread notifications' : 'No notifications yet'} description="Request updates and low-stock alerts appear here." />
        )}
      </Card>
    </>
  );
}
