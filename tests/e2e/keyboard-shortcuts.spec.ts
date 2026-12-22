import { expect, test } from '@playwright/test';

import { blockAnalytics } from '../analytics-guard';

test.beforeEach(async ({ page }) => {
  await blockAnalytics(page);
  await page.goto('/');
});

test('keyboard shortcuts navigate, focus search, and stay out of text inputs', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Search clinics by name or service' });

  // A press before hydration attaches the shortcut listener is dropped, so
  // retry it as the command palette tests do (#414).
  await expect(async () => {
    await page.keyboard.press('/');
    await expect(search).toBeFocused({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await search.fill('clinic');
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0);

  await search.fill('');
  await search.blur();
  await page.keyboard.press('?');
  const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(help).toBeVisible();
  await expect(help.getByText('Focus clinic search')).toBeVisible();
  await expect(help.getByText('Go to Clinics')).toBeVisible();
  await expect(help.getByText('Go to My vouchers')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.keyboard.press('g');
  await page.keyboard.press('m');
  await expect(page).toHaveURL(/\/my$/);
  await page.keyboard.press('g');
  await page.keyboard.press('h');
  await expect(page).toHaveURL(/\/$/);
});