import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';
import { expect, overflow, test } from './fixtures';

/**
 * Pictures of every viewer screen and state in Russian, English and Arabic, to look at: `test-results/screens`. On the
 * way it checks what a machine can check: nothing wider than the screen, no broken picture, contrast, names and roles.
 */
const AXE = readFileSync(createRequire(__filename).resolve('axe-core/axe.min.js'), 'utf8');

const SERIES = 'series/the-last-platform-stub0001';
const SCREENS: Record<string, string> = {
  discover: 'discover',
  series: SERIES,
  episodes: `${SERIES}/episodes`,
  film: 'series/cold-harbour-stub0003',
  watch: `${SERIES}/ep/1`,
  locked: `${SERIES}/ep/11`,
  feed: 'feed',
  trending: 'discover/trending',
  explore: 'discover/explore',
  'explore-empty': 'discover/explore?audio=kk',
  genre: 'discover/genre/mystery',
  collection: 'discover/collection/one-night',
  language: 'discover/language/ru',
  'language-empty': 'discover/language/kk',
  search: 'search',
  'search-results': 'search?q=the',
  'search-empty': 'search?q=zzzz',
  unavailable: 'unavailable',
  missing: 'series/nothing-stub9999',
};
const SIZES = { phone: [390, 844], desktop: [1440, 900] } as const;

async function refuseStatistics(page: Page) {
  // The question has its own pictures; here it would cover the lower part of every screen.
  await page.goto('/en/discover');
  await page.getByTestId('app-consent').getByRole('button').first().click();
  await expect(page.getByTestId('app-consent')).toBeHidden();
}

async function settled(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(700);
}

async function check(page: Page, name: string) {
  expect.soft(await overflow(page), `${name}: wider than the screen`).toBe(0);
  const broken = await page
    .locator('img')
    .evaluateAll((all) =>
      (all as HTMLImageElement[])
        .filter((img) => img.complete && img.naturalWidth === 0)
        .map((img) => img.src),
    );
  expect.soft(broken, `${name}: broken pictures`).toEqual([]);
  await page.evaluate(AXE);
  const found = await page.evaluate(async () => {
    const { axe } = window as unknown as {
      axe: { run: (options: object) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> };
    };
    const result = await axe.run({
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
      // Text over video has no one background to measure; its scrim is measured in the kit.
      rules: { 'video-caption': { enabled: false } },
    });
    return result.violations.map(
      ({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html.slice(0, 160)).join(' | ')}`,
    );
  });
  expect.soft(found, `${name}: accessibility`).toEqual([]);
}

for (const locale of ['ru', 'en', 'ar'] as const) {
  for (const [size, [width, height]] of Object.entries(SIZES)) {
    test(`${locale} ${size}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await refuseStatistics(page);
      for (const [name, path] of Object.entries(SCREENS)) {
        await page.goto(`/${locale}/${path}`);
        await settled(page);
        await page.screenshot({ path: `test-results/screens/${locale}-${size}-${name}.png` });
        if (!['watch', 'locked', 'feed'].includes(name)) {
          await page.screenshot({
            path: `test-results/screens/${locale}-${size}-${name}-full.png`,
            fullPage: true,
          });
        }
        await check(page, `${locale} ${size} ${name}`);
      }
    });
  }
}

test('small and large phones', async ({ page }) => {
  await refuseStatistics(page);
  for (const [width, height] of [
    [320, 568],
    [360, 640],
    [390, 664],
    [430, 932],
    [768, 1024],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const name of ['discover', 'series', 'film', 'watch', 'locked', 'feed', 'search-results'] as const) {
      await page.goto(`/ru/${SCREENS[name]}`);
      await settled(page);
      await page.screenshot({ path: `test-results/screens/ru-${width}x${height}-${name}.png` });
      expect.soft(await overflow(page), `${name} at ${width}`).toBe(0);
    }
  }
});

test('states: question, sheets, full player, end, offline, errors', async ({ page, context }) => {
  for (const locale of ['ru', 'en', 'ar'] as const) {
    for (const [size, [width, height]] of Object.entries(SIZES)) {
      const shot = async (name: string) => {
        await page.waitForTimeout(500);
        await page.screenshot({ path: `test-results/screens/${locale}-${size}-state-${name}.png` });
      };
      await context.clearCookies();
      await page.setViewportSize({ width, height });
      await page.goto(`/${locale}/discover`);
      await expect(page.getByTestId('app-consent')).toBeVisible();
      await shot('consent');
      await page.getByTestId('app-consent').getByRole('button').first().click();

      // From inside of the site, so a phone shows the player alone.
      await page.goto(`/${locale}/${SERIES}`);
      await page.getByTestId('app-series-watch').click();
      const player = page.locator('[data-testid="app-player"][data-active]');
      await expect(player).toHaveAttribute('data-status', 'playing', { timeout: 30_000 });
      await player.focus();
      await shot('player');
      await player.getByTestId('app-player-languages').click();
      await shot('languages');
      await page.keyboard.press('Escape');
      if (size === 'phone') {
        await player.getByTestId('app-player-episodes').click();
        await shot('episodes');
        await page.keyboard.press('Escape');
      }
      await player.locator('video').evaluate((video: HTMLVideoElement) => {
        video.currentTime = video.duration - 1;
      });
      await expect(page.getByTestId('app-end-card')).toBeVisible({ timeout: 10_000 });
      await shot('next');

      await page.goto(`/${locale}/series/cold-harbour-stub0003`);
      await page.getByTestId('app-series-watch').click();
      await expect(player).toHaveAttribute('data-status', 'playing', { timeout: 30_000 });
      await player.locator('video').evaluate((video: HTMLVideoElement) => {
        video.currentTime = video.duration - 1;
      });
      await expect(page.getByTestId('app-end-card')).toBeVisible({ timeout: 10_000 });
      await shot('film-end');

      // The feed for somebody who follows nobody, and has no account.
      await page.goto(`/${locale}/feed?mode=following`);
      await settled(page);
      await shot('following');

      // The API is down: every list says so and offers another try.
      await page.route('**/api/v1/**', (route) =>
        route.fulfill({ status: 503, json: { error: { code: 'SERVICE_UNAVAILABLE', message: 'down' } } }),
      );
      for (const name of ['feed', 'search-results', 'discover'] as const) {
        await page.goto(`/${locale}/${SCREENS[name]}`);
        await page.waitForTimeout(6000);
        await shot(`error-${name}`);
      }
      await page.unroute('**/api/v1/**');

      await page.goto(`/${locale}/feed`);
      await expect(player).toHaveAttribute('data-status', 'playing', { timeout: 30_000 });
      await context.setOffline(true);
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await shot('offline');
      await context.setOffline(false);
    }
  }
});
