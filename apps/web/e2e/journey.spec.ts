import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, overflow, test } from './fixtures';

/**
 * The visible result of wave 1 against the real API (playwright.real.config.ts): the demo catalogue of
 * `apps/backend/src/cli/content` on the start page, a series, an episode that plays from the protected HLS stream, a
 * locked episode with its real reason, search, a film and the feed. The pictures land in docs/progress/wave-1, where
 * people look at them.
 */
const SERIES = '/en/series/demo-name-on-the-will';
const FILM = '/en/series/demo-rooftop-at-dusk';
const SHOTS = process.env.WALK_SHOTS ?? path.resolve(__dirname, '../../../docs/progress/wave-1');
mkdirSync(SHOTS, { recursive: true });

const size = (page: Page) => (page.viewportSize()!.width < 840 ? 'phone' : 'desktop');
const shoot = (page: Page, name: string) =>
  page.screenshot({ path: path.join(SHOTS, `${name}-${size(page)}.png`), animations: 'disabled' });
const player = (page: Page) => page.locator('[data-testid="app-player"][data-active]');
const seconds = (page: Page) =>
  player(page)
    .locator('video')
    .evaluate((video: HTMLVideoElement) => video.currentTime);
const playing = (page: Page) =>
  expect(player(page)).toHaveAttribute('data-status', 'playing', { timeout: 60_000 });

/** Every answer for a file of an episode, with its status. */
function media(page: Page): { path: string; status: number }[] {
  const seen: { path: string; status: number }[] = [];
  page.on('response', (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith('/media/v1/')) seen.push({ path: pathname, status: response.status() });
  });
  return seen;
}

/** Pictures that the browser could not show. */
const brokenImages = (page: Page) =>
  page.evaluate(() =>
    [...document.images]
      .filter(
        (image) => image.complete && image.getBoundingClientRect().width > 0 && image.naturalWidth === 0,
      )
      .map((image) => image.currentSrc || image.src),
  );

test('a stranger finds a demo title on the start page and opens it', async ({ page }) => {
  await page.goto('/en/discover');
  // The API runs in Kyrgyzstan (playwright.real.config.ts), where no question about optional data comes first.
  await expect(page.getByTestId('app-consent')).toHaveCount(0);
  const poster = page.getByTestId('app-series-poster').filter({ hasText: 'The Name on the Will' }).first();
  await expect(poster).toBeVisible();
  await expect.poll(() => brokenImages(page)).toEqual([]);
  expect(await overflow(page)).toBe(0);
  await shoot(page, '01-discover');

  await poster.click();
  // The address of a title is its name in the language of the page and a short id; the slug of the catalogue leads there.
  await expect(page).toHaveURL(/\/en\/series\/demo-the-name-on-the-will-[a-z0-9]+$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Demo: The Name on the Will' })).toBeVisible();
  await expect(page.getByTestId('app-series-watch')).toBeVisible();
  await expect.poll(() => brokenImages(page)).toEqual([]);
  expect(await overflow(page)).toBe(0);
  await shoot(page, '02-series');
});

test('plays episode 1 from the protected stream of the API', async ({ page }) => {
  const files = media(page);
  await page.goto(SERIES);
  await page.getByTestId('app-series-watch').click();
  await expect(page).toHaveURL(/\/ep\/1$/);
  await playing(page);
  await expect.poll(() => seconds(page), { timeout: 30_000 }).toBeGreaterThan(2);
  // The playlist and the segments come from the media gate with a token, and every one of them was allowed.
  expect(files.some(({ path }) => path.endsWith('.m3u8'))).toBe(true);
  expect(files.some(({ path }) => /\.(m4s|ts|mp4)$/.test(path))).toBe(true);
  expect(files.filter(({ status }) => status >= 400)).toEqual([]);
  await shoot(page, '03-watch');
});

test('a locked episode says why and loads no video', async ({ page }) => {
  const files = media(page);
  await page.goto(`${SERIES}/ep/11`);
  const sheet = player(page).getByTestId('app-locked-sheet');
  await expect(sheet).toBeVisible({ timeout: 30_000 });
  await expect(sheet).toContainText("can't be opened yet");
  await expect(sheet).toContainText('Episodes 1–10');
  await page.waitForTimeout(2000);
  expect(files).toEqual([]);
  await shoot(page, '04-locked');
});

test('search finds the Russian title by its English name', async ({ page }) => {
  await page.goto('/en/search');
  await page.getByRole('searchbox').fill('Ranks');
  await expect(page.getByTestId('app-suggestions')).toContainText('Hall of Ranks', { timeout: 15_000 });
  await page.getByRole('searchbox').press('Enter');
  await expect(page).toHaveURL(/q=Ranks/);
  await expect(
    page.getByTestId('app-series-poster').filter({ hasText: 'Hall of Ranks' }).first(),
  ).toBeVisible();
  await expect.poll(() => brokenImages(page)).toEqual([]);
  await shoot(page, '05-search');
});

test('a film has its own page', async ({ page }) => {
  await page.goto(FILM);
  await expect(page.getByRole('heading', { level: 1, name: 'Demo: Rooftop at Dusk' })).toBeVisible();
  await expect.poll(() => brokenImages(page)).toEqual([]);
  expect(await overflow(page)).toBe(0);
  await shoot(page, '06-film');
});

test('the feed starts with a demo episode and plays it', async ({ page }) => {
  await page.goto('/en/feed');
  // While the server streams the page, React holds the next part in a hidden copy outside of <main> for a moment.
  await expect(page.locator('#main').getByTestId('app-feed')).toBeVisible();
  await playing(page);
  await expect.poll(() => seconds(page), { timeout: 30_000 }).toBeGreaterThan(1);
  await shoot(page, '07-feed');
});
