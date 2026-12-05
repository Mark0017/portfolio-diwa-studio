import { test, expect } from '@playwright/test';

test('introduces the portfolio and links to the projects', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle(/^Mark Dave Zepeda \|/);
  const hero = page.getByRole('region', { name: 'Mark Dave Zepeda' });
  await expect(hero.getByRole('heading', { level: 1, name: 'Mark Dave Zepeda', exact: true })).toBeVisible();
  const navigation = page.getByRole('navigation', { name: 'Primary' });
  await navigation.getByRole('link', { name: 'Projects', exact: true }).click();
  await expect(page).toHaveURL(/#projects$/);
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'AI Solutions', exact: true })).toBeVisible();
});
