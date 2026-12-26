// Store screenshots, step 1: real screens of the running web app, opened as a guest on a phone.
// node docs/store/tools/capture.mjs <base url> <raw output dir> [only shot id]
// Uses the Edge installed on Windows (PW_CHANNEL=chrome or msedge), so nothing is downloaded.
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { SIZES, SHOTS, LOCALES } from './shots.mjs';

const [base, out, only] = process.argv.slice(2);
if (!base || !out) throw new Error('usage: capture.mjs <base url> <raw dir> [shot id]');
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' });
const HIDE = 'nextjs-portal{display:none!important} *{caret-color:transparent!important}';

async function open(page, path) {
  await page.goto(base + encodeURI(path), { waitUntil: 'networkidle', timeout: 120000 }).catch(() => {});
  await page.addStyleTag({ content: HIDE }).catch(() => {});
  await page.waitForTimeout(3500);
}

for (const size of SIZES) {
  for (const locale of LOCALES) {
    const ctx = await browser.newContext({
      viewport: { width: size.cssWidth, height: size.cssHeight },
      deviceScaleFactor: size.scale,
      isMobile: true,
      hasTouch: true,
      locale: locale === 'ru' ? 'ru-RU' : 'en-US',
      userAgent:
        'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    });
    const page = await ctx.newPage();
    // A first visit makes the guest session, the next pages then look like a returning viewer's.
    await open(page, `/${locale}/discover`);
    for (const shot of SHOTS) {
      if (only && shot.id !== only) continue;
      await open(page, shot.path(locale));
      if (shot.prepare) await shot.prepare(page, locale).catch((e) => console.log('  prepare failed', shot.id, e.message.split('\n')[0]));
      await page.addStyleTag({ content: HIDE }).catch(() => {});
      await page.waitForTimeout(1200);
      const dir = `${out}/${size.id}/${locale}`;
      mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: `${dir}/${shot.id}.png` });
      console.log(size.id, locale, shot.id, page.url());
    }
    await ctx.close();
  }
}
await browser.close();
