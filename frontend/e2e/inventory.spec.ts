import { expect, test, type Page } from '@playwright/test';
import { login } from './helpers';

const SHOTS = process.env.E2E_SCREENSHOT_DIR;
const uid = () => Date.now().toString(36).toUpperCase().slice(-5);

async function chooseOption(page: Page, label: string | RegExp, option: string | RegExp) {
  await page.getByLabel(label).click();
  await page.getByRole('option', { name: option }).click();
}

test('storekeeper adds a stock item, records stock-out, is refused an overdraw and gets a low-stock alert', async ({ page }) => {
  const name = `E2E Chalk ${uid()}`;
  await login(page, 'storekeeper');
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Stock items' }).click();
  await page.getByRole('button', { name: 'Add stock item' }).click();

  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Item name').fill(name);
  await dialog.getByLabel('Category').click();
  await page.getByRole('option', { name: 'Stationery' }).click();
  await dialog.getByLabel('Unit of measurement').fill('Box');
  await dialog.getByLabel('Minimum stock level').fill('4');
  await dialog.getByLabel('Unit cost (ETB)').fill('35.50');
  await dialog.getByLabel('Opening quantity').fill('6');
  await dialog.getByRole('button', { name: 'Add stock item' }).click();
  await expect(page.getByText(/Created STK-STAT-\d{4}/)).toBeVisible();

  await page.getByLabel('Search stock items').fill(name);
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  const ledger = page.getByRole('region', { name: 'Stock ledger' });
  await expect(ledger.getByText('Opening balance')).toBeVisible();

  // Overdraw is refused by the server with the available balance.
  await page.getByRole('button', { name: 'Stock-out' }).click();
  await page.getByLabel('Quantity').fill('9');
  await chooseOption(page, /Issued to department/, /Information and Communication Technology/);
  await page.getByRole('button', { name: 'Record stock-out' }).click();
  await expect(page.locator('#tx-quantity-error')).toHaveText(/only 6 available/i);

  // A valid stock-out takes the balance to the minimum: low stock.
  await page.getByLabel('Quantity').fill('2');
  await page.getByLabel('Reference').fill('VOUCHER-17');
  await page.getByRole('button', { name: 'Record stock-out' }).click();
  await expect(page.getByText(/New balance: 4 Box/)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Low stock: 4 Box left' })).toBeVisible();
  await expect(ledger.getByText('VOUCHER-17')).toBeVisible();
  await expect(ledger.getByText('6 →')).toBeVisible();

  // The alert reaches the storekeeper's bell and links back to the item.
  await page.reload();
  await page.getByRole('button', { name: /Notifications, \d+ unread/ }).click();
  const alert = page.getByRole('menu').getByRole('button', { name: new RegExp(`Low stock: ${name}`) });
  await expect(alert).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/notifications-bell.png` });
  await alert.click();
  await expect(page.getByRole('heading', { name })).toBeVisible();

  // Listed under low-stock alerts.
  await page.goto('/stock/low');
  await page.getByLabel('Search stock items').fill(name);
  await expect(page.getByRole('link', { name })).toBeVisible();
});

test('a request goes from department head to approver to storekeeper, with notifications along the way', async ({ browser }) => {
  const purpose = `E2E practical session ${uid()}`;

  // Department head drafts, then submits.
  const head = await browser.newPage();
  await login(head, 'deptHead');
  await head.goto('/requests/new');
  await head.getByLabel('What are the items needed for?').fill(purpose);
  await chooseOption(head, 'Stock item', /A4 Photocopy Paper/);
  await head.getByLabel(/^Quantity/).fill('3');
  await head.getByRole('button', { name: 'Add property item' }).click();
  await chooseOption(head, 'Property category', /Computers/);
  await head.getByLabel('Description').fill('Desktop computer for lab');
  await head.getByLabel(/^Quantity/).nth(1).fill('2');
  await head.getByRole('button', { name: 'Save as draft' }).click();
  await expect(head.getByText(/REQ-2019-\d{5} saved as a draft/)).toBeVisible();
  await expect(head.getByText('Draft', { exact: true }).first()).toBeVisible();
  await head.getByRole('button', { name: 'Submit' }).click();
  await head.getByRole('alertdialog').getByRole('button', { name: 'Submit for approval' }).click();
  await expect(head.getByText('Pending approval').first()).toBeVisible();
  const url = head.url();
  // The URL changes a moment before the detail page renders: wait for its heading.
  await expect(head.getByRole('heading', { level: 1 })).toHaveText(/^REQ-\d{4}-\d{5}$/);
  const number = (await head.getByRole('heading', { level: 1 }).textContent())!;

  // Approver approves a reduced quantity for the paper and declines the computers.
  const admin = await browser.newPage();
  await login(admin, 'admin');
  await admin.goto('/requests?mine=action');
  await admin.getByRole('link', { name: number }).click();
  await admin.getByRole('button', { name: 'Approve' }).click();
  await admin.getByLabel(/Approved quantity for A4 Photocopy Paper/).fill('2');
  await admin.getByLabel(/Approved quantity for Desktop computer/).fill('0');
  await admin.getByRole('button', { name: 'Approve request' }).click();
  await expect(admin.getByText(`${number} approved`)).toBeVisible();
  await expect(admin.getByText('Approved', { exact: true }).first()).toBeVisible();

  // Storekeeper fulfils from the "needs my action" list; stock leaves the store.
  const store = await browser.newPage();
  await login(store, 'storekeeper');
  await store.goto(url);
  await store.getByRole('button', { name: 'Fulfil' }).click();
  await expect(store.getByLabel(/Quantity to issue/)).toHaveValue('2');
  if (SHOTS) await store.screenshot({ path: `${SHOTS}/request-fulfil.png` });
  await store.getByRole('button', { name: 'Record fulfilment' }).click();
  await expect(store.getByText(`${number} fully fulfilled`)).toBeVisible();
  await expect(store.getByRole('list', { name: 'Request history' }).getByText('Fulfilled')).toBeVisible();
  await expect(store.getByText(/via STK-2019-\d{5}/)).toBeVisible();

  // Fulfil is no longer offered: no duplicate fulfilment.
  await expect(store.getByRole('button', { name: 'Fulfil' })).toHaveCount(0);

  // The department head is told it was fulfilled.
  await head.goto('/notifications');
  await expect(head.getByRole('list', { name: 'Notifications' }).getByText(new RegExp(`${number}.*fulfilled`, 'i')).first()).toBeVisible();
  if (SHOTS) await head.screenshot({ path: `${SHOTS}/request-detail.png`, fullPage: true });

  await Promise.all([head.close(), admin.close(), store.close()]);
});

test('approver rejects with a reason; the department sees it', async ({ browser }) => {
  const purpose = `E2E reject ${uid()}`;
  const head = await browser.newPage();
  await login(head, 'deptHead');
  await head.goto('/requests/new');
  await head.getByLabel('What are the items needed for?').fill(purpose);
  await chooseOption(head, 'Stock item', /Whiteboard Marker/);
  await head.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(head.getByText(/submitted for approval/)).toBeVisible();
  // The URL changes a moment before the detail page renders: wait for its heading.
  await expect(head.getByRole('heading', { level: 1 })).toHaveText(/^REQ-\d{4}-\d{5}$/);
  const number = (await head.getByRole('heading', { level: 1 }).textContent())!;
  // The creator cannot approve their own request (and approve is not offered to a department head at all).
  await expect(head.getByRole('button', { name: 'Approve' })).toHaveCount(0);

  const admin = await browser.newPage();
  await login(admin, 'admin');
  await admin.goto(head.url().replace(/^https?:\/\/[^/]+/, ''));
  await admin.getByRole('button', { name: 'Reject' }).click();
  const dialog = admin.getByRole('alertdialog');
  await dialog.getByRole('button', { name: 'Reject request' }).click();
  await expect(dialog.getByText('Give the reason for rejecting the request')).toBeVisible();
  await dialog.getByLabel('Reason').fill('Markers were issued last week');
  await dialog.getByRole('button', { name: 'Reject request' }).click();
  await expect(admin.getByText(`${number} rejected`)).toBeVisible();

  await head.reload();
  await expect(head.getByText('Rejected by').filter({ hasText: 'Markers were issued last week' })).toBeVisible();
  await expect(head.getByRole('button', { name: 'Cancel request' })).toHaveCount(0);
  await Promise.all([head.close(), admin.close()]);
});
