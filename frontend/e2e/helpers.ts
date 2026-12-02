import { expect, type Page } from '@playwright/test';

export const ACCOUNTS = {
  admin: { username: 'admin', password: 'Admin@2019' },
  storekeeper: { username: 'storekeeper', password: 'Store@2019' },
  deptHead: { username: 'depthead.ict', password: 'Head@2019' },
  auditor: { username: 'auditor', password: 'Audit@2019' },
} as const;

export async function login(page: Page, who: keyof typeof ACCOUNTS, path = '/login') {
  await page.goto(path);
  await page.getByLabel('Username').fill(ACCOUNTS[who].username);
  await page.getByLabel('Password').fill(ACCOUNTS[who].password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
}
