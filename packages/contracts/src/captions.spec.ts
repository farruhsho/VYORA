/** Unit tests of the subtitles from a script. Node's own test runner on the built file, like `script-text.spec.ts`. */
import {
  areInPlace,
  CAPTION,
  cuesOf,
  linesOf,
  markOf,
  movedLine,
  piecesOf,
  returnedLine,
  rowsOf,
  speechesOf,
  srtOf,
  withCorrections,
  type CaptionLine,
  type CaptionShot,
} from './captions';
import { spokenFieldsOf } from './script-text';

interface Assert {
  equal(actual: unknown, expected: unknown, message?: string): void;
  deepEqual(actual: unknown, expected: unknown, message?: string): void;
  ok(value: unknown, message?: string): void;
}
declare const require: (id: string) => unknown;
const { describe, it } = require('node:test') as {
  describe: (name: string, run: () => void) => void;
  it: (name: string, run: () => void) => void;
};
const assert = require('node:assert/strict') as Assert;

/** Shots one after another, each with its seconds and what is said in it. */
function film(...shots: readonly [seconds: number, ...speeches: string[]][]): CaptionShot[] {
  let at = 0;
  return shots.map(([seconds, ...speeches], index) => {
    const startMs = at;
    at += seconds * 1000;
    return { shotId: `shot${index + 1}`, startMs, endMs: at, speeches };
  });
}
const times = (shots: readonly CaptionShot[], lines: readonly CaptionLine[]) =>
  cuesOf(shots, lines).map(({ startMs, endMs }) => [startMs, endMs]);
const edited = (lines: readonly CaptionLine[], index: number, change: Partial<CaptionLine>) =>
  lines.map((line, at) => (at === index ? { ...line, ...change } : line));

