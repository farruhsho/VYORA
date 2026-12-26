/**
 * One script file, two texts: `node docs/series/render-script.mjs docs/series/<slug>/e01.json`
 *
 *   E01_SCRIPT_RU.md   the script for people: bible, season, all scene cards, prompts, prices
 *   e01.studio.txt     the same scenes for the script editor of the video studio (packages/contracts/src/script-text.ts)
 *
 * The JSON is the only source. It stops with every problem it finds instead of writing half a script.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const file = process.argv[2];
if (!file) throw new Error('Usage: node docs/series/render-script.mjs <e01.json>');
const script = JSON.parse(readFileSync(file, 'utf8'));
const folder = path.dirname(file);
const episode = path.basename(file, '.json').toUpperCase();

const SECONDS = 5;
const MAX_BLOCK = 4000;
const MAX_WORDS = 9;
/** fal.ai, USD for a second, until 14 January 2027 (docs/research/video-models-server-and-api-2026-12-23.md). */
const PRICE = { '480p': 0.025, '720p': 0.05, '1080p': 0.1 };
const FRAMING = {
  CLOSE_UP: 'крупный',
  TALKING: 'говорит',
  MEDIUM: 'средний',
  WIDE: 'общий',
  DETAIL: 'деталь',
};

const one = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
const dot = (text) => (/[.!?…"”»]$/.test(one(text)) ? one(text) : `${one(text)}.`);
const capital = (text) => one(text).replace(/^./, (letter) => letter.toUpperCase());
const label = (n) => String(n).padStart(2, '0');
const clock = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
const words = (text) =>
  one(text)
    .split(' ')
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
const usd = (sum) => `${sum.toFixed(2).replace('.', ',')} $`;
const by = (list, id, what) => {
  const found = list.find((item) => item.id === id);
  if (!found) throw new Error(`Unknown ${what}: ${id}`);
  return found;
};
const person = (id) => by(script.characters, id, 'character');
const place = (id) => by(script.places, id, 'place');

// ---- prompts --------------------------------------------------------------------------------------------

/** `withPictures`: the version for reference pictures, once the heroes are drawn. Without: everything in words. */
function promptOf(scene, withPictures) {
  const { video, line } = scene;
  const cast = scene.cast.map(person);
  const where = place(scene.place);
  const out = [`Vertical 9:16 cinematic photoreal scene, ${one(video.mood).replace(/\.$/, '')}.`];
  if (withPictures) {
    let n = 0;
    const pictures = cast.flatMap(({ nameEn }) => [
      `Image ${(n += 1)} is ${nameEn}, face.`,
      `Image ${(n += 1)} is ${nameEn}, full body and costume.`,
    ]);
    pictures.push(`Image ${(n += 1)} is the place.`);
    out.push(pictures.join(' '));
    out.push(
      cast.length > 0
        ? 'Same people as in the images: identical faces, hairstyles and costumes from the first moment to the last.'
        : 'The place looks identical to the image.',
    );
  } else {
    for (const { nameEn, passportEn } of cast) out.push(`${nameEn} is ${dot(passportEn)}`);
  }
  out.push(`Setting: ${dot(where.passportEn)} ${dot(capital(video.setting))}`);
  out.push(`Opening state: ${dot(video.opening)}`);
  out.push(`Action: ${dot(video.action)}`);
  // `video.lips` and `video.others`: only where the usual sentence would be untrue in this shot.
  if (!line)
    out.push(
      scene.noFace
        ? 'Nobody speaks.'
        : `Nobody speaks. ${video.lips ? dot(video.lips) : 'All lips stay closed.'}`,
    );
  else {
    const { nameEn, voiceEn } = person(line.who);
    const how = one(line.deliveryEn).replace(/\.$/, '');
    if (line.offscreen)
      out.push(
        `Off-screen voice of ${nameEn} (${one(voiceEn).replace(/\.$/, '')}), in Russian, ${how}: "${one(line.ru)}" Nobody in frame speaks.`,
      );
    else {
      out.push(
        `${nameEn} speaks in Russian, ${how}: "${one(line.ru)}" ${nameEn} says nothing else. Only ${nameEn}'s lips move. Voice: ${dot(voiceEn)}`,
      );
      for (const other of cast)
        if (other.id !== line.who) out.push(`${other.nameEn} stays silent, lips closed.`);
    }
  }
  out.push(`Camera: ${dot(video.camera)}`);
  out.push(`Audio: ${dot(video.audio)} No music.`);
  out.push(
    `Single continuous shot, no cuts. ${video.others ? dot(video.others) : 'No other people.'} No subtitles, no on-screen text.`,
  );
  return out.join('\n');
}

// ---- checks ---------------------------------------------------------------------------------------------

const problems = [];
const scenes = script.scenes;
const tests = new Map(script.firstTests.map(({ n }, index) => [n, index + 1]));
scenes.forEach((scene, index) => {
  if (scene.n !== index + 1) problems.push(`Scene ${scene.n} stands at place ${index + 1}`);
  if (!FRAMING[scene.framing]) problems.push(`Scene ${scene.n}: framing ${scene.framing}`);
  if (index > 0 && ![0, 1].includes(scene.group - scenes[index - 1].group))
    problems.push(`Scene ${scene.n}: group ${scene.group} after ${scenes[index - 1].group}`);
  if (scene.line && words(scene.line.ru) > MAX_WORDS)
    problems.push(`Scene ${scene.n}: ${words(scene.line.ru)} words`);
  if (scene.noFace && scene.line && !scene.line.offscreen)
    problems.push(`Scene ${scene.n}: speech without a face`);
});
const studioDescription = (scene) =>
  [
    ['Начало', scene.start],
    ['Действие', scene.action],
    [
      'Реплика',
      scene.line
        ? `${person(scene.line.who).name}${scene.line.offscreen ? ' (за кадром)' : ''}, ${one(scene.line.delivery)}: «${one(scene.line.ru)}»`
        : 'без слов',
    ],
    ['Камера', scene.camera],
    ['Звук', scene.sound],
    ['Конец', scene.end],
    ['Монтаж', scene.edit],
    ['Если не вышло', scene.fallback],
  ]
    .filter(([, text]) => one(text))
    .map(([name, text]) => `${name}: ${one(text)}`);

// ---- the text for the studio ------------------------------------------------------------------------------

const studio = [];
scenes.forEach((scene, index) => {
  if (index === 0 || scene.group !== scenes[index - 1].group)
    studio.push(`ИНТ. ${one(place(scene.place).name).toUpperCase()} — НОЧЬ`);
  const test = tests.get(scene.n);
  const head = `ШОТ ${label(scene.n)} · ${SECONDS} с · ${FRAMING[scene.framing]} · ${one(scene.titleRu)}${test ? ` (проба ${test})` : ''}`;
  const block = [head, ...studioDescription(scene), `ПРОМПТ: ${promptOf(scene, false)}`].join('\n');
  if (block.length > MAX_BLOCK)
    problems.push(`Scene ${scene.n}: ${block.length} characters, ${MAX_BLOCK} fit`);
  studio.push(block);
});
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}

// ---- the document -----------------------------------------------------------------------------------------

const total = scenes.length * SECONDS;
const spoken = scenes.filter(({ line }) => line);
const cell = (text) => one(text).replace(/\|/g, '/');
const table = (head, rows) =>
  [head, head.map(() => '---'), ...rows].map((row) => `| ${row.map(cell).join(' | ')} |`).join('\n');
const list = (rows) =>
  rows
    .filter(([, text]) => one(text))
    .map(([name, text]) => `- **${name}:** ${one(text)}`)
    .join('\n');
const card = (scene) => {
  const from = (scene.n - 1) * SECONDS;
  const test = tests.get(scene.n);
  const { line } = scene;
  return [
    `### Сцена ${label(scene.n)} · ${clock(from)}–${clock(from + SECONDS)} · ${one(scene.titleRu)}${test ? ` · проба ${test}` : ''}`,
    list([
      ['Зачем', scene.why],
      ['Место и свет', `${place(scene.place).name}. ${one(scene.light)}`],
      ['В кадре', scene.inFrame],
      ['Начало', scene.start],
      ['Действие', scene.action],
      [
        'Реплика',
        line
          ? `${person(line.who).name.toUpperCase()}${line.offscreen ? ', за кадром' : ''} (${one(line.delivery)}): «${one(line.ru)}» · EN: “${one(line.en)}”`
          : 'без слов',
      ],
      ['Камера', scene.camera],
      ['Звук', scene.sound],
      ['Конец', scene.end],
      ['Референсы', scene.refs],
      ['Монтаж', scene.edit],
      ['Запасной вариант', scene.fallback],
    ]),
    `Промпт для студии, без картинок:\n\n\`\`\`text\n${promptOf(scene, false)}\n\`\`\``,
  ].join('\n\n');
};
const price = (count) =>
  Object.entries(PRICE)
    .map(([quality, rate]) => usd(rate * SECONDS * count).padStart(1) + ` в ${quality}`)
    .join(', ');

const doc = [
  `# ${script.title} (${script.titleEn}) · серия 1`,
  `**Логлайн.** ${one(script.logline)}`,
  `**Главный вопрос сезона.** ${one(script.question)}`,
  `**Место серии в сезоне.** ${one(script.seasonPlace)}`,
  `Вертикаль 9:16, ${scenes.length} сцен по ${SECONDS} секунд, всего ${clock(total)}. Реплик: ${spoken.length}, слов: ${spoken.reduce((sum, { line }) => sum + words(line.ru), 0)}, сцен без слов: ${scenes.length - spoken.length}, сцен без лиц: ${scenes.filter(({ noFace }) => noFace).length}. Все герои вымышленные и взрослые.`,
  '## С чего начать пробу',
  'Эти три сцены показывают, на что способна модель. Снимайте их по очереди, по одному дублю в 480p.',
  script.firstTests
    .map(
      ({ n, why }, index) =>
        `${index + 1}. **Сцена ${label(n)}, «${one(scenes[n - 1].titleRu)}».** ${one(why)}`,
    )
    .join('\n'),
  `Цены fal.ai до 14 января 2027: одна сцена стоит ${price(1)}. Три пробы: ${price(3)}. Вся серия по одному дублю: ${price(scenes.length)}. На пересъёмки закладывайте в 2–3 раза больше.`,
  '## Герои',
  script.characters
    .map((hero) =>
      [
        `### ${hero.name} (${hero.nameEn}), ${hero.age}, ${one(hero.job)}`,
        list([
          ['Хочет', hero.wants],
          ['Боится', hero.fears],
          ['Тайна', hero.secret],
          ['Сила', hero.edge],
          ['Как говорит', hero.speech],
          ['Внешность', hero.look],
          ['Паспорт для промпта', hero.passportEn],
          ['Голос', hero.voiceEn],
        ]),
      ].join('\n\n'),
    )
    .join('\n\n'),
  '## Места',
  script.places
    .map((where) =>
      [
        `### ${where.name}`,
        list([
          ['Ориентир', where.landmark],
          ['Свет', where.light],
          ['Камера', where.camera],
          ['Паспорт для промпта', where.passportEn],
        ]),
      ].join('\n\n'),
    )
    .join('\n\n'),
  '## Предметы и знаки',
  table(
    ['Предмет', 'Как меняется', 'Впервые', 'Выстрелит'],
    script.props.map((prop) => [prop.name, prop.states, `сцена ${prop.firstShown}`, `сцена ${prop.paysOff}`]),
  ),
  '## План серии',
  table(
    ['Часть', 'Сцены', 'Что происходит'],
    script.plan.map(({ part, scenes: numbers, what }) => [part, numbers, what]),
  ),
  '## Сцены',
  scenes.map(card).join('\n\n'),
  '## Рискованные сцены',
  table(
    ['Сцена', 'Что может сломаться', 'Что делать'],
    script.risky.map(({ n, why, plan }) => [label(n), why, plan]),
  ),
  '## Какие картинки нужны потом',
  'Для первой пробы картинки не нужны. Чтобы лица и одежда не менялись от сцены к сцене, после утверждения сценария делаются листы героев и мест.',
  table(
    ['Что', 'Картинки'],
    script.references.map(({ what, pictures }) => [what, pictures]),
  ),
  'Когда картинки готовы, описание внешности в промпте заменяют номера картинок. Пример для сцены с репликой:',
  `\`\`\`text\n${promptOf(spoken.find(({ line }) => !line.offscreen) ?? scenes[0], true)}\n\`\`\``,
  `## Сезон: ${script.season.length} серий`,
  table(
    ['Серия', 'Крючок', 'Событие', 'Поворот', 'Обрыв', 'Что изменилось'],
    script.season.map((row) => [String(row.n), row.hook, row.event, row.twist, row.cliffhanger, row.changed]),
  ),
  '## Что случилось на самом деле (только для съёмочной группы)',
  one(script.world),
].join('\n\n');

writeFileSync(path.join(folder, `${episode}_SCRIPT_RU.md`), `${doc}\n`);
writeFileSync(path.join(folder, `${episode.toLowerCase()}.studio.txt`), `${studio.join('\n\n')}\n`);
const longest = Math.max(...studio.map((block) => block.length));
console.log(
  `${scenes.length} scenes, ${total} s, ${spoken.length} lines; longest studio block ${longest} of ${MAX_BLOCK}`,
);
