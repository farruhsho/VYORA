import type { Screenplay } from '@platform/contracts';
import { screenplayFromText, withShotsByRule } from '@platform/contracts/dist/script-text';
import { scriptBoardOf } from './script-board';

const scriptOf = (text: string) =>
  screenplayFromText(text, (n) => `Сцена ${n}`) as unknown as Pick<Screenplay, 'scenes'>;

const WITH_SHOTS = scriptOf(`СЦЕНА 1. ИНТ. МАШИНА — НОЧЬ

КАДР 1
Дождь стучит по крыше.

КАДР 2
Она смотрит в окно.

СЦЕНА 2. ИНТ. ДОМ — НОЧЬ

Дверь закрыта.`);
const TEXT_ONLY = scriptOf(`СЦЕНА 1. ИНТ. МАШИНА — НОЧЬ

Дождь стучит по крыше.

СЦЕНА 2. ИНТ. ДОМ — НОЧЬ

Она открывает дверь.`);

describe('what the approved script wants on the board', () => {
  it('counts the written shots, and a scene without one too: it was forgotten', () => {
    expect(scriptBoardOf(WITH_SHOTS, [])).toEqual({
      scenes: [
        { sceneNumber: 1, shots: [1, 2] },
        { sceneNumber: 2, shots: [] },
      ],
      nothingToFilm: [],
      isBinding: true,
    });
  });

  it('makes shots by the same rule as the board when none are written', () => {
    const { scenes, isBinding } = scriptBoardOf(TEXT_ONLY, []);
    expect(scenes.map(({ sceneNumber }) => sceneNumber)).toEqual([1, 2]);
    expect(scenes.every(({ shots }) => shots.length > 0)).toBe(true);
    expect(isBinding).toBe(true);
    // The importer wrote the same shots into the script. Then they are written ones.
    const written = withShotsByRule(TEXT_ONLY as never) as unknown as Pick<Screenplay, 'scenes'>;
    expect(scriptBoardOf(written, []).scenes).toEqual(scenes);
  });

  it('gives way to scenes that a person made himself, but only where the shots are made by rule', () => {
    const own = [{ sceneNumber: 1, heading: 'Крыша' }];
    expect(scriptBoardOf(TEXT_ONLY, own).isBinding).toBe(false);
    expect(scriptBoardOf(WITH_SHOTS, own).isBinding).toBe(true);
    // A scene behind the script is an addition and takes the place of nothing.
    expect(scriptBoardOf(TEXT_ONLY, [{ sceneNumber: 3, heading: 'Крыша' }]).isBinding).toBe(true);
  });

  it('does not ask again for what a person took off the board', () => {
    expect(scriptBoardOf(WITH_SHOTS, [], ['1.1'])).toEqual({
      scenes: [
        { sceneNumber: 1, shots: [2] },
        { sceneNumber: 2, shots: [] },
      ],
      nothingToFilm: [],
      isBinding: true,
    });
    const without = (...removed: string[]) => {
      const { scenes, nothingToFilm } = scriptBoardOf(WITH_SHOTS, [], removed);
      return [scenes.map(({ sceneNumber }) => sceneNumber), nothingToFilm];
    };
    expect(without('2')).toEqual([[1], [2]]);
    // An empty scene may stay when every one of its shots was removed. One without shots in the script was forgotten.
    expect(without('1.1', '1.2')).toEqual([[2], [1]]);
    expect(without('1', '2')).toEqual([[], [1, 2]]);
  });

  it('asks for nothing without a script', () => {
    expect(scriptBoardOf({ scenes: [] }, [{ sceneNumber: 1, heading: null }])).toEqual({
      scenes: [],
      nothingToFilm: [],
      isBinding: true,
    });
  });
});
