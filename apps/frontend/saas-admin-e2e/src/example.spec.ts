import { test, expect } from '@playwright/test';

test('redirects signed-out visitors from admin pages to sign-in', async ({ page }) => {
  await page.goto('/agents/new');

  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  await expect(
    page.getByRole('heading', { level: 1, name: /^(Sign in|Connect Supabase to sign in)$/ }),
  ).toBeVisible();
});