describe('the words of a script', () => {
  const says = (field: string, ...words: string[]) => assert.deepEqual(speechesOf(field), words, field);

  it('leaves out the name of the speaker and the directions', () => {
    says('Глеб: «Ты сказала им, что я утонул?»', 'Ты сказала им, что я утонул?');
    says('АСЕЛЬ (спокойно): «Не кричите».', 'Не кричите');
    says('КАЙ (тихо): Ты сказала им, что я утонул?', 'Ты сказала им, что я утонул?');
    says('КАЙ, шёпотом: (оглядываясь) Уходи. [смеётся] Быстро!', 'Уходи. Быстро!');
    says('Кай: да', 'да');
    says('— Уходи.', 'Уходи.');
    says('LENA: Who are you?', 'Who are you?');
  });

  it('reads the long directions of a real script', () => {
    says(
      'Инга, шёпотом, себе; первая фраза ровно, как запись в протокол, на второй кончается воздух: «Это его время. А его нет.»',
      'Это его время. А его нет.',
    );
    says(
      'Глеб, тихо, хрипло, дыхание сбито после заплыва; короткая пауза перед «утонул»: «Ты сказала им, что я утонул?»',
      'Ты сказала им, что я утонул?',
    );
    says(
      'ГЛЕБ (тихо, сквозь почти сжатые зубы; оба раза нажим на «сама», «старт» чуть громче): «Сама меня позвала. Сама дала старт.»',
      'Сама меня позвала. Сама дала старт.',
    );
  });

  it('keeps a voice off screen or in a phone', () => {
    says(
      'Инга (за кадром), имя на выдохе; пауза; «тебя нашли» почти вопросом: «Глеб… Тебя нашли. Завтра тебя хоронят.»',
      'Глеб… Тебя нашли. Завтра тебя хоронят.',
    );
    says('ДИСПЕТЧЕР, за кадром (сухо): «Лифт пуст».', 'Лифт пуст');
    says('Матвей (за кадром), из телефона, без «алло»: «Я дома, родная.»', 'Я дома, родная.');
  });

  it('keeps a quote inside of a sentence, and leaves out the translation', () => {
    says('КАЙ: Ты сказала: «не приезжай».', 'Ты сказала: «не приезжай».');
    says('КАЙ (зло): Он сказал «уйди» и ушёл.', 'Он сказал «уйди» и ушёл.');
    says('АЛЕКС (ровно): «Нельзя.» · EN: “I can’t.”', 'Нельзя.');
    says('АЛЕКС: «Он крикнул «Стой» и упал.»', 'Он крикнул «Стой» и упал.');
  });

  it('gives each speaker a line of his own, and one speaker with a pause a single one', () => {
    says('КАЙ: «Кто там?» ИНГА (за кадром): «Открой.»', 'Кто там?', 'Открой.');
    says('ИНГА: «Это его время.» (пауза) «А его нет.»', 'Это его время. А его нет.');
  });

  it('loses no word behind a pause, and takes no word of a direction or a translation', () => {
    says('Инга: «Уходи.» Пауза. «Сейчас же.»', 'Уходи. Сейчас же.');
    says('Инга: «Уходи.» пауза «Сейчас же.» Глеб: «Нет.»', 'Уходи. Сейчас же.', 'Нет.');
    says('(за кадром) «Тебя нашли.» Пауза. «Завтра.»', 'Тебя нашли. Завтра.');
    says('Инга: «Кто там?» Глеб, с нажимом на «я» и «тут»: «Это я.»', 'Кто там?', 'Это я.');
    says('Инга: «Уходи.» / “Leave.”', 'Уходи.');
    says('Инга: «Уходи.» EN: «Leave.»', 'Уходи.');
  });

  it('hears the second speaker without quotes, and leaves a sentence with a colon whole', () => {
    says('Инга: Ты где? Глеб: Тут.', 'Ты где?', 'Тут.');
    says('ИНГА: Ты где? / ГЛЕБ (тихо) (за кадром): Тут.', 'Ты где?', 'Тут.');
    says('Инга: «Ты где?» Глеб: Тут. Голос за кадром: Открой.', 'Ты где?', 'Тут.', 'Открой.');
    says('Инга: ты где? Глеб: тут.', 'ты где?', 'тут.');
    says('Да. Глеб: Нет.', 'Да.', 'Нет.');
    says('Инга шепчет. Глеб: «Тише.»', 'Тише.');
    for (const whole of [
      'Записывай. Адрес: Садовая, 5.',
      'Запомни одно. Правило: не верь никому.',
      'Я не поеду. Мама, он сказал: «Не приезжай».',
    ])
      says(`Инга: ${whole}`, whole);
    says('Встречаемся в 9:30 у входа.', 'Встречаемся в 9:30 у входа.');
    says('Dr. Smith: Hello there.', 'Hello there.');
  });

  it('knows a name with several brackets, with a number or in small letters', () => {
    says('Инга (тихо) (плачет): Ты где?', 'Ты где?');
    says('Инга [шёпотом]: Ты где?', 'Ты где?');
    says('ГОЛОС №2: Стой!', 'Стой!');
    says('диспетчер: лифт пуст', 'лифт пуст');
    says('диктор (за кадром): Поезд отправляется.', 'Поезд отправляется.');
  });

  it('knows a shot where nobody speaks', () => {
    for (const silent of [
      'без слов',
      'Без слов.',
      'без слов, только дыхание',
      'нет реплик',
      'молчит',
      '—',
      '',
      'no dialogue',
      'КАЙ: (смеётся)',
      'Инга молчит.',
      'Инга молчит, смотрит на воду.',
      'Инга и Глеб молчат.',
      'Инга: молчит',
      'Инга:',
      'Никто не говорит.',
      'Она молчит.',
      'Nobody speaks.',
      'Inga is silent.',
    ])
      says(silent);
    for (const said of ['Кто молчит, тот прав.', 'Она молчит, а я говорю.', 'Никто не говорит правду.'])
      says(said, said);
    // Somebody who says no.
    says('ИНГА: «Нет.»', 'Нет.');
    says('ИНГА: Нет', 'Нет');
    says('Молчи, Инга!', 'Молчи, Инга!');
  });

  it('finds the lines in the description of a shot', () => {
    const shot = [
      '07 · Кай выходит из воды',
      'Действие: Кай держится за бортик и говорит: «это потом».',
      'Реплика: Кай, тихо: «Ты сказала им,',
      'что я утонул?»',
      'Звук: плеск воды.',
    ].join('\n');
    assert.deepEqual(spokenFieldsOf(shot), ['Кай, тихо: «Ты сказала им, что я утонул?»']);
    assert.deepEqual(spokenFieldsOf('01 · Встреча\nОн входит.\nКАЙ:\nКто здесь?\nИНГА (тихо): Я.'), [
      'КАЙ: Кто здесь?',
      'ИНГА (тихо): Я.',
    ]);
    assert.deepEqual(spokenFieldsOf('Реплика:\nУходи.\nКамера: крупный план'), ['Уходи.']);
    assert.deepEqual(spokenFieldsOf('Реплика: без слов'), ['без слов']);
    assert.deepEqual(spokenFieldsOf('Он молча смотрит на воду.'), []);
  });

  const below = (...lines: string[]) =>
    spokenFieldsOf(['Действие: Инга стоит у окна.', ...lines].join('\n')).flatMap(speechesOf);

  it('hears everybody who answers below «Реплика:»', () => {
    assert.deepEqual(below('Реплика: Инга: «Кто там?»', 'Глеб: «Это я.»'), ['Кто там?', 'Это я.']);
    assert.deepEqual(below('Реплика:', 'Инга, тихо: Кто там?', 'Глеб (за кадром): Это я.'), [
      'Кто там?',
      'Это я.',
    ]);
    assert.deepEqual(below('Реплика: Инга: — Кто там?', '— Это я.'), ['Кто там?', 'Это я.']);
    assert.deepEqual(below('Реплика: Инга: «Кто там?»', 'Она замирает.', 'диспетчер: «Лифт пуст»'), [
      'Кто там?',
      'Лифт пуст',
    ]);
    // The same speaker goes on.
    assert.deepEqual(below('Реплика: Инга: «Уходи.»', 'Пауза. «Сейчас же.»'), ['Уходи. Сейчас же.']);
    assert.deepEqual(below('Реплика: Инга: Я ждала тебя', 'всю зиму.'), ['Я ждала тебя всю зиму.']);
    assert.deepEqual(below('Реплика: Инга:', '«Кто там?»'), ['Кто там?']);
  });

  it('takes no action, note or label below a line for speech', () => {
    assert.deepEqual(
      below(
        ...['Реплика: Инга: «Кто там?»', 'Инга отходит к двери.', 'Надпись на двери: «Выход»', 'Тон: тихий'],
        ...['На экране: «23:40»', '- Звук: шаги', 'Глеб: «Это я.»'],
      ),
      ['Кто там?'],
    );
    // Without «Реплика:» such a line stays action, and the import asks about it.
    assert.deepEqual(below('Глеб: «Это я.»'), []);
  });

  it('reads «Реплика» with a name or a number behind it', () => {
    for (const label of ['Реплика (Инга)', 'Реплика Инги', 'Реплика 1', 'РЕПЛИКА №1', 'Реплика за кадром'])
      assert.deepEqual(below(`${label}: «Кто там?»`), ['Кто там?'], label);
    assert.deepEqual(below('Реплика 1: Инга: «Кто там?»', 'Реплика 2 (Глеб, тихо): Это я.'), [
      'Кто там?',
      'Это я.',
    ]);
    assert.deepEqual(below('Line 1 (Inga): Who is it?'), ['Who is it?']);
    assert.deepEqual(below('Речь о деньгах: их нет.'), []);
  });

  it('reads a long line of commas or brackets without delay', () => {
    const start = Date.now();
    for (const part of [', а', ' (а), б', ' [а]', '_', ' А.', ' «а»', '(', '«']) {
      const text = `Инга${part.repeat(Math.floor(3900 / part.length))}`;
      speechesOf(text);
      spokenFieldsOf(`Реплика: ${text}\n${text}`);
    }
    assert.ok(Date.now() - start < 2000);
  });
});

