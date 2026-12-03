import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { login } from './helpers';

const SHOTS = process.env.E2E_SCREENSHOT_DIR;
const uid = () => Date.now().toString(36).toUpperCase().slice(-5);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

interface ApiAsset {
  id: number;
  assetCode: string;
  qrToken: string;
  department: { code: string };
}

/** Uses the signed-in page's session to read assets (storekeeper sees every department and the QR token). */
async function findAsset(page: Page, query: string) {
  const res = await page.request.get(`/api/v1/assets?${query}&pageSize=1`);
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { data: ApiAsset[] }).data[0]!;
}

async function chooseOption(page: Page, label: string | RegExp, option: string | RegExp) {
  await page.getByLabel(label).click();
  await page.getByRole('option', { name: option }).click();
}

test('storekeeper registers a property with a photo, then edits it; history records both', async ({ page }) => {
  const name = `E2E Projector ${uid()}`;
  await login(page, 'storekeeper');
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Register property' }).click();
  await expect(page.getByRole('heading', { name: 'Register property' })).toBeVisible();

  await page.getByLabel('Property name').fill(name);
  await chooseOption(page, 'Category', 'Projectors and Displays');
  await chooseOption(page, /^Department/, /Information and Communication Technology/);
  await chooseOption(page, 'Location', /ICT Computer Lab 2/);
  await chooseOption(page, 'Supplier', /Ethio Technical Equipment/);
  await page.getByLabel('Brand').fill('Epson');
  await page.getByLabel('Acquisition price (ETB)').fill('46000.75');
  await page.getByLabel('Acquisition date').fill('2026-10-01');
  await page.getByLabel('Property photo').setInputFiles({ name: 'projector.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByRole('img', { name: 'Selected photo preview' })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/asset-form.png`, fullPage: true });
  await page.getByRole('button', { name: 'Register property' }).click();

  await expect(page.getByText(/Registered as DBPTC-ICT-2019-\d{4}/)).toBeVisible();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  const code = (await page.locator('p.font-mono', { hasText: /^DBPTC-ICT-2019-\d{4}$/ }).first().textContent())!;
  await expect(page.getByText(/46,000.75/)).toBeVisible();
  await expect(page.getByRole('img', { name: `Photo of ${name}` })).toBeVisible();
  // The QR image is served by the API and actually renders.
  const qr = page.getByRole('img', { name: `QR code for ${code}` });
  await expect(qr).toBeVisible();
  await expect.poll(() => qr.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const history = page.getByRole('list', { name: 'Property history' });
  await expect(history.getByRole('listitem').filter({ hasText: 'Registered to Information and Communication Technology' })).toBeVisible();
  await expect(history.getByRole('listitem').filter({ hasText: 'Photo updated' })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/asset-detail.png`, fullPage: true });

  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByRole('combobox', { name: /Department/ })).toBeDisabled();
  await chooseOption(page, 'Condition', 'Fair');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(`${code} updated.`)).toBeVisible();
  await expect(page.getByText('Condition: Fair')).toBeVisible();
  await expect(history.getByRole('listitem').first()).toContainText(`updated ${code}: condition`);
});

test('validation errors are shown on the fields', async ({ page }) => {
  await login(page, 'storekeeper');
  await page.goto('/assets/new');
  await page.getByRole('button', { name: 'Register property' }).click();
  await expect(page.getByText('Property name is required')).toBeVisible();
  await expect(page.locator('#categoryId-error')).toHaveText('Choose a category');
  await expect(page.getByRole('combobox', { name: 'Category' })).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Acquisition price (ETB)').fill('12.345');
  await page.getByRole('button', { name: 'Register property' }).click();
  await expect(page.getByText(/Enter an amount in birr/)).toBeVisible();
});

test('property list searches and filters on the server and downloads labels for the results', async ({ page }) => {
  await login(page, 'storekeeper');
  await page.goto('/assets');
  await expect(page.getByRole('heading', { name: 'All properties' })).toBeVisible();
  await chooseOption(page, 'Department', /Electrical and Electronics/);
  await expect(page).toHaveURL(/departmentId=\d+/);
  await page.getByRole('searchbox', { name: 'Search properties' }).fill('Oscilloscope');
  await expect(page).toHaveURL(/search=Oscilloscope/);
  await expect(page.getByRole('row', { name: /Oscilloscope/ })).toHaveCount(2);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/assets-list.png`, fullPage: true });

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Labels for these results' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^qr-labels-\d{4}-\d{2}-\d{2}\.pdf$/);
  expect((await readFile((await file.path())!)).subarray(0, 5).toString()).toBe('%PDF-');
});

test('QR code management prints labels for selected properties', async ({ page }) => {
  await login(page, 'storekeeper');
  await page.goto('/qr-codes');
  await expect(page.getByText(/labels per page/)).toBeVisible();
  const boxes = page.getByRole('checkbox', { name: /^Select DBPTC-/ });
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await expect(page.getByText('selected (across pages)')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/qr-codes.png`, fullPage: true });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Print 2 selected' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  await expect(page.getByText('2 QR labels downloaded.')).toBeVisible();
});

test('scanning: uploaded QR image, manual code and an unknown code', async ({ page }) => {
  await login(page, 'storekeeper');
  const asset = await findAsset(page, 'search=Desktop%20Computer');
  const qrPng = await (await page.request.get(`/api/v1/assets/${asset.id}/qr?format=png`)).body();

  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Scan QR code' }).click();
  await expect(page.getByText('Nothing scanned yet')).toBeVisible();
  await page.getByLabel('Upload a photo of a QR code').setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: qrPng });
  await expect(page.getByText(asset.assetCode, { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open full record' })).toBeVisible();
  // Issue/return/transfer screens arrive in later phases, so no such buttons are offered yet.
  await expect(page.getByRole('button', { name: /Issue|Transfer/ })).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/scan.png`, fullPage: true });

  await page.getByLabel('Asset or stock item code').fill('DBPTC-NONE-2019-9999');
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  await expect(page.getByText('No property has the code DBPTC-NONE-2019-9999.')).toBeVisible();

  await page.getByLabel('Asset or stock item code').fill(asset.assetCode.toLowerCase());
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  await expect(page.getByText(asset.assetCode, { exact: true })).toBeVisible();

  await page.getByLabel('Upload a photo of a QR code').setInputFiles({ name: 'blank.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByText(/No QR code could be read from this image/)).toBeVisible();
});

test('a scanned label link requires sign-in and then opens the live record', async ({ page, browser }) => {
  await login(page, 'storekeeper');
  const asset = await findAsset(page, 'search=Laptop%20Computer');

  const ctx = await browser.newContext();
  const phone = await ctx.newPage();
  await phone.goto(`/assets/scan/${asset.qrToken}`);
  await expect(phone).toHaveURL(/\/login\?next=/);
  await phone.getByLabel('Username').fill('auditor');
  await phone.getByLabel('Password').fill('Audit@2019');
  await phone.getByRole('button', { name: 'Sign in' }).click();
  await expect(phone).toHaveURL(new RegExp(`/assets/scan/${asset.qrToken}$`));
  await expect(phone.getByRole('heading', { name: 'Scanned property' })).toBeVisible();
  await expect(phone.getByText(asset.assetCode, { exact: true })).toBeVisible();

  await phone.goto('/assets/scan/AAAAAAAAAAAAAAAAAAAAAA');
  await expect(phone.getByText('This QR code is not registered in the property system.')).toBeVisible();
  await ctx.close();
});

test('department head sees only their department; other departments’ labels show a summary', async ({ page, browser }) => {
  await login(page, 'storekeeper');
  const eet = await findAsset(page, 'search=Oscilloscope');
  expect(eet.department.code).toBe('EET');

  const ctx = await browser.newContext();
  const head = await ctx.newPage();
  await login(head, 'deptHead');
  await head.goto('/assets');
  await expect(head.getByText('Fixed assets held by your department.')).toBeVisible();
  await expect(head.getByRole('link', { name: 'Register property' })).toHaveCount(0);
  await expect(head.getByRole('row', { name: /Oscilloscope/ })).toHaveCount(0);
  await expect(head.getByRole('row', { name: /DBPTC-ICT-/ }).first()).toBeVisible();

  await head.goto(`/assets/scan/${eet.qrToken}`);
  await expect(head.getByText(/belongs to another department/)).toBeVisible();
  await expect(head.getByRole('link', { name: 'Open full record' })).toHaveCount(0);
  await head.goto(`/assets/${eet.id}`);
  await expect(head.getByText('Property not found.')).toBeVisible();
  await ctx.close();
});
