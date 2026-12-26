/** Unit tests of the script text. Node's own test runner on the built file, like `video-studio.spec.ts`. */
import {
  boardOfScript,
  boardSceneOf,
  boardShotOf,
  isPromptByRule,
  MAX_BLOCK_CHARS,
  scenesOfScript,
  secondsOfScript,
  scriptOfDocument,
  scriptRemarks,
  screenplayFromText,
  shotOfText,
  shotsTooLong,
  textFromScreenplay,
  withoutShotsByRule,
  withShotsByRule,
} from './script-text';
import { ScreenplaySchema } from './studio';

declare const require: (id: string) => unknown;
const { describe, it } = require('node:test') as Record<
  'describe' | 'it',
  (name: string, fn: () => void) => void
>;
const assert = require('node:assert/strict') as {
  equal(a: unknown, b: unknown, msg?: string): void;
  deepEqual(a: unknown, b: unknown, msg?: string): void;
};

const untitled = (n: number) => `Сцена ${n}`;
const POOL = [
  'ИНТ. БАССЕЙН — НОЧЬ',
  'Вода стоит',
  'без движения.',
  '',
  'КАЙ: Ты сказала им, что я утонул?',
  '',
  'ШОТ 07 · 5 с · крупный · Кай выходит из воды',
  'Держится левой рукой за бортик.',
  'ПРОМПТ: Vertical 9:16 cinematic photoreal scene.',
  'KAI: speaks in Russian: "Ты сказала им, что я утонул?"',
  'INT. style words in a prompt start no scene.',
  'ШОТ 08 · 7 с · общий · Она отступает',
  '',
  'НАТ. ДВОР — РАССВЕТ',
  'Кадр 5 она уже видела раньше.',
].join('\n');

