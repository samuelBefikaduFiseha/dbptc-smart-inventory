import { NavLink, useLocation } from 'react-router';
import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import { useAuth } from '@/features/auth/api';
import { visibleNavigation } from '@/app/navigation';
import { Tooltip } from '@/components/ui/misc';
import { cn } from '@/lib/utils';
import { LogoMark } from './logo';

export function SidebarNav({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const { can } = useAuth();
  const sections = visibleNavigation(can);
  const { pathname } = useLocation();
  // Highlight only the most specific match, e.g. /assets/new → "Register property", not also "All properties".
  const activeTo = sections
    .flatMap((s) => s.items.map((i) => i.to))
    .filter((to) => (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`)))
    .sort((a, b) => b.length - a.length)[0];
  return (
    <nav aria-label="Main navigation" className="scrollbar-on-dark min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3">
      {sections.map((section) => (
        <div key={section.title} className="mb-4">
          {!collapsed ? (
            <p className="mb-1 px-2.5 text-caption font-medium tracking-wide text-white/55 uppercase">{section.title}</p>
          ) : (
            <div className="mx-2.5 mb-2 h-px bg-white/10" aria-hidden />
          )}
          <ul className="space-y-0.5">
            {section.items.map((item) => {
              const link = (
                <NavLink
                  to={item.to}
                  end={item.to === '/'}
                  onClick={onNavigate}
                  aria-current={item.to === activeTo ? 'page' : undefined}
                  className={() =>
                    cn(
                      'relative flex h-9 items-center gap-3 rounded-lg px-2.5 text-body text-white/80 transition-colors hover:bg-white/8 hover:text-white focus-visible:outline-accent-gold',
                      collapsed && 'justify-center px-0',
                      item.to === activeTo &&
                        'bg-white/10 font-medium text-white before:absolute before:top-1.5 before:bottom-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-accent-gold',
                    )
                  }
                >
                  <item.icon className="size-[18px] shrink-0" aria-hidden />
                  {collapsed ? <span className="sr-only">{item.label}</span> : <span className="truncate">{item.label}</span>}
                </NavLink>
              );
              return <li key={item.to}>{collapsed ? <Tooltip content={item.label}>{link}</Tooltip> : link}</li>;
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function SidebarBrand({ collapsed = false, collegeName, logoUrl }: { collapsed?: boolean; collegeName?: string; logoUrl?: string | null }) {
  return (
    <div className={cn('flex h-16 shrink-0 items-center gap-3 border-b border-white/10 px-4', collapsed && 'justify-center px-0')}>
      <LogoMark logoUrl={logoUrl} />
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <p className="truncate text-body font-semibold text-white">DBPTC Smart Inventory</p>
          <p className="truncate text-caption text-accent-gold">{collegeName ?? 'Debre Berhan Polytechnic College'}</p>
        </div>
      )}
    </div>
  );
}

export function DesktopSidebar({ collapsed, onToggle, collegeName, logoUrl }: { collapsed: boolean; onToggle: () => void; collegeName?: string; logoUrl?: string | null }) {
  return (
    <aside
      className={cn(
        'no-print sticky top-0 hidden h-dvh shrink-0 flex-col bg-primary transition-[width] duration-200 lg:flex',
        collapsed ? 'w-[68px]' : 'w-64',
      )}
    >
      <SidebarBrand collapsed={collapsed} collegeName={collegeName} logoUrl={logoUrl} />
      <SidebarNav collapsed={collapsed} />
      <div className="border-t border-white/10 p-3">
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          className={cn(
            'flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-label text-white/70 hover:bg-white/8 hover:text-white focus-visible:outline-accent-gold',
            collapsed && 'justify-center px-0',
          )}
        >
          {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
          {!collapsed && 'Collapse'}
        </button>
      </div>
    </aside>
  );
}
