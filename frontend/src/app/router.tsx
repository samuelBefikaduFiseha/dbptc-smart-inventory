import { lazy } from 'react';
import { createBrowserRouter, Link } from 'react-router';
import { FileQuestion } from 'lucide-react';
import { AppLayout } from '@/components/layout/app-layout';
import { EmptyState } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { RequireAuth, RequirePermission } from '@/features/auth/guards';
import { LoginPage } from '@/features/auth/login-page';
import { ChangePasswordPage, ProfilePage } from '@/features/auth/profile-page';
import { NotificationsPage } from '@/features/notifications/notifications';
// Route-level code splitting: chart and form-heavy pages load on demand.
const DashboardPage = lazy(() => import('@/features/dashboard/dashboard-page').then((m) => ({ default: m.DashboardPage })));
const UsersPage = lazy(() => import('@/features/users/users-page').then((m) => ({ default: m.UsersPage })));
const RolesPage = lazy(() => import('@/features/roles/roles-page').then((m) => ({ default: m.RolesPage })));
const OrgPages = () => import('@/features/org/org-pages');
const DepartmentsPage = lazy(() => OrgPages().then((m) => ({ default: m.DepartmentsPage })));
const CategoriesPage = lazy(() => OrgPages().then((m) => ({ default: m.CategoriesPage })));
const LocationsPage = lazy(() => OrgPages().then((m) => ({ default: m.LocationsPage })));
const SuppliersPage = lazy(() => OrgPages().then((m) => ({ default: m.SuppliersPage })));
const StaffPage = lazy(() => OrgPages().then((m) => ({ default: m.StaffPage })));
const AssetPages = () => import('@/features/assets/asset-pages');
const AssetsListPage = lazy(() => AssetPages().then((m) => ({ default: m.AssetsListPage })));
const AssetDetailPage = lazy(() => AssetPages().then((m) => ({ default: m.AssetDetailPage })));
const AssetCreatePage = lazy(() => AssetPages().then((m) => ({ default: m.AssetCreatePage })));
const AssetEditPage = lazy(() => AssetPages().then((m) => ({ default: m.AssetEditPage })));
const QrCodesPage = lazy(() => AssetPages().then((m) => ({ default: m.QrCodesPage })));
const ScanPages = () => import('@/features/assets/scan-pages');
const ScanPage = lazy(() => ScanPages().then((m) => ({ default: m.ScanPage })));
const ScanLandingPage = lazy(() => ScanPages().then((m) => ({ default: m.ScanLandingPage })));
const StockScanLandingPage = lazy(() => ScanPages().then((m) => ({ default: m.StockScanLandingPage })));
const StockPages = () => import('@/features/stock/stock-pages');
const StockItemsPage = lazy(() => StockPages().then((m) => ({ default: m.StockItemsPage })));
const StockItemDetailPage = lazy(() => StockPages().then((m) => ({ default: m.StockItemDetailPage })));
const StockMovementPage = lazy(() => StockPages().then((m) => ({ default: m.StockMovementPage })));
const StockTransactionsPage = lazy(() => StockPages().then((m) => ({ default: m.StockTransactionsPage })));
const RequestPages = () => import('@/features/requests/request-pages');
const RequestsListPage = lazy(() => RequestPages().then((m) => ({ default: m.RequestsListPage })));
const RequestDetailPage = lazy(() => RequestPages().then((m) => ({ default: m.RequestDetailPage })));
const RequestCreatePage = lazy(() => RequestPages().then((m) => ({ default: m.RequestCreatePage })));
const RequestEditPage = lazy(() => RequestPages().then((m) => ({ default: m.RequestEditPage })));
const OperationPages = () => import('@/features/operations/operations-pages');
const IssuancePage = lazy(() => OperationPages().then((m) => ({ default: m.IssuancePage })));
const ReturnsPage = lazy(() => OperationPages().then((m) => ({ default: m.ReturnsPage })));
const TransfersPage = lazy(() => OperationPages().then((m) => ({ default: m.TransfersPage })));
const MaintenancePage = lazy(() => OperationPages().then((m) => ({ default: m.MaintenancePage })));
const DisposalsPage = lazy(() => OperationPages().then((m) => ({ default: m.DisposalsPage })));
const SettingsPage = lazy(() => import('@/features/settings/settings-page').then((m) => ({ default: m.SettingsPage })));

