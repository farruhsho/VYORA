/** Unit tests of the script text. Node's own test runner on the built file, like `video-studio.spec.ts`. */
import {
  MAX_BLOCK_CHARS,
  scenesOfScript,
  screenplayFromText,
  shotOfText,
  shotsTooLong,
  textFromScreenplay,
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
});
