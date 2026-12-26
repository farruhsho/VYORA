// Store screenshots, step 2: put a caption band in the brand style over each real screen.
// node docs/store/tools/compose.mjs <raw dir from capture.mjs> <assets dir>
// Output: <assets>/play/<locale>/phone-NN-name.jpg and <assets>/appstore/<locale>/<size>/NN-name.jpg, no alpha channel.
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { SIZES, SHOTS, LOCALES } from './shots.mjs';

const [rawDir, assets] = process.argv.slice(2);
if (!rawDir || !assets) throw new Error('usage: compose.mjs <raw dir> <assets dir>');
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const b64 = (path) => readFileSync(path).toString('base64');
const FONTS = `
@font-face{font-family:Display;src:url(data:font/ttf;base64,${b64(join(repo, 'brand/fonts/playfairdisplay/PlayfairDisplaySemibold.ttf'))})}
@font-face{font-family:Sans;font-weight:100 900;src:url(data:font/ttf;base64,${b64(join(repo, 'brand/fonts/inter/Inter.ttf'))})}`;
const WORDMARK = readFileSync(join(repo, 'brand/final/svg/wordmark/wordmark-transparent-on-dark.svg'), 'utf8');

const html = (w, h, shot, locale, image) => `<!doctype html><html><head><style>${FONTS}
*{margin:0;box-sizing:border-box}
body{width:${w}px;height:${h}px;overflow:hidden;background:#0A0C10;position:relative;
  background-image:radial-gradient(ellipse ${w * 0.9}px ${h * 0.32}px at 50% 0%,rgba(245,158,31,.22),transparent 70%)}
.mark{position:absolute;top:${h * 0.036}px;left:0;right:0;text-align:center}
.mark svg{height:${w * 0.032}px;width:auto}
.cap{position:absolute;top:${h * 0.075}px;left:${w * 0.07}px;right:${w * 0.07}px;text-align:center;color:#F3ECDF;
  font:600 ${w * 0.074}px/1.12 Display,serif;letter-spacing:-.005em}
.sub{margin-top:${h * 0.012}px;font:500 ${w * 0.04}px/1.3 Sans,sans-serif;color:#FFB443;letter-spacing:.01em}
.phone{position:absolute;top:${h * 0.235}px;left:${w * 0.09}px;width:${w * 0.82}px;border-radius:${w * 0.06}px;overflow:hidden;
  border:${Math.max(2, w * 0.004)}px solid rgba(243,236,223,.16);box-shadow:0 ${w * 0.03}px ${w * 0.09}px rgba(0,0,0,.7),0 0 ${w * 0.12}px rgba(245,158,31,.12)}
.phone img{display:block;width:100%}
</style></head><body>
<div class="mark">${WORDMARK}</div>
<div class="cap">${shot.caption[locale]}<div class="sub">${shot.sub[locale]}</div></div>
<div class="phone"><img src="data:image/png;base64,${image}"></div>
</body></html>`;

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' });
let count = 0;
for (const size of SIZES) {
  const w = size.cssWidth * size.scale;
  const h = size.cssHeight * size.scale;
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  for (const locale of LOCALES) {
    for (const [index, shot] of SHOTS.entries()) {
      const raw = join(rawDir, size.id, locale, `${shot.id}.png`);
      if (!existsSync(raw)) { console.log('missing', raw); continue; }
      await page.setContent(html(w, h, shot, locale, b64(raw)), { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      const n = String(index + 1).padStart(2, '0');
      const out = size.store === 'play'
        ? join(assets, 'play', locale, `phone-${n}-${shot.id.slice(3)}.jpg`)
        : join(assets, 'appstore', locale, size.id, `${n}-${shot.id.slice(3)}.jpg`);
      mkdirSync(dirname(out), { recursive: true });
      // The stores refuse transparency in screenshots; JPEG has none and keeps the 56 files small.
      await sharp(await page.screenshot({ type: 'png' })).removeAlpha().jpeg({ quality: 90, progressive: false }).toFile(out);
      count++;
    }
  }
  await page.close();
}
await browser.close();
console.log(`${count} screenshots written to ${assets}`);
