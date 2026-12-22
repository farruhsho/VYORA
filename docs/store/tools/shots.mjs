// What the store screenshots show and say. Captions are short on purpose: stores show them small.
// Every claim must be true in the app as published (see docs/store/README.md, "What the captions promise").

/** Output sizes. cssWidth x scale = pixel width. */
export const SIZES = [
  { id: 'play-phone', store: 'play', cssWidth: 360, cssHeight: 640, scale: 3 }, // 1080 x 1920, 9:16
  { id: 'ios-6.9', store: 'appstore', cssWidth: 440, cssHeight: 956, scale: 3 }, // 1320 x 2868
  { id: 'ios-6.5', store: 'appstore', cssWidth: 428, cssHeight: 926, scale: 3 }, // 1284 x 2778
  { id: 'ios-6.3', store: 'appstore', cssWidth: 402, cssHeight: 874, scale: 3 }, // 1206 x 2622
];

export const LOCALES = ['ru', 'en'];

// The slug of the series in each language; the site redirects a foreign slug to its own.
const SERIES = { ru: '/series/ранг-пепел-4bf3rz', en: '/series/rank-ash-4bf3rz' };

/** Clicks the button with one of these names that is on screen now: the feed keeps hidden copies of each control. */
const clickByName = async (page, names) => {
  const size = page.viewportSize();
  for (const name of names) {
    const buttons = page.getByRole('button', { name, exact: true });
    for (let i = 0; i < (await buttons.count()); i++) {
      const box = await buttons.nth(i).boundingBox();
      if (box && box.width > 0 && box.y >= 0 && box.y + box.height <= size.height) {
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await page.waitForTimeout(1500);
        return true;
      }
    }
  }
  throw new Error(`no button on screen among ${names.join(', ')}`);
};

export const SHOTS = [
  {
    id: '01-feed',
    path: (l) => `/${l}/feed`,
    caption: { ru: 'Кино, снятое для\u00a0телефона', en: 'Cinema made for your phone' },
    sub: { ru: 'Вертикальные мини-сериалы', en: 'Vertical short dramas' },
  },
  {
    id: '02-home',
    path: (l) => `/${l}/discover`,
    caption: { ru: 'Сериалы, созданные с\u00a0ИИ', en: 'Series made with AI' },
    sub: { ru: 'Кинематографичная картинка', en: 'With a cinematic look' },
  },
  {
    id: '03-catalog',
    path: (l) => `/${l}/discover/explore`,
    caption: { ru: 'Весь каталог по жанрам', en: 'Browse by genre' },
    sub: { ru: 'Топ, новинки и жанры', en: 'Top, new and genres' },
  },
  {
    id: '04-series',
    path: (l) => `/${l}${SERIES[l]}`,
    caption: { ru: 'Первая серия — бесплатно', en: 'Episode one is free' },
    sub: { ru: 'Без регистрации', en: 'No sign-up needed' },
  },
  {
    id: '05-player',
    path: (l) => `/${l}${SERIES[l]}/ep/1`,
    prepare: async (page) => {
      // Back to the opening of the episode (a returning guest resumes at the end), then show the controls.
      await page.evaluate(() => {
        for (const video of document.querySelectorAll('video')) {
          video.currentTime = 2;
          video.pause();
        }
      });
      await page.waitForTimeout(1500);
      const size = page.viewportSize();
      await page.mouse.click(size.width / 2, size.height * 0.4);
      await page.waitForTimeout(700);
      await clickByName(page, ['Настройки', 'Settings']);
    },
    caption: { ru: 'Озвучка и субтитры', en: 'Dubbing and subtitles' },
    sub: { ru: 'Смотрите на своём языке', en: 'Watch in your own language' },
  },
  {
    id: '06-unlock',
    path: (l) => `/${l}${SERIES[l]}/ep/2`,
    caption: { ru: 'Серия за рекламу', en: 'Unlock with an ad' },
    sub: { ru: 'До 10 серий в день бесплатно', en: 'Up to 10 free episodes a day' },
  },
  {
    id: '07-profile',
    path: (l) => `/${l}/profile`,
    caption: { ru: 'История и избранное', en: 'Your history and favourites' },
    sub: { ru: 'Продолжайте с того же места', en: 'Pick up where you left off' },
  },
];
