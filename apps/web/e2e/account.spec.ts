import axe from 'axe-core';
import { createHmac, randomUUID } from 'node:crypto';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { Client } from 'pg';
import { expect, overflow, test } from './fixtures';

/**
 * The account in real Chrome, against the real API, its database and real encoded episodes. Nothing is simulated except
 * a broken network, where a test says so. The spec writes what cannot be taken back (a new major version of the terms,
 * suspended accounts, switched feature flags), so it runs only against a test database of its own. Needs:
 *
 * - `ACCOUNT_DATABASE_URL`: the database of the API under test, whose name ends with `_test`, for example
 *   `postgresql://app:app_dev_only@localhost:54329/app_w1_5b_test`. The API runs with `EMAIL_DRIVER=dev-outbox`, because
 *   the links are read from its mailbox;
 * - `ACCOUNT_SERIES`: slug of a published series whose first two episodes are free and have a video;
 * - optional `ACCOUNT_SHOTS`: folder of the screenshots, `test-results/account` by default;
 * - the web app in front of that API at the `baseURL` of the Playwright project that runs this file.
 */
const DATABASE = process.env.ACCOUNT_DATABASE_URL ?? '';
const SERIES = process.env.ACCOUNT_SERIES ?? '';
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const DESKTOP = { viewport: { width: 1440, height: 900 } };
/** The smallest phone of QUALITY_BAR 6. */
const NARROW = { width: 320, height: 568 };
/** Pictures to look at. Another Playwright run empties `test-results`, so a run beside others can name its own folder. */
const SHOTS = process.env.ACCOUNT_SHOTS ?? 'test-results/account';

test.skip(!DATABASE || !SERIES, 'Set ACCOUNT_DATABASE_URL and ACCOUNT_SERIES (see the top of this file)');

/** Never the shared database of the API: only one whose name says it is for tests. */
function isTestDatabase(url: string): boolean {
  try {
    return /_test$/.test(decodeURIComponent(new URL(url).pathname.slice(1)));
  } catch {
    return false;
  }
}
if (DATABASE && !isTestDatabase(DATABASE)) {
  throw new Error(
    'ACCOUNT_DATABASE_URL must name a test database (its name ends with _test). Nothing was written.',
  );
}

const db = new Client({ connectionString: DATABASE });
/** What the owner had chosen before the run, given back at the end. */
let mfaBefore: boolean | undefined;
test.beforeAll(async () => {
  await db.connect();
  const { rows } = await db.query<{ enabled: boolean }>('SELECT enabled FROM feature_flags WHERE key = $1', [
    'viewer_mfa',
  ]);
  mfaBefore = rows[0]?.enabled;
});
test.afterAll(async () => {
  if (mfaBefore !== undefined) await openFeature('viewer_mfa', mfaBefore);
  await db.end();
});

interface Person {
  email: string;
  password: string;
}
const newPerson = (): Person => ({
  email: `e2e-${randomUUID().slice(0, 8)}@example.test`,
  password: `lantern ${randomUUID()}`,
});

/** The newest link for this address, written after `since`. */
async function mailedLink(email: string, since: Date): Promise<string> {
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const { rows } = await db.query<{ body_text: string }>(
          'SELECT body_text FROM dev_mailbox WHERE to_email = $1 AND created_at >= $2 ORDER BY created_at DESC LIMIT 1',
          [email, since],
        );
        link = /https?:\/\/\S+/.exec(rows[0]?.body_text ?? '')?.[0];
        return link;
      },
      { timeout: 20_000, message: `a mail to ${email}` },
    )
    .toBeTruthy();
  // The API writes the address of its own configuration. Only the part after the origin belongs to the app.
  const { pathname, search } = new URL(link!);
  return `${pathname}${search}`;
}
/** Mails are cut to the second by the clock of another process. */
const now = () => new Date(Date.now() - 1000);

const openFeature = (key: string, enabled: boolean) =>
  db.query('UPDATE feature_flags SET enabled = $2 WHERE key = $1', [key, enabled]);

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name });

