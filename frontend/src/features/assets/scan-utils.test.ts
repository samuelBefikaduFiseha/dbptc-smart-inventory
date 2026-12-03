import { describe, expect, it } from 'vitest';
import { cameraErrorMessage, createDuplicateGuard, parseScan } from './scan-utils';
import { labelLayout } from './qr-codes-page';

const TOKEN = 'Ab3_dE5-fG7hI9jK1lM3nO';

describe('parseScan', () => {
  it('extracts the token from a label URL on any host', () => {
    expect(parseScan(`https://inventory.dbptc.edu.et/assets/scan/${TOKEN}`)).toEqual({ kind: 'token', token: TOKEN, target: 'asset' });
    expect(parseScan(`http://192.168.1.20:5173/assets/scan/${TOKEN}/`)).toEqual({ kind: 'token', token: TOKEN, target: 'asset' });
    expect(parseScan(`https://inventory.dbptc.edu.et/stock/scan/${TOKEN}`)).toEqual({ kind: 'token', token: TOKEN, target: 'stock' });
  });

  it('recognises printed asset codes regardless of case', () => {
    expect(parseScan(' dbptc-ict-2019-0001 ')).toEqual({ kind: 'code', code: 'DBPTC-ICT-2019-0001', target: 'asset' });
    expect(parseScan('stk-sta-0007')).toEqual({ kind: 'code', code: 'STK-STA-0007', target: 'stock' });
  });

  it('accepts a bare token', () => {
    expect(parseScan(TOKEN)).toEqual({ kind: 'token', token: TOKEN, target: 'any' });
  });

  it('rejects codes from other systems', () => {
    for (const text of ['', 'hello world', 'https://example.com/product/123', `https://x.test/assets/scan/short`, 'WIFI:S:net;T:WPA;P:secret;;']) {
      expect(parseScan(text)).toEqual({ kind: 'invalid' });
    }
  });
});

describe('createDuplicateGuard', () => {
  it('ignores the same code within the window but accepts new codes', () => {
    let t = 0;
    const guard = createDuplicateGuard(4000, () => t);
    expect(guard.accept('A')).toBe(true);
    t = 1000;
    expect(guard.accept('A')).toBe(false);
    expect(guard.accept('B')).toBe(true);
    t = 1500;
    expect(guard.accept('A')).toBe(true);
    t = 6000;
    expect(guard.accept('A')).toBe(true);
    guard.reset();
    expect(guard.accept('A')).toBe(true);
  });
});

describe('cameraErrorMessage', () => {
  it('explains denied permission and missing cameras', () => {
    expect(cameraErrorMessage(Object.assign(new Error('x'), { name: 'NotAllowedError' }))).toMatch(/permission was denied/);
    expect(cameraErrorMessage(Object.assign(new Error('x'), { name: 'NotFoundError' }))).toMatch(/No camera was found/);
  });
});

describe('labelLayout', () => {
  it('matches the server A4 grid for the default 3 × 63.5 × 38.1 mm labels', () => {
    expect(labelLayout({ widthMm: 63.5, heightMm: 38.1, columns: 3, gapMm: 2.5 })).toEqual({ rows: 7, perPage: 21, fits: true });
  });
  it('flags sizes that do not fit across A4', () => {
    expect(labelLayout({ widthMm: 70, heightMm: 40, columns: 3, gapMm: 5 }).fits).toBe(false);
  });
});