describe('the rows of a line', () => {
  it('breaks at a sensible place into two rows of about the same length', () => {
    assert.deepEqual(rowsOf('Не уходи.'), ['Не уходи.']);
    assert.deepEqual(rowsOf('Глеб… Тебя нашли. Завтра тебя хоронят.'), [
      'Глеб… Тебя нашли.',
      'Завтра тебя хоронят.',
    ]);
    assert.deepEqual(rowsOf('Я сказала им, что ты утонул в бассейне вчера'), [
      'Я сказала им,',
      'что ты утонул в бассейне вчера',
    ]);
    const [first] = rowsOf('Она уехала отсюда сегодня утром на первом поезде домой');
    assert.ok(!/ (?:на|в)$/u.test(first!), first);
  });

  it('never makes a row longer than 38 characters, except for one endless word', () => {
    const long = 'Мы искали тебя весь год, каждый день, под каждым мостом, и никто нам не верил, никто.';
    assert.ok(rowsOf(long).length > 2);
    for (const row of rowsOf(long)) assert.ok(row.length <= CAPTION.maxRowChars, row);
    assert.equal(rowsOf(long).join(' '), long);
    assert.deepEqual(rowsOf(`${'а'.repeat(50)} и всё`), ['а'.repeat(50), 'и всё']);
  });

  it('cuts a long speech into lines of two rows and loses no word', () => {
    const speech =
      'Я год тебя хоронила! Где ты был? Мы искали тебя каждый день, под каждым мостом, в каждой больнице. ' +
      'И никто мне не верил. Никто, кроме твоего брата.';
    const pieces = piecesOf(speech);
    assert.equal(pieces.join(' '), speech);
    assert.ok(pieces.length >= 2 && pieces.length <= 4, String(pieces.length));
    for (const piece of pieces) assert.ok(rowsOf(piece).length <= 2, piece);
    assert.ok(/[.!?,]$/u.test(pieces[0]!), pieces[0]);
    assert.deepEqual(piecesOf(''), []);
  });
});

