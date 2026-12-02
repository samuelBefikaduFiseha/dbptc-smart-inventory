import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatETB, humanize, initials } from './format';

describe('format helpers', () => {
  it('formats Ethiopian Birr from decimal strings without float drift', () => {
    expect(formatETB('58500.00')).toMatch(/ETB\s?58,500\.00/);
    expect(formatETB('0.10')).toMatch(/ETB\s?0\.10/);
    expect(formatETB(null)).toBe('—');
    expect(formatETB('abc')).toBe('—');
  });

  it('displays timestamps in Africa/Addis_Ababa (UTC+3)', () => {
    // 22:30 UTC on 1 Jan is 01:30 on 2 Jan in Addis Ababa.
    expect(formatDateTime('2026-01-01T22:30:00Z')).toBe('02 Jan 2026, 01:30');
    expect(formatDate('2026-01-01T22:30:00Z')).toBe('02 Jan 2026');
    expect(formatDate('2026-01-01T10:00:00Z', { gc: true })).toBe('01 Jan 2026 GC');
  });

  it('humanizes enum values and builds initials', () => {
    expect(humanize('UNDER_MAINTENANCE')).toBe('Under maintenance');
    expect(initials('Sample Admin — Mekdes Alemu')).toBe('MA');
    expect(initials('Abebe Kebede')).toBe('AK');
  });
});
