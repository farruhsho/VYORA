import type { Page, Request } from '@playwright/test';
import { expect, overflow, test } from './fixtures';

const LONG = '/en/series/the-last-platform-stub0001';
const SHORT = '/en/series/letters-to-osh-stub0002';

const isPhone = (page: Page) => page.viewportSize()!.width < 840;
/** The episode on screen. Its neighbours are loaded as well, and they wait. */
const player = (page: Page) => page.locator('[data-testid="app-player"][data-active]');
/** Every episode of the strip has its own sheets. Only the one on screen can be open. */
const lockedSheet = (page: Page) => player(page).getByTestId('app-locked-sheet');
/** The "more" menu of the player: a row per setting, and a row opens its own list in the same sheet. */
const menuSheet = (page: Page) => page.locator('dialog[open][data-testid="app-player-menu"]');
/** Picks one choice of a setting in the menu (Audio, Subtitles), which goes back to the list of settings. */
async function pick(page: Page, row: 'app-menu-audio' | 'app-menu-subtitles', choice: string) {
  const sheet = menuSheet(page);
  await sheet.getByTestId(row).click();
  await sheet.getByRole('radio', { name: choice }).click();
  await expect(sheet.getByTestId(row)).toContainText(choice);
}
const seconds = (page: Page) =>
  player(page)
    .locator('video')
    .evaluate((video: HTMLVideoElement) => video.currentTime);
const playing = (page: Page, timeout = 20_000) =>
  expect(player(page)).toHaveAttribute('data-status', 'playing', { timeout });

/**
 * A control of the playing episode, ready for a click. The controls leave after 3 s of play: a mouse brings them back by
 * moving over the picture, a finger by a tap on it, as a person would do. Without this the test would click through the
 * picture, and Playwright would scroll the strip to look for the button.
 */
async function control(page: Page, testId: string) {
  const button = player(page).getByTestId(testId);
  const reachable = () => button.evaluate((element) => getComputedStyle(element).pointerEvents !== 'none');
  for (let attempt = 0; attempt < 3 && !(await reachable()); attempt += 1) {
    if (isPhone(page)) {
      // A tap on the bare picture only brings the bars back; a second tap while they show pauses. The single tap waits
      // 250 ms for a possible double tap (a like), so give it time before trying again, or the retry would pause.
      await player(page).getByTestId('app-player-surface').tap();
      await page.waitForTimeout(700);
    } else {
      const box = (await player(page).boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3 + attempt * 10);
      await page.waitForTimeout(250);
    }
  }
  await expect.poll(reachable).toBe(true);
  return button;
}

/** Every request for a file of an episode, or for the right to load one. */
function mediaRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (request: Request) => {
    const { pathname } = new URL(request.url());
    if (pathname.includes('/media/v1/') || pathname.endsWith('/playback-token')) seen.push(pathname);
  });
  return seen;
}

async function refuseStatistics(page: Page) {
  await page.getByTestId('app-consent').getByRole('button', { name: 'Refuse' }).click();
  await expect(page.getByTestId('app-consent')).toBeHidden();
}

