import { expect, test, type Page } from '@playwright/test';
import { login } from './helpers';

const SHOTS = process.env.E2E_SCREENSHOT_DIR;
const uid = () => Date.now().toString(36).toUpperCase().slice(-5);

interface Created {
  id: number;
  assetCode: string;
  name: string;
}

/** Registers a fresh ICT laptop through the API (as the signed-in storekeeper), so each test owns its asset. */
async function createAsset(page: Page, label: string): Promise<Created> {
  const csrf = ((await (await page.request.get('/api/v1/auth/csrf')).json()) as { data: { csrfToken: string } }).data.csrfToken;
  const find = async (path: string, code: string) => {
    const rows = ((await (await page.request.get(`/api/v1/${path}?search=${code}&pageSize=50`)).json()) as { data: { id: number; code: string }[] }).data;
    return rows.find((r) => r.code === code)!.id;
  };
  const res = await page.request.post('/api/v1/assets', {
    headers: { 'X-CSRF-Token': csrf },
    data: {
      name: `E2E ${label} ${uid()}`,
      categoryId: await find('categories', 'COMP'),
      departmentId: await find('departments', 'ICT'),
      locationId: await find('locations', 'ICT-LAB2'),
      acquisitionPrice: 50000,
      condition: 'GOOD',
    },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { data: Created }).data;
}

async function chooseOption(page: Page, label: string | RegExp, option: string | RegExp) {
  await page.getByRole('dialog').getByLabel(label).click();
  await page.getByRole('option', { name: option }).click();
}

const plusDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Africa/Addis_Ababa' });

test('issue to staff with a receipt, department requests return, store receives it damaged into maintenance, repair completes', async ({ page, browser }) => {
  await login(page, 'storekeeper');
  const asset = await createAsset(page, 'Laptop');

  // Issue from the issuance page, picking the asset and a staff member of its department.
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Property issuance' }).click();
  await expect(page.getByRole('heading', { name: 'Property issuance' })).toBeVisible();
  await page.getByRole('button', { name: 'Issue property' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Issue property' }).click();
  await expect(dialog.getByText('Choose the property to issue')).toBeVisible();
  await dialog.getByLabel('Property to issue').fill(asset.assetCode);
  await dialog.getByRole('list', { name: 'Matching properties' }).getByRole('button', { name: new RegExp(asset.name) }).click();
  await expect(dialog.getByText('Receiving department: Information and Communication Technology')).toBeVisible();
  await chooseOption(page, 'Receiving staff member', /Hanna Girma/);
  await dialog.getByLabel('Expected return date').fill(plusDays(30));
  await dialog.getByLabel('Purpose').fill('Network lab teaching');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/issue-dialog.png` });
  await dialog.getByRole('button', { name: 'Issue property' }).click();
  await expect(page.getByText(new RegExp(`${asset.assetCode} issued \\(ISS-\\d{4}-\\d{5}\\)`))).toBeVisible();

  // The record is listed with a working receipt, and the asset is Issued to Hanna.
  await page.getByLabel('Search issued property').fill(asset.assetCode);
  const row = page.getByRole('row').filter({ hasText: asset.assetCode });
  await expect(row.getByText('Hanna Girma')).toBeVisible();
  const receiptHref = await row.getByRole('link', { name: /^Issue receipt ISS-/ }).getAttribute('href');
  const receipt = await page.request.get(receiptHref!);
  expect(receipt.headers()['content-type']).toContain('application/pdf');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/issuance.png`, fullPage: true });

  // The ICT department head asks for the return.
  const headCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const head = await headCtx.newPage();
  await login(head, 'deptHead');
  await head.goto('/returns');
  await head.getByRole('tab', { name: 'Issued to my department' }).click();
  await head.getByLabel('Search issued property').fill(asset.assetCode);
  await head.getByRole('row').filter({ hasText: asset.assetCode }).getByRole('button', { name: 'Request return' }).click();
  await head.getByLabel('Note for the store (optional)').fill('Course finished');
  await head.getByRole('alertdialog').getByRole('button', { name: 'Request return' }).click();
  await expect(head.getByText('Return requested. The store has been notified.')).toBeVisible();
  await expect(head.getByRole('row').filter({ hasText: asset.assetCode }).getByText(/Return requested/)).toBeVisible();
  await headCtx.close();

  // The store sees the request and receives the asset back damaged, straight into maintenance.
  await page.goto('/returns');
  await expect(page.getByRole('tab', { name: 'Return requests', selected: true })).toBeVisible();
  await page.getByLabel('Search issued property').fill(asset.assetCode);
  await page.getByRole('row').filter({ hasText: asset.assetCode }).getByRole('button', { name: 'Receive return' }).click();
  await chooseOption(page, 'Condition at return', 'Damaged');
  await page.getByRole('dialog').getByRole('button', { name: 'Record return' }).click();
  await expect(page.locator('#return-damage-error')).toHaveText('Describe the damage');
  await page.getByLabel('Damage description').fill('Cracked screen hinge');
  await page.getByLabel('Send to maintenance now').check();
  await page.getByRole('dialog').getByRole('button', { name: 'Record return' }).click();
  await expect(page.getByText(new RegExp(`${asset.assetCode} received back \\(RET-\\d{4}-\\d{5}\\) and sent to maintenance`))).toBeVisible();

  await page.getByRole('tab', { name: 'Returned' }).click();
  await page.getByLabel('Search returns').fill(asset.assetCode);
  const ret = page.getByRole('row').filter({ hasText: asset.assetCode });
  await expect(ret.getByText('Cracked screen hinge')).toBeVisible();
  const retReceipt = await page.request.get((await ret.getByRole('link', { name: /^Return receipt RET-/ }).getAttribute('href'))!);
  expect(retReceipt.headers()['content-type']).toContain('application/pdf');

  // Under maintenance, the asset cannot be issued; the banner says why.
  await page.goto(`/assets/${asset.id}`);
  await expect(page.getByRole('status').filter({ hasText: 'Under maintenance since' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Issue' })).toHaveCount(0);

  // Complete the repair with a cost and final condition: the asset is available again.
  await page.goto('/maintenance');
  await page.getByLabel('Search maintenance').fill(asset.assetCode);
  const mnt = page.getByRole('row').filter({ hasText: asset.assetCode });
  await expect(mnt.getByText('Cracked screen hinge')).toBeVisible();
  await mnt.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('dialog').getByLabel('Technician').fill('Bekele (ICT workshop)');
  await page.getByRole('dialog').getByRole('button', { name: 'Start repair' }).click();
  await expect(mnt.getByText('In progress')).toBeVisible();
  await mnt.getByRole('button', { name: 'Complete' }).click();
  await page.getByLabel('Repair cost (ETB)').fill('1250.505');
  await chooseOption(page, 'Final condition', 'Good');
  await page.getByRole('dialog').getByRole('button', { name: 'Complete maintenance' }).click();
  await expect(page.locator('#mnt-cost-error')).toBeVisible();
  await page.getByLabel('Repair cost (ETB)').fill('1250.50');
  await page.getByRole('dialog').getByRole('button', { name: 'Complete maintenance' }).click();
  await expect(page.getByText(/MNT-\d{4}-\d{5} completed/)).toBeVisible();

  await page.goto(`/assets/${asset.id}`);
  await expect(page.getByText('Available', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Issue' })).toBeVisible();
});

test('transfer from the asset page, then disposal is proposed by the store and approved by an administrator', async ({ page, browser }) => {
  await login(page, 'storekeeper');
  const asset = await createAsset(page, 'Old Laptop');

  // ?action=transfer opens the dialog directly (the scanner links here).
  await page.goto(`/assets/${asset.id}?action=transfer`);
  const dialog = page.getByRole('dialog', { name: `Transfer ${asset.assetCode}` });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Transfer' }).click();
  await expect(dialog.getByText('Give the reason for the transfer')).toBeVisible();
  await chooseOption(page, 'Receiving department', /Library and Learning Resources/);
  await dialog.getByLabel('Reason').fill('Reassigned to the library catalogue desk');
  await dialog.getByRole('button', { name: 'Transfer' }).click();
  await expect(page.getByText(new RegExp(`${asset.assetCode} transferred to Library and Learning Resources \\(TRF-`))).toBeVisible();
  await expect(page.getByText('Library and Learning Resources (LIB)')).toBeVisible();

  await page.goto('/transfers');
  await page.getByLabel('Search transfers').fill(asset.assetCode);
  await expect(page.getByRole('row').filter({ hasText: asset.assetCode }).getByText('→ LIB')).toBeVisible();

  // The store proposes disposal; the asset is frozen meanwhile.
  await page.goto(`/assets/${asset.id}`);
  await page.getByRole('button', { name: 'Propose disposal' }).click();
  await page.getByRole('dialog').getByLabel('Reason').fill('Beyond economical repair');
  await chooseOption(page, 'Method', 'Auction');
  await page.getByRole('dialog').getByRole('button', { name: 'Propose disposal' }).click();
  await expect(page.getByText(/Disposal DSP-\d{4}-\d{5} proposed/)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'awaiting approval' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Transfer' })).toHaveCount(0);

  // The proposer cannot approve their own proposal.
  await page.goto('/disposals?status=PENDING');
  await page.getByLabel('Search disposals').fill(asset.assetCode);
  await expect(page.getByRole('row').filter({ hasText: asset.assetCode }).getByRole('button', { name: 'Approve' })).toHaveCount(0);

  // An administrator approves it from the notification link's list.
  const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const admin = await adminCtx.newPage();
  await login(admin, 'admin');
  await admin.goto('/disposals?status=PENDING');
  await admin.getByLabel('Search disposals').fill(asset.assetCode);
  await admin.getByRole('row').filter({ hasText: asset.assetCode }).getByRole('button', { name: 'Approve' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Approve disposal' }).click();
  await expect(admin.getByText(`${asset.assetCode} recorded as disposed.`)).toBeVisible();
  if (SHOTS) await admin.screenshot({ path: `${SHOTS}/disposals.png`, fullPage: true });

  // Disposed assets stay on record, with no workflow actions.
  await admin.goto(`/assets/${asset.id}`);
  await expect(admin.getByText('Disposed', { exact: true })).toBeVisible();
  await expect(admin.getByText('Actions available for this property')).toHaveCount(0);
  await adminCtx.close();
});
