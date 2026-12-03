import { expect, test } from '@playwright/test';
import { login } from './helpers';

const SHOTS = process.env.E2E_SCREENSHOT_DIR;

test('mobile layout uses a navigation drawer', async ({ page }) => {
  await login(page, 'storekeeper');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  // The desktop sidebar is hidden on phones.
  await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toBeHidden();
  // Nothing on the dashboard may be wider than the phone (it would zoom the whole page out).
  await page.waitForLoadState('networkidle');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && window.innerWidth < 500)).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/mobile-dashboard.png`, fullPage: true });

  await page.getByRole('button', { name: 'Open navigation' }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('link', { name: 'Profile' })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/mobile-drawer.png` });
  await drawer.getByRole('link', { name: 'Profile' }).click();
  await expect(page.getByRole('heading', { name: 'My profile' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('scanner and property pages fit a phone screen', async ({ page }) => {
  await login(page, 'storekeeper');
  const noHorizontalScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

  await page.goto('/scan');
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeVisible();
  await page.getByLabel('Asset or stock item code').fill('DBPTC-ICT-2019-0001');
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Open full record' })).toBeVisible();
  expect(await noHorizontalScroll()).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/mobile-scan.png`, fullPage: true });

  await page.getByRole('link', { name: 'Open full record' }).click();
  await expect(page).toHaveURL(/\/assets\/\d+$/);
  await expect(page.getByRole('heading', { name: 'Property details' })).toBeVisible();
  expect(await noHorizontalScroll()).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/mobile-asset.png`, fullPage: true });
});
