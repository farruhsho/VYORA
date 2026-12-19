import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { Client } from 'pg';
import { expect, overflow, test } from './fixtures';

/**
 * Coins on the web in real Chrome, against the real API and its database (playwright.real.config.ts, projects
 * `money-phone` and `money-desktop`). Nothing is simulated: the server decides every price, debit and offer. The
 * owner's price list in som is in place but no payment provider has credentials, so the shop and the plans say that
 * payments open later. Needs, besides what that config needs:
 *
 * - `MONEY_DATABASE_URL` (default `ACCOUNT_DATABASE_URL`): the database of the API under test; its name ends with `_test`;
 * - `MONEY_SERIES` (default `ACCOUNT_SERIES`): slug of a published series whose episode `MONEY_EPISODE` (default 11, as
 *   in the demo catalogue) is locked, sold for coins, and has a video;
 * - the built API in `MONEY_BACKEND_DIST` (default `apps/backend/dist`), with the folder of its `.env` in
 *   `REAL_API_ENV_DIR` as for the API itself. TEST coins never come from this file: it marks the new account as a test
 *   account, as the owner does (BR-804), and the wallet's own code credits the TEST coins that a sandbox payment would
 *   (BR-801), with its lock, ledger and idempotency key.
 */
const DATABASE = process.env.MONEY_DATABASE_URL ?? process.env.ACCOUNT_DATABASE_URL ?? '';
const SERIES = process.env.MONEY_SERIES ?? process.env.ACCOUNT_SERIES ?? '';
const EPISODE = Number(process.env.MONEY_EPISODE ?? 11);
const BACKEND = path.resolve(__dirname, '../../backend');
const DIST = path.resolve(process.env.MONEY_BACKEND_DIST ?? path.join(BACKEND, 'dist'));
const ENV_DIR = process.env.REAL_API_ENV_DIR ?? BACKEND;
const SHOTS = process.env.MONEY_SHOTS ?? 'test-results/money';
mkdirSync(SHOTS, { recursive: true });

// The acceptance of W2-4 runs here: a missing database, series or wallet fails the run instead of skipping it.
if (!DATABASE || !SERIES) {
  throw new Error(
    'Set ACCOUNT_DATABASE_URL and ACCOUNT_SERIES, or their MONEY_ forms (see the top of this file)',
  );
}
if (!/_test$/.test(decodeURIComponent(new URL(DATABASE).pathname.slice(1)))) {
  throw new Error(
    'MONEY_DATABASE_URL must name a test database (its name ends with _test). Nothing was written.',
  );
}
if (!existsSync(path.join(DIST, 'modules/wallet/wallet.service.js'))) {
  throw new Error(`Build the API with its wallet: ${DIST} gives the TEST coins of this spec`);
}

const db = new Client({ connectionString: DATABASE });

/**
 * What the owner enters before a payment contract exists (BR-411, BR-417): the packs and plans switched on and named,
 * a price list in som for Kyrgyzstan and the web routes of its banks switched on. No provider has credentials, so none of them can sell. The amounts are values of
 * this test database only; everything is put back afterwards.
 */
