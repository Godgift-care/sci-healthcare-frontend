import { expect, test, type Page } from '@playwright/test';

import { blockAnalytics } from '../analytics-guard';
import {
  CLINIC,
  FUNDED_VOUCHER,
  PROVIDER,
  SERVICE_BY_CODE,
  SERVICE_CATALOGUE,
} from './fixtures';
import { mockBackend, useMockWallet, waitForHydration } from './helpers';

/**
 * Language switching persists (#153).
 *
 * The visitor picks a language in the footer switcher; every translated
 * string on the page follows. The choice has to outlive the page it was made
 * on: a client-side navigation keeps the provider mounted, and a full reload
 * rebuilds it from storage. If either lost the choice, the translations would
 * be useless to the people who need them most.
 */

const VOUCHER_ID = '42';

/**
 * The footer switcher. It sits in the footer on every route and at every
 * width, so one selector serves both projects.
 */
function languageSwitcher(page: Page) {
  return page.locator('#language-select');
}

/**
 * The header collapses into a menu button below `sm`, so the nav links are
 * only reachable once the menu is open. Open it when it is there.
 */
async function openNavMenu(page: Page): Promise<void> {
  const menu = page.getByRole('button', { name: 'Open menu' });
  if (await menu.isVisible()) await menu.click();
}

/**
 * React reports a hydration mismatch as an uncaught error (#418). The server
 * renders English, so the client has to start from English too and apply the
 * stored language afterwards — otherwise every page load of a translated
 * visitor starts with a broken hydration.
 */
function overflow(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
}

function hydrationErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => {
    if (/#4\d\d|hydrat|did not match/i.test(error.message)) {
      errors.push(error.message);
    }
  });
  return errors;
}

test.beforeEach(async ({ page }) => {
  await blockAnalytics(page);
  await useMockWallet(page, PROVIDER);
  await mockBackend(page, {
    provider: CLINIC,
    vouchers: [FUNDED_VOUCHER(VOUCHER_ID)],
    voucherById: { [VOUCHER_ID]: FUNDED_VOUCHER(VOUCHER_ID) },
    services: SERVICE_CATALOGUE,
    serviceByCode: SERVICE_BY_CODE,
  });
});

