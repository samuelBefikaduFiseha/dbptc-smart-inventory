import { Navigate, Outlet, useLocation } from 'react-router';
import { ShieldAlert } from 'lucide-react';
import { EmptyState, ErrorState, PageSpinner } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Link } from 'react-router';
import { useAuth } from './api';

/** Redirects anonymous users to /login, remembering where they were going (e.g. a scanned QR link). */
export function RequireAuth() {
  const { user, isLoading, error, refetch } = useAuth();
  const location = useLocation();
  if (isLoading) return <PageSpinner />;
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} className="min-h-dvh" />;
  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  if (user.mustChangePassword && location.pathname !== '/profile/password') {
    return <Navigate to="/profile/password?required=1" replace />;
  }
  return <Outlet />;
}

/** Renders children only when the user holds at least one of the permissions. */
export function RequirePermission({ anyOf, children }: { anyOf: string[]; children: React.ReactNode }) {
  const { can } = useAuth();
  if (!can(...anyOf)) return <Forbidden />;
  return <>{children}</>;
}

export function Forbidden() {
  return (
    <EmptyState
      icon={ShieldAlert}
      title="You do not have access to this page"
      description="Your role does not include the permission required for this page. Contact the system administrator if you need access."
      action={
        <Button asChild variant="outline" size="sm">
          <Link to="/">Back to dashboard</Link>
        </Button>
      }
      className="min-h-[50vh]"
    />
  );
}
