import { describe, expect, it } from 'vitest';
import { NAVIGATION, visibleNavigation } from './navigation';

const canWith = (perms: string[]) => (...codes: string[]) => codes.some((c) => perms.includes(c));
const labels = (perms: string[]) => visibleNavigation(canWith(perms)).flatMap((s) => s.items.map((i) => i.label));

describe('role-aware navigation', () => {
  it('hides items the user has no permission for', () => {
    const deptHead = labels(['dashboard.view', 'assets.view', 'requests.view']);
    expect(deptHead).toContain('Dashboard');
    expect(deptHead).not.toContain('System settings');
  });

  it('shows administration items to administrators', () => {
    expect(labels(['dashboard.view', 'settings.manage'])).toContain('System settings');
  });

  it('never shows modules that are not implemented yet', () => {
    const everything = NAVIGATION.flatMap((s) => s.items.flatMap((i) => i.anyOf));
    const all = labels(everything);
    for (const item of NAVIGATION.flatMap((s) => s.items).filter((i) => !i.ready)) {
      expect(all).not.toContain(item.label);
    }
  });

  it('drops empty sections', () => {
    const sections = visibleNavigation(canWith([]));
    expect(sections.every((s) => s.items.length > 0)).toBe(true);
  });
});
