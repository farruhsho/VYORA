import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const players = (page: Page) => page.getByTestId('app-player');
const time = (page: Page, index: number) =>
  players(page)
    .nth(index)
    .locator('video')
    .evaluate((video: HTMLVideoElement) => video.currentTime);

test.beforeEach(async ({ page }) => {
  await page.goto('/en/dev/kit');
  await page.locator('#player').scrollIntoViewIfNeeded();
  await expect(players(page).first()).toHaveAttribute('data-status', 'playing', { timeout: 15_000 });
});

test('plays HLS under the production policy, resumes at the saved second and reports progress', async ({
  page,
}) => {
  expect(await time(page, 0)).toBeGreaterThanOrEqual(2);
  await expect(page.getByTestId('player-log')).toContainText('"watchedMs"', { timeout: 15_000 });
  // The grant starts at 2 s, so the first report comes at about 12 s.
  const line = await page.getByTestId('player-log').locator('li').last().innerText();
  const report = JSON.parse(line.slice(line.indexOf('{'))) as {
    positionMs: number;
    watchedMs: number;
    final: boolean;
  };
  expect(report.final).toBe(false);
  expect(report.watchedMs).toBeGreaterThanOrEqual(10_000);
  expect(report.watchedMs).toBeLessThan(11_000);
  expect(report.positionMs).toBeGreaterThan(11_500);
});

test('loads the next episode ahead and starts it with one key', async ({ page }) => {
  const second = players(page).nth(1).locator('video');
  await expect
    .poll(() => second.evaluate((video: HTMLVideoElement) => video.readyState))
    .toBeGreaterThanOrEqual(3);
  await expect(players(page).nth(1)).toHaveAttribute('data-status', 'poster');

  await players(page).first().focus();
  const pageScroll = await page.evaluate(() => scrollY);
  await page.keyboard.press('ArrowDown');
  await expect(players(page).nth(1)).toHaveAttribute('data-status', 'playing');
  await expect(players(page).first()).not.toHaveAttribute('data-status', 'playing');
  // The film strip moved, not the page.
  expect(await page.evaluate(() => scrollY)).toBe(pageScroll);
  await expect(page.getByTestId('player-log')).toContainText('"final":true');
});

test('answers to the keyboard and to the pointer', async ({ page }) => {
  const player = players(page).first();
  await player.focus();
  await page.keyboard.press('k');
  await expect(player).toHaveAttribute('data-status', 'paused');
  const before = await time(page, 0);
  await page.keyboard.press('ArrowRight');
  expect(await time(page, 0)).toBeCloseTo(before + 5, 0);
  await page.keyboard.press('k');
  await expect(player).toHaveAttribute('data-status', 'playing');
  await page.keyboard.press('m');
  expect(await player.locator('video').evaluate((video: HTMLVideoElement) => video.muted)).toBe(false);
  await player.getByTestId('app-player-toggle').click();
  await expect(player).toHaveAttribute('data-status', 'paused');
});

test('draws subtitles, changes their language and the audio track', async ({ page }) => {
  const player = players(page).first();
  await expect(player.getByTestId('app-player-cue')).toBeVisible({ timeout: 15_000 });
  await player.getByRole('button', { name: 'Audio and subtitles' }).click();
  const sheet = page.getByRole('dialog', { name: 'Audio and subtitles' });
  const audio = page.waitForRequest(/episode-1\/audio-ru/);
  await sheet.getByRole('group', { name: 'Audio language' }).getByText('Русский').click();
  await audio;
  await sheet.getByRole('group', { name: 'Subtitles' }).getByText('Русский').click();
  await page.keyboard.press('Escape');
  await expect(player).toHaveAttribute('data-status', 'playing');
  await expect(player.getByTestId('app-player-cue')).toHaveAttribute('lang', 'ru', { timeout: 15_000 });
});

test('survives an expired token: asks for a new one and goes on', async ({ page }) => {
  const player = players(page).first();
  const refused = page.waitForResponse((response) => response.url().includes('/media/v1/expired/'));
  const renewed = page.waitForRequest(/\/media\/v1\/renewed\//);
  await page.getByTestId('expire-token').click();
  // Everything ahead may be loaded already. Episode two still has segments to fetch.
  await player.focus();
  await page.keyboard.press('ArrowDown');
  expect((await refused).status()).toBe(403);
  await renewed;
  await expect(page.getByTestId('player-log')).toContainText('new token');
  await expect(players(page).nth(1)).toHaveAttribute('data-status', 'playing', { timeout: 15_000 });
  const at = await time(page, 1);
  await expect.poll(() => time(page, 1)).toBeGreaterThan(at + 1);
});

test('stops for the stream limit and goes on after it', async ({ page }) => {
  const player = players(page).first();
  await page.getByTestId('stream-limit').click();
  await expect(player).toHaveAttribute('data-status', 'paused');
  await page.screenshot({ path: 'test-results/kit/en-desktop-stream-limit.png' });
  await player.getByRole('button', { name: 'Stop other streams' }).click();
  await expect(player).toHaveAttribute('data-status', 'playing');
});
