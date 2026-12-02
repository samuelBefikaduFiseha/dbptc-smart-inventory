import { expect, test } from '@playwright/test';
import { login } from './helpers';

const SHOTS = process.env.E2E_SCREENSHOT_DIR;

test('redirects anonymous users to sign-in and back to the requested page', async ({ page }) => {
  await page.goto('/profile');
  await expect(page).toHaveURL(/\/login\?next=%2Fprofile/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/login.png` });
  await login(page, 'admin', page.url());
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole('heading', { name: 'My profile' })).toBeVisible();
});

test('shows a clear error for wrong credentials', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password').fill('wrong-password1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Invalid username or password.');
});

test('administrator sees live dashboard figures and can sign out', async ({ page }) => {
  await login(page, 'admin');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  const figures = page.getByRole('region', { name: 'Key figures' });
  await expect(figures.getByText('Registered properties')).toBeVisible();
  await expect(figures.getByText('Acquisition value (ETB)')).toBeVisible();
  await expect(page.getByText('Properties by department')).toBeVisible();

  // Chart ⇄ table toggle exposes the values as an accessible table.
  const card = page.locator('div', { has: page.getByText('Properties by department', { exact: true }) }).last();
  await page.getByRole('button', { name: 'Show table' }).first().click();
  await expect(page.getByRole('columnheader', { name: 'Department' })).toBeVisible();
  await expect(card).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/dashboard-admin.png`, fullPage: true });

  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
});

test('department head gets a department-scoped dashboard and no administration access', async ({ page }) => {
  await login(page, 'deptHead');
  await expect(page.getByText(/Information and Communication Technology department/)).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(nav.getByRole('link', { name: 'Dashboard' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'System settings' })).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/dashboard-depthead.png`, fullPage: true });

  await page.goto('/settings');
  await expect(page.getByText('You do not have access to this page')).toBeVisible();
});

test('administrator can open and save system settings', async ({ page }) => {
  await login(page, 'admin');
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'System settings' }).click();
  await expect(page.getByRole('heading', { name: 'System settings' })).toBeVisible();
  const footer = page.getByLabel('Report footer note');
  await footer.fill(`E2E footer ${Date.now()}`);
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/settings.png`, fullPage: true });
});