describe('script text', () => {
  it('reads headings, dialogue and action, and writes them back', () => {
    const content = screenplayFromText(
      'ИНТ. КРЫША — НОЧЬ\nОна подходит к краю.\nСмотрит вниз.\n\nЛЕНА: Не иди за мной.\n\nEXT. STREET - DAY\nRain.',
      untitled,
    );
    assert.equal(content.scenes.length, 2);
    assert.deepEqual(content.scenes[0]!.heading, {
      setting: 'INT',
      locationId: null,
      locationName: 'КРЫША',
      timeOfDay: 'НОЧЬ',
    });
    assert.deepEqual(content.scenes[0]!.blocks, [
      { id: 'b1', type: 'ACTION', text: 'Она подходит к краю. Смотрит вниз.' },
      { id: 'b2', type: 'DIALOGUE', characterId: null, speaker: 'ЛЕНА', text: 'Не иди за мной.' },
    ]);
    assert.equal(content.scenes[0]!.estimatedDurationSec, undefined);
    assert.equal(content.scenes[1]!.heading.setting, 'EXT');
    assert.deepEqual(screenplayFromText(textFromScreenplay(content, 'ru'), untitled), content);
  });

  it('puts text without a heading into a first scene', () => {
    const content = screenplayFromText('Просто действие.', untitled);
    assert.equal(content.scenes[0]!.heading.locationName, 'Сцена 1');
    assert.deepEqual(content.scenes[0]!.blocks[0], { id: 'b1', type: 'ACTION', text: 'Просто действие.' });
  });

  it('keeps a shot whole, with every line of its prompt, through saving and reading back', () => {
    const content = screenplayFromText(POOL, untitled);
    assert.equal(content.scenes.length, 2);
    const [pool] = content.scenes;
    assert.deepEqual(
      pool!.blocks.map(({ type }) => type),
      ['ACTION', 'DIALOGUE', 'ACTION', 'ACTION'],
    );
    assert.equal(pool!.estimatedDurationSec, 12);
    assert.equal(ScreenplaySchema.safeParse(content).success, true);
    assert.deepEqual(screenplayFromText(textFromScreenplay(content, 'en'), untitled), content);
  });

  it('gives the board its scenes and shots', () => {
    const [pool, yard] = scenesOfScript(screenplayFromText(POOL, untitled));
    assert.equal(pool!.heading, 'БАССЕЙН — НОЧЬ');
    assert.equal(pool!.description, 'Вода стоит без движения.');
    assert.equal(pool!.durationMs, 12_000);
    assert.deepEqual(pool!.shots[0], {
      label: '07',
      title: 'Кай выходит из воды',
      description: 'Держится левой рукой за бортик.',
      durationMs: 5000,
      framing: 'CLOSE_UP',
      prompt:
        'Vertical 9:16 cinematic photoreal scene.\nKAI: speaks in Russian: "Ты сказала им, что я утонул?"\nINT. style words in a prompt start no scene.',
    });
    assert.deepEqual(
      [pool!.shots[1]!.framing, pool!.shots[1]!.durationMs, pool!.shots[1]!.prompt],
      ['WIDE', 7000, ''],
    );
    // A sentence that begins with the word is action, not a shot.
    assert.deepEqual(
      [yard!.shots, yard!.durationMs, yard!.description],
      [[], null, 'Кадр 5 она уже видела раньше.'],
    );
  });

  it('reads the parts of a shot line in any order and with other words', () => {
    assert.deepEqual(shotOfText('SHOT 3 | wide | 4.5 s | The hall\nPROMPT:\nA hall at night.'), {
      label: '3',
      title: 'The hall',
      description: '',
      durationMs: 4500,
      framing: 'WIDE',
      prompt: 'A hall at night.',
    });
    assert.equal(shotOfText('КАДР 12')!.durationMs, 5000);
    assert.equal(shotOfText('КАДРОВИК 12 ушёл'), null);
    assert.equal(shotOfText('Обычное действие.'), null);
  });

  it('names a shot that does not fit into the script instead of cutting it', () => {
    const long = `ШОТ 09 · 5 с · Слишком длинный\nПРОМПТ: ${'x'.repeat(MAX_BLOCK_CHARS)}`;
    const content = screenplayFromText(`ИНТ. ЗАЛ\n${long}`, untitled);
    assert.deepEqual(shotsTooLong(content), ['09']);
    assert.equal(content.scenes[0]!.blocks.length, 1);
    assert.deepEqual(shotsTooLong(screenplayFromText(POOL, untitled)), []);
  });

  it('takes a heading with a number, and a time of day behind a point or a comma', () => {
    const headings = (text: string) =>
      screenplayFromText(text, untitled).scenes.map(({ heading }) => [
        heading.setting,
        heading.locationName,
        heading.timeOfDay,
      ]);
    assert.deepEqual(
      headings(
        [
          '1. ИНТ. КУХНЯ. НОЧЬ',
          'Сцена 3. НАТ. ДВОР — ДЕНЬ',
          '1-3 ИНТ. ЗАЛ - ВЕЧЕР',
          '№ 4 ИНТ./НАТ. МАШИНА, УТРО',
          'СЦЕНА 5. КРЫША. НОЧЬ',
          'SCENE 6',
          'ИНТ. ДОМ №3, КВ. 5',
        ].join('\n\n'),
      ),
      [
        ['INT', 'КУХНЯ', 'НОЧЬ'],
        ['EXT', 'ДВОР', 'ДЕНЬ'],
        ['INT', 'ЗАЛ', 'ВЕЧЕР'],
        ['INT_EXT', 'МАШИНА', 'УТРО'],
        ['INT', 'КРЫША', 'НОЧЬ'],
        ['INT', 'SCENE 6', '-'],
        ['INT', 'ДОМ №3, КВ. 5', '-'],
      ],
    );
    // A dash inside the name of a place stays there; only the last one stands before the time of day.
    assert.deepEqual(headings('ИНТ. ПОЕЗД — ВАГОН 5 — НОЧЬ'), [['INT', 'ПОЕЗД — ВАГОН 5', 'НОЧЬ']]);
    // Words that are too long for a time of day belong to the place, and none of them is lost.
    assert.deepEqual(headings('ИНТ. БАССЕЙН — КОРИДОР У ЖЕНСКОЙ РАЗДЕВАЛКИ И ДУШЕВОЙ'), [
      ['INT', 'БАССЕЙН — КОРИДОР У ЖЕНСКОЙ РАЗДЕВАЛКИ И ДУШЕВОЙ', '-'],
    ]);
    // A name and a number at the start of a sentence are no headings.
    assert.equal(
      screenplayFromText('Нат смотрит вниз.\n\n3 человека ждут.', untitled).scenes[0]!.blocks.length,
      2,
    );
  });

  it('reads a name alone on its line with the speech below it, as Word has it', () => {
    const film = [
      'ИНТ. КУХНЯ — НОЧЬ',
      'Лена сидит за столом.',
      'ЛЕНА',
      '(не глядя)',
      'Ты опоздал на два года.',
      'Марат ставит сумку на пол.',
      'МАРАТ (ЗК)',
      'Меня не пускали.',
      'ЗТМ',
    ];
    const read = (text: string) =>
      screenplayFromText(text, untitled).scenes[0]!.blocks.map((block) =>
        block.type === 'DIALOGUE' ? [block.speaker, block.text] : block.text,
      );
    const expected = [
      'Лена сидит за столом.',
      ['ЛЕНА', '(не глядя) Ты опоздал на два года.'],
      'Марат ставит сумку на пол.',
      ['МАРАТ', '(ЗК) Меня не пускали.'],
      'ЗТМ',
    ];
    assert.deepEqual(read(scriptOfDocument(film.join('\r\n')).text), expected);
    assert.deepEqual(
      read('ИНТ. КУХНЯ — НОЧЬ\n\nЛена сидит за столом.\n\nЛЕНА\n(не глядя)\nТы опоздал\nна два года.\n\nЗТМ'),
      ['Лена сидит за столом.', ['ЛЕНА', '(не глядя) Ты опоздал на два года.'], 'ЗТМ'],
    );
  });

  it('takes a name in small letters for a speaker only when it speaks more than once', () => {
    const types = (text: string) =>
      screenplayFromText(text, untitled).scenes[0]!.blocks.map(({ type }) => type);
    assert.deepEqual(types('Кай: Привет.\nИнга (тихо): Уходи.\nКай: Нет.\nИнга: Да.'), [
      'DIALOGUE',
      'DIALOGUE',
      'DIALOGUE',
      'DIALOGUE',
    ]);
    assert.deepEqual(types('Итог: они расходятся.'), ['ACTION']);
    // A note is not a person.
    assert.deepEqual(types('ЗВУК: далёкий гудок\n\nТИТР: Пять лет назад'), ['ACTION', 'ACTION']);
  });

  it('reads a name with a colon alone on its line, also over a blank line or in Markdown', () => {
    const spoken = (text: string) =>
      screenplayFromText(text, untitled).scenes[0]!.blocks.map((block) =>
        block.type === 'DIALOGUE' ? `${block.speaker}: ${block.text}` : block.text,
      );
    const expected = ['Лейла входит.', 'ЛЕЙЛА: Ты где был?', 'КАЙ: Дома.'];
    assert.deepEqual(spoken('ИНТ. КУХНЯ — НОЧЬ\nЛейла входит.\nЛЕЙЛА:\nТы где был?\nКАЙ:\nДома.'), expected);
    assert.deepEqual(
      spoken('ИНТ. КУХНЯ — НОЧЬ\nЛейла входит.\n\nЛЕЙЛА:\n\nТы где был?\nКАЙ:\n\nДома.'),
      expected,
    );
    const { text } = scriptOfDocument(
      '# ИНТ. КУХНЯ — НОЧЬ\nЛейла входит.\n**ЛЕЙЛА:**\nТы где был?\n**КАЙ:**\nДома.',
    );
    assert.deepEqual(spoken(text), expected);
    // Nothing is said: the name stays a word of the text, and a note is nobody.
    assert.deepEqual(spoken('ИНТ. КУХНЯ\nКАЙ:\n\nЛЕЙЛА: Да.'), ['КАЙ:', 'ЛЕЙЛА: Да.']);
    assert.deepEqual(spoken('ИНТ. КУХНЯ\nЗВУК:\nдалёкий гудок'), ['ЗВУК: далёкий гудок']);
  });

  it('joins a prompt to its shot over a blank line', () => {
    const content = screenplayFromText(
      'ИНТ. ЗАЛ\n\nШОТ 01 · 5 с · Вход\nОна входит.\n\nПРОМПТ: A hall.\nShe enters.\n\nШОТ 02 · 5 с · Выход',
      untitled,
    );
    const [hall] = scenesOfScript(content);
    assert.deepEqual(
      hall!.shots.map(({ label, description, prompt }) => [label, description, prompt]),
      [
        ['01', 'Она входит.', 'A hall.\nShe enters.'],
        ['02', '', ''],
      ],
    );
    assert.deepEqual(
      content.scenes[0]!.blocks.map(({ id }) => id),
      ['b1', 'b2'],
    );
    assert.deepEqual(screenplayFromText(textFromScreenplay(content, 'ru'), untitled), content);
  });

  it('lets a heading end a prompt, but not a line of the prompt that speaks of a set', () => {
    const scenes = (heading: string, next = 'Просто действие.') =>
      screenplayFromText(`ИНТ. ЗАЛ\nШОТ 01 · 5 с\nПРОМПТ: A hall.\n${heading}\n${next}`, untitled).scenes
        .length;
    assert.equal(scenes('НАТ. ДВОР — ДЕНЬ'), 2);
    assert.equal(scenes('EXT. YARD - DAY', 'ШОТ 02 · 5 с'), 2);
    assert.equal(scenes('EXT. YARD - DAY, soft light.'), 1);
    assert.equal(scenes('INT. LOOK', 'Warm light.'), 1);
  });

  it('reads the line of a shot in the ways people write it', () => {
    const parts = (line: string) => {
      const shot = shotOfText(line);
      return shot && [shot.durationMs, shot.framing, shot.title];
    };
    assert.deepEqual(parts('ШОТ 01 — 8 сек — крупный план — Капля - одна'), [
      8000,
      'CLOSE_UP',
      'Капля - одна',
    ]);
    assert.deepEqual(parts('ШОТ 02, 6 секунд, общий, Зал, пусто'), [6000, 'WIDE', 'Зал, пусто']);
    assert.deepEqual(parts('ШОТ №3 • 4,5 с. • средний план • Она'), [4500, 'MEDIUM', 'Она']);
    assert.deepEqual(parts('ШОТ 04. Кай выходит, вода стекает'), [5000, null, 'Кай выходит, вода стекает']);
    assert.deepEqual(parts('Шот 05 · 7 s · wide shot · Roof'), [7000, 'WIDE', 'Roof']);
    assert.deepEqual(parts('ШОТ 06 — 5 с — Крупный разговор'), [5000, null, 'Крупный разговор']);
    assert.equal(parts('Кадр 5 она уже видела раньше.'), null);
    assert.equal(shotOfText('ШОТ 07 · 5 с\nПромпт : A roof.')!.prompt, 'A roof.');
  });

  it('says what a person should look at before the script is frozen', () => {
    const remarks = (text: string) => scriptRemarks(screenplayFromText(text, untitled));
    assert.deepEqual(remarks('ИНТ. ЗАЛ\nШОТ 01 · 5 с · Вход\n\nПросто действие.'), [
      { kind: 'NO_PROMPT', what: '01' },
    ]);
    assert.deepEqual(
      remarks('ИНТ. ЗАЛ\nШОТ 01 · 5 с\nПРОМПТ: A hall.\n\nShe enters.\n\nШОТ 02 · 5 с\nПРОМПТ: B.'),
      [{ kind: 'TEXT_BEHIND', what: '01' }],
    );
    assert.deepEqual(remarks('ИНТ. ЗАЛ\nОна ждёт.\nШот 7. Кай выходит\n\nПРОМПТ: A hall.'), [
      { kind: 'LOST_MARK', what: 'Шот 7. Кай выходит' },
      { kind: 'LOST_MARK', what: 'ПРОМПТ: A hall.' },
    ]);
    assert.deepEqual(remarks('ИНТ. ЗАЛ\nШОТ 01 · 5 с\nПРОМПТ: A hall.\nШот 2 — Кай'), [
      { kind: 'LOST_MARK', what: 'Шот 2 — Кай' },
    ]);
    assert.deepEqual(remarks(POOL), [{ kind: 'NO_PROMPT', what: '08' }]);
  });

  it('names a line that may be speech and was read as action', () => {
    const remarks = (text: string) =>
      scriptRemarks(withShotsByRule(screenplayFromText(text, untitled))).filter(
        ({ kind }) => kind === 'MAYBE_SPEECH',
      );
    const one = [{ kind: 'MAYBE_SPEECH', what: 'Кай: да' }];
    // Once in the scene and once in its shot by rule is one remark.
    assert.deepEqual(remarks('ИНТ. ЗАЛ\n\nКай: да'), one);
    assert.deepEqual(remarks('ИНТ. ЗАЛ\nЛейла входит.\nКай: да'), one);
    assert.deepEqual(remarks('ИНТ. ЗАЛ\nШОТ 01 · 5 с\nДействие: он кивает. Кай: да'), one);
    // Notes, what is read as speech already, and the words of a written prompt are not named.
    assert.deepEqual(remarks('ИНТ. ЗАЛ\nОна ждёт.\n\nЗвук: гудок\n\nКАЙ: Да.'), []);
    assert.deepEqual(remarks('ИНТ. ЗАЛ\nШОТ 01 · 5 с\nРеплика: Кай: да\nПРОМПТ: Style: film.'), []);
  });
});