describe('the place in time', () => {
  it('puts every line into its shot, away from the cuts', () => {
    const shots = film([5, 'Кто там?'], [5], [4, 'Открой.']);
    assert.deepEqual(times(shots, linesOf(shots)), [
      [80, 4920],
      [10_080, 13_920],
    ]);
  });

  it('shares a shot by the number of the words', () => {
    const shots = film([10, 'Раз два три', 'Раз два три четыре пять шесть']);
    const [first, second] = times(shots, linesOf(shots));
    assert.deepEqual(first, [80, 3333]);
    assert.deepEqual(second, [3413, 9920]);
  });

  it('leaves a short answer a second beside a long line', () => {
    const shots = film([5, 'Да.', 'Я всё это время знала, где ты живёшь и с кем ты живёшь.']);
    const [first, second] = times(shots, linesOf(shots));
    assert.deepEqual(first, [80, 1080]);
    assert.deepEqual(second, [1160, 4920]);
  });

  it('shows a line in a long shot for seven seconds at most, in its middle', () => {
    const shots = film([15, 'Кто там?']);
    assert.deepEqual(times(shots, linesOf(shots)), [[4000, 11_000]]);
  });

  it('never lets two lines overlap, and marks what nobody can read', () => {
    const shots = film([2, 'Раз.', 'Два.', 'Три.', 'Четыре.'], [1, 'Стой!'], [0.6, 'Беги.']);
    const cues = cuesOf(shots, linesOf(shots));
    cues.forEach((cue, index) => {
      assert.ok(cue.endMs > cue.startMs);
      if (index > 0) assert.ok(cue.startMs >= cues[index - 1]!.endMs, String(index));
      const shot = shots.find(({ startMs, endMs }) => cue.startMs >= startMs && cue.startMs < endMs)!;
      assert.ok(cue.endMs <= shot.endMs);
    });
    // Four lines in two seconds are too fast. One in exactly a second is not, one in half a second is.
    assert.deepEqual(
      cues.map((cue) => markOf(cue, 20)),
      ['TOO_FAST', 'TOO_FAST', 'TOO_FAST', 'TOO_FAST', null, 'TOO_FAST'],
    );
  });

  it('marks a line with too many letters for its time, or more than two rows', () => {
    const shots = film([2, 'Я год тебя хоронила! Где ты был всё это время?']);
    const lines = linesOf(shots);
    assert.equal(markOf(cuesOf(shots, lines)[0]!, 20), 'TOO_FAST');
    const longer = edited(lines, 0, {
      text: 'Мы искали тебя весь год, каждый день, под каждым мостом, и никто.',
    });
    assert.equal(markOf(cuesOf(shots, longer)[0]!, 40), null);
    const tooLong = edited(lines, 0, { text: 'слово '.repeat(20) });
    assert.equal(markOf(cuesOf(shots, tooLong)[0]!, 20), 'TOO_LONG');
  });
});