const OWNER_PRICE_LIST = `
CREATE TEMP TABLE e2e_before AS
  SELECT (SELECT array_agg(id) FROM products WHERE NOT is_active) AS products,
         (SELECT array_agg(id) FROM subscription_plans WHERE NOT is_active) AS plans,
         (SELECT array_agg(id) FROM payment_routes WHERE country_code = 'KG' AND platform = 'WEB' AND NOT is_enabled) AS routes;
CREATE TEMP TABLE e2e_prices AS
  WITH added AS (
    INSERT INTO price_points (id, product_id, store, country_code, currency, amount_minor, tax_inclusive, effective_from,
                              is_active, created_at, updated_at)
    SELECT gen_random_uuid(), p.id, 'GATEWAY', 'KG', 'KGS', v.amount, true, now() - interval '1 day', true, now(), now()
    FROM products p
    JOIN (VALUES ('coins_100', 8900), ('coins_550', 44900), ('coins_1150', 89900), ('coins_2400', 179000),
                 ('coins_6250', 449000), ('coins_300_first', 8900), ('basic_monthly', 19900),
                 ('standard_monthly', 34900), ('premium_monthly', 49900), ('basic_annual', 199000),
                 ('standard_annual', 349000), ('premium_annual', 499000)) AS v(sku, amount) ON v.sku = p.sku
    WHERE NOT EXISTS (
      SELECT 1 FROM price_points q WHERE q.product_id = p.id AND q.country_code = 'KG' AND q.store = 'GATEWAY' AND q.is_active
    )
    RETURNING id
  ) SELECT id FROM added;
CREATE TEMP TABLE e2e_names AS
  WITH added AS (
    INSERT INTO subscription_plan_translations (plan_id, language_code, name, benefits, created_at, updated_at)
    SELECT p.id, v.language, v.name, '{}', now(), now()
    FROM subscription_plans p
    JOIN (VALUES ('BASIC', 'en-US', 'Basic'), ('STANDARD', 'en-US', 'Standard'), ('PREMIUM', 'en-US', 'Premium'),
                 ('BASIC', 'ru', 'Базовый'), ('STANDARD', 'ru', 'Стандарт'), ('PREMIUM', 'ru', 'Премиум'))
      AS v(tier, language, name) ON v.tier = p.tier::text
    WHERE NOT EXISTS (SELECT 1 FROM subscription_plan_translations t WHERE t.plan_id = p.id)
    RETURNING plan_id, language_code
  ) SELECT plan_id, language_code FROM added;
UPDATE products SET is_active = true WHERE id = ANY ((SELECT products FROM e2e_before)::uuid[]);
UPDATE subscription_plans SET is_active = true WHERE id = ANY ((SELECT plans FROM e2e_before)::uuid[]);
UPDATE payment_routes SET is_enabled = true WHERE id = ANY ((SELECT routes FROM e2e_before)::uuid[]);
`;
const UNDO_OWNER_PRICE_LIST = `
DELETE FROM price_points WHERE id IN (SELECT id FROM e2e_prices);
DELETE FROM subscription_plan_translations WHERE (plan_id, language_code) IN (SELECT plan_id, language_code FROM e2e_names);
UPDATE products SET is_active = false WHERE id = ANY ((SELECT products FROM e2e_before)::uuid[]);
UPDATE subscription_plans SET is_active = false WHERE id = ANY ((SELECT plans FROM e2e_before)::uuid[]);
UPDATE payment_routes SET is_enabled = false WHERE id = ANY ((SELECT routes FROM e2e_before)::uuid[]);
`;

test.beforeAll(async () => {
  await db.connect();
  await db.query(OWNER_PRICE_LIST);
});
test.afterAll(async () => {
  await db.query(UNDO_OWNER_PRICE_LIST);
  await db.end();
});

/**
 * Runs in its own process with the application of the API, without its job workers. The key makes a repeated call one
 * credit.
 */
const CREDIT_TEST_COINS = `
process.env.PROCESS_ROLE = 'api';
const [dist, email, coins, key] = process.argv.slice(1);
const { createHash } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require(dist + '/app.module');
const { PrismaService } = require(dist + '/prisma/prisma.service');
const { ContextService, systemContext } = require(dist + '/kernel/context/request-context');
const { CryptoService } = require(dist + '/kernel/crypto/crypto.service');
const { WalletService } = require(dist + '/modules/wallet/wallet.service');
(async () => {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const prisma = app.get(PrismaService);
    const wallet = app.get(WalletService, { strict: false });
    const context = systemContext('e2e:test-coins', app.get(CryptoService).newId());
    await app.get(ContextService).run(context, () =>
      prisma.inTransaction(async (tx) => {
        const user = await tx.user.findUniqueOrThrow({ where: { email } });
        if (!user.isTestAccount) throw new Error('TEST coins go to test accounts only (BR-802)');
        const lot = { bucket: 'TEST', source: 'PURCHASE', amount: Number(coins), expiresAt: null };
        await wallet.credit(tx, {
          userId: user.id,
          operationType: 'TEST_CREDIT',
          idempotencyKey: 'e2e-test-coins:' + key,
          requestHash: createHash('sha256').update(JSON.stringify([user.id, lot])).digest('hex'),
          lots: [lot],
          verification: 'NOT_REQUIRED',
          sourceRef: null,
          actor: { type: 'SYSTEM', id: null },
          isTest: true,
        });
      }),
    );
  } finally {
    await app.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
`;

