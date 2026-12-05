import { test, expect } from '@playwright/test';

test('shows the voice orb introduction and serves its install script', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle('Voice assistant');
  await expect(page.getByRole('heading', { name: 'This voice assistant lives on a website' })).toBeVisible();
  await page.addScriptTag({ url: '/orb-loader.js' });
  expect(await page.evaluate(() => 'DiwaOrb' in window)).toBe(true);
});

test('explains how to select an agent for the voice preview', async ({ page }) => {
  await page.goto('/preview');

  await expect(page).toHaveTitle('Voice assistant preview · DIWA AI Agents');
  await expect(page.getByRole('heading', { name: 'Choose an agent to preview' })).toBeVisible();
});

test('keeps voice disabled when the playground is opened directly', async ({ page }) => {
  await page.goto('/playground');

  await expect(page).toHaveTitle('Voice playground · DIWA AI Agents');
  await expect(page.getByText('Open this from the admin panel')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start conversation' })).toBeDisabled();
});
