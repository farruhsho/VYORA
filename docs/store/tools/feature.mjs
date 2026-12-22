// Play feature graphic (1024 x 500) from a real frame of a produced series, plus the store icons from brand/final.
// node docs/store/tools/feature.mjs <base url> <assets dir>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const [base, assets] = process.argv.slice(2);
if (!base || !assets) throw new Error('usage: feature.mjs <base url> <assets dir>');
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const b64 = (path) => readFileSync(path).toString('base64');
mkdirSync(join(assets, 'play'), { recursive: true });
mkdirSync(join(assets, 'appstore'), { recursive: true });

// Icons. Play wants a 32-bit PNG 512 x 512; Apple wants 1024 x 1024 without alpha. Both are the final Monument icon.
await sharp(join(repo, 'brand/final/app-icon/android/play-store-512.png')).ensureAlpha().png().toFile(join(assets, 'play/icon-512.png'));
await sharp(join(repo, 'brand/final/app-icon/ios/AppIcon.appiconset/Icon-App-1024x1024@1x.png')).removeAlpha().png().toFile(join(assets, 'appstore/icon-1024.png'));

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' });
// Real frames of episode 1 of "РАНГ: ПЕПЕЛ", taken from the player of the stand (a large viewport makes the
// player pick its best rendition). Not stock, not an illustration.
const FRAMES = [
  { at: 2, position: '50% 30%' }, // Aren
  { at: 20, position: '50% 30%' }, // Ida
  { at: 30, position: '55% 60%' }, // the hand on the crystal
];
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 2 });
await page.goto(`${base}/ru/series/rank-ash-4bf3rz/ep/1`, { waitUntil: 'networkidle', timeout: 120000 });
await page.waitForTimeout(12000);
const frames = [];
for (const frame of FRAMES) {
  const data = await page.evaluate(async (at) => {
    const video = document.querySelector('video');
    if (!video) throw new Error('no video on the episode page');
    video.pause();
    video.currentTime = at;
    await new Promise((done) => video.addEventListener('seeked', done, { once: true }));
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    return canvas.toDataURL('image/png');
  }, frame.at);
  const png = await sharp(Buffer.from(data.split(',')[1], 'base64')).removeAlpha().png().toBuffer();
  writeFileSync(join(assets, `play/feature-frame-${frame.at}s.png`), png);
  frames.push({ ...frame, b64: png.toString('base64') });
}
console.log('frames', frames.length);

const WORDMARK = readFileSync(join(repo, 'brand/final/svg/wordmark/wordmark-transparent-on-dark.svg'), 'utf8');
const TEXT = {
  ru: ['Вертикальные сериалы', 'Кино для телефона, созданное с ИИ'],
  en: ['Vertical drama series', 'Cinema for your phone, made with AI'],
};
const FONTS = `
@font-face{font-family:Display;src:url(data:font/ttf;base64,${b64(join(repo, 'brand/fonts/playfairdisplay/PlayfairDisplaySemibold.ttf'))})}
@font-face{font-family:Sans;font-weight:100 900;src:url(data:font/ttf;base64,${b64(join(repo, 'brand/fonts/inter/Inter.ttf'))})}`;
await page.close();
const canvas = await browser.newPage({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1 });
for (const locale of ['ru', 'en']) {
  await canvas.setContent(`<!doctype html><html><head><style>${FONTS}
  *{margin:0}body{width:1024px;height:500px;overflow:hidden;background:#0A0C10;position:relative}
  .art{position:absolute;right:0;top:0;width:560px;height:500px;display:flex;gap:6px}
  .art div{flex:1;background-size:cover}
  .fade{position:absolute;inset:0;background:linear-gradient(90deg,#0A0C10 45%,rgba(10,12,16,.55) 53%,rgba(10,12,16,0) 64%)}
  .glow{position:absolute;inset:0;background:radial-gradient(ellipse 420px 300px at 15% 100%,rgba(245,158,31,.18),transparent 70%)}
  .text{position:absolute;left:56px;top:150px;width:400px}
  .text svg{width:300px;height:auto;display:block}
  h1{margin-top:28px;font:600 36px/1.12 Display,serif;color:#F3ECDF}
  p{margin-top:12px;font:500 17px/1.35 Sans,sans-serif;color:#FFB443}
  </style></head><body><div class="art">${frames.map((f) => `<div style="background-image:url(data:image/png;base64,${f.b64});background-position:${f.position}"></div>`).join('')}</div><div class="fade"></div><div class="glow"></div>
  <div class="text">${WORDMARK}<h1>${TEXT[locale][0]}</h1><p>${TEXT[locale][1]}</p></div></body></html>`);
  await canvas.evaluate(() => document.fonts.ready);
  if (!(await canvas.evaluate(() => document.fonts.check('600 36px Display', 'Вертикальные')))) throw new Error('display font not loaded');
  await sharp(await canvas.screenshot()).removeAlpha().png().toFile(join(assets, `play/feature-graphic-${locale}.png`));
}
await browser.close();
console.log('feature graphics and icons written');