const size = (page: Page) => (page.viewportSize()!.width < 840 ? 'phone' : 'desktop');
const shoot = (page: Page, name: string) =>
  page.screenshot({ path: path.join(SHOTS, `${name}-${size(page)}.png`), animations: 'disabled' });
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const episodePath = () => `/en/series/${SERIES}/ep/${EPISODE}`;
/** The episode on screen; its neighbours are drawn too, without a sheet that is open. */
const sheet = (page: Page) => page.locator('[data-testid="app-locked-sheet"]:visible');
const player = (page: Page) => page.locator('[data-testid="app-player"][data-active]');

async function choose(page: Page, testId: string, option: string) {
  await page.getByTestId(testId).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

/**
 * Marks the account as a test account, as the owner does (BR-804), and credits TEST coins through the wallet. The
 * API keeps what it knows about a viewer for 30 s (UsersService.viewerContext): marked after its first page, the
 * account is not seen as a test account at once (open issue of W2-4, see the test.fixme below).
 */
function giveTestCoins(person: { id: string; email: string }, coins: number) {
  return db.query('UPDATE users SET is_test_account = true WHERE id = $1', [person.id]).then(() =>
    execFileSync(
      process.execPath,
      ['-e', CREDIT_TEST_COINS, DIST, person.email, String(coins), randomUUID()],
      {
        cwd: ENV_DIR,
        env: { ...process.env, DATABASE_URL: DATABASE },
        stdio: 'pipe',
      },
    ),
  );
}

/** A new adult account, signed in on this page; with `coins`, a test account holding that many TEST coins. */
async function join(page: Page, coins = 0): Promise<{ id: string; email: string }> {
  const email = `money-${randomUUID().slice(0, 8)}@example.test`;
  await page.goto('/en/register?next=%2Fen%2Fprofile');
  const isPhone = size(page) === 'phone';
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(`lantern ${randomUUID()}`);
  if (isPhone) await button(page, 'Next').click();
  await choose(page, 'app-birth-month', 'March');
  await choose(page, 'app-birth-year', '1990');
  if (isPhone) await button(page, 'Next').click();
  for (const box of await page.getByRole('checkbox', { name: /^I (accept|have read)/ }).all())
    await box.check();
  await button(page, 'Create account').click();
  const next = button(page, 'Continue');
  await expect(next).toBeVisible();
  const { rows } = await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email]);
  const person = { id: rows[0]!.id, email };
  // Before the first page of the new account, so that the API sees the mark at once.
  if (coins > 0) await giveTestCoins(person, coins);
  await next.click();
  await expect(page).toHaveURL(/\/en\/profile$/);
  return person;
}

/** The balance as the server keeps it, asked through the same session as the page. */
async function balance(page: Page): Promise<number> {
  const answer = await page.request.get('/api/v1/wallet');
  expect(answer.ok()).toBe(true);
  return ((await answer.json()) as { balance: number }).balance;
}

/** Operations that took coins for an unlock from this person: each one is one debit, whatever its rows. */
async function debits(userId: string): Promise<number> {
  const { rows } = await db.query<{ n: string }>(
    "SELECT count(DISTINCT operation_id) AS n FROM coin_transactions WHERE user_id = $1 AND type = 'SPEND_UNLOCK'",
    [userId],
  );
  return Number(rows[0]!.n);
}