test.describe('Language switching persists (#153)', () => {
  test('keeps French across a navigation and a reload', async ({ page }) => {
    const errors = hydrationErrors(page);

    await page.goto(`/vouchers/${VOUCHER_ID}`);
    await expect(page.getByText(`Voucher #${VOUCHER_ID}`)).toBeVisible();

    await languageSwitcher(page).selectOption('fr');

    // The page is translated as soon as the choice is made.
    await expect(page.getByText(`Bon #${VOUCHER_ID}`, { exact: true })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Historique' }),
    ).toBeVisible();
    // The switcher's own label follows the language it is in.
    await expect(languageSwitcher(page)).toHaveAttribute(
      'aria-label',
      'Choisir la langue',
    );

    // A client-side navigation keeps the provider mounted.
    await openNavMenu(page);
    await page.getByRole('link', { name: 'Clinic desk' }).first().click();
    await expect(page).toHaveURL(/\/clinic$/);
    await expect(
      page.getByRole('heading', { name: 'Bureau clinique' }),
    ).toBeVisible();

    // A reload rebuilds the provider: the choice comes back from storage.
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Bureau clinique' }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');

    // The server rendered English; the client has to start from there too.
    expect(errors).toEqual([]);
  });

  test('keeps Swahili across a reload', async ({ page }) => {
    await page.goto(`/vouchers/${VOUCHER_ID}`);
    await expect(page.getByText(`Voucher #${VOUCHER_ID}`)).toBeVisible();

    await languageSwitcher(page).selectOption('sw');

    await expect(page.getByText(`Vocha #${VOUCHER_ID}`, { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Historia' })).toBeVisible();

    await page.reload();
    await expect(page.getByText(`Vocha #${VOUCHER_ID}`, { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Historia' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'sw');
  });

  test('keeps Yoruba across a reload and formats its dates', async ({
    page,
  }) => {
    const errors = hydrationErrors(page);

    await page.goto(`/vouchers/${VOUCHER_ID}`);
    await expect(page.getByText(`Voucher #${VOUCHER_ID}`)).toBeVisible();

    await languageSwitcher(page).selectOption('yo');

    // Every translated string follows, including the switcher's own label.
    await expect(page.getByText(`Vóṣà #${VOUCHER_ID}`)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ìtàn' })).toBeVisible();
    await expect(languageSwitcher(page)).toHaveAttribute(
      'aria-label',
      'Yan èdè',
    );
    await expect(page.locator('html')).toHaveAttribute('lang', 'yo');

    const expiry = await page.evaluate(() =>
      new Intl.DateTimeFormat('yo-NG', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(new Date('2026-06-19T10:00:00.000Z')),
    );
    await expect(
      page.getByText(expiry).filter({ visible: true }).first(),
    ).toBeVisible();
    await expect(
      page.getByText('$3.00').filter({ visible: true }).first(),
    ).toBeVisible();

    expect(await overflow(page)).toBeLessThanOrEqual(0);

    await page.reload();
    await expect(page.getByText(`Vóṣà #${VOUCHER_ID}`)).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'yo');
    expect(await overflow(page)).toBeLessThanOrEqual(0);

    expect(errors).toEqual([]);
  });

  test('keeps Hausa across a reload and formats its dates', async ({ page }) => {
    const errors = hydrationErrors(page);

    await page.goto(`/vouchers/${VOUCHER_ID}`);
    await expect(page.getByText(`Voucher #${VOUCHER_ID}`)).toBeVisible();

    await languageSwitcher(page).selectOption('ha');

    await expect(page.getByText(`Takardar shaida #${VOUCHER_ID}`, { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Tarihi' })).toBeVisible();
    await expect(languageSwitcher(page)).toHaveAttribute('aria-label', 'Zaɓi harshe');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ha');

    const expiry = await page.evaluate(() =>
      new Intl.DateTimeFormat('ha-NG', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(new Date('2026-06-19T10:00:00.000Z')),
    );
    await expect(page.getByText(expiry).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText('$3.00').filter({ visible: true }).first()).toBeVisible();

    expect(await overflow(page)).toBeLessThanOrEqual(0);

    await page.reload();
    await expect(page.getByText(`Takardar shaida #${VOUCHER_ID}`, { exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ha');
    expect(await overflow(page)).toBeLessThanOrEqual(0);

    expect(errors).toEqual([]);
  });

  test('applies the stored language to a page opened directly', async ({ page }) => {
    const errors = hydrationErrors(page);

    await page.goto(`/vouchers/${VOUCHER_ID}`);
    await waitForHydration(languageSwitcher(page));
    await languageSwitcher(page).selectOption('fr');
    await expect(page.getByText(`Bon #${VOUCHER_ID}`, { exact: true })).toBeVisible();

    // A different URL, loaded from scratch rather than navigated to.
    await page.goto('/clinic');
    await expect(
      page.getByRole('heading', { name: 'Bureau clinique' }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');

    // The server rendered English; the client has to start from there too.
    expect(errors).toEqual([]);
  });

  test('leaves English as the default for a first-time visitor', async ({
    page,
  }) => {
    await page.goto(`/vouchers/${VOUCHER_ID}`);

    await expect(languageSwitcher(page)).toHaveValue('en');
    await expect(page.getByText(`Voucher #${VOUCHER_ID}`)).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });
});

/**
 * The services pages (#264). Their copy lives in the `services` namespace, so
 * the catalogue and the per-service comparison page follow the chosen
 * language — including the search field and the price, which is formatted
 * with the active locale.
 */
test.describe('services pages (#264)', () => {
  test('translates the catalogue and the comparison page', async ({ page }) => {
    await page.goto('/services');
    await expect(page.getByRole('heading', { name: 'Find care by service' })).toBeVisible();

    await languageSwitcher(page).selectOption('fr');
    await expect(page.getByRole('heading', { name: 'Trouver des soins par prestation' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Catalogue des prestations' })).toBeVisible();
    await expect(page.getByLabel('Rechercher une prestation')).toBeVisible();
    // Numbers follow the locale: French writes a decimal comma.
    await expect(page.getByText('$3,00 – $4,50')).toBeVisible();

    await page.goto('/services/101');
    await expect(
      page.getByRole('heading', { name: 'Cliniques proposant cette prestation' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: /Financer les soins/i }).first()).toBeVisible();

    await languageSwitcher(page).selectOption('sw');
    await expect(
      page.getByRole('heading', { name: 'Kliniki zinazotoa huduma hii' }),
    ).toBeVisible();

    await page.goto('/services');
    await expect(page.getByRole('heading', { name: 'Tafuta huduma unayohitaji' })).toBeVisible();

    await languageSwitcher(page).selectOption('yo');
    await expect(page.getByRole('heading', { name: 'Àkójọ iṣẹ́' })).toBeVisible();
    await expect(page.getByText('kílíníkì 1')).toBeVisible();
  });
});

/**
 * Browser language on the first visit (#277). There is no stored choice yet,
 * so a French browser must receive `lang="fr"` in the server HTML — not an
 * English document that is relabelled after hydration.
 */
test.describe('browser language detection (#277)', () => {
  test.use({ locale: 'fr-FR' });

  test('server-renders French for a French browser', async ({ page }) => {
    const response = await page.request.get(`/vouchers/${VOUCHER_ID}`, {
      headers: { 'accept-language': 'fr-FR,fr;q=0.9,en;q=0.8' },
    });
    const html = await response.text();
    expect(html).toContain('lang="fr"');
    expect(html).toContain('dir="ltr"');
  });

  test('first load is French with no English flash', async ({ page }) => {
    const errors = hydrationErrors(page);

    await page.goto(`/vouchers/${VOUCHER_ID}`);
    await expect(page.getByText(`Bon #${VOUCHER_ID}`, { exact: true })).toBeVisible();
    await expect(languageSwitcher(page)).toHaveValue('fr');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');

    expect(errors).toEqual([]);
  });
});