test('finds a series, watches episode 1 to its last second and goes on to the next one', async ({ page }) => {
  const events: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/v1/events') events.push(request.url());
  });
  await page.goto('/en/discover');
  await refuseStatistics(page);
  await page.getByTestId('app-series-poster').filter({ hasText: 'The Last Platform' }).first().click();
  await expect(page).toHaveURL(new RegExp(`${LONG}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'The Last Platform' })).toBeVisible();
  await page.getByTestId('app-series-watch').click();

  await expect(page).toHaveURL(/\/ep\/1$/);
  await playing(page);
  if (isPhone(page)) await expect(page.getByTestId('app-watch')).toHaveAttribute('data-full');
  // Played, not skipped: the whole episode.
  await expect(page.getByTestId('app-end-card')).toBeVisible({ timeout: 45_000 });
  expect(await seconds(page)).toBeGreaterThan(23);
  await expect(page).toHaveURL(/\/ep\/2$/, { timeout: 10_000 });
  await playing(page);
  await expect(page).toHaveTitle(/episode 2/);

  // The series page knows where to go on.
  await page.goto(LONG);
  await expect(page.getByTestId('app-series-watch')).toContainText('2');
  expect(events, 'nothing optional was sent').toEqual([]);
});

test('explains a closed episode with the real reason and loads no media for it', async ({ page }) => {
  const media = mediaRequests(page);
  await page.goto(`${LONG}/ep/11`);
  const sheet = lockedSheet(page);
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("can't be opened yet");
  await expect(sheet).toContainText('Episodes 1–10');
  // Nothing is offered that does not work.
  await expect(sheet.getByTestId(/^app-unlock-/)).toHaveCount(0);
  await page.waitForTimeout(2500);
  expect(media).toEqual([]);

  // The same reason from inside of the site.
  await page.goto(`${LONG}/episodes`);
  // The closed stills now start a row of their own at the end of the grid, where the question about statistics sticks
  // to the bottom of the window. A person answers it (or scrolls on); Playwright would only find it in the way.
  await page.getByTestId('app-consent').getByRole('button', { name: 'Refuse' }).click();
  await page.getByTestId('app-episode-11').click();
  await expect(page).toHaveURL(/\/ep\/11$/);
  await expect(lockedSheet(page)).toContainText("can't be opened yet");
});

test('keeps the second while the subtitles and the voice change', async ({ page }) => {
  await page.goto(LONG);
  await page.getByTestId('app-series-watch').click();
  await playing(page);
  await expect.poll(() => seconds(page), { timeout: 20_000 }).toBeGreaterThan(4);
  const before = await seconds(page);
  await (await control(page, 'app-player-settings')).click();
  const sheet = menuSheet(page);
  const voice = page.waitForRequest(/\/audio-ru/);
  await pick(page, 'app-menu-audio', 'Русский');
  await voice;
  await pick(page, 'app-menu-subtitles', 'Русский');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await playing(page);
  const after = await seconds(page);
  expect(after).toBeGreaterThanOrEqual(before);
  expect(after).toBeLessThan(before + 12);
  await expect(page.getByTestId('app-player-cue').first()).toHaveAttribute('lang', 'ru', { timeout: 15_000 });
});

test('renews a token that ends while the episode plays, without a pause', async ({ page }) => {
  const tokens = new Set<string>();
  const refused: string[] = [];
  page.on('response', (response) => {
    const token = /\/media\/v1\/([^/]+)\//.exec(response.url())?.[1];
    if (token) tokens.add(token);
    if (token && response.status() !== 200) refused.push(response.url());
  });
  // The tokens of this episode live for nine seconds.
  await page.goto(`${SHORT}/ep/2`);
  await playing(page);
  await page.evaluate(() => {
    const video = document.querySelector<HTMLVideoElement>('[data-testid="app-player"][data-active] video')!;
    const log = ((window as unknown as { stops: string[] }).stops = [] as string[]);
    for (const name of ['pause', 'waiting', 'emptied']) video.addEventListener(name, () => log.push(name));
  });
  await expect.poll(() => seconds(page), { timeout: 40_000 }).toBeGreaterThan(12);
  expect(await page.evaluate(() => (window as unknown as { stops: string[] }).stops)).toEqual([]);

  // The first token is over. What is loaded from here on has to come with the newest one.
  const at = await seconds(page);
  const known = new Set(tokens);
  await (await control(page, 'app-player-settings')).click();
  await pick(page, 'app-menu-audio', 'Русский');
  await expect.poll(() => [...tokens].some((token) => !known.has(token))).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => seconds(page)).toBeGreaterThan(at);
  expect(refused).toEqual([]);
});

test('works with the keyboard alone: find, play, change the subtitles', async ({ page }) => {
  test.skip(isPhone(page), 'a phone has no keyboard');
  /** Steps through the page like a person, until the element has the focus. */
  const tabTo = async (target: ReturnType<Page['getByTestId']>, limit = 60) => {
    for (let step = 0; step < limit; step += 1) {
      if (await target.evaluateAll((all) => all.some((element) => element.contains(document.activeElement))))
        return;
      await page.keyboard.press('Tab');
    }
    throw new Error(`not reached with Tab: ${target}`);
  };
  await page.goto('/en/search');
  await tabTo(page.getByRole('searchbox'));
  await page.keyboard.type('platform');
  await expect(page.getByTestId('app-suggestions')).toContainText('The Last Platform');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/q=platform/);
  await tabTo(page.getByTestId('app-series-poster').first());
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`${LONG}$`));
  await tabTo(page.getByTestId('app-series-watch'));
  await page.keyboard.press('Enter');
  await playing(page);
  await tabTo(player(page).getByTestId('app-player-settings'));
  await page.keyboard.press('Enter');
  const sheet = menuSheet(page);
  await tabTo(sheet.getByTestId('app-menu-subtitles'));
  await page.keyboard.press('Enter');
  const russian = sheet.getByRole('radio', { name: 'Русский' });
  await tabTo(russian);
  await page.keyboard.press('Enter');
  await expect(sheet.getByTestId('app-menu-subtitles')).toContainText('Русский');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(player(page).getByTestId('app-player-settings')).toBeFocused();
  await playing(page);
});

test('follows, saves and comes back to both', async ({ page }) => {
  await page.goto(SHORT);
  const save = page.getByTestId('app-series-save');
  await save.click();
  await expect(save).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(save).toHaveAttribute('aria-pressed', 'true');

  // Following needs an account. The way there leads back to the series, and nothing is lost on it.
  await page.getByTestId('app-series-follow').click();
  await expect(page).toHaveURL(/\/en\/login\?next=/);
  await page.getByLabel('Email').fill('viewer@example.test');
  await page.getByLabel('Password', { exact: true }).fill('browser-test');
  await page.getByRole('button', { name: 'Sign in', exact: true }).last().click();
  await expect(page).toHaveURL(new RegExp(`${SHORT}$`));
  // The saved state comes from the browser: the page is alive and a click does something.
  await expect(save).toHaveAttribute('aria-pressed', 'true');
  const follow = page.getByTestId('app-series-follow');
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
  await expect(save).toHaveAttribute('aria-pressed', 'true');
});

test('shows the feed, moves through it and explains a closed episode in it', async ({ page }) => {
  await page.goto('/en/feed');
  await playing(page);
  const at = page.getByTestId('app-feed');
  await expect(at).toBeVisible();
  const moves = async (text: string) => {
    // The item that is left becomes inert and gives the focus up: the keys go to the one on screen.
    await player(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(player(page)).toHaveAccessibleName(new RegExp(text));
    await expect(page.getByText(text).first()).toBeVisible();
  };
  await moves('Letters to Osh');
  await playing(page);
  expect(await overflow(page)).toBe(0);
  // The film, then an episode that is closed: it says why, and asks for no video.
  await moves('Cold Harbour');
  const media = mediaRequests(page);
  await player(page).focus();
  await page.keyboard.press('ArrowDown');
  await expect(lockedSheet(page)).toBeVisible();
  await expect(lockedSheet(page)).toContainText("can't be opened yet");
  await expect(lockedSheet(page).getByTestId(/^app-unlock-/)).toHaveCount(0);
  await expect(lockedSheet(page).getByRole('link', { name: 'All episodes' })).toHaveAttribute(
    'href',
    '/en/series/the-name-on-the-will-stub0004',
  );
  await page.waitForTimeout(1500);
  // No right to load episode 9 of the fourth title is asked for (`episodeId` in stub-catalog.mts), so no file of it.
  expect(media.filter((path) => path.includes('000001003009'))).toEqual([]);
});

test('starts the feed with the episode left in the middle, at its second', async ({ page }) => {
  await page.goto(`${SHORT}/ep/1`);
  await playing(page);
  await expect.poll(() => seconds(page), { timeout: 20_000 }).toBeGreaterThan(12);
  await (await control(page, 'app-player-toggle')).click();
  await expect(player(page)).toHaveAttribute('data-status', 'paused');
  await page.goto('/en/feed');
  const resume = page.getByTestId('app-feed-continue');
  await expect(resume).toContainText(/Continue: episode\s1 · 0:1\d/);
  await resume.click();
  await expect(page).toHaveURL(new RegExp(`${SHORT}/ep/1$`));
  await playing(page);
  expect(await seconds(page)).toBeGreaterThan(10);
});

test('says that the network is gone, keeps what is loaded and saves nothing it cannot send', async ({
  page,
  context,
}) => {
  await page.goto(SHORT);
  const save = page.getByTestId('app-series-save');
  await expect(save).toHaveAttribute('aria-pressed', 'false');
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(page.getByTestId('app-offline')).toContainText("You're offline");
  await expect(save).toBeDisabled();
  await expect(page.getByRole('heading', { level: 1, name: 'Letters to Osh' })).toBeVisible();
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByTestId('app-offline')).toBeEmpty();
  await save.click();
  await expect(save).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Saved to your list')).toBeVisible();
});

test('puts titles and links into the HTML, for readers without scripts', async ({ request }) => {
  const home = await (await request.get('/ru/discover')).text();
  expect(home).toContain('Последняя платформа');
  expect(home).toContain('/ru/series/the-last-platform-stub0001');
  const series = await (await request.get('/ru/series/the-last-platform-stub0001')).text();
  expect(series).toContain('Проводница находит');
  expect(series).toContain('application/ld+json');
  expect(series).toContain('/ru/series/the-last-platform-stub0001/ep/1"');
  // An old title in the address leads to the new one, and an unknown series is not a page.
  const old = await request.get('/ru/series/old-name-stub0001', { maxRedirects: 0 });
  expect(old.status()).toBe(308);
  expect(old.headers().location).toContain('/ru/series/the-last-platform-stub0001');
  expect((await request.get('/ru/series/nothing-stub9999')).status()).toBe(404);
  expect((await request.get(`${LONG}/ep/99`)).status()).toBe(404);
});

test('says what is wrong when there is no session, and works after the next try', async ({ page }) => {
  await page.route('**/api/v1/guest-sessions', (route) =>
    route.fulfill({ status: 503, json: { error: { code: 'SERVICE_UNAVAILABLE', message: 'down' } } }),
  );
  await page.goto('/en/feed');
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible({ timeout: 30_000 });
  // The public catalog stays readable.
  await page.goto('/en/discover');
  await expect(page.getByRole('heading', { name: 'Trending now' })).toBeVisible();
  await expect(page.getByTestId('app-series-poster').first()).toBeVisible();
  await page.goto('/en/feed');
  await expect(retry).toBeVisible({ timeout: 30_000 });
  await page.unroute('**/api/v1/guest-sessions');
  await retry.click();
  await playing(page);
});

test('tells a visitor from a country without the service, and offers no dead button', async ({ page }) => {
  await page.route('**/api/v1/guest-sessions', (route) =>
    route.fulfill({ status: 403, json: { error: { code: 'REGION_NOT_SERVED', message: 'region' } } }),
  );
  await page.goto('/en/discover');
  await expect(page.getByRole('heading', { level: 1 })).toContainText("isn't in your country yet");
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});
