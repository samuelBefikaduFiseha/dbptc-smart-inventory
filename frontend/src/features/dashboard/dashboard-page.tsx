import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, Banknote, PackagePlus, ScanLine, Building2, ClipboardList, Package, PackageCheck, PackageSearch, PackageX, Wrench, CheckCircle2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { formatAmount, formatDate, formatETB, formatNumber, formatRelative, humanize } from '@/lib/format';
import { PageHeader } from '@/components/common/page-header';
import { StatCard } from '@/components/common/stat-card';
import { StatusBadge } from '@/components/common/status-badge';
import { CardsSkeleton, EmptyState, ErrorState } from '@/components/common/states';
import { ChartCard, HorizontalBars, MonthlyBars, formatMonth, useStateColor } from '@/components/common/charts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/api';

interface KeyCount {
  key: string;
  count: number;
}

export interface DashboardData {
  scope: { type: 'institution' } | { type: 'department'; departmentId: number };
  summary: {
    totalAssets: number; available: number; issued: number; underMaintenance: number; missing: number; disposed: number;
    damaged: number; departments: number; pendingRequests: number; lowStockItems: number; totalValue: string;
  };
  charts: {
    byDepartment: { code: string; name: string; count: number }[];
    byCategory: { name: string; count: number }[];
    byCondition: KeyCount[];
    byStatus: KeyCount[];
    requestsByStatus: KeyCount[];
    monthlyAcquisitions: { month: string; count: number; value: string }[];
    monthlyStockMovement: { month: string; stockIn: number; stockOut: number }[];
  };
  lists: {
    recentAssets: { id: number; assetCode: string; name: string; status: string; condition: string; createdAt: string; department: { code: string } }[];
    pendingRequests: { id: number; requestNumber: string; submittedAt: string | null; purpose: string; department: { code: string; name: string }; _count: { items: number } }[];
    lowStockItems: { id: number; itemCode: string; name: string; unit: string; quantity: number; minimumQuantity: number }[];
    recentActivity: { id: number; action: string; description: string; createdAt: string; user: { fullName: string } | null }[];
  };
}

const withLabel = (rows: KeyCount[]) => rows.map((r) => ({ ...r, label: humanize(r.key) }));

function ListCard({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="flex min-w-0 flex-col">
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="text-body font-semibold">{title}</CardTitle>
        {action}
      </CardHeader>
      <CardContent className="flex-1 p-0">{children}</CardContent>
    </Card>
  );
}

