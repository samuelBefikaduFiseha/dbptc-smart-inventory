import { expect, test, type Page } from '@playwright/test';
import { login } from './helpers';

const SHOTS = process.env.E2E_SCREENSHOT_DIR;
const uid = () => Date.now().toString(36).toUpperCase().slice(-5);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/** Opens a select inside the open dialog (by its label) and picks an option. */
async function chooseOption(page: Page, label: string | RegExp, option: string | RegExp) {
  await page.getByRole('dialog').getByLabel(label).click();
  await page.getByRole('option', { name: option }).click();
}

test('administrator manages departments: create, search, edit, deactivate', async ({ page }) => {
  const code = `E${uid()}`;
  await login(page, 'admin');
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Departments' }).click();
  await expect(page.getByRole('heading', { name: 'Departments' })).toBeVisible();

  await page.getByRole('button', { name: 'Add department' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Code').fill(code.toLowerCase());
  await dialog.getByLabel('Name').fill(`E2E Department ${code}`);
  await dialog.getByRole('button', { name: 'Add department' }).click();
  await expect(page.getByText('Department created.')).toBeVisible();

  await page.getByRole('searchbox', { name: 'Search departments' }).fill(code);
  const row = page.getByRole('row', { name: new RegExp(code) });
  await expect(row).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`search=${code}`));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/departments.png`, fullPage: true });

  await row.getByRole('button', { name: /Actions for/ }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(page.getByRole('dialog').getByLabel('Code')).toBeDisabled();
  await page.getByRole('dialog').getByLabel('Name').fill(`E2E Renamed ${code}`);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Department updated.')).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(`E2E Renamed ${code}`) })).toBeVisible();

  await page.getByRole('row', { name: new RegExp(code) }).getByRole('button', { name: /Actions for/ }).click();
  await page.getByRole('menuitem', { name: 'Deactivate' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Deactivate' }).click();
  await expect(page.getByRole('row', { name: new RegExp(code) }).getByText('Inactive')).toBeVisible();
});

test('duplicate codes are reported on the field', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/categories');
  await page.getByRole('button', { name: 'Add category' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Code').fill('COMP');
  await dialog.getByLabel('Name').fill(`Duplicate ${uid()}`);
  await chooseOption(page, 'Type', /Fixed asset/);
  await dialog.getByRole('button', { name: 'Add category' }).click();
  await expect(dialog.getByText('This value is already in use')).toBeVisible();
});

test('administrator creates a user who must change the temporary password', async ({ page, browser }) => {
  const username = `e2e.${uid().toLowerCase()}`;
  await login(page, 'admin');
  await page.goto('/users');
  await page.getByRole('button', { name: 'Add user' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Username').fill(username);
  await dialog.getByLabel('Full name').fill('E2E Department Head');
  await chooseOption(page, 'Role', 'Department Head');
  await dialog.getByLabel('Temporary password').fill('Temp12345');
  await dialog.getByRole('button', { name: 'Create account' }).click();
  // A department head needs a department — the server rule is shown on the field.
  await expect(dialog.getByText('A department head must belong to a department')).toBeVisible();
  await chooseOption(page, /^Department/, /Electrical and Electronics/);
  await dialog.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(`Account ${username} created`)).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/users.png`, fullPage: true });

  const ctx = await browser.newContext();
  const other = await ctx.newPage();
  await other.goto('/login');
  await other.getByLabel('Username').fill(username);
  await other.getByLabel('Password').fill('Temp12345');
  await other.getByRole('button', { name: 'Sign in' }).click();
  await expect(other).toHaveURL(/\/profile\/password\?required=1/);
  await expect(other.getByText('Set a new password to continue')).toBeVisible();
  await ctx.close();
});

test('roles page shows the locked administrator role and editable roles', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/roles');
  await expect(page.getByText('The Administrator role always holds every permission')).toBeVisible();
  await page.getByRole('button', { name: /Storekeeper/ }).click();
  await expect(page.getByRole('checkbox', { name: /Register properties/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Approve or reject requests/ })).not.toBeChecked();
  await page.getByRole('checkbox', { name: /Approve or reject requests/ }).check();
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByText('Unsaved changes')).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/roles.png`, fullPage: true });
});

test('department head can browse organisation data but not change it', async ({ page }) => {
  await login(page, 'deptHead');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(nav.getByRole('link', { name: 'User management' })).toHaveCount(0);
  await nav.getByRole('link', { name: 'Staff members' }).click();
  await expect(page.getByRole('heading', { name: 'Staff members' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add staff member' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Actions for/ })).toHaveCount(0);
  await page.goto('/users');
  await expect(page.getByText('You do not have access to this page')).toBeVisible();
});

test('administrator uploads the college logo', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/settings');
  await page.getByLabel('Choose logo image').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByText('Logo updated.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'College logo' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove logo' }).click();
  await expect(page.getByText('Logo removed.')).toBeVisible();
});