/** The price on the button of the sheet, which is the price the server asked for. */
async function priceOnButton(page: Page): Promise<number> {
  const unlock = sheet(page).getByTestId('app-unlock-coins');
  await expect(unlock).toBeVisible({ timeout: 30_000 });
  const label = (await unlock.textContent()) ?? '';
  return Number(/Unlock for ([\d,]+) coins?/.exec(label)![1]!.replace(/,/g, ''));
}

/** Opens the episode and gives its id, from the answer about access that the page asked for. */
async function openEpisode(page: Page): Promise<string> {
  const answer = page.waitForResponse(
    async (response) =>
      /\/api\/v1\/episodes\/[^/]+\/access/.test(response.url()) &&
      ((await response.json()) as { number: number | null }).number === EPISODE,
  );
  await page.goto(episodePath());
  return ((await (await answer).json()) as { episodeId: string }).episodeId;
}

const plays = (page: Page) =>
  expect(player(page)).toHaveAttribute('data-status', 'playing', { timeout: 60_000 });

test('a double click on Unlock takes the coins once, plays, and a reload shows the same balance', async ({
  page,
}) => {
  const person = await join(page, 500);
  await page.goto(episodePath());
  const price = await priceOnButton(page);
  await expect(sheet(page)).toContainText('You have 500 coins');
  expect(await overflow(page)).toBe(0);
  await shoot(page, '01-locked');

  await sheet(page).getByTestId('app-unlock-coins').dblclick();
  await expect(sheet(page)).toHaveCount(0, { timeout: 30_000 });
  await plays(page);
  await expect(page.getByTestId('app-toast')).toContainText(`Balance: ${500 - price} coins`);
  await shoot(page, '02-unlocked');
  expect(await debits(person.id)).toBe(1);
  expect(await balance(page)).toBe(500 - price);

  await page.reload();
  await plays(page);
  expect(await balance(page)).toBe(500 - price);
  expect(await debits(person.id)).toBe(1);

  await page.goto('/en/wallet');
  await expect(page.getByTestId('app-coin-balance').first()).toContainText(String(500 - price));
  expect(await overflow(page)).toBe(0);
  await shoot(page, '03-wallet');

  await page.goto('/en/wallet/history?type=spent');
  await expect(page.getByTestId('app-ledger-row').first()).toContainText(`Episode ${EPISODE} unlocked`);
  await expect(page.getByTestId('app-ledger-row').first()).toContainText(`-${price}`);
  await shoot(page, '04-history');

  await page.goto('/en/my-list/unlocked');
  await expect(page.getByTestId('app-unlocked').first()).toContainText('1 episode unlocked');
  await shoot(page, '05-unlocked');

  await page.goto('/en/wallet/payments');
  await expect(page.getByText('No payments yet')).toBeVisible();
  await expect(page.getByTestId('app-payments')).toHaveCount(0);
});

test('two tabs unlock at the same moment: one debit, and both play', async ({ page, context }) => {
  const person = await join(page, 500);
  const second = await context.newPage();
  await Promise.all([page.goto(episodePath()), second.goto(episodePath())]);
  const price = await priceOnButton(page);
  await priceOnButton(second);

  await Promise.all([
    sheet(page).getByTestId('app-unlock-coins').click(),
    sheet(second).getByTestId('app-unlock-coins').click(),
  ]);
  await Promise.all([plays(page), plays(second)]);
  expect(await debits(person.id)).toBe(1);
  expect(await balance(page)).toBe(500 - price);
});

