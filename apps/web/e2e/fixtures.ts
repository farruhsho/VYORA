import { test as base, expect, type Page } from '@playwright/test';

/** Errors of the page: broken scripts, refused by the Content-Security-Policy, hydration. */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(`script: ${error.message}`));
      page.on('console', (message) => {
        // The browser writes a line for every 4xx and 5xx answer. The tests look at what the page makes of them.
        if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) {
          problems.push(`console: ${message.text()}`);
        }
      });
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** Pixels by which the page is wider than the screen. */
export const overflow = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