async function choose(page: Page, testId: string, option: string) {
  await page.getByTestId(testId).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

/** The form on one page (desktop) or in three steps (phone). */
async function register(page: Page, person: Person, { year = '1990', next = '/en/profile' } = {}) {
  await page.goto(`/en/register?next=${encodeURIComponent(next)}`);
  const isPhone = page.viewportSize()!.width < 840;
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(person.email);
  await page.getByLabel('Password', { exact: true }).fill(person.password);
  if (isPhone) await button(page, 'Next').click();
  await choose(page, 'app-birth-month', 'March');
  await choose(page, 'app-birth-year', year);
  if (isPhone) await button(page, 'Next').click();
  for (const box of await page.getByRole('checkbox', { name: /^I (accept|have read)/ }).all())
    await box.check();
  await button(page, 'Create account').click();
}

async function signIn(page: Page, { email, password }: Person, next = '/en/profile') {
  await page.goto(`/en/login?next=${encodeURIComponent(next)}`);
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await button(page, 'Sign in').click();
}

/**
 * Signing out ends with a full load. Until the session provider ignores the end of a session that it ended itself (change
 * request to W1-5A), that load goes to the start page or to the sign-in page, whichever comes last. The next address
 * waits for it, or that load would cut it off.
 */
async function signOut(page: Page) {
  await page.goto('/en/settings/account');
  await button(page, 'Sign out here').click();
  await page.waitForURL((url) => !url.pathname.endsWith('/settings/account'));
  await page.waitForLoadState('networkidle');
  await expect(
    page.getByRole('link', { name: 'Sign in' }).or(heading(page, 'Welcome back')).first(),
  ).toBeVisible();
}

/** A new account, signed in on this page. */
async function join(page: Page): Promise<Person> {
  const person = newPerson();
  await register(page, person);
  await expect(heading(page, 'Your account is ready')).toBeVisible();
  await button(page, 'Continue').click();
  await expect(page).toHaveURL(/\/en\/profile$/);
  return person;
}

/** The API adds a short id to the slug. */
const firstEpisode = (page: Page) => page.locator(`a[href^="/en/series/${SERIES}"][href$="/ep/1"]`);
const playing = (page: Page) => page.locator('[data-testid="app-player"][data-status="playing"]').first();
const second = (page: Page): Promise<number> =>
  playing(page)
    .locator('video')
    .evaluate((video: HTMLVideoElement) => video.currentTime);

async function phone(browser: Browser): Promise<[BrowserContext, Page]> {
  const context = await browser.newContext({ ...PHONE, locale: 'en-US' });
  return [context, await context.newPage()];
}

/** One-time code of an authenticator app (RFC 6238), from the key the page shows. */
function appCode(key: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...key.replace(/\s/g, '')]
    .map((char) => alphabet.indexOf(char).toString(2).padStart(5, '0'))
    .join('');
  const bytes = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const digest = createHmac('sha1', bytes).update(counter).digest();
  const offset = digest.at(-1)! & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

test.describe('from the first episode to a second device', () => {
  test.describe.configure({ mode: 'serial' });
  const person = newPerson();
  let saved = 0;

  test('a guest watches, registers on a phone and keeps what he watched', async ({ browser }) => {
    const [context, page] = await phone(browser);
    await page.goto(`/en/series/${SERIES}/ep/1`);
    // 8 s into the episode, or its middle when it is shorter than 16 s (the demo episodes last 9 s): the place has to stay
    // inside the episode, before it ends and the next one starts.
    const duration = () =>
      playing(page)
        .locator('video')
        .evaluate((video: HTMLVideoElement) => video.duration);
    await expect.poll(duration, { timeout: 60_000 }).toBeGreaterThan(0);
    const midway = Math.min(8, (await duration()) / 2);
    await expect.poll(() => second(page), { timeout: 60_000 }).toBeGreaterThan(midway);
    // Leaving the player is what saves the place, as for everybody who puts the phone away.
    await page.goto('/en/my-list');
    const card = firstEpisode(page);
    await expect(card).toBeVisible();

    // A slow connection: the question arrives after the person already pressed Continue. It is asked all the same, and
    // the page stays until it is answered (BR-750).
    await page.route('**/api/v1/me/guest-merge/preview', async (route) => {
      await new Promise((done) => setTimeout(done, 3000));
      await route.continue();
    });
    const since = now();
    await register(page, person, { next: '/en/my-list' });
    await button(page, 'Continue').click();
    const question = page.getByTestId('app-merge');
    await expect(question).toContainText('1 episode in progress');
    await expect(page).toHaveURL(/\/en\/register/);
    await page.screenshot({ path: `${SHOTS}/merge-phone.png` });
    await question.getByRole('button', { name: 'Add to my account' }).click();
    await button(page, 'Continue').click();
    await expect(page).toHaveURL(/\/en\/my-list$/);
    await expect(card).toBeVisible();

    const link = await mailedLink(person.email, since);
    await page.goto(link);
    await expect(heading(page, 'Address confirmed')).toBeVisible();
    // The secret does not stay in the address bar.
    await expect(page).toHaveURL(/\/en\/verify-email$/);
    await page.goto('/en/profile');
    await expect(page.getByText(person.email).first()).toBeVisible();
    await expect(page.getByText('Confirm your email')).toHaveCount(0);

    // A link works once, and the second visit explains itself.
    await page.goto(link);
    await expect(heading(page, "This link doesn't work any more")).toBeVisible();

    const { rows } = await db.query<{ position_ms: number }>(
      `SELECT p.position_ms FROM watch_progress p JOIN users u ON u.id = p.user_id WHERE u.email = $1`,
      [person.email],
    );
    expect(rows).toHaveLength(1);
    saved = rows[0]!.position_ms / 1000;
    expect(saved).toBeGreaterThan(midway);
    await context.close();
  });

  test('a second device signs in and goes on at the same second', async ({ page }) => {
    await page.setViewportSize(DESKTOP.viewport);
    await signIn(page, person, '/en/my-list');
    await expect(page).toHaveURL(/\/en\/my-list$/);
    await firstEpisode(page).click();
    await expect(playing(page)).toBeVisible({ timeout: 60_000 });
    const started = await second(page);
    expect(started).toBeGreaterThanOrEqual(saved - 1);
    expect(started).toBeLessThan(saved + 4);
  });
});

test('only the keyboard: register, change a setting, sign out', async ({ page }) => {
  await page.setViewportSize(DESKTOP.viewport);
  const person = newPerson();
  await page.goto('/en/register?next=/en/settings/playback');
  const email = page.getByRole('textbox', { name: 'Email', exact: true });
  await expect(email).toBeVisible();
  const focused = () =>
    page.evaluate(
      () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '',
    );
  /** Goes on with Tab until the element has the focus, so an element that no key can reach fails the test. */
  const tabTo = async (target: ReturnType<Page['getByRole']>) => {
    for (let presses = 0; presses < 40; presses++) {
      if (await target.evaluate((element) => element === document.activeElement)) return;
      await page.keyboard.press('Tab');
    }
    throw new Error(`Tab never reached ${String(target)}. The focus is on "${await focused()}"`);
  };
  const ring = () =>
    page.evaluate(() => {
      const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(document.activeElement!);
      return (outlineStyle !== 'none' && parseFloat(outlineWidth) > 0) || boxShadow !== 'none';
    });

  await tabTo(email);
  await page.keyboard.type(person.email);
  await tabTo(page.getByLabel('Password', { exact: true }));
  await page.keyboard.type(person.password);
  for (const [testId, text] of [
    ['app-birth-month', 'March'],
    ['app-birth-year', '1990'],
  ] as const) {
    await tabTo(page.getByTestId(testId));
    await page.keyboard.press('Enter');
    await page.keyboard.type(text);
    await expect(page.getByRole('option', { name: text, exact: true })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('listbox')).toHaveCount(0);
  }
  for (const box of await page.getByRole('checkbox', { name: /^I (accept|have read)/ }).all()) {
    await tabTo(box);
    await page.keyboard.press('Space');
    await expect(box).toBeChecked();
  }
  await tabTo(button(page, 'Create account'));
  expect(await ring()).toBe(true);
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Your account is ready')).toBeVisible();
  await tabTo(button(page, 'Continue'));
  await page.keyboard.press('Enter');

  const autoplay = page.getByRole('switch', { name: 'Play the next episode automatically' });
  await expect(autoplay).toBeChecked();
  await tabTo(autoplay);
  await page.keyboard.press('Space');
  await expect(autoplay).not.toBeChecked();
  await expect(page.getByTestId('app-toast')).toContainText('Saved');
  await page.reload();
  await expect(autoplay).not.toBeChecked();

  await page.goto('/en/settings/account');
  await tabTo(button(page, 'Sign out here'));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
});

test('refuses somebody who is too young without saying why, and stays closed', async ({ page }) => {
  const child = newPerson();
  await register(page, child, { year: String(new Date().getFullYear() - 8) });
  await expect(heading(page, "We can't create an account for you")).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(/\bage\b|\bold\b|young|\byears?\b/i);
  await page.goto('/en/register');
  await expect(heading(page, "We can't create an account for you")).toBeVisible();
  const { rows } = await db.query('SELECT 1 FROM users WHERE email = $1', [child.email]);
  expect(rows).toEqual([]);
});

test('a forgotten password: the link sets a new one and ends every other session', async ({
  page,
  browser,
}) => {
  const person = await join(page);
  const [other, otherPage] = await phone(browser);
  await otherPage.goto('/en/forgot-password');
  await otherPage.getByRole('textbox', { name: 'Email', exact: true }).fill(person.email);
  const since = now();
  await button(otherPage, 'Send the link').click();
  await expect(heading(otherPage, 'Check your email')).toBeVisible();

  await otherPage.goto(await mailedLink(person.email, since));
  await expect(otherPage).toHaveURL(/\/en\/reset-password$/);
  const password = `harbour ${randomUUID()}`;
  await otherPage.getByLabel('New password', { exact: true }).fill(password);
  await otherPage.getByLabel('Repeat the new password').fill(password);
  await button(otherPage, 'Save the new password').click();
  await expect(heading(otherPage, 'Password changed')).toBeVisible();

  // The first browser is out, and its next page says so instead of breaking.
  await page.goto('/en/settings/security');
  await expect(page).toHaveURL(/\/en\/login\?next=/);
  await signIn(page, person);
  await expect(page.getByRole('alert').first()).toBeVisible();
  await signIn(page, { ...person, password });
  await expect(page).toHaveURL(/\/en\/profile$/);
  await other.close();
});

test('two-step sign-in: turn it on, sign in with a code and with a recovery code', async ({ page }) => {
  test.slow();
  const person = await join(page);
  // Closed for viewers until the owner opens it, so it is not offered before. The switch may still be on from an earlier
  // run that stopped halfway, and the API keeps switches for a while.
  await openFeature('viewer_mfa', false);
  await expect(async () => {
    await page.goto('/en/settings/security');
    await expect(heading(page, 'How you sign in')).toBeVisible({ timeout: 3000 });
    await expect(heading(page, 'Two-step sign-in')).toHaveCount(0, { timeout: 1000 });
  }).toPass({ timeout: 90_000 });
  await openFeature('viewer_mfa', true);
  await expect(async () => {
    await page.reload();
    await expect(button(page, 'Turn on')).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 60_000 });
  await button(page, 'Turn on').click();
  const sheet = page.getByTestId('app-two-step');
  await expect(sheet.getByRole('img', { name: 'QR code for the authenticator app' })).toBeVisible();
  const key = (await page.getByTestId('app-setup-key').innerText()).trim();
  await page.screenshot({ path: `${SHOTS}/two-step-scan.png` });
  await sheet.getByRole('button', { name: 'Next' }).click();
  await sheet.getByLabel('Code').fill(appCode(key));
  await expect(sheet.getByRole('heading', { name: 'Recovery codes' })).toBeVisible();
  const codes = await sheet.locator('ol li').allInnerTexts();
  expect(codes.length).toBeGreaterThanOrEqual(8);
  // The codes are never shown again, so the sheet waits for "I have saved the codes".
  await expect(sheet.getByRole('button', { name: 'Done' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeVisible();
  await sheet.getByRole('checkbox', { name: 'I have saved the codes' }).check();
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText(/^On since /)).toBeVisible();

  await signOut(page);
  await signIn(page, person);
  // The code of this half minute is used up, so the next one is needed.
  await page.getByLabel('Code').fill(appCode(key, Date.now() + 30_000));
  await expect(page).toHaveURL(/\/en\/profile$/);

  await signOut(page);
  await signIn(page, person);
  await button(page, 'Use a recovery code').click();
  await page.getByLabel('Recovery code').fill(codes[0]!);
  await button(page, 'Verify').click();
  await expect(page).toHaveURL(/\/en\/profile$/);
  await page.goto('/en/settings/security');
  await expect(page.getByText(`${codes.length - 1} recovery codes are left.`)).toBeVisible();
});

test('changes the address only after the link, and signs out a device that is not his', async ({
  page,
  browser,
}) => {
  const person = await join(page);
  const [context, other] = await phone(browser);
  await signIn(other, person);
  await expect(other).toHaveURL(/\/en\/profile$/);

  await page.goto('/en/settings/security');
  await page.getByRole('button', { name: /^Sign out of / }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByTestId('app-toast')).toContainText('Signed out of');
  await other.goto('/en/settings/account');
  await expect(other).toHaveURL(/\/en\/login\?next=/);
  await context.close();

  const changed = newPerson().email;
  await page.goto('/en/settings/account');
  await button(page, 'Change email').click();
  await page.getByRole('textbox', { name: 'New email', exact: true }).fill(changed);
  const since = now();
  await button(page, 'Send the link').click();
  await expect(page.getByText(`Open the link that we sent to ${changed}`)).toBeVisible();
  await page.goto(await mailedLink(changed, since));
  await expect(page.getByText('From now on you sign in with this address.')).toBeVisible();
  await page.goto('/en/profile');
  await expect(page.getByText(changed).first()).toBeVisible();
});

test('deletes the account, and brings it back within the 30 days', async ({ page }) => {
  const person = await join(page);
  await page.goto('/en/settings/delete-account');
  await button(page, 'Delete my account').click();
  const box = page.getByRole('checkbox', { name: 'I understand what will be deleted' });
  await expect(box).toBeFocused();
  await box.check();
  await button(page, 'Delete my account').click();
  await expect(heading(page, 'This account will be deleted')).toBeVisible();
  // Nothing of the account opens any more, except the way back.
  await page.goto('/en/my-list');
  await expect(heading(page, 'This account will be deleted')).toBeVisible();
  await button(page, 'Keep my account').click();
  await expect(heading(page, 'My List')).toBeVisible();
  await page.goto('/en/profile');
  await expect(page.getByText(person.email).first()).toBeVisible();
});

test('new terms: a notice on the profile, then the sign-in asks for them and goes on', async ({ page }) => {
  const person = await join(page);
  // What the owner does when the terms change in a way that needs a new yes (BR-1411). Acceptances are evidence and
  // stay, so each run publishes the next major version instead of taking one back.
  const { rows } = await db.query<{ major: number }>(
    `SELECT max(version_major) AS major FROM legal_documents WHERE doc_type = 'TERMS' AND published_at IS NOT NULL`,
  );
  const major = rows[0]!.major + 1;
  await db.query(
    `INSERT INTO legal_documents (id, doc_type, version, version_major, version_minor, locale, title, body_markdown,
       effective_at, published_at, created_at, updated_at)
     SELECT gen_random_uuid(), doc_type, $1, $2, 0, locale, title, body_markdown, now(), now(), now(), now()
       FROM legal_documents WHERE doc_type = 'TERMS' AND version_major = $3 AND published_at IS NOT NULL`,
    [`${major}.0`, major, major - 1],
  );

  // The API keeps the current versions for a minute; the owner's screen clears that, a row written here does not.
  await expect(async () => {
    await page.goto('/en/profile');
    await expect(page.getByText('We updated our documents')).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 90_000 });
  await signOut(page);
  await signIn(page, person, '/en/my-list/history');
  await expect(heading(page, 'Our documents have changed')).toBeVisible();
  await expect(page).toHaveURL(/\/en\/legal\/accept\?next=/);
  // Nothing is ticked for him, and the button explains what is missing.
  await button(page, 'Accept and continue').click();
  const box = page.getByRole('checkbox', { name: /^I accept the Terms of Service/ });
  await expect(box).toBeFocused();
  await expect(page.getByText('Tick the box to continue.')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/legal-accept.png`, fullPage: true });
  await box.check();
  await button(page, 'Accept and continue').click();
  await expect(page).toHaveURL(/\/en\/my-list\/history$/);
  await page.goto('/en/profile');
  await expect(page.getByText('We updated our documents')).toHaveCount(0);
  const proof = await db.query<{ version: string }>(
    `SELECT a.version FROM legal_acceptances a JOIN users u ON u.id = a.user_id
      WHERE u.email = $1 AND a.doc_type = 'TERMS'`,
    [person.email],
  );
  expect(proof.rows.map(({ version }) => version)).toContain(`${major}.0`);
});

test('with "Refuse" nothing optional is sent, and watching works', async ({ page }) => {
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && /\/events\b/.test(request.url())) sent.push(request.url());
  });
  await page.goto('/en/settings/privacy');
  const usage = page.getByRole('switch', { name: 'Share how I use the app' });
  if (await usage.isChecked()) await usage.click();
  await expect(usage).not.toBeChecked();
  await expect
    .poll(async () => {
      const response = await page.request.get('/api/v1/me/consents');
      const state = (await response.json()) as { consents: { purpose: string; granted: boolean }[] };
      return state.consents.find(({ purpose }) => purpose === 'ANALYTICS')?.granted;
    })
    .toBe(false);
  sent.length = 0;
  await page.goto('/en/discover');
  await page.goto(`/en/series/${SERIES}/ep/1`);
  await expect.poll(() => second(page), { timeout: 60_000 }).toBeGreaterThan(5);
  await page.goto('/en/my-list/history');
  await expect(firstEpisode(page)).toBeVisible();
  expect(sent).toEqual([]);
});

const GUEST_SCREENS = {
  login: '/login',
  register: '/register',
  forgot: '/forgot-password',
  'reset-ended': '/reset-password',
  'verify-ended': '/verify-email',
  terms: '/legal/terms',
  'guest-profile': '/profile',
  'guest-continue': '/my-list',
  'guest-favorites': '/my-list/favorites',
  'guest-following': '/my-list/following',
  'guest-history': '/my-list/history',
  'guest-settings': '/settings',
  'guest-privacy': '/settings/privacy',
};
const MEMBER_SCREENS = {
  profile: '/profile',
  continue: '/my-list',
  favorites: '/my-list/favorites',
  following: '/my-list/following',
  history: '/my-list/history',
  'settings-account': '/settings/account',
  'settings-security': '/settings/security',
  'settings-language': '/settings/language',
  'settings-playback': '/settings/playback',
  'settings-privacy': '/settings/privacy',
  'settings-delete': '/settings/delete-account',
};
const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * Presses a button of the series page once the page knows who is there (it asks for the viewer state only then), and
 * waits until the server has kept it: leaving the page earlier would cancel the request.
 */
async function press(page: Page, testId: string, saved: string) {
  const known = page.waitForResponse((response) => response.url().includes('/viewer-state'));
  await page.goto(`/en/series/${SERIES}`);
  await known;
  const kept = page.waitForResponse(
    (response) => response.request().method() === 'PUT' && response.url().includes(saved),
  );
  const control = page.getByTestId(testId).first();
  await control.click();
  expect((await kept).ok()).toBe(true);
  await expect(control).toHaveAttribute('aria-pressed', 'true');
}

/** What axe finds on this page, as "rule: element". */
async function barriers(page: Page): Promise<string[]> {
  await page.evaluate(axe.source);
  return page.evaluate(async (tags) => {
    const { violations } = await (window as unknown as { axe: typeof axe }).axe.run(document, {
      runOnly: { type: 'tag', values: tags },
    });
    return violations.flatMap(({ id, nodes }) => nodes.map(({ target }) => `${id}: ${target.join(' ')}`));
  }, RULES);
}

/**
 * Controls of the page content smaller than 44 px (QUALITY_BAR 2), which axe does not check: its rule stops at 24. A box
 * counts by its label and a field by its frame, which is what takes the tap. A link inside running text is exempt.
 */
function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const controls = document.querySelectorAll<HTMLElement>(
      'main :is(button, a[href], input:not([type="hidden"]), select, textarea, [role="tab"])',
    );
    return [...controls].flatMap((control) => {
      const field = control.matches('input, select, textarea') ? control.parentElement : null;
      const target = control.closest('label') ?? field ?? control;
      const { width, height } = target.getBoundingClientRect();
      const hidden = width === 0 || height === 0 || target.closest('[inert], [aria-hidden="true"]') !== null;
      if (hidden || getComputedStyle(target).display === 'inline') return [];
      if (Math.min(width, height) >= 43.5) return [];
      const name = (control.getAttribute('aria-label') ?? target.textContent ?? '').trim().slice(0, 40);
      return [`${Math.round(width)}x${Math.round(height)} "${name}"`];
    });
  });
}

/**
 * The innermost elements of the page content that stand out of the screen at the side. A strip that scrolls sideways by
 * itself (the tabs of My List) keeps its parts reachable. The frame around the content (header, tab bar) belongs to the
 * shell and is checked there.
 */
function sticksOut(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const out = (element: Element) => {
      const { left, right, width: size } = element.getBoundingClientRect();
      return size > 0 && (left < -0.5 || right > width + 0.5);
    };
    const scrolls = (element: Element) => /auto|scroll/.test(getComputedStyle(element).overflowX);
    const inStrip = (element: Element): boolean => {
      const parent = element.parentElement;
      return parent !== null && parent.tagName !== 'MAIN' && (scrolls(parent) || inStrip(parent));
    };
    return [...document.querySelectorAll('main *')]
      .filter((element) => out(element) && ![...element.children].some(out) && !inStrip(element))
      .map(
        (element) => `${element.tagName.toLowerCase()} "${(element.textContent ?? '').trim().slice(0, 30)}"`,
      );
  });
}

/**
 * Opens each screen at both widths: the direction, no sideways scrolling (also at 320 px, and for the content with text
 * at 200 %), no barrier, 44 px targets, and a picture to look at.
 */
async function visit(page: Page, locale: string, screens: Record<string, string>) {
  const problems: string[] = [];
  for (const [name, path] of Object.entries(screens)) {
    await page.goto(`/${locale}${path}`);
    await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.getByTestId('app-loading')).toHaveCount(0);
    for (const [size, { viewport }] of Object.entries({ phone: PHONE, desktop: DESKTOP })) {
      await page.setViewportSize(viewport);
      if ((await overflow(page)) > 0) problems.push(`${locale} ${name} ${size}: wider than the screen`);
      for (const barrier of await barriers(page)) problems.push(`${locale} ${name} ${size}: ${barrier}`);
      for (const small of await smallTargets(page)) {
        problems.push(`${locale} ${name} ${size}: small target ${small}`);
      }
      await page.screenshot({ path: `${SHOTS}/${locale}-${name}-${size}.png`, fullPage: true });
    }
    await page.setViewportSize(NARROW);
    if ((await overflow(page)) > 0) problems.push(`${locale} ${name} 320: wider than the screen`);
    // Sizes are in rem, so a larger root size is what a larger text setting does to the page.
    await page.setViewportSize(PHONE.viewport);
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    for (const part of await sticksOut(page)) {
      problems.push(`${locale} ${name} text 200 %: ${part} stands out`);
    }
    await page.screenshot({ path: `${SHOTS}/${locale}-${name}-text-200.png`, fullPage: true });
    await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  }
  // Soft, so that one language with a problem does not hide those of the next.
  expect.soft(problems).toEqual([]);
}

for (const locale of ['en', 'ru', 'ar']) {
  test(`every screen of a guest in ${locale}`, async ({ page }) => {
    test.slow();
    await visit(page, locale, GUEST_SCREENS);
  });
}

test('every screen of an account in three languages', async ({ page }) => {
  test.slow();
  await page.goto(`/en/series/${SERIES}/ep/1`);
  await expect.poll(() => second(page), { timeout: 60_000 }).toBeGreaterThan(5);
  await press(page, 'app-series-save', '/me/favorites/');
  const person = newPerson();
  await register(page, person);
  await page.getByTestId('app-merge').getByRole('button', { name: 'Add to my account' }).click();
  await button(page, 'Continue').click();
  await expect(page).toHaveURL(/\/en\/profile$/);
  await press(page, 'app-series-follow', '/me/follows/');
  await page.goto('/en/my-list/following');
  await expect(page.getByRole('button', { name: /^Unfollow / })).toBeVisible();
  for (const locale of ['en', 'ru', 'ar']) await visit(page, locale, MEMBER_SCREENS);
});

test('says what is wrong while loading, after an error, without a network and for a suspended account', async ({
  page,
  context,
}) => {
  const person = await join(page);
  const lists = '**/api/v1/me/history?*';

  // One handler for the whole story: the page may ask more than once (a new session, a retry), and every request waits
  // for the same answer. A request that the page gave up on has nobody to answer.
  let answer: 'wait' | 'fail' | 'real' = 'wait';
  const waiting: (() => void)[] = [];
  await page.route(lists, async (route) => {
    if (answer === 'wait') await new Promise<void>((done) => waiting.push(done));
    if (answer === 'real') return route.fallback();
    await route
      .fulfill({ status: 500, json: { error: { code: 'INTERNAL_ERROR', message: '-', requestId: 'r-1' } } })
      .catch(() => undefined);
  });
  await page.goto('/en/my-list/history');
  await expect(page.getByTestId('app-loading')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/state-loading.png` });
  answer = 'fail';
  for (const done of waiting) done();
  await expect(button(page, 'Try again')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/state-error.png` });
  answer = 'real';
  await button(page, 'Try again').click();
  await expect(page.getByText('Nothing here yet')).toBeVisible();

  await page.goto('/en/settings/playback');
  const saver = page.getByRole('switch', { name: 'Data saver' });
  await expect(saver).not.toBeChecked();
  await context.setOffline(true);
  await saver.click();
  // The choice was not saved, so it does not look saved.
  await expect(saver).not.toBeChecked();
  await expect(page.getByTestId('app-toast')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/state-offline.png` });
  await context.setOffline(false);
  await saver.click();
  await expect(page.getByTestId('app-toast').filter({ hasText: 'Saved' })).toBeVisible();

  // What an administrator does (BR-1430). Its own screen belongs to another package.
  await db.query(
    `UPDATE users SET status = 'SUSPENDED', suspension_reason = 'Copied films in comments',
       suspended_until = now() + interval '30 days' WHERE email = $1`,
    [person.email],
  );
  await expect(async () => {
    await page.goto('/en/my-list');
    await expect(heading(page, 'Your account is suspended')).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 90_000 });
  await expect(page.getByText('Copied films in comments')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/state-suspended.png` });
  await page.getByRole('link', { name: 'A copy of my data' }).click();
  await expect(button(page, 'Prepare the file')).toBeVisible();
});
