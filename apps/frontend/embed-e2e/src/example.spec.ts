import { test, expect } from '@playwright/test';

test('shows the widget introduction and serves its install script', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle('DIWA chat widget');
  await expect(page.getByRole('heading', { name: 'This chat widget runs on websites' })).toBeVisible();
  await page.addScriptTag({ url: '/embed-loader.js' });
  expect(await page.evaluate(() => 'Diwa' in window)).toBe(true);
});

test('explains how to select an agent for the chat preview', async ({ page }) => {
  await page.goto('/preview');

  await expect(page).toHaveTitle('Live preview – DIWA AI Agents');
  await expect(page.getByRole('heading', { name: 'Choose an agent to preview' })).toBeVisible();
  await expect(page.getByText('Install snippet', { exact: true })).toBeVisible();
});
