import { defineConfig } from '@playwright/test';
import path from 'node:path';

/**
 * The walk of a wave: real Chrome against the built API, its PostgreSQL database and episodes that FFmpeg really
 * encoded. Nothing is stubbed. Before the run:
 *
 * 1. `npm run build -w @platform/backend` and, here, `npm run build:kit` (its media origins include the API on 4000).
 * 2. A database whose name ends with `_test`, made with `npm run db:setup` and filled with the demo catalogue
 *    (`apps/backend/src/cli/content/README.md`), for example `app_w1_walk_test`.
 * 3. `REAL_API_ENV_DIR`: the folder with the `.env` of the API (default `apps/backend`). Its keys and storage folder are
 *    used; the addresses, the port and the database below replace its values.
 *
 *   ACCOUNT_DATABASE_URL=postgresql://app:app_dev_only@localhost:54329/app_w1_walk_test \
 *   ACCOUNT_SERIES=demo-name-on-the-will npx playwright test -c playwright.real.config.ts
 */
const API_PORT = Number(process.env.REAL_API_PORT ?? 4000);
const WEB_PORT = Number(process.env.REAL_WEB_PORT ?? 3400);
const API = `http://localhost:${API_PORT}`;
const WEB = `http://localhost:${WEB_PORT}`;
const DATABASE = process.env.ACCOUNT_DATABASE_URL ?? '';
/** `REAL_REUSE=1`: servers that already run on these ports are used, for a quick second run. */
const REUSE = process.env.REAL_REUSE === '1';
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const DESKTOP = { viewport: { width: 1440, height: 900 } };

if (!/_test(\?|$)/.test(DATABASE)) {
  throw new Error(
    'Set ACCOUNT_DATABASE_URL to a seeded database whose name ends with _test (see the top of this file)',
  );
}

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results/real',
  workers: 1,
  timeout: 180_000,
  reporter: [['list']],
  use: { baseURL: WEB, channel: 'chrome', trace: 'retain-on-failure' },
  projects: [
    { name: 'walk-phone', testMatch: 'journey.spec.ts', use: PHONE },
    { name: 'walk-desktop', testMatch: 'journey.spec.ts', use: DESKTOP },
    { name: 'account', testMatch: 'account.spec.ts', use: DESKTOP },
    // Coins, packs and plans (W2-4). Besides the variables above: MONEY_DATABASE_URL (default ACCOUNT_DATABASE_URL; it
    // must be the database of the API started below), MONEY_SERIES (default ACCOUNT_SERIES), MONEY_EPISODE (default 11),
    // MONEY_BACKEND_DIST (default apps/backend/dist) and MONEY_SHOTS. See the top of e2e/monetization.spec.ts.
    { name: 'money-phone', testMatch: 'monetization.spec.ts', use: PHONE },
    { name: 'money-desktop', testMatch: 'monetization.spec.ts', use: DESKTOP },
  ],
  webServer: [
    {
      command: `node ${JSON.stringify(path.resolve(__dirname, '../backend/dist/main.js'))}`,
      cwd: process.env.REAL_API_ENV_DIR ?? path.resolve(__dirname, '../backend'),
      url: `http://127.0.0.1:${API_PORT}/api/v1/health/ready`,
      timeout: 120_000,
      reuseExistingServer: REUSE,
      stdout: 'ignore',
      stderr: 'pipe',
      env: {
        NODE_ENV: 'development',
        PROCESS_ROLE: 'all',
        PORT: String(API_PORT),
        DATABASE_URL: DATABASE,
        PUBLIC_API_URL: API,
        PUBLIC_MEDIA_URL: `${API}/media`,
        PUBLIC_WEB_URL: WEB,
        CORS_ORIGINS: WEB,
        EMAIL_DRIVER: 'dev-outbox',
        // The country of every request: Kyrgyzstan is served, and no question about optional data comes first there.
        DEV_COUNTRY_CODE: 'KG',
      },
    },
    {
      command: `node scripts/kit.mjs start --port ${WEB_PORT}`,
      url: `${WEB}/icons/icon-192.png`,
      timeout: 60_000,
      reuseExistingServer: REUSE,
      env: { API_INTERNAL_URL: `http://127.0.0.1:${API_PORT}`, PUBLIC_WEB_URL: WEB },
    },
  ],
});