test('a price that changed while the sheet was open is shown, and nothing is taken', async ({ page }) => {
  const person = await join(page, 500);
  const episodeId = await openEpisode(page);
  const price = await priceOnButton(page);
  const { rows } = await db.query<{ coin_price: number | null }>(
    'SELECT coin_price FROM episodes WHERE id = $1',
    [episodeId],
  );
  const before = rows[0]!.coin_price;
  const raised = price + 5;
  // What the owner does in the admin while the sheet is open (BR-109): the next unlock meets the new price.
  await db.query('UPDATE episodes SET coin_price = $2 WHERE id = $1', [episodeId, raised]);
  try {
    await sheet(page).getByTestId('app-unlock-coins').click();
    await expect(sheet(page)).toContainText(`The price changed to ${raised} coins. Nothing was charged.`);
    await expect(sheet(page).getByTestId('app-unlock-coins')).toContainText(`Unlock for ${raised} coins`);
    await shoot(page, '06-price-changed');
    expect(await debits(person.id)).toBe(0);
    expect(await balance(page)).toBe(500);
  } finally {
    await db.query('UPDATE episodes SET coin_price = $2 WHERE id = $1', [episodeId, before]);
  }
});

test('with too few coins: the shortfall, and a shop that says payments open later', async ({ page }) => {
  const person = await join(page, 1);
  await page.goto(episodePath());
  const more = sheet(page).getByTestId('app-unlock-get_coins');
  await expect(more).toBeVisible({ timeout: 30_000 });
  const missing = Number(/You need ([\d,]+) coins? more/.exec((await more.textContent()) ?? '')![1]);
  expect(missing).toBeGreaterThan(0);
  await shoot(page, '07-shortfall');

  await more.click();
  await expect(page).toHaveURL(/\/en\/wallet\/coins\?shortfall=\d+&return=/);
  await expect(page.getByText(`You have 1 coin · ${missing} coins missing`)).toBeVisible();
  await expect(page.getByTestId('app-store-notice')).toContainText('Payments open later');
  await expect(page.getByTestId('app-pay')).toHaveCount(0);
  expect(await overflow(page)).toBe(0);
  await shoot(page, '08-shop-later');

  await page.getByRole('link', { name: `Back to episode ${EPISODE}` }).click();
  await expect(sheet(page)).toBeVisible();
  expect(await debits(person.id)).toBe(0);
  expect(await balance(page)).toBe(1);
});

test('without a payment provider the plans show their prices and offer no way to pay', async ({ page }) => {
  await join(page);
  await page.goto('/en/premium');
  await expect(page.getByRole('heading', { level: 1, name: 'Premium' })).toBeVisible();
  await expect(page.getByTestId('app-store-notice')).toContainText('Payments open later');
  const basic = page.getByRole('radio', { name: /^Basic/ }).first();
  await expect(basic).toBeVisible();
  await expect(page.getByText('KGS 199.00 / month', { exact: true })).toBeVisible();
  await expect(page.getByTestId('app-subscribe')).toHaveCount(0);
  expect(await overflow(page)).toBe(0);
  await shoot(page, '09-plans-later');

  // Coming back from the bank proves nothing; without a checkout there is nothing to wait for.
  await page.goto('/en/wallet/checkout');
  await expect(page.getByText('No payment to check')).toBeVisible();
});

// Fails now and then while the viewer cache of the API keeps a test account for an ordinary one (open issue of W2-4).
// AccountsService.markAsTest now empties that cache after its commit, but only in its own process: this file marks the
// account with SQL from outside the API, so the API's memory cache still answers for up to 30 s. Turn this into `test`
// once the mark goes through the API (POST /admin/users/:userId/mark-test, not bound yet) or the cache is shared.
test.fixme('an account marked as a test account after its first page unlocks and plays at once', async ({
  page,
}) => {
  const person = await join(page);
  await page.goto(episodePath());
  await expect(sheet(page)).toBeVisible({ timeout: 30_000 });
  await giveTestCoins(person, 500);
  await page.reload();
  const price = await priceOnButton(page);
  await sheet(page).getByTestId('app-unlock-coins').click();
  await plays(page);
  expect(await debits(person.id)).toBe(1);
  expect(await balance(page)).toBe(500 - price);
});
