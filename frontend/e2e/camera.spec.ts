import { expect, test } from '@playwright/test';
import { login } from './helpers';

// Chromium's fake camera stands in for a phone or webcam (it shows a test pattern, not a QR code).
test.use({
  permissions: ['camera'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
});

test('starts the camera and releases it when the scanner is closed', async ({ page }) => {
  // Record every camera stream the page opens so we can check it is stopped afterwards.
  await page.addInitScript(() => {
    const streams: MediaStream[] = [];
    (window as unknown as { __streams: MediaStream[] }).__streams = streams;
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const s = await original(c);
      streams.push(s);
      return s;
    };
  });
  await login(page, 'storekeeper');
  await page.goto('/scan');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('button', { name: 'Stop camera' })).toBeVisible();
  await expect(page.locator('video')).toBeVisible();
  const live = () =>
    page.evaluate(() =>
      (window as unknown as { __streams: MediaStream[] }).__streams.flatMap((s) => s.getTracks()).filter((t) => t.readyState === 'live').length,
    );
  expect(await live()).toBeGreaterThan(0);

  // Leaving the page (client-side navigation) unmounts the scanner and must stop the camera.
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Dashboard' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect.poll(live).toBe(0);
});
