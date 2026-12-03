import * as React from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { KeyRound, LogOut, Menu, UserCircle } from 'lucide-react';
import { Dialog, DialogTitle, SheetContent } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { useAuth, useLogout } from '@/features/auth/api';
import { publicSettingsQuery } from '@/features/settings/api';
import { initials } from '@/lib/format';
import { PageSpinner } from '@/components/common/states';
import { NotificationBell } from '@/features/notifications/notifications';
import { DesktopSidebar, SidebarBrand, SidebarNav } from './sidebar';

const COLLAPSE_KEY = 'dbptc.sidebar.collapsed'; // UI preference only — no sensitive data.

function UserMenu() {
  const { user } = useAuth();
  const logout = useLogout();
  const navigate = useNavigate();
  if (!user) return null;
  const onLogout = () =>
    logout.mutate(undefined, {
      onSettled: () => {
        navigate('/login', { replace: true });
        toast.success('You have been signed out.');
      },
    });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="flex items-center gap-2.5 rounded-lg p-1 pr-2 hover:bg-accent" aria-label="Account menu">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-label font-semibold text-white">
            {initials(user.fullName)}
          </span>
          <span className="hidden text-left leading-tight md:block">
            <span className="block max-w-48 truncate text-label font-medium">{user.fullName}</span>
            <span className="block text-caption text-muted-foreground">{user.role.name}</span>
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        <DropdownMenuLabel>
          <span className="block truncate text-body font-medium text-foreground">{user.fullName}</span>
          <span className="block truncate">
            {user.role.name}
            {user.department ? ` · ${user.department.code}` : ''}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/profile">
            <UserCircle /> My profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/profile/password">
            <KeyRound /> Change password
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={onLogout} disabled={logout.isPending}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppLayout() {
  const [collapsed, setCollapsed] = React.useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const location = useLocation();
  const { data: branding } = useQuery(publicSettingsQuery);

  React.useEffect(() => setMobileOpen(false), [location.pathname]);
  const toggle = () =>
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      return !c;
    });

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to main content
      </a>
      <DesktopSidebar collapsed={collapsed} onToggle={toggle} collegeName={branding?.collegeName} logoUrl={branding?.logoUrl} />

      <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent className="bg-primary lg:hidden" aria-describedby={undefined}>
          <DialogTitle className="sr-only">Navigation</DialogTitle>
          <SidebarBrand collegeName={branding?.collegeName} logoUrl={branding?.logoUrl} />
          <SidebarNav onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Dialog>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-border bg-card px-4 sm:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Menu />
          </Button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-label text-muted-foreground">
              {branding?.collegeName ?? 'Debre Berhan Polytechnic College'}
              {branding && (
                <span className="hidden sm:inline">
                  {' '}
                  · Academic year {branding.academicYear.ethiopian} E.C. ({branding.academicYear.gregorianLabel} G.C.)
                </span>
              )}
            </p>
          </div>
          <NotificationBell />
          <UserMenu />
        </header>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 outline-none sm:px-6 sm:py-6">
          <React.Suspense fallback={<PageSpinner />}>
            <Outlet />
          </React.Suspense>
        </main>
      </div>
    </div>
  );
}