describe('what a person changes', () => {
  const shots = film([5, 'Кто там?'], [10, 'Раз два три', 'Раз два три четыре пять шесть']);
  const lines = linesOf(shots);

  it('moves a line by half a second there and back', () => {
    const later = movedLine(shots, lines, 0, 1)!;
    assert.deepEqual(times(shots, later)[0], [580, 4920]);
    assert.deepEqual(movedLine(shots, later, 0, -1), lines);
    // It stands at the start of its shot already.
    assert.equal(movedLine(shots, lines, 0, -1), null);
  });

  it('keeps a moved line in its shot, and its neighbour on the picture', () => {
    let now = [...lines];
    for (let press = 0; press < 40; press += 1) now = movedLine(shots, now, 0, 1) ?? now;
    assert.deepEqual(times(shots, now)[0], [3920, 4920]);
    for (let press = 0; press < 40; press += 1) now = movedLine(shots, now, 2, -1) ?? now;
    const [, first, second] = times(shots, now);
    assert.deepEqual(first, [5080, 6080]);
    assert.equal(second![0], 6160);
    assert.ok(areInPlace(shots, now));
  });

  it('gives the time of a removed line to the one before it, and brings it back', () => {
    const without = edited(lines, 2, { isRemoved: true });
    assert.deepEqual(times(shots, without), [
      [80, 4920],
      [5080, 12_080],
    ]);
    assert.deepEqual(returnedLine(shots, without, 2), lines);
    // An empty line is as good as a removed one.
    assert.deepEqual(times(shots, edited(lines, 2, { text: '  ' })), times(shots, without));
    // Its neighbour moved into its place meanwhile: both share the shot again.
    let moved: CaptionLine[] = without;
    for (let press = 0; press < 40; press += 1) moved = movedLine(shots, moved, 1, 1) ?? moved;
    assert.deepEqual(returnedLine(shots, moved, 2), lines);
  });

  it('keeps the place of a line whose words are being typed anew', () => {
    // Too short for two lines of a second: beside an empty line there would be room for the other one.
    const small = film([1.042, 'Кто там?', 'Открой.']);
    const both = linesOf(small);
    const cleared = edited(both, 0, { text: '' });
    assert.equal(cuesOf(small, cleared).length, 1);
    assert.equal(movedLine(small, cleared, 1, -1), null);
    assert.ok(areInPlace(small, edited(cleared, 0, { text: 'Кто здесь?' })));

    const wide = edited(lines, 1, { text: ' ' });
    let near: CaptionLine[] = wide;
    for (let press = 0; press < 40; press += 1) near = movedLine(shots, near, 2, -1) ?? near;
    assert.ok(areInPlace(shots, edited(near, 1, { text: 'Раз два' })));
    // The neighbour of an empty line comes back: both get a place.
    const back = returnedLine(small, edited(cleared, 1, { isRemoved: true }), 1);
    assert.ok(areInPlace(small, edited(back, 0, { text: 'Кто здесь?' })));
  });

  it('refuses places that the screen cannot make', () => {
    assert.ok(areInPlace(shots, lines));
    assert.equal(areInPlace(shots, edited(lines, 0, { atMs: 9000 })), false);
    assert.equal(areInPlace(shots, edited(lines, 1, { atMs: lines[2]!.atMs })), false);
    assert.equal(areInPlace(shots, edited(lines, 0, { atMs: -100 })), false);
  });
});

describe('a film that was made again', () => {
  const before = film([5, 'Кто там?'], [5, 'Открой.', 'Открой.'], [5, 'Уходи.']);
  const old = linesOf(before).map((line, index) =>
    index === 0
      ? { ...line, text: 'Кто здесь?', atMs: 580 }
      : index === 2
        ? { ...line, text: 'Открой же!' }
        : index === 3
          ? { ...line, isRemoved: true }
          : line,
  );

  it('keeps corrected words, and place and removal only with the same take', () => {
    const fresh = linesOf(before);
    assert.deepEqual(
      withCorrections(fresh, old, () => true),
      old,
    );
    const other = withCorrections(fresh, old, (shotId) => shotId === 'shot3');
    assert.deepEqual(
      other.map(({ text, atMs, isRemoved }) => [text, atMs, isRemoved]),
      [
        ['Кто здесь?', fresh[0]!.atMs, false],
        ['Открой.', fresh[1]!.atMs, false],
        ['Открой же!', fresh[2]!.atMs, false],
        ['Уходи.', fresh[3]!.atMs, true],
      ],
    );
  });

  it('finds a line in another shot, and forgets the correction of a line that was written anew', () => {
    const after = film([5, 'Уходи.'], [5, 'Кто там?'], [5, 'Кто это?']);
    assert.deepEqual(
      withCorrections(linesOf(after), old, () => true).map(({ text, isRemoved }) => [text, isRemoved]),
      [
        ['Уходи.', false],
        ['Кто здесь?', false],
        ['Кто это?', false],
      ],
    );
  });
});

describe('the file', () => {
  it('is SubRip with the rows as they are shown', () => {
    const shots = film([5, 'Глеб… Тебя нашли. Завтра тебя хоронят.'], [5, 'Кто там?']);
    const lines = edited(linesOf(shots), 1, { text: 'Кто <b>там</b> --> {x}?' });
    assert.equal(
      srtOf(cuesOf(shots, lines)),
      [
        '1',
        '00:00:00,080 --> 00:00:04,920',
        'Глеб… Тебя нашли.',
        'Завтра тебя хоронят.',
        '',
        '2',
        '00:00:05,080 --> 00:00:09,920',
        'Кто b там /b -- x ?',
        '',
      ].join('\r\n'),
    );
    assert.equal(srtOf([]), '');
  });
});