const CARDS = `Пробная серия: «Ласточка», серия 1

**Логлайн.** Лифтёр спасает того, кто снесёт её дом.

| Сцены | Что |
|---|---|
| 1–2 | Кабина падает |

## Карточки сцен

**СЦЕНА 01 | 0:00–0:05**
- **Зачем:** крючок.
- **Место и свет:** кабина; лампа мигает.
- **В кадре:** Тимур один, по пояс.
- **Действие:** кабина падает → его бросает на стену.
- **Реплика:** без слов.
- **Камера:** средний план, с рук.
- **Звук:** визг металла.

**СЦЕНА 02 | 0:05–0:12**
- **Место и свет:** шахта над кабиной; темно.
- **Действие:** наклоняется ниже.
- **Реплика:** АСЕЛЬ (спокойно): «Не кричите».
- **Камера:** крупный.

**СЦЕНА 03 | 0:12–0:17 | 5 с**
- **Место и свет:** шахта; темно.
- **Действие:** свет гаснет.
- **Реплика:** ДИСПЕТЧЕР, за кадром (сухо): «Лифт пуст».

## Проверка
Реплик: 2.`;

describe('a script from a document', () => {
  it('makes the scene cards of the skill into shots, and says what it left out', () => {
    const document = scriptOfDocument(CARDS);
    assert.equal(document.title, 'Ласточка');
    assert.equal(document.logline, 'Лифтёр спасает того, кто снесёт её дом.');
    assert.equal(document.leftOut.includes('Реплик: 2.'), true);
    const content = screenplayFromText(document.text, untitled);
    assert.equal(ScreenplaySchema.safeParse(content).success, true);
    const scenes = scenesOfScript(content);
    assert.deepEqual(
      scenes.map(({ heading, shots }) => [heading, shots.map(({ label }) => label).join(' ')]),
      [
        ['КАБИНА', '01'],
        ['ШАХТА НАД КАБИНОЙ', '02 03'],
      ],
    );
    const [first, second, third] = scenes.flatMap(({ shots }) => shots);
    assert.deepEqual(
      [first!.title, first!.durationMs, first!.framing, second!.durationMs, second!.framing],
      ['Кабина падает', 5000, 'MEDIUM', 7000, 'CLOSE_UP'],
    );
    assert.equal(
      first!.prompt,
      [
        'Vertical 9:16 cinematic photoreal scene.',
        'Setting: кабина; лампа мигает.',
        'In frame: Тимур один, по пояс.',
        'Action: кабина падает, его бросает на стену.',
        'Nobody speaks. All lips stay closed.',
        'Camera: средний план, с рук.',
        'Audio: визг металла.',
        'Single continuous shot, no cuts. No subtitles, no on-screen text.',
      ].join('\n'),
    );
    assert.equal(
      second!.prompt.split('\n')[3],
      'АСЕЛЬ speaks in Russian (спокойно): "Не кричите" Only АСЕЛЬ\'s lips move.',
    );
    assert.equal(
      third!.prompt.split('\n')[3],
      'ДИСПЕТЧЕР speaks in Russian, off screen (сухо): "Лифт пуст" All lips in the frame stay closed.',
    );
    assert.deepEqual(scriptRemarks(content), []);
    assert.deepEqual(screenplayFromText(textFromScreenplay(content, 'ru'), untitled), content);
  });

  it('lets nobody in the picture speak the words that come out of a phone', () => {
    const promptOf = (how: string) =>
      scenesOfScript(
        withShotsByRule(
          screenplayFromText(
            `ШОТ 1\nДействие: Вера держит телефон.\nРеплика: РОМАН (${how}): «Жди»`,
            untitled,
          ),
        ),
      )[0]!
        .shots[0]!.prompt.split('\n')
        .find((line) => line.includes('speaks'));
    const closed = '"Жди" All lips in the frame stay closed.';
    for (const how of [
      'голос в трубке',
      'из динамика',
      'голос по телефону',
      'по громкой связи',
      'over the phone',
    ])
      assert.equal(promptOf(how), `РОМАН speaks in Russian, off screen, through a phone: ${closed}`, how);
    assert.equal(
      promptOf('голос в телефоне, тихо'),
      `РОМАН speaks in Russian, off screen, through a phone (тихо): ${closed}`,
    );
    // He holds the phone himself.
    assert.equal(
      promptOf('шепчет в трубку'),
      `РОМАН speaks in Russian (шепчет в трубку): "Жди" Only РОМАН's lips move.`,
    );
  });

  it('keeps the prompt that a card brings, and the heading above the cards', () => {
    const content = screenplayFromText(
      'НАТ. КРЫША — НОЧЬ\nСЦЕНА 1 | 5 с\nДействие: она прыгает.\nПромпт: A roof at night.\nShe jumps.\n\nСЦЕНА 2 | 5 с\nМесто: двор\nДействие: он ждёт.',
      untitled,
    );
    const [roof, ...others] = scenesOfScript(content);
    assert.equal(others.length, 0);
    assert.equal(roof!.heading, 'КРЫША — НОЧЬ');
    assert.deepEqual(
      roof!.shots.map(({ prompt }) => isPromptByRule(prompt)),
      [false, true],
    );
    assert.equal(roof!.shots[0]!.prompt, 'A roof at night.\nShe jumps.');
  });

  it('leaves a text that is already right as it is', () => {
    const document = scriptOfDocument(POOL);
    assert.equal(document.text, POOL);
    assert.deepEqual([document.title, document.logline, document.leftOut], [null, null, []]);
  });
});

