import { COOKIES } from '@platform/contracts/dist/common';
import type { Page } from '@playwright/test';
import { expect, overflow, test } from './fixtures';

const SIZES = [
  ['desktop', 1440, 900],
  ['phone', 390, 844],
] as const;

async function signIn(page: Page, account: 'viewer' | 'staff') {
  await page.getByLabel('Email').fill(`${account}@example.test`);
  await page.getByLabel('Password', { exact: true }).fill('browser-test');
  await page.getByRole('button', { name: 'Sign in' }).click();
  if (account === 'staff') await page.getByLabel('Code').fill('000000');
}

test('chooses the language once, and an address with a language stays', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'ru-RU' });
  const page = await context.newPage();
  await page.goto('/discover');
  await expect(page).toHaveURL(/\/ru\/discover$/);
  await page.goto('/en/discover');
  await expect(page).toHaveURL(/\/en\/discover$/);
  await context.close();
});

test('sends security headers with a fresh nonce, and the address of every language', async ({ request }) => {
  const [first, second] = [await request.get('/en'), await request.get('/en')];
  const policy = first.headers()['content-security-policy']!;
  expect(policy).toContain("'strict-dynamic'");
  expect(policy).not.toMatch(/script-src[^;]*unsafe/);
  expect(policy).not.toBe(second.headers()['content-security-policy']);
  expect(first.headers()['x-content-type-options']).toBe('nosniff');
  expect(first.headers()['x-powered-by']).toBeUndefined();
  const html = await first.text();
  // Every script of the page carries the nonce.
  const nonce = /'nonce-([^']+)'/.exec(policy)![1]!;
  const scripts = html.match(/<script(?![^>]*application\/ld\+json)[^>]*>/g)!;
  expect(scripts.filter((tag) => !tag.includes(`nonce="${nonce}"`))).toEqual([]);
  expect(html.match(/hreflang="/gi)?.length).toBeGreaterThanOrEqual(17);
});

test('shows the catalog to a guest, at phone and desktop width', async ({ page }) => {
  await page.goto('/en/discover');
  await expect(page.getByRole('heading', { name: 'Trending now' })).toBeVisible();
  expect((await page.context().cookies()).map(({ name }) => name)).toContain(COOKIES.guestToken);
  for (const [name, width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    expect(await overflow(page)).toBe(0);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `test-results/pages/discover-${name}.png` });
  }
  await page.goto('/en');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  for (const [name, width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    expect(await overflow(page)).toBe(0);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `test-results/pages/landing-${name}.png`, fullPage: true });
  }
});

test('lets the keyboard skip the navigation', async ({ page }) => {
  await page.goto('/ar/discover');
  await page.keyboard.press('Tab');
  const link = page.locator('a[href="#main"]');
  await expect(link).toBeFocused();
  expect((await link.boundingBox())!.height).toBeGreaterThan(40);
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
});

test('signs staff in with a second factor, and shows only the areas they may open', async ({ page }) => {
  await page.goto('/admin/audit?result=DENIED');
  await expect(page).toHaveURL(/\/en\/login\?next=/);
  await page.screenshot({ path: 'test-results/pages/login-desktop.png' });
  await signIn(page, 'staff');
  await expect(page).toHaveURL(/\/admin\/audit\?result=DENIED$/);
  const rows = page.getByRole('table').getByRole('row');
  await expect(rows).toHaveCount(4);
  await page.getByRole('searchbox').fill('wallet');
  await expect(page).toHaveURL(/action=wallet/);
  await page.screenshot({ path: 'test-results/pages/admin-audit-desktop.png' });
  await page.goto('/studio');
  await expect(page.getByRole('cell', { name: 'Development' }).first()).toBeVisible();
  await page.screenshot({ path: 'test-results/pages/studio-desktop.png' });
});

test('continues a session after the short cookie ended', async ({ page, context }) => {
  await page.goto('/admin/audit');
  await signIn(page, 'staff');
  await expect(page.getByRole('table')).toBeVisible();
  await context.clearCookies({ name: COOKIES.accessToken });
  // On the server: the guard asks the browser to refresh, and the page opens.
  await page.goto('/admin/audit');
  await expect(page.getByRole('table')).toBeVisible();
  await context.clearCookies({ name: COOKIES.accessToken });
  // In the browser: the call is repeated after the refresh.
  await page.getByRole('searchbox').fill('role');
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(4);
  expect((await context.cookies()).map(({ name }) => name)).toContain(COOKIES.accessToken);
});

test('hides the staff areas from a viewer, and unknown pages answer 404', async ({ page }) => {
  await page.goto('/ru/login');
  await page.getByLabel('Почта').or(page.locator('input[type=email]')).first().fill('viewer@example.test');
  await page.locator('input[type=password]').fill('browser-test');
  await page.locator('button[type=submit]').click();
  await page.waitForURL(/\/ru(\/discover)?$/);
  for (const path of ['/admin/audit', '/studio', '/ru/no-such-page', '/admin/no-such-page']) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
  }
  await page.screenshot({ path: 'test-results/pages/not-found.png' });
  await page.goto('/ru/settings/security');
  await expect(page.getByText('Pixel 9')).toBeVisible();
});