export function DashboardPage() {
  const { user, can } = useAuth();
  const stateColor = useStateColor();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['dashboard', 'summary'],
    queryFn: () => api.get<DashboardData>('/dashboard/summary'),
  });

  const scopeLabel =
    data?.scope.type === 'department' && user?.department ? `${user.department.name} department` : 'All departments';

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={`Live overview of college property and inventory · ${scopeLabel}`}
        actions={
          <>
            {can('assets.scan') && (
              <Button variant="outline" asChild>
                <Link to="/scan">
                  <ScanLine /> Scan QR code
                </Link>
              </Button>
            )}
            {can('assets.create') && (
              <Button asChild>
                <Link to="/assets/new">
                  <PackagePlus /> Register property
                </Link>
              </Button>
            )}
          </>
        }
      />

      {error ? (
        <Card>
          <ErrorState error={error} onRetry={() => void refetch()} />
        </Card>
      ) : isLoading || !data ? (
        <div className="space-y-5">
          <CardsSkeleton count={8} />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Skeleton className="h-80" />
            <Skeleton className="h-80" />
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <section aria-label="Key figures" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard label="Registered properties" value={formatNumber(data.summary.totalAssets)} icon={Package} tone="primary" />
            <StatCard label="Available" value={formatNumber(data.summary.available)} icon={CheckCircle2} tone="success" />
            <StatCard label="Issued" value={formatNumber(data.summary.issued)} icon={PackageCheck} tone="info" />
            <StatCard label="Damaged / unserviceable" value={formatNumber(data.summary.damaged)} icon={PackageX} tone="danger" />
            <StatCard label="Missing" value={formatNumber(data.summary.missing)} icon={PackageSearch} tone="danger" />
            <StatCard label="Under maintenance" value={formatNumber(data.summary.underMaintenance)} icon={Wrench} tone="warning" />
            <StatCard label="Departments" value={formatNumber(data.summary.departments)} icon={Building2} tone="primary" />
            <StatCard label="Pending requests" value={formatNumber(data.summary.pendingRequests)} icon={ClipboardList} tone="warning" to={can('requests.view', 'requests.view_all') ? '/requests?status=PENDING' : undefined} />
            {can('stock.view') && (
              <StatCard label="Low-stock items" value={formatNumber(data.summary.lowStockItems)} icon={AlertTriangle} tone="warning" to="/stock/low" />
            )}
            <StatCard label="Acquisition value (ETB)" value={formatAmount(data.summary.totalValue)} icon={Banknote} tone="gold" hint="Excludes disposed property" />
          </section>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {data.scope.type === 'institution' && (
              <ChartCard
                title="Properties by department"
                data={data.charts.byDepartment}
                columns={[{ key: 'name', label: 'Department' }, { key: 'count', label: 'Properties' }]}
                height={Math.max(220, data.charts.byDepartment.length * 34)}
              >
                <HorizontalBars data={data.charts.byDepartment} labelKey="code" valueKey="count" seriesName="Properties" />
              </ChartCard>
            )}
            <ChartCard
              title="Properties by category"
              data={data.charts.byCategory}
              columns={[{ key: 'name', label: 'Category' }, { key: 'count', label: 'Properties' }]}
              height={Math.max(220, data.charts.byCategory.length * 34)}
            >
              <HorizontalBars data={data.charts.byCategory} labelKey="name" valueKey="count" seriesName="Properties" />
            </ChartCard>
            <ChartCard
              title="Asset condition"
              data={withLabel(data.charts.byCondition)}
              columns={[{ key: 'label', label: 'Condition' }, { key: 'count', label: 'Properties' }]}
              height={220}
            >
              <HorizontalBars data={withLabel(data.charts.byCondition)} labelKey="label" valueKey="count" seriesName="Properties" colorFor={(r) => stateColor(r.key)} />
            </ChartCard>
            <ChartCard
              title="Asset availability"
              data={withLabel(data.charts.byStatus)}
              columns={[{ key: 'label', label: 'Status' }, { key: 'count', label: 'Properties' }]}
              height={220}
            >
              <HorizontalBars data={withLabel(data.charts.byStatus)} labelKey="label" valueKey="count" seriesName="Properties" colorFor={(r) => stateColor(r.key)} />
            </ChartCard>
            {can('stock.view') && (
              <ChartCard
                title="Monthly stock movement"
                description="Units received and issued, last 12 months (EAT)"
                data={data.charts.monthlyStockMovement}
                columns={[
                  { key: 'month', label: 'Month', format: formatMonth },
                  { key: 'stockIn', label: 'Stock-in (units)' },
                  { key: 'stockOut', label: 'Stock-out (units)' },
                ]}
              >
                <MonthlyBars
                  data={data.charts.monthlyStockMovement}
                  xKey="month"
                  series={[{ key: 'stockIn', name: 'Stock-in' }, { key: 'stockOut', name: 'Stock-out' }]}
                />
              </ChartCard>
            )}
            <ChartCard
              title="Monthly property acquisition"
              description="Properties acquired per month, last 12 months"
              data={data.charts.monthlyAcquisitions}
              columns={[
                { key: 'month', label: 'Month', format: formatMonth },
                { key: 'count', label: 'Properties' },
                { key: 'value', label: 'Value', format: (v) => formatETB(v as string) },
              ]}
            >
              <MonthlyBars data={data.charts.monthlyAcquisitions} xKey="month" series={[{ key: 'count', name: 'Properties' }]} />
            </ChartCard>
            <ChartCard
              title="Property request status"
              data={withLabel(data.charts.requestsByStatus)}
              columns={[{ key: 'label', label: 'Status' }, { key: 'count', label: 'Requests' }]}
              height={220}
            >
              <HorizontalBars data={withLabel(data.charts.requestsByStatus)} labelKey="label" valueKey="count" seriesName="Requests" colorFor={(r) => stateColor(r.key)} />
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {can('requests.view', 'requests.view_all') && (
              <ListCard title="Pending property requests" action={<Link to="/requests?status=PENDING" className="text-label font-medium text-primary hover:underline">View all</Link>}>
                {data.lists.pendingRequests.length === 0 ? (
                  <EmptyState title="No pending requests" className="py-8" />
                ) : (
                  <ul className="divide-y divide-border">
                    {data.lists.pendingRequests.map((r) => (
                      <li key={r.id} className="flex items-start justify-between gap-3 px-5 py-3">
                        <div className="min-w-0">
                          <Link to={`/requests/${r.id}`} className="font-mono font-medium hover:underline">
                            {r.requestNumber}
                          </Link>
                          <p className="truncate text-label text-muted-foreground">
                            {r.department.code} · {r._count.items} item{r._count.items === 1 ? '' : 's'} · {r.purpose}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <StatusBadge value="PENDING" />
                          <p className="mt-1 text-caption text-muted-foreground">{formatDate(r.submittedAt)}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </ListCard>
            )}

            {can('stock.view') && (
              <ListCard title="Low-stock alerts" action={<Link to="/stock/low" className="text-label font-medium text-primary hover:underline">View all</Link>}>
                {data.lists.lowStockItems.length === 0 ? (
                  <EmptyState title="All stock levels are above their minimum" className="py-8" />
                ) : (
                  <ul className="divide-y divide-border">
                    {data.lists.lowStockItems.map((s) => (
                      <li key={s.id} className="flex items-center justify-between gap-3 px-5 py-3">
                        <div className="min-w-0">
                          <Link to={`/stock/${s.id}`} className="block truncate font-medium hover:underline">
                            {s.name}
                          </Link>
                          <p className="text-label text-muted-foreground">{s.itemCode}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <StatusBadge value={s.quantity === 0 ? 'OUT' : 'LOW'} label={s.quantity === 0 ? 'Out of stock' : 'Low stock'} />
                          <p className="mt-1 text-caption text-muted-foreground tabular-nums">
                            {s.quantity} / min {s.minimumQuantity} {s.unit}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </ListCard>
            )}

            <ListCard title="Recently registered properties">
              {data.lists.recentAssets.length === 0 ? (
                <EmptyState title="No properties registered yet" className="py-8" />
              ) : (
                <ul className="divide-y divide-border">
                  {data.lists.recentAssets.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <Link to={`/assets/${a.id}`} className="block truncate font-medium hover:underline">
                          {a.name}
                        </Link>
                        <p className="font-mono text-label text-muted-foreground">{a.assetCode}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <StatusBadge value={a.status} />
                        <p className="mt-1 text-caption text-muted-foreground">{formatDate(a.createdAt)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </ListCard>

            <ListCard
              title={can('activity.view') ? 'Recent activity' : 'My recent activity'}
              action={
                can('settings.manage') ? (
                  <Link to="/settings" className="text-label font-medium text-primary hover:underline">
                    Settings
                  </Link>
                ) : undefined
              }
            >
              {data.lists.recentActivity.length === 0 ? (
                <EmptyState title="No activity recorded yet" className="py-8" />
              ) : (
                <ul className="divide-y divide-border">
                  {data.lists.recentActivity.map((a) => (
                    <li key={a.id} className="flex items-start justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <p className="truncate">{a.description}</p>
                        <p className="text-caption text-muted-foreground">{a.user?.fullName ?? 'System'}</p>
                      </div>
                      <time className="shrink-0 text-caption text-muted-foreground" dateTime={a.createdAt}>
                        {formatRelative(a.createdAt)}
                      </time>
                    </li>
                  ))}
                </ul>
              )}
            </ListCard>
          </div>
        </div>
      )}
    </>
  );
}
