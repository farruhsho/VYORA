// Serves build/web on this computer and, with --shots <folder>, takes pictures of the kit in Chrome.
//
//   flutter build web --no-web-resources-cdn
//   node tool/preview.mjs                                  open http://127.0.0.1:8123/#/dev/kit
//   node tool/preview.mjs --shots build/shots [--only money,player] [--media <folder with mp4 files>]
//
// The viewer screens (names starting with "viewer-") need answers of the API. Build with
//   flutter build web --no-web-resources-cdn --dart-define=API_BASE_URL=http://127.0.0.1:8123
// and pass --stills <folder with poster-N.webp and cover-N.webp> for the pictures; tool/lib/preview_api.mjs answers.
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { answerApi } from './lib/preview_api.mjs';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = join(app, 'build/web');
const option = (name) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
};
if (!existsSync(join(root, 'index.html'))) throw new Error('Run first: flutter build web --no-web-resources-cdn');

const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf',
  '.mp4': 'video/mp4', '.txt': 'text/plain',
};
const media = option('media') && resolve(option('media'));
const clips = media ? readdirSync(media).filter((name) => name.endsWith('.mp4')).sort() : [];
const stills = option('stills') && resolve(option('stills'));

const requested = new Set();
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  requested.add(path);
  if (path.startsWith('/api/v1/')) {
    const [status, body] = answerApi(request, { stills: Boolean(stills) }) ?? [404, { error: { code: 'NOT_FOUND', message: 'Not in the preview', requestId: 'preview' } }];
    return response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
  }
  const still = /^\/stills\/((?:poster|cover)-\d\.webp)$/.exec(path);
  if (still) {
    const file = stills && join(stills, still[1]);
    if (!file || !existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': 'image/webp', 'Content-Length': statSync(file).size });
    return createReadStream(file).pipe(response);
  }
  const clip = /^\/media\/(\d+)\.mp4$/.exec(path);
  let file = clip ? media && join(media, clips[clip[1] % clips.length]) : normalize(join(root, path));
  if (!file || (!clip && !file.startsWith(normalize(root))) || !existsSync(file) || statSync(file).isDirectory()) {
    if (clip || extname(path)) return response.writeHead(404).end();
    file = join(root, 'index.html');
  }
  const { size } = statSync(file);
  const headers = { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Accept-Ranges': 'bytes' };
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
  if (!range) {
    response.writeHead(200, { ...headers, 'Content-Length': size });
    return createReadStream(file).pipe(response);
  }
  const start = Number(range[1]);
  const end = range[2] ? Number(range[2]) : size - 1;
  response.writeHead(206, {
    ...headers, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}`,
  });
  createReadStream(file, { start, end }).pipe(response);
});
await new Promise((done) => server.listen(8123, '127.0.0.1', done));
const origin = 'http://127.0.0.1:8123';

const folder = option('shots');
if (!folder) {
  console.log(`${origin}/#/dev/kit   (Ctrl+C ends it)`);
} else {
  const { chromium } = createRequire(join(app, '../../package.json'))('playwright');
  // Drawn on the processor: the graphics card of this computer renders films, and a busy one stalls the pictures.
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const only = option('only')?.split(',');
  // In a browser Flutter loads missing scripts from the internet. A phone has them, and so has Windows: use those instead.
  const fallbackFonts = [
    [/arabic/, 'segoeui.ttf'], [/devanagari/, 'Nirmala.ttc'], [/kr\b|hangul/, 'malgun.ttf'], [/sc\b|jp\b|tc\b/, 'msyh.ttc'],
  ].map(([script, file]) => [script, join(process.env.SystemRoot ?? '', 'Fonts', file)]);
  const answerOutside = (route) => {
    const url = route.request().url().toLowerCase();
    const font = url.startsWith('https://fonts.gstatic.com/') && fallbackFonts.find(([script]) => script.test(url))?.[1];
    return font && existsSync(font) ? route.fulfill({ path: font, contentType: 'font/ttf' }) : route.abort();
  };
  const pages = [
    { name: 'language', path: '/settings/language' },
    { name: 'language-ar', path: '/settings/language', locale: 'ar' },
    { name: 'not-found', path: '/no/such/page', locale: 'ru' },
    ...['actions', 'forms', 'navigation', 'labels', 'media', 'money', 'locked', 'rewards', 'account', 'feedback', 'type']
      .map((section) => ({ name: section, path: `/dev/kit?section=${section}`, height: 1900 })),
    { name: 'locked-ru', path: '/dev/kit?section=locked', locale: 'ru' },
    { name: 'media-ar', path: '/dev/kit?section=media', locale: 'ar', height: 1900 },
    { name: 'rewards-ky', path: '/dev/kit?section=rewards', locale: 'ky' },
    { name: 'wide', path: '/dev/kit?section=media', width: 1280, height: 900 },
    { name: 'player', path: '/dev/kit?section=player', wait: 2500 },
    ...[['en', 'en-US'], ['ru', 'ru-RU'], ['ar', 'ar']].flatMap(([short, locale]) =>
      [
        ['discover', '/discover'],
        ['series', '/series/series-1'],
        ['feed-locked', '/feed'],
        ['my-list', '/my-list/continue'],
        ['profile', '/profile'],
        ['register', '/register'],
      ].map(([name, path]) => ({ name: `viewer-${name}-${short}`, path, locale, wait: 3500 })),
    ),
  ];
  try {
    mkdirSync(folder, { recursive: true });
    for (const page of pages) {
      if (only && !only.includes(page.name)) continue;
      const context = await browser.newContext({
        viewport: { width: page.width ?? 390, height: page.height ?? 844 },
        deviceScaleFactor: page.height ? 1 : 2,
        locale: page.locale ?? 'en-US',
        hasTouch: true,
      });
      const tab = await context.newPage();
      const problems = [];
      tab.on('pageerror', (error) => problems.push(error.stack ?? error.message));
      tab.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
      // The preview has no server behind it, so nothing leaves this computer.
      await tab.route((url) => url.origin !== origin, answerOutside);
      await tab.goto(`${origin}/#${page.path}`);
      await tab.waitForSelector('flutter-view', { timeout: 60_000, state: 'attached' });
      await tab.waitForTimeout(page.wait ?? 1500);
      await tab.screenshot({ path: join(folder, `${page.name}.png`) });
      if (page.name === 'player') {
        console.log('loaded before the swipe:', [...requested].filter((path) => path.startsWith('/media/')));
        const touch = await context.newCDPSession(tab);
        const send = (type, y) =>
          touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 150, y }] });
        await send('touchStart', 600);
        for (let y = 560; y >= 160; y -= 40) await send('touchMove', y);
        await send('touchEnd');
        await tab.waitForTimeout(1200);
        await tab.screenshot({ path: join(folder, 'player-next.png') });
      }
      const unexpected = problems.filter((text) => !text.includes('ERR_FAILED') && !text.includes('404'));
      console.log(page.name, unexpected.length ? unexpected.slice(0, 3) : 'ok');
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
}
