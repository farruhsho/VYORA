import { defineConfig, type PlaywrightTestProject } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 3210);
const STUB_PORT = Number(process.env.STUB_PORT ?? 4010);
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const DESKTOP = { viewport: { width: 1440, height: 900 } };

/** The kit in three languages (Latin, Cyrillic, right to left) at two widths. */
const kit: PlaywrightTestProject[] = (['en', 'ru', 'ar'] as const).flatMap((locale) =>
  Object.entries({ phone: PHONE, desktop: DESKTOP }).map(([size, use]) => ({
    name: `${locale}-${size}`,
    testMatch: 'kit.spec.ts',
    use,
    metadata: { locale, size },
  })),
);

/**
 * Real Chrome against the kit build: production scripts and the production Content-Security-Policy. Build it first with
 * `npm run build:kit`; this starts it together with the stand-in of the API.
 */
export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  // Other work runs on the same machine, and the kit tests take many pictures. The limits inside of the tests stay short.
  workers: 1,
  timeout: 180_000,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: 'chrome',
    trace: 'retain-on-failure',
  },
  projects: [
    ...kit,
    { name: 'pages', testMatch: 'pages.spec.ts', use: DESKTOP },
    { name: 'player', testMatch: 'player.spec.ts', use: DESKTOP },
    { name: 'viewer-phone', testMatch: 'viewer.spec.ts', use: PHONE },
    { name: 'viewer-desktop', testMatch: 'viewer.spec.ts', use: DESKTOP },
    { name: 'screens', testMatch: 'screens.spec.ts' },
  ],
  webServer: [
    {
      command: 'node e2e/api-stub.mts',
      url: `http://127.0.0.1:${STUB_PORT}/api/v1/ready`,
      // Any answer counts as ready, also the 401 of an unknown visitor.
      ignoreHTTPSErrors: true,
      env: { STUB_PORT: String(STUB_PORT) },
    },
    {
      command: `node scripts/kit.mjs start --port ${PORT}`,
      url: `http://localhost:${PORT}/icons/icon-192.png`,
      timeout: 60_000,
      env: { API_INTERNAL_URL: `http://127.0.0.1:${STUB_PORT}`, PUBLIC_WEB_URL: `http://localhost:${PORT}` },
    },
  ],
});