describe('shots by rule', () => {
  const FILM = [
    'ИНТ. КУХНЯ — НОЧЬ',
    'Лена сидит за столом.',
    '',
    'ЛЕНА (тихо): Ты "опоздал".',
    '',
    'КАМЕРА: крупный план, стоит.',
    '',
    'Марат ставит сумку.',
    '',
    'ЗТМ',
    '',
    'EXT. STREET — DAY',
    'KAI: Go.',
  ].join('\n');

  it('makes one shot of a paragraph and the line behind it', () => {
    const { scenes, byRule } = boardOfScript(screenplayFromText(FILM, untitled));
    assert.equal(byRule, true);
    assert.deepEqual(
      scenes.map(({ heading, durationMs, shots }) => [
        heading,
        durationMs,
        shots.map(({ label, title, framing }) => [label, title, framing]),
      ]),
      [
        [
          'КУХНЯ — НОЧЬ',
          10_000,
          [
            ['01', 'Лена сидит за столом', 'CLOSE_UP'],
            ['02', 'Марат ставит сумку', null],
          ],
        ],
        ['STREET — DAY', 5000, [['03', 'KAI: Go', null]]],
      ],
    );
    const [first, second] = scenes[0]!.shots;
    assert.equal(
      first!.prompt,
      [
        'Vertical 9:16 cinematic photoreal scene.',
        'Setting: interior, КУХНЯ — НОЧЬ.',
        'Action: Лена сидит за столом.',
        "ЛЕНА speaks in Russian (тихо): \"Ты 'опоздал'.\" Only ЛЕНА's lips move.",
        'Camera: крупный план, стоит.',
        'Single continuous shot, no cuts. No subtitles, no on-screen text.',
      ].join('\n'),
    );
    assert.equal(second!.prompt.includes('Nobody speaks. All lips stay closed.'), true);
    assert.equal(scenes[1]!.shots[0]!.prompt.includes('KAI speaks in English: "Go."'), true);
    assert.equal(isPromptByRule(first!.prompt), true);
  });

  it('keeps the words of the script, is read back exactly and does nothing twice', () => {
    const content = screenplayFromText(FILM, untitled);
    const withShots = withShotsByRule(content);
    assert.deepEqual(
      withShots.scenes[0]!.blocks.slice(0, content.scenes[0]!.blocks.length),
      content.scenes[0]!.blocks,
    );
    assert.equal(withShots.scenes[0]!.estimatedDurationSec, 10);
    assert.equal(ScreenplaySchema.safeParse(withShots).success, true);
    assert.deepEqual(screenplayFromText(textFromScreenplay(withShots, 'ru'), untitled), withShots);
    assert.deepEqual(withShotsByRule(withShots), withShots);
  });

  it('hears a line of speech without the word «Реплика» in a card and in a shot', () => {
    const promptOf = (text: string) =>
      scenesOfScript(withShotsByRule(screenplayFromText(text, untitled)))[0]!.shots[0]!;
    const card = promptOf('СЦЕНА 03 | 0:10–0:15 | 5 с\nДействие: Кай идёт к двери.\nКАЙ: Привет, Лейла.');
    assert.equal(card.description, 'Действие: Кай идёт к двери.\nРеплика: КАЙ: Привет, Лейла.');
    assert.equal(card.prompt.includes('Action: Кай идёт к двери.\n'), true);
    assert.equal(card.prompt.includes('КАЙ speaks in Russian: "Привет, Лейла."'), true);
    assert.equal(card.prompt.includes('Nobody speaks'), false);
    // Two people in one card are both heard, in their order.
    const two = promptOf('СЦЕНА 04 | 5 с\nРеплика: КАЙ: Привет.\nЛЕЙЛА:\nУходи.');
    assert.equal(two.prompt.includes('"Привет." Only КАЙ\'s lips move.\nThen ЛЕЙЛА speaks'), true);
    assert.equal(two.prompt.includes('"Уходи."'), true);
    const shot = promptOf('ИНТ. ЗАЛ\nШОТ 01 · 5 с\nКай входит.\nКАЙ:\nПривет.');
    assert.equal(shot.prompt.includes('Action: Кай входит.\nКАЙ speaks in Russian: "Привет."'), true);
  });

  it('hears «Реплика» with a name, a number or a direction behind it', () => {
    const shotOf = (text: string) => {
      const content = withShotsByRule(screenplayFromText(text, untitled));
      assert.deepEqual(
        scriptRemarks(content).filter(({ kind }) => kind === 'MAYBE_SPEECH'),
        [],
        text,
      );
      return scenesOfScript(content)[0]!.shots[0]!;
    };
    const named = 'Кай speaks in Russian: "Кто там?" Only Кай\'s lips move.';
    const lines: [line: string, spoken: string][] = [
      ['Реплика (Кай): «Кто там?»', named],
      ['Реплика 1: Кай: «Кто там?»', named],
      ['Реплика Кая: «Кто там?»', 'The person in the frame speaks in Russian: "Кто там?"'],
      ['Реплика (Кай, тихо): «Кто там?»', 'Кай speaks in Russian (тихо): "Кто там?"'],
      ['Реплика за кадром (Кай): «Кто там?»', 'Кай speaks in Russian, off screen: "Кто там?"'],
    ];
    for (const [line, spoken] of lines) {
      const shot = shotOf(`ИНТ. ЗАЛ\nШОТ 01 · 5 с\nДействие: Кай входит.\n${line}`);
      assert.equal(shot.prompt.includes(spoken), true, shot.prompt);
      const card = shotOf(`СЦЕНА 03 | 5 с\nДействие: Кай входит.\n${line}\nКамера: крупно`);
      assert.equal(card.prompt.includes(`Action: Кай входит.\n${spoken}`), true, card.prompt);
    }
  });

  it('reads a stored script back as the same script, whatever the lines look like', () => {
    const texts = [
      'ИНТ. ЗАЛ\n\nКай: да',
      'ИНТ. ЗАЛ\nЛейла входит.\nКай: да\n\nКАЙ:\n\nЛЕЙЛА: Нет.',
      'ИНТ. КУХНЯ — НОЧЬ\nЛейла входит.\nЛЕЙЛА:\nТы где был?\nКАЙ:\nДома.',
      'СЦЕНА 03 | 0:10–0:15 | 5 с\nДействие: Кай идёт к двери.\nКАЙ: Привет, Лейла.',
      'Кай: Привет.\nИнга (тихо): Уходи.\nКай: Нет.',
    ];
    for (const text of texts) {
      const stored = withShotsByRule(screenplayFromText(text, untitled));
      assert.deepEqual(screenplayFromText(textFromScreenplay(stored, 'ru'), untitled), stored, text);
    }
  });

  it('gives back the words of the author, so that a corrected line makes a new shot', () => {
    const stored = withShotsByRule(screenplayFromText(FILM, untitled));
    const own = textFromScreenplay(withoutShotsByRule(stored), 'ru');
    assert.equal(own, textFromScreenplay(screenplayFromText(FILM, untitled), 'ru'));
    const corrected = own.replace('Ты "опоздал".', 'Ты где был?');
    const [kitchen] = scenesOfScript(withShotsByRule(screenplayFromText(corrected, untitled)));
    assert.equal(kitchen!.shots[0]!.prompt.includes('"Ты где был?"'), true);
    assert.equal(kitchen!.shots[1]!.prompt, scenesOfScript(stored)[0]!.shots[1]!.prompt);
  });

  it('leaves out only a prompt by rule when the shots are written, and nothing that a person changed', () => {
    const back = (text: string) =>
      textFromScreenplay(withoutShotsByRule(withShotsByRule(screenplayFromText(text, untitled))), 'ru');
    // The first shot of the pool has a prompt of its own, the second got one.
    assert.equal(back(POOL), textFromScreenplay(screenplayFromText(POOL, untitled), 'ru'));
    assert.equal(back(POOL).match(/ПРОМПТ:/g)!.length, 1);
    const stored = textFromScreenplay(withShotsByRule(screenplayFromText(FILM, untitled)), 'ru');
    const changed = stored.replace('Action: Марат ставит сумку.', 'Action: Марат бросает сумку.');
    // The prompt of a person stays with its shot, and nothing is different after the next saving.
    assert.equal(back(changed).includes('Action: Марат бросает сумку.'), true);
    const saved = withShotsByRule(screenplayFromText(back(changed), untitled));
    assert.equal(textFromScreenplay(saved, 'ru'), changed);
  });

  it('says what the board stores of a scene and a shot', () => {
    const [scene] = boardOfScript(screenplayFromText(FILM, untitled)).scenes;
    assert.deepEqual(boardSceneOf(scene!), {
      sceneNumber: 1,
      heading: 'КУХНЯ — НОЧЬ',
      visualStyle: 'Лена сидит за столом.\nКАМЕРА: крупный план, стоит.\nМарат ставит сумку.\nЗТМ',
      durationTargetMs: 10_000,
    });
    assert.deepEqual(boardShotOf(scene!.shots[1]!), {
      durationMs: 5000,
      description: '02 · Марат ставит сумку\nМарат ставит сумку.',
      framing: null,
    });
  });

  it('says how long a script is, for a script that is filmed as one clip', () => {
    // Written shots have their own seconds, a scene without shots gets them by rule, as in the import.
    assert.equal(secondsOfScript(FILM), 15);
    const plain = 'INT. KITCHEN - NIGHT\nVera stands at the window.\nINT. HALL - NIGHT\nVera opens the door.';
    assert.equal(secondsOfScript(plain), 10);
    assert.equal(secondsOfScript(''), 0);
  });

  it('fills only the missing prompts of a script with shots of its own', () => {
    const { scenes } = withShotsByRule(screenplayFromText(POOL, untitled));
    const [pool, yard] = scenesOfScript({ scenes });
    assert.equal(pool!.shots.length, 2);
    assert.equal(isPromptByRule(pool!.shots[0]!.prompt), false);
    assert.equal(pool!.shots[1]!.prompt.split('\n')[2], 'Action: Она отступает.');
    assert.equal(yard!.shots.length, 0);
    // A shot that says nothing keeps waiting for a person.
    const empty = withShotsByRule(screenplayFromText('ШОТ 01 · 5 с', untitled));
    assert.deepEqual(scriptRemarks(empty), [{ kind: 'NO_PROMPT', what: '01' }]);
  });
});
