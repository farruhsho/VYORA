/**
 * The bible of the season: `node docs/series/the-last-message/build-season.mjs`
 *
 * season.json is the only source. The script checks it and writes SEASON.md beside it.
 * It prints every problem it finds and writes nothing until there are none. Repair the season, not the checks.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(path.join(folder, 'season.json'), 'utf8');
const season = JSON.parse(source);

const COUNT = 30;
const SCALES = { S: 'С', K: 'З', C: 'Б', P: 'Ц' };
const BIG_TURNS = [5, 10, 15, 20, 24, 28];
const NEAR = 1;
const WINDOW = 5;
const CELLS = [
  'titleRu',
  'day',
  'hook',
  'questionClosed',
  'questionOpened',
  'event',
  'turn',
  'turnKind',
  'planted',
  'paid',
  'cliffhanger',
  'cliffhangerKind',
  'changed',
];
const FOREIGN_NAMES =
  'Инга Глеб Матвей Стас Мира Арен Гаст Йорн Ида Кира Дамир Ян Августа Сабина Тео Корвин Асель Тимур'.split(
    ' ',
  );
const REFUSED_WORDS =
  /(?<![\p{L}])(child|kid|teen|ребён|ребен|дети|детей|мальчик|девочк|подрост|Mercedes|ARRI)/iu;

const problems = [];
const need = (ok, text) => {
  if (!ok) problems.push(text);
};
const one = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
const filled = (value) =>
  Array.isArray(value) ? value.length > 0 && value.every(filled) : one(value) !== '';
const words = (text) =>
  one(text)
    .split(' ')
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
const has = (stem, text) => new RegExp(stem, 'iu').test(text);

// ---- the bible ----------------------------------------------------------------------------------------------

const rows = season.episodes;
const row = (n) => rows.find((episode) => episode.n === n);
const byId = (list) => new Map(list.map((item) => [item.id, item]));
const people = byId(season.characters);
const places = byId(season.places);
const nameOf = (id) => people.get(id)?.name ?? id;
const placeOf = (id) => places.get(id)?.name ?? id;

for (const key of [
  'title',
  'titleEn',
  'logline',
  'loglineEn',
  'question',
  'questionEn',
  'answer',
  'finale',
  'ladder',
])
  need(filled(season[key]), `Bible: no ${key}`);
const matrixCells = ['film', 'world', 'secret', 'between', 'look', 'turnKind', 'cliffhanger'];
for (const film of season.matrix)
  for (const cell of matrixCells) need(filled(film[cell]), `Matrix, ${film.film}: no ${cell}`);
for (let a = 0; a < season.matrix.length; a += 1)
  for (let b = a + 1; b < season.matrix.length; b += 1)
    for (const cell of matrixCells)
      need(
        one(season.matrix[a][cell]) !== one(season.matrix[b][cell]),
        `Matrix: ${season.matrix[a].film} and ${season.matrix[b].film} share ${cell}`,
      );

const leads = season.characters.filter(({ lead }) => lead);
const later = season.characters.filter(({ lead }) => !lead);
need(leads.length === 3, `${leads.length} leads, three are needed`);
need(later.length <= 6, `${later.length} later characters, up to six are allowed`);
need(new Set(later.map(({ enters }) => enters)).size === later.length, 'Two later characters enter together');
for (const hero of season.characters) {
  for (const key of [
    'name',
    'age',
    'job',
    'enters',
    'wants',
    'fears',
    'secret',
    'edge',
    'speech',
    'look',
    'thing',
  ])
    need(filled(hero[key]), `${hero.name}: no ${key}`);
  need(hero.age >= 28, `${hero.name}: ${hero.age} years old`);
  need(hero.enters < COUNT - 4, `${hero.name} enters in the last five episodes`);
  need(
    row(hero.enters)?.cast?.includes(hero.id),
    `${hero.name} is not in the cast of episode ${hero.enters}`,
  );
  if (hero.lead)
    for (const key of ['passportEn', 'voiceEn']) need(filled(hero[key]), `${hero.name}: no ${key}`);
}
need(season.places.length <= 8, `${season.places.length} places, up to eight are allowed`);
need(season.places.filter(({ enters }) => enters === 1).length <= 3, 'More than three places in episode 1');
for (const place of season.places) {
  for (const key of ['name', 'landmark', 'light', 'camera'])
    need(filled(place[key]), `${place.name}: no ${key}`);
  need(row(place.enters)?.places?.includes(place.id), `${place.name} is not used in episode ${place.enters}`);
}

for (const name of FOREIGN_NAMES)
  need(
    !new RegExp(`(?<![\\p{L}])${name}(?![\\p{L}])`, 'u').test(source),
    `The name ${name} belongs to another film`,
  );
const forPrompts = [
  ...season.characters.map(({ passportEn }) => passportEn),
  ...season.places.map(({ passportEn }) => passportEn),
  ...season.episode1Plan.scenes.flatMap(({ action, framing, fallback }) => [action, framing, fallback]),
];
for (const text of forPrompts)
  need(!REFUSED_WORDS.test(text ?? ''), `Refused by the studio filter: ${one(text)}`);

// ---- thirty rows ---------------------------------------------------------------------------------------------

need(rows.length === COUNT, `${rows.length} episodes instead of ${COUNT}`);
const lastOfPart = season.parts.at(-1)?.to;
need(lastOfPart === COUNT && season.parts[0].from === 1, 'The parts do not cover the season');
season.parts.forEach((part, index) => {
  if (index > 0)
    need(part.from === season.parts[index - 1].to + 1, `Part ${part.id} does not follow the previous one`);
});

rows.forEach((episode, index) => {
  const at = `Episode ${episode.n}`;
  const before = rows[index - 1];
  need(episode.n === index + 1, `${at} stands at place ${index + 1}`);
  for (const cell of CELLS) need(filled(episode[cell]), `${at}: no ${cell}`);
  need(typeof episode.loud === 'boolean', `${at}: loud is not true or false`);
  if (episode.n <= 10 || episode.n > COUNT - 5) need(filled(episode.story), `${at}: no story paragraph`);

  let marks = 0;
  for (const scale of Object.keys(SCALES)) {
    const value = episode[scale];
    need([-1, 0, 1].includes(value), `${at}: the mark ${scale} is ${value}`);
    if (value !== 0) marks += 1;
    need((value !== 0) === filled(episode.why?.[scale]), `${at}: the mark ${scale} and its reason disagree`);
  }
  need(marks >= 2, `${at}: ${marks} marks on the scales, two are needed`);

  need(season.turnKinds.includes(episode.turnKind), `${at}: unknown kind of turn «${episode.turnKind}»`);
  need(
    season.cliffhangerKinds.includes(episode.cliffhangerKind),
    `${at}: unknown kind of cliffhanger «${episode.cliffhangerKind}»`,
  );
  if (before) {
    need(
      before.turnKind !== episode.turnKind,
      `${at}: the same kind of turn as before, «${episode.turnKind}»`,
    );
    need(
      before.cliffhangerKind !== episode.cliffhangerKind,
      `${at}: the same kind of cliffhanger as before, «${episode.cliffhangerKind}»`,
    );
    need(
      before.cast.includes('sofia') || episode.cast.includes('sofia'),
      `${at}: Sofia is away for the second episode in a row`,
    );
  }
  for (const id of episode.cast) {
    need(people.has(id), `${at}: unknown character ${id}`);
    need((people.get(id)?.enters ?? 0) <= episode.n, `${at}: ${nameOf(id)} has not entered yet`);
  }
  for (const id of episode.places) {
    need(places.has(id), `${at}: unknown place ${id}`);
    need((places.get(id)?.enters ?? 0) <= episode.n, `${at}: ${placeOf(id)} has not been opened yet`);
  }
});

// ---- the season grows ----------------------------------------------------------------------------------------

const pluses = ({ S, P }) => (S > 0 ? 1 : 0) + (P > 0 ? 1 : 0);
const sum = (list) => list.reduce((total, episode) => total + pluses(episode), 0);
for (let from = 0; from + WINDOW <= rows.length; from += 1) {
  const five = rows.slice(from, from + WINDOW);
  need(sum(five) >= 2, `Episodes ${five[0].n}–${five.at(-1).n}: ${sum(five)} pluses in С and Ц together`);
}
const averages = season.parts.map((part) => {
  const inside = rows.filter(({ n }) => n >= part.from && n <= part.to);
  return { ...part, total: sum(inside), average: sum(inside) / inside.length };
});
averages.forEach((part, index) => {
  if (index === 0) return;
  const before = averages[index - 1];
  need(
    part.average > before.average,
    `Part ${part.id} does not grow: ${part.average.toFixed(2)} after ${before.average.toFixed(2)}`,
  );
});

// ---- turns, secrets, noise -----------------------------------------------------------------------------------

const big = rows.filter((episode) => episode.big);
for (const n of BIG_TURNS)
  need(
    big.some((episode) => Math.abs(episode.n - n) <= NEAR),
    `No big turn near episode ${n}`,
  );
big.forEach((episode, index) => {
  if (index > 0)
    need(
      big[index - 1].turnKind !== episode.turnKind,
      `Big turns ${big[index - 1].n} and ${episode.n} are of one kind, «${episode.turnKind}»`,
    );
});

need(
  season.secrets.length >= 6 && season.secrets.length <= 8,
  `${season.secrets.length} secrets, 6 to 8 are needed`,
);
for (const secret of season.secrets) {
  need(filled(secret.name) && row(secret.opens), `Secret «${secret.name}»: no episode`);
  need(
    secret.pieces.some(({ episode }) => episode === secret.opens),
    `Secret «${secret.name}»: no piece in episode ${secret.opens}`,
  );
  for (const { episode, what } of secret.pieces)
    need(row(episode)?.K === 1 && filled(what), `Secret «${secret.name}»: episode ${episode} opens nothing`);
}
const bigSecrets = season.secrets.filter((secret) => secret.big).sort((a, b) => a.opens - b.opens);
bigSecrets.forEach((secret, index) => {
  if (index > 0)
    need(
      secret.opens - bigSecrets[index - 1].opens >= WINDOW,
      `Two big secrets in five episodes: ${bigSecrets[index - 1].opens} and ${secret.opens}`,
    );
});
const main = season.secrets.find((secret) => secret.main);
need(main && main.opens >= season.parts.at(-1).from, 'The main secret does not open in the last part');

let loudInRow = 0;
for (const episode of rows) {
  loudInRow = episode.loud ? loudInRow + 1 : 0;
  need(loudInRow <= 2, `Episode ${episode.n}: ${loudInRow} loud episodes in a row without a quiet one`);
}

// ---- props, blame, second lines --------------------------------------------------------------------------------

for (const prop of season.props) {
  const at = `Prop «${prop.name}»`;
  need(filled(prop.name) && filled(prop.how), `${at}: no name or no use`);
  need(row(prop.planted), `${at}: never planted`);
  need(prop.paid?.length > 0, `${at}: planted and never paid`);
  const last = Math.max(0, ...(prop.paid ?? []));
  for (const n of prop.paid ?? []) need(n >= prop.planted, `${at}: paid in ${n}, before it is planted`);
  for (const n of prop.reminded ?? [])
    need(n > prop.planted && n < last, `${at}: reminded in ${n}, outside ${prop.planted}–${last}`);
  need(has(prop.stem, one(row(prop.planted)?.planted)), `${at}: the row ${prop.planted} does not plant it`);
  for (const n of prop.paid ?? [])
    need(has(prop.stem, one(row(n)?.paid)), `${at}: the row ${n} does not pay it`);
  for (const n of prop.reminded ?? [])
    need(has(prop.stem, JSON.stringify(row(n) ?? '')), `${at}: the row ${n} does not remind of it`);
}

season.blame.forEach((item, index) => {
  need(
    item.from === index * WINDOW + 1 && item.to === item.from + WINDOW - 1,
    `Blame ${item.from}–${item.to}: wrong five`,
  );
  need(filled(item.who) && filled(item.why), `Blame ${item.from}–${item.to}: nobody`);
  if (index > 0)
    need(season.blame[index - 1].who !== item.who, `Blame ${item.from}–${item.to}: the same suspect`);
});
need(season.blame.length * WINDOW === COUNT, 'Blame does not cover the season');
for (const line of season.secondLines)
  for (const part of season.parts)
    need(
      line.hits.some((n) => n >= part.from && n <= part.to),
      `Second line «${line.name}» is silent in part ${part.id}`,
    );

// ---- episode 1 -------------------------------------------------------------------------------------------------

const plan = season.episode1Plan;
const scenes = plan.scenes;
const spoken = scenes.filter(({ line }) => line);
const noFace = scenes.filter((scene) => scene.noFace);
need(scenes.length >= 16 && scenes.length <= 18, `Episode 1: ${scenes.length} scenes, 16 to 18 are needed`);
need(scenes.length - spoken.length >= 4, `Episode 1: ${scenes.length - spoken.length} scenes without speech`);
need(noFace.length >= 3, `Episode 1: ${noFace.length} scenes without a face`);
need(new Set(scenes.map(({ place }) => place)).size <= 3, 'Episode 1: more than three places');
need(new Set(scenes.flatMap(({ cast }) => cast)).size === 3, 'Episode 1: not exactly three faces');
scenes.forEach((scene, index) => {
  const at = `Episode 1, scene ${scene.n}`;
  need(scene.n === index + 1, `${at} stands at place ${index + 1}`);
  for (const key of ['framing', 'action', 'why']) need(filled(scene[key]), `${at}: no ${key}`);
  need(
    row(1).places.includes(scene.place),
    `${at}: the place ${scene.place} is not in the row of the episode`,
  );
  need(scene.noFace === (scene.cast.length === 0), `${at}: noFace and cast disagree`);
  if (!scene.line) return;
  const { who, ru, en, delivery, offscreen } = scene.line;
  need(
    people.has(who) && filled(delivery) && filled(en),
    `${at}: the line has no speaker, manner or English`,
  );
  need(words(ru) <= 9, `${at}: ${words(ru)} words`);
  need(words(en) <= 10, `${at}: ${words(en)} English words`);
  need(offscreen || scene.cast.includes(who), `${at}: ${nameOf(who)} speaks and is not in the frame`);
});

if (problems.length > 0) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problems. SEASON.md is not written.`);
  process.exit(1);
}

// ---- the document ------------------------------------------------------------------------------------------------

const cell = (text) => one(text).replace(/\|/g, '/');
const table = (head, body) =>
  [head, head.map(() => '---'), ...body].map((line) => `| ${line.map(cell).join(' | ')} |`).join('\n');
const list = (pairs) =>
  pairs
    .filter(([, text]) => filled(text))
    .map(([name, text]) => `- **${name}:** ${one(text)}`)
    .join('\n');
const bullets = (items) => items.map((text) => `- ${one(text)}`).join('\n');
const paragraphs = (items) => items.map(one).join('\n\n');
const sign = (value) => ({ 1: '+', 0: '0', '-1': '−' })[value];
const decimal = (value) => value.toFixed(2).replace('.', ',');
const label = (n) => String(n).padStart(2, '0');
const clock = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
const reasons = (episode) =>
  Object.entries(SCALES)
    .filter(([scale]) => episode[scale] !== 0)
    .map(([scale, letter]) => `${letter}${sign(episode[scale])} ${one(episode.why[scale])}`)
    .join('; ');
const partHead = ({ id, name, from, to }) => `Часть ${id}. ${name}, серии ${from}–${to}`;

const doc = [
  `# ${season.title} (${season.titleEn}): сезон из ${COUNT} серий`,
  '> Файл собран из `season.json` командой `node docs/series/the-last-message/build-season.mjs`. Править только `season.json`.',
  `**Слоган.** ${season.slogan}`,
  `**Логлайн.** ${season.logline}`,
  `**Logline (EN).** ${season.loglineEn}`,
  `**Главный вопрос.** ${season.question} · *${season.questionEn}* ${season.questionNote}`,
  '## Ответ',
  paragraphs(season.answer),
  '## Финал',
  paragraphs(season.finale),
  '## Чем этот фильм не похож на другие наши',
  table(
    ['Фильм', 'Мир', 'Тайна', 'Что между ведущими', 'Облик', 'Вид главного поворота', 'Обрыв 1-й серии'],
    season.matrix.map((film) => matrixCells.map((key) => film[key])),
  ),
  season.matrixNote,
  '## Что ведёт сезон вперёд',
  bullets(season.engine),
  '### Три правила мира',
  season.rules.map((text, index) => `${index + 1}. ${text}`).join('\n'),
  '## Герои',
  season.castNote,
  season.characters
    .map((hero) =>
      [
        `### ${hero.name} (${hero.nameEn}), ${hero.age}${hero.lead ? '' : ` · входит в серии ${hero.enters}`}`,
        list([
          ['Кто', hero.job],
          ['Хочет', hero.wants],
          ['Боится', hero.fears],
          ['Тайна', hero.secret],
          ['Сила', hero.edge],
          ['Как говорит', hero.speech],
          ['Внешность', hero.look],
          ['Постоянная вещь', hero.thing],
          ['Цвет', hero.colour],
          ['Паспорт для промпта', hero.passportEn],
          ['Голос', hero.voiceEn],
        ]),
      ].join('\n\n'),
    )
    .join('\n\n'),
  '## Места',
  table(
    ['Место', 'С серии', 'Ориентир', 'Свет', 'Камера, кто слева и справа'],
    season.places.map((place) => [
      place.name,
      String(place.enters),
      place.landmark,
      place.light,
      place.camera,
    ]),
  ),
  '## Предметы и знаки',
  table(
    ['Предмет или знак', 'Посажен', 'Напомнили', 'Выплачен', 'Как работает'],
    season.props.map((prop) => [
      prop.name,
      String(prop.planted),
      prop.reminded.join(', ') || '—',
      prop.paid.join(', '),
      prop.how,
    ]),
  ),
  '## Склад тайн',
  table(
    ['Тайна', 'Крупная', 'Открыта', 'По кускам'],
    season.secrets.map((secret) => [
      secret.name,
      secret.main ? 'главная' : secret.big ? 'да' : 'нет',
      String(secret.opens),
      secret.pieces.map(({ episode, what }) => `**${episode}:** ${what}`).join(' '),
    ]),
  ),
  '## Кого винит зритель',
  table(
    ['Серии', 'Кого', 'Почему'],
    season.blame.map(({ from, to, who, why }) => [`${from}–${to}`, who, why]),
  ),
  '## Лестница двоих',
  season.ladder,
  '## Вторые линии',
  table(
    ['Линия', 'Её вопрос', 'Бьёт по главной', 'Как'],
    season.secondLines.map(({ name, question, hits, how }) => [name, question, hits.join(', '), how]),
  ),
  '## Что случилось на самом деле',
  '### До первой серии',
  list(season.world.past.map(({ when, what }) => [when, what])),
  '### Ночь первой серии по часам',
  table(
    ['Время', 'Что происходит'],
    season.world.night.map(({ time, what }) => [time, what]),
  ),
  '### Дни сезона',
  table(
    ['День', 'Что в нём'],
    season.world.days.map(({ day, what }) => [day, what]),
  ),
  '### Кто что знает',
  bullets(season.world.whoKnows),
  '### Почему не иначе',
  list(season.world.why.map(({ q, a }) => [q, a])).replace(/\?:\*\*/g, '?**'),
  '## Таблица сезона',
  'Шкалы: **С** — ставка, что можно потерять; **З** — знание, что открылось; **Б** — близость (минус — разрыв); **Ц** — цена, что потеряно навсегда. Плюс стоит, только если стало больше, чем было. Номер большого поворота выделен.',
  table(
    [
      '№',
      'Крючок',
      'Вопрос закрыт → открыт хуже',
      'С',
      'З',
      'Б',
      'Ц',
      'Поворот и вид',
      'Посажено / выплачено',
      'Обрыв и вид',
      'Громкая / тихая',
    ],
    rows.map((episode) => [
      episode.big ? `**${episode.n}**` : String(episode.n),
      episode.hook,
      `${episode.questionClosed} → ${episode.questionOpened}`,
      ...Object.keys(SCALES).map((scale) => sign(episode[scale])),
      `*${episode.turnKind}*: ${episode.turn}`,
      `**посажено:** ${episode.planted} / **выплачено:** ${episode.paid}`,
      `*${episode.cliffhangerKind}*: ${episode.cliffhanger}`,
      episode.loud ? 'громкая' : 'тихая',
    ]),
  ),
  '### Растёт ли сезон',
  table(
    ['Часть', 'Плюсов в С и Ц', 'В среднем на серию', 'Чем кончается'],
    averages.map((part) => [partHead(part), String(part.total), decimal(part.average), part.ends]),
  ),
  '## Серии',
  averages
    .map((part) =>
      [
        `### ${partHead(part)}`,
        one(part.what),
        ...rows
          .filter(({ n }) => n >= part.from && n <= part.to)
          .map((episode) =>
            [
              `#### ${episode.n}. ${episode.titleRu}`,
              `*День: ${episode.day}. ${episode.places.map(placeOf).join(', ')}. В кадре: ${episode.cast.map(nameOf).join(', ')}.*`,
              episode.story
                ? one(episode.story)
                : `${one(episode.hook)} ${one(episode.event)} ${one(episode.cliffhanger)}`,
              list([
                ['Что изменилось', episode.changed],
                ['Отметки', reasons(episode)],
              ]),
            ].join('\n\n'),
          ),
      ].join('\n\n'),
    )
    .join('\n\n'),
  `## Серия 1, «${plan.titleRu}» (${plan.titleEn}): план сцен`,
  `${scenes.length} сцен по 5 секунд, ${clock(scenes.length * 5)}. Реплик ${spoken.length}, слов ${spoken.reduce((total, { line }) => total + words(line.ru), 0)}, без слов ${scenes.length - spoken.length}, без лиц ${noFace.length}. Закрывает: ${one(plan.closes)} Открывает: ${one(plan.opens)}`,
  table(
    ['Секунда', 'Что уже случилось со зрителем'],
    plan.firstMinute.map(({ second, what }) => [String(second), what]),
  ),
  '**Что сдвигается между Алексом и Софией**',
  bullets(plan.shifts),
  scenes
    .map((scene) =>
      [
        `### Сцена ${label(scene.n)} · ${clock((scene.n - 1) * 5)}–${clock(scene.n * 5)} · ${placeOf(scene.place)}`,
        list([
          ['Кадр', scene.framing],
          ['Действие', scene.action],
          [
            'Реплика',
            scene.line
              ? `${nameOf(scene.line.who).toUpperCase()}${scene.line.offscreen ? ', за кадром' : ''} (${one(scene.line.delivery)}): «${one(scene.line.ru)}» · EN: “${one(scene.line.en)}”`
              : 'без слов',
          ],
          ['Монтаж', scene.edit],
          ['Запасной вариант', scene.fallback],
          ['Зачем', scene.why],
        ]),
      ].join('\n\n'),
    )
    .join('\n\n'),
  '## Проверить до съёмки',
  bullets(season.toCheck),
].join('\n\n');

writeFileSync(path.join(folder, 'SEASON.md'), `${doc}\n`);
console.log(
  [
    `SEASON.md is written: ${rows.length} episodes, ${season.characters.length} characters, ${season.places.length} places, ${season.props.length} props and signs, ${season.secrets.length} secrets.`,
    `Pluses in С and Ц per episode: ${averages.map(({ id, average }) => `${id} ${average.toFixed(2)}`).join(', ')}.`,
    `Big turns: ${big.map(({ n }) => n).join(', ')}. Loud ${rows.filter(({ loud }) => loud).length}, quiet ${rows.filter(({ loud }) => !loud).length}.`,
    `Episode 1: ${scenes.length} scenes, ${spoken.length} lines, ${scenes.length - spoken.length} without speech, ${noFace.length} without a face.`,
    'No problems.',
  ].join('\n'),
);
