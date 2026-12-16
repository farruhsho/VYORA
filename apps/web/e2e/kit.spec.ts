import { expect, overflow, test } from './fixtures';

const SECTIONS = [
  'content',
  'player',
  'type',
  'colour',
  'buttons',
  'forms',
  'feedback',
  'states',
  'navigation',
  'overlays',
  'data',
  'shells',
];
const OVERLAYS = ['dialog', 'confirm', 'reason', 'sheet', 'member', 'limit', 'guest', 'premium'];

test('shows every component without an error, and takes pictures to look at', async ({ page }, info) => {
  const { locale, size } = info.project.metadata as { locale: string; size: string };
  await page.goto(`/${locale}/dev/kit`);
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  expect(await overflow(page)).toBe(0);

  const ids = await page.locator('main > section').evaluateAll((all) => all.map((section) => section.id));
  expect(ids.sort()).toEqual([...SECTIONS].sort());
  for (const id of ids) {
    const section = page.locator(`#${id}`);
    // Pictures load when they come near the screen.
    await section.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        section
          .locator('img')
          .evaluateAll((all) => all.filter((img) => !(img as HTMLImageElement).complete).length),
      )
      .toBe(0);
    const broken = await section
      .locator('img')
      .evaluateAll((all) => all.filter((img) => (img as HTMLImageElement).naturalWidth === 0).length);
    expect(broken, `broken pictures in ${id}`).toBe(0);
    const clip = await section.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return { x: 0, y: box.top + scrollY, width: innerWidth, height: box.height };
    });
    await page.screenshot({ path: `test-results/kit/${locale}-${size}-${id}.png`, fullPage: true, clip });
  }
});

test('opens every overlay with the keyboard and gives the focus back', async ({ page }, info) => {
  const { locale, size } = info.project.metadata as { locale: string; size: string };
  await page.goto(`/${locale}/dev/kit`);
  for (const kind of OVERLAYS) {
    const trigger = page.getByTestId(`open-${kind}`);
    await trigger.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    // The page behind is out of reach: ten steps of Tab stay inside, or leave to the browser itself.
    for (let step = 0; step < 10; step += 1) {
      await page.keyboard.press('Tab');
      const outside = await dialog.evaluate(
        (element) => document.activeElement !== document.body && !element.contains(document.activeElement),
      );
      expect(outside, `focus left ${kind}`).toBe(false);
    }
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/kit/${locale}-${size}-open-${kind}.png` });
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  }
});

test('shows every script in a font of ours', async ({ page }, info) => {
  test.skip(info.project.name !== 'en-desktop', 'one browser is enough');
  await page.goto('/en/dev/kit');
  await page.locator('#type').scrollIntoViewIfNeeded();
  const loaded = () =>
    page.evaluate(async () => {
      await document.fonts.ready;
      const faces = [...document.fonts].filter((face) => face.status === 'loaded');
      return [...new Set(faces.map((face) => face.family.replaceAll('"', '')))].sort();
    });
  // Latin and Cyrillic, Arabic, Devanagari, code. Chinese, Japanese and Korean use the fonts of the system.
  for (const family of [
    'Inter',
    'Noto Serif Display',
    'Noto Sans Arabic',
    'Noto Sans Devanagari',
    'JetBrains Mono',
  ]) {
    await expect.poll(loaded, { message: family }).toContain(family);
  }
  const foreign = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map((entry) => entry.name)
      .filter((url) => !url.startsWith(location.origin) && !url.startsWith('blob:')),
  );
  expect(foreign, 'nothing comes from another host').toEqual([]);
});
