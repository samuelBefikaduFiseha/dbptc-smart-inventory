import type { LucideIcon } from 'lucide-react';
import {
  AlertTriangle, ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Boxes, Building2, ClipboardCheck, ClipboardList,
  FileBarChart, FileWarning, FolderTree, History, LayoutDashboard, MapPin, Package, PackageCheck,
  PackagePlus, QrCode, ScanLine, Settings, ShieldCheck, Trash2, Truck, UserCircle, Users, UsersRound, Wrench, Undo2, Bell,
} from 'lucide-react';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** Shown when the user holds at least one of these permissions (empty = every signed-in user). */
  anyOf: string[];
  /**
   * Modules are switched on here as each development phase lands, so the sidebar never
   * shows a link to an unfinished page. See docs/IMPLEMENTATION_CHECKLIST.md.
   */
  ready: boolean;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

export const NAVIGATION: NavSection[] = [
  {
    title: 'Overview',
    items: [{ label: 'Dashboard', to: '/', icon: LayoutDashboard, anyOf: ['dashboard.view'], ready: true }],
  },
  {
    title: 'Property management',
    items: [
      { label: 'All properties', to: '/assets', icon: Package, anyOf: ['assets.view', 'assets.view_all'], ready: true },
      { label: 'Register property', to: '/assets/new', icon: PackagePlus, anyOf: ['assets.create'], ready: true },
      { label: 'Property categories', to: '/categories', icon: FolderTree, anyOf: ['org.view'], ready: true },
      { label: 'Property locations', to: '/locations', icon: MapPin, anyOf: ['org.view'], ready: true },
      { label: 'QR code management', to: '/qr-codes', icon: QrCode, anyOf: ['assets.qr'], ready: true },
      { label: 'Scan QR code', to: '/scan', icon: ScanLine, anyOf: ['assets.scan'], ready: true },
    ],
  },
  {
    title: 'Inventory management',
    items: [
      { label: 'Stock items', to: '/stock', icon: Boxes, anyOf: ['stock.view'], ready: false },
      { label: 'Stock-in', to: '/stock/in', icon: ArrowDownToLine, anyOf: ['stock.transact'], ready: false },
      { label: 'Stock-out', to: '/stock/out', icon: ArrowUpFromLine, anyOf: ['stock.transact'], ready: false },
      { label: 'Stock transactions', to: '/stock/transactions', icon: History, anyOf: ['stock.view'], ready: false },
      { label: 'Low-stock alerts', to: '/stock/low', icon: AlertTriangle, anyOf: ['stock.view'], ready: false },
    ],
  },
  {
    title: 'Operations',
    items: [
      { label: 'Property requests', to: '/requests', icon: ClipboardList, anyOf: ['requests.view', 'requests.view_all'], ready: false },
      { label: 'Property issuance', to: '/issuance', icon: PackageCheck, anyOf: ['assets.issue'], ready: false },
      { label: 'Property returns', to: '/returns', icon: Undo2, anyOf: ['assets.return', 'assets.request_return'], ready: false },
      { label: 'Property transfers', to: '/transfers', icon: ArrowLeftRight, anyOf: ['assets.transfer'], ready: false },
      { label: 'Maintenance', to: '/maintenance', icon: Wrench, anyOf: ['maintenance.view'], ready: false },
      { label: 'Disposal', to: '/disposals', icon: Trash2, anyOf: ['disposal.view'], ready: false },
    ],
  },
  {
    title: 'Organization',
    items: [
      { label: 'Departments', to: '/departments', icon: Building2, anyOf: ['org.view'], ready: true },
      { label: 'Staff members', to: '/staff', icon: UsersRound, anyOf: ['org.view'], ready: true },
      { label: 'Suppliers', to: '/suppliers', icon: Truck, anyOf: ['org.view'], ready: true },
    ],
  },
  {
    title: 'Auditing and reporting',
    items: [
      { label: 'Physical audits', to: '/audits', icon: ClipboardCheck, anyOf: ['audits.view'], ready: false },
      { label: 'Audit discrepancies', to: '/audits/discrepancies', icon: FileWarning, anyOf: ['audits.view'], ready: false },
      { label: 'Reports', to: '/reports', icon: FileBarChart, anyOf: ['reports.view', 'reports.view_department'], ready: false },
      { label: 'Activity logs', to: '/activity', icon: History, anyOf: ['activity.view'], ready: false },
    ],
  },
  {
    title: 'Administration',
    items: [
      { label: 'User management', to: '/users', icon: Users, anyOf: ['users.manage'], ready: true },
      { label: 'Roles and permissions', to: '/roles', icon: ShieldCheck, anyOf: ['roles.manage'], ready: true },
      { label: 'System settings', to: '/settings', icon: Settings, anyOf: ['settings.manage'], ready: true },
      { label: 'Notifications', to: '/notifications', icon: Bell, anyOf: [], ready: false },
      { label: 'Profile', to: '/profile', icon: UserCircle, anyOf: [], ready: true },
    ],
  },
];

export function visibleNavigation(can: (...codes: string[]) => boolean): NavSection[] {
  return NAVIGATION.map((s) => ({
    ...s,
    items: s.items.filter((i) => i.ready && (i.anyOf.length === 0 || can(...i.anyOf))),
  })).filter((s) => s.items.length > 0);
}