function NotFound() {
  return (
    <EmptyState
      icon={FileQuestion}
      title="Page not found"
      description="The page you are looking for does not exist or has moved."
      action={
        <Button asChild variant="outline" size="sm">
          <Link to="/">Back to dashboard</Link>
        </Button>
      }
      className="min-h-[50vh]"
    />
  );
}

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <RequirePermission anyOf={['dashboard.view']}><DashboardPage /></RequirePermission> },
          { path: 'profile', element: <ProfilePage /> },
          { path: 'profile/password', element: <ChangePasswordPage /> },
          { path: 'settings', element: <RequirePermission anyOf={['settings.manage']}><SettingsPage /></RequirePermission> },
          { path: 'departments', element: <RequirePermission anyOf={['org.view']}><DepartmentsPage /></RequirePermission> },
          { path: 'categories', element: <RequirePermission anyOf={['org.view']}><CategoriesPage /></RequirePermission> },
          { path: 'locations', element: <RequirePermission anyOf={['org.view']}><LocationsPage /></RequirePermission> },
          { path: 'suppliers', element: <RequirePermission anyOf={['org.view']}><SuppliersPage /></RequirePermission> },
          { path: 'staff', element: <RequirePermission anyOf={['org.view']}><StaffPage /></RequirePermission> },
          { path: 'assets', element: <RequirePermission anyOf={['assets.view', 'assets.view_all']}><AssetsListPage /></RequirePermission> },
          { path: 'assets/new', element: <RequirePermission anyOf={['assets.create']}><AssetCreatePage /></RequirePermission> },
          { path: 'assets/scan/:token', element: <RequirePermission anyOf={['assets.scan']}><ScanLandingPage /></RequirePermission> },
          { path: 'assets/:id', element: <RequirePermission anyOf={['assets.view', 'assets.view_all']}><AssetDetailPage /></RequirePermission> },
          { path: 'assets/:id/edit', element: <RequirePermission anyOf={['assets.update']}><AssetEditPage /></RequirePermission> },
          { path: 'qr-codes', element: <RequirePermission anyOf={['assets.qr']}><QrCodesPage /></RequirePermission> },
          { path: 'scan', element: <RequirePermission anyOf={['assets.scan']}><ScanPage /></RequirePermission> },
          { path: 'stock', element: <RequirePermission anyOf={['stock.view']}><StockItemsPage /></RequirePermission> },
          { path: 'stock/low', element: <RequirePermission anyOf={['stock.view']}><StockItemsPage key="low" lowOnly /></RequirePermission> },
          { path: 'stock/in', element: <RequirePermission anyOf={['stock.transact']}><StockMovementPage key="in" direction="in" /></RequirePermission> },
          { path: 'stock/out', element: <RequirePermission anyOf={['stock.transact']}><StockMovementPage key="out" direction="out" /></RequirePermission> },
          { path: 'stock/transactions', element: <RequirePermission anyOf={['stock.view']}><StockTransactionsPage /></RequirePermission> },
          { path: 'stock/scan/:token', element: <RequirePermission anyOf={['assets.scan']}><StockScanLandingPage /></RequirePermission> },
          { path: 'stock/:id', element: <RequirePermission anyOf={['stock.view']}><StockItemDetailPage /></RequirePermission> },
          { path: 'requests', element: <RequirePermission anyOf={['requests.view', 'requests.view_all']}><RequestsListPage /></RequirePermission> },
          { path: 'requests/new', element: <RequirePermission anyOf={['requests.create']}><RequestCreatePage /></RequirePermission> },
          { path: 'requests/:id', element: <RequirePermission anyOf={['requests.view', 'requests.view_all']}><RequestDetailPage /></RequirePermission> },
          { path: 'requests/:id/edit', element: <RequirePermission anyOf={['requests.create']}><RequestEditPage /></RequirePermission> },
          { path: 'issuance', element: <RequirePermission anyOf={['assets.issue']}><IssuancePage /></RequirePermission> },
          { path: 'returns', element: <RequirePermission anyOf={['assets.return', 'assets.request_return']}><ReturnsPage /></RequirePermission> },
          { path: 'transfers', element: <RequirePermission anyOf={['assets.transfer', 'assets.view_all', 'assets.view']}><TransfersPage /></RequirePermission> },
          { path: 'maintenance', element: <RequirePermission anyOf={['maintenance.view']}><MaintenancePage /></RequirePermission> },
          { path: 'disposals', element: <RequirePermission anyOf={['disposal.view']}><DisposalsPage /></RequirePermission> },
          { path: 'notifications', element: <NotificationsPage /> },
          { path: 'users', element: <RequirePermission anyOf={['users.manage']}><UsersPage /></RequirePermission> },
          { path: 'roles', element: <RequirePermission anyOf={['roles.manage']}><RolesPage /></RequirePermission> },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
]);
