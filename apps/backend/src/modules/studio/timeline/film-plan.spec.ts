import {
  calculate,
  filmHash,
  gainsOf,
  nameOf,
  planFilm,
  trimOf,
  type FilmParams,
  type PlanScene,
  type PlanShot,
  type PlanTake,
  type TakeMeasure,
} from './film-plan';
import { isOfReplacedScript } from './replaced-script';
import type { ScriptBoard } from './script-board';

const at = (minute: number) => new Date(Date.UTC(2026, 11, 24, 10, minute));

const take = (resultId: string, patch: Partial<PlanTake> = {}): PlanTake => ({
  resultId,
  createdAt: at(0),
  isUsable: true,
  assetId: `file-${resultId}`,
  sha256: `sha-${resultId}`,
  width: 720,
  height: 1280,
  durationMs: 5000,
  rightsType: 'ORIGINAL_AI',
  isLocalModel: false,
  ...patch,
});
/** The first take is the chosen one. */
const shot = (
  id: string,
  shotNumber: number,
  takes: PlanTake[],
  patch: Partial<PlanShot> = {},
): PlanShot => ({
  id,
  shotNumber,
  selectedResultId: takes[0]?.resultId ?? null,
  takes,
  ...patch,
});
const scene = (id: string, sceneNumber: number, shots: PlanShot[], patch: Partial<PlanScene> = {}) => ({
  id,
  sceneNumber,
  createdAt: at(0),
  isOfReplacedScript: false,
  shots,
  ...patch,
});

/** The script has nothing more to say than what stands on the board. */
const NOTHING_MORE: ScriptBoard = { scenes: [], nothingToFilm: [], isBinding: true };
const filmFrom = (scenes: PlanScene[], script: ScriptBoard = NOTHING_MORE) => planFilm({ scenes, script });

describe('the plan of a film', () => {
  it('follows the order of the script, not the order in which things were made', () => {
    const plan = filmFrom([
      scene('c', 2, [shot('2.1', 1, [take('e')])]),
      scene('b', 1, [shot('1b.1', 1, [take('d')])], { createdAt: at(5) }),
      scene('a', 1, [shot('1.2', 2, [take('b')]), shot('1.1', 1, [take('a')]), shot('1.3', 3, [take('c')])]),
    ])!;
    expect(plan.takes.map(({ shotId }) => shotId)).toEqual(['1.1', '1.2', '1.3', '1b.1', '2.1']);
    expect(plan.takes[0]).toEqual({
      shotId: '1.1',
      sceneId: 'a',
      sceneNumber: 1,
      shotNumber: 1,
      resultId: 'a',
      assetId: 'file-a',
      sha256: 'sha-a',
      trim: 'MEASURED',
      fit: 'COVER',
    });
    expect(plan).toMatchObject({ skipped: [], notFinal: [], otherRights: [], durationMs: 25_000 });
  });

  it('leaves out the scenes of a replaced script', () => {
    const plan = filmFrom([
      scene('old', 1, [shot('old', 1, [take('a')])], { isOfReplacedScript: true }),
      scene('new', 1, [shot('new', 1, [take('b')])]),
    ])!;
    expect(plan.takes.map(({ shotId }) => shotId)).toEqual(['new']);
    expect(plan.skipped).toEqual([]);

    expect(isOfReplacedScript({ version: 1, script: { approvedVersionNo: 2 } })).toBe(true);
    expect(isOfReplacedScript({ version: 2, script: { approvedVersionNo: null } })).toBe(true);
    expect(isOfReplacedScript({ version: 2, script: { approvedVersionNo: 2 } })).toBe(false);
  });

  it('takes the chosen take, otherwise the newest one that can be used', () => {
    const early = take('early');
    const late = take('late', { createdAt: at(9) });
    const broken = take('broken', { createdAt: at(20), isUsable: false });
    const plan = filmFrom([
      scene('a', 1, [
        shot('chosen', 1, [early, late]),
        shot('open', 2, [early, broken, late], { selectedResultId: null }),
        // Nobody may think that the take he chose is in the film when it is not.
        shot('gone', 3, [broken, late]),
        shot('empty', 4, []),
        shot('waiting', 5, [broken], { selectedResultId: null }),
      ]),
    ])!;
    expect(plan.takes.map(({ resultId }) => resultId)).toEqual(['early', 'late']);
    expect(plan.skipped.map(({ shotId, reason }) => [shotId, reason])).toEqual([
      ['gone', 'NOT_USABLE'],
      ['empty', 'NO_TAKE'],
      ['waiting', 'NO_TAKE'],
    ]);
    expect(plan.notFinal.map(nameOf)).toEqual(['1.2', '1.3', '1.4', '1.5']);
  });

  it('is nothing without a take', () => {
    expect(filmFrom([])).toBeNull();
    expect(filmFrom([scene('a', 1, [shot('x', 1, [])])])).toBeNull();
  });

  describe('and what the script still wants', () => {
    const filmed = (sceneNumber: number, ...shots: number[]) =>
      scene(
        `s${sceneNumber}`,
        sceneNumber,
        shots.map((shotNumber) => shot(`${sceneNumber}.${shotNumber}`, shotNumber, [take('a')])),
      );
    const script = (patch: Partial<ScriptBoard> = {}): ScriptBoard => ({
      scenes: [
        { sceneNumber: 1, shots: [1] },
        { sceneNumber: 2, shots: [1, 2] },
        { sceneNumber: 3, shots: [1] },
      ],
      nothingToFilm: [],
      isBinding: true,
      ...patch,
    });
    const said = (scenes: PlanScene[], board = script()) => {
      const plan = filmFrom(scenes, board)!;
      return [plan.missing.map(nameOf).join(), plan.isComplete, plan.notFinal.map(nameOf).join()];
    };

    it('is whole when every scene and every shot is there', () => {
      expect(said([filmed(1, 1), filmed(2, 1, 2), filmed(3, 1)])).toEqual(['', true, '']);
      // A person may film more than the script says.
      expect(said([filmed(1, 1, 2), filmed(2, 1, 2), filmed(3, 1), filmed(4, 1)])).toEqual(['', true, '']);
    });

    it('names an empty scene in the middle, a scene that is not on the board, and a shot of the script', () => {
      expect(said([filmed(1, 1), filmed(2), filmed(3, 1)])).toEqual(['2', false, '']);
      expect(said([filmed(1, 1), filmed(2), filmed(3, 1)], NOTHING_MORE)).toEqual(['2', false, '']);
      expect(said([filmed(1, 1), filmed(3, 1)])).toEqual(['2', false, '']);
      expect(said([filmed(1, 1), filmed(2, 2), filmed(3, 1)])).toEqual(['2.1', false, '2.1']);
      expect(said([filmed(2, 1)])).toEqual(['1,2.2,3', false, '2.2']);
    });

    it('is whole without a shot that a person removed', () => {
      const less = script({
        scenes: [
          { sceneNumber: 1, shots: [1] },
          { sceneNumber: 2, shots: [2] },
        ],
        nothingToFilm: [3],
      });
      expect(said([filmed(1, 1), filmed(2, 2)], less)).toEqual(['', true, '']);
    });

    it('leaves a closing title and the scenes of a replaced script out of it', () => {
      const title = script({ scenes: script().scenes.slice(0, 2), nothingToFilm: [3] });
      expect(said([filmed(1, 1), filmed(2, 1, 2)], title)).toEqual(['', true, '']);
      expect(said([filmed(1, 1), filmed(2, 1, 2), filmed(3)], title)).toEqual(['', true, '']);
      const old = { ...filmed(4), isOfReplacedScript: true };
      expect(said([filmed(1, 1), filmed(2, 1, 2), filmed(3, 1), old])).toEqual(['', true, '']);
      // The old scene 2 does not stand for the new one.
      const replaced = { ...filmed(2, 1, 2), isOfReplacedScript: true };
      expect(said([filmed(1, 1), replaced, filmed(3, 1)])).toEqual(['2', false, '']);
    });

    it('asks for nothing on a board that a person made himself, but knows that it is not finished', () => {
      const own = script({ isBinding: false });
      expect(said([filmed(1, 1)], own)).toEqual(['', false, '']);
      expect(said([filmed(1, 1), filmed(2), filmed(3, 1)], own)).toEqual(['2', false, '']);
      expect(said([filmed(1, 5), filmed(2, 5), filmed(3, 5)], own)).toEqual(['', true, '']);
    });
  });

  it('works for one shot, also when it is a clip of 45 seconds with cuts inside', () => {
    const plan = filmFrom([scene('a', 1, [shot('x', 1, [take('a', { durationMs: 45_000 })])])])!;
    expect(plan.takes).toHaveLength(1);
    expect(plan.durationMs).toBe(45_000);
  });

  const filmOf = (...sizes: [number, number][]) =>
    filmFrom([
      scene(
        'a',
        1,
        sizes.map(([width, height], index) =>
          shot(`s${index}`, index, [take(`t${index}`, { width, height })]),
        ),
      ),
    ])!;

  it('has the size of most takes, and the larger one when two are equally frequent', () => {
    const width = (...sizes: [number, number][]) => filmOf(...sizes).size.width;
    expect(width([480, 854], [480, 854], [1080, 1920])).toBe(480);
    expect(width([480, 854], [1080, 1920])).toBe(1080);
    expect(width([720, 1280], [480, 854])).toBe(720);
    // The local model films 704 wide, HappyWan sometimes 1072.
    expect(width([704, 1280])).toBe(720);
    expect(width([1072, 1920])).toBe(1080);
    // A lying picture belongs to the size of its shorter side.
    expect(width([1280, 720], [480, 854], [480, 854])).toBe(480);
    expect(width([1280, 720])).toBe(720);
  });

  it('crops a slightly different shape and puts bars around any other one', () => {
    const film = filmOf([720, 1280], [704, 1280], [720, 1200], [1280, 720], [720, 720]);
    expect(film.takes.map(({ fit }) => fit)).toEqual(['COVER', 'COVER', 'PAD', 'PAD', 'PAD']);
    expect(film.notFinal.map(nameOf)).toEqual(['1.2', '1.3', '1.4']);
    // Too small for a film that is meant for viewers.
    expect(filmOf([720, 1280], [480, 854]).notFinal.map(nameOf)).toEqual(['1.1']);
  });

  it('knows takes of the local model and takes with other rights', () => {
    const plan = filmFrom([
      scene('a', 1, [
        shot('local', 1, [take('a', { isLocalModel: true })]),
        shot('bought', 2, [take('b', { rightsType: 'LICENSED' })]),
      ]),
    ])!;
    expect(plan.takes.map(({ trim }) => trim)).toEqual(['RECIPE', 'MEASURED']);
    expect(plan.otherRights.map(({ shotId }) => shotId)).toEqual(['bought']);
  });

  it('is the same film for the same takes, whatever the quality and whoever asks', () => {
    const { size, takes, skipped } = filmOf([720, 1280], [720, 1280]);
    const film: FilmParams = {
      targetId: 'episode',
      quality: 'PREVIEW',
      pipeline: 1,
      fps: 24,
      width: size.width,
      height: size.height,
      targetLufs: -16,
      takes,
      skipped,
      missing: [],
    };
    const hash = filmHash(film);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(filmHash({ ...film, takes: takes.map((item) => ({ ...item, resultId: 'other' })) })).toBe(hash);
    expect(filmHash({ ...film, takes: [...takes].reverse() })).not.toBe(hash);
    expect(filmHash({ ...film, takes: [takes[0]!, { ...takes[1]!, sha256: 'other' }] })).not.toBe(hash);
    expect(filmHash({ ...film, width: 1080 })).not.toBe(hash);
    expect(filmHash({ ...film, targetLufs: -14 })).not.toBe(hash);
  });
});

describe('the edges of a take', () => {
  /** 48 frames of a take in which somebody speaks. */
  const measure = (patch: Partial<TakeMeasure> = {}): TakeMeasure => ({
    frames: 48,
    light: Array<number>(48).fill(120),
    sound: Array<number>(48).fill(-20),
    black: [],
    still: [],
    lufs: -20,
    peakDb: -6,
    ...patch,
  });
  const silentUntil = (frame: number) =>
    Array.from({ length: 48 }, (_, index) => (index < frame ? -80 : -20));
  const silentFrom = (frame: number) => Array.from({ length: 48 }, (_, index) => (index < frame ? -20 : -80));

  it('stay when nothing is wrong with them', () => {
    expect(trimOf('MEASURED', measure())).toEqual({ first: 0, end: 48 });
  });

  it('lose black frames in which nothing is heard, at most half a second', () => {
    const black = [{ from: 0, to: 6 }];
    expect(trimOf('MEASURED', measure({ black, sound: silentUntil(6) }))).toEqual({ first: 6, end: 48 });
    // Somebody speaks before the picture opens.
    expect(trimOf('MEASURED', measure({ black }))).toEqual({ first: 0, end: 48 });
    expect(trimOf('MEASURED', measure({ black, sound: silentUntil(3) }))).toEqual({ first: 3, end: 48 });
    const long = measure({ black: [{ from: 0, to: 20 }], sound: silentUntil(20) });
    expect(trimOf('MEASURED', long)).toEqual({ first: 12, end: 48 });
    // Without a sound track nothing can be lost.
    expect(trimOf('MEASURED', measure({ black, sound: null }))).toEqual({ first: 6, end: 48 });
    // Black in the middle belongs to the story.
    expect(trimOf('MEASURED', measure({ black: [{ from: 20, to: 26 }], sound: null }))).toEqual({
      first: 0,
      end: 48,
    });
  });

  it('keep one frame of a still picture, and rain that is heard over it', () => {
    const still = [{ from: 40, to: 48 }];
    expect(trimOf('MEASURED', measure({ still, sound: silentFrom(40) }))).toEqual({ first: 0, end: 41 });
    expect(trimOf('MEASURED', measure({ still: [{ from: 0, to: 5 }], sound: null }))).toEqual({
      first: 4,
      end: 48,
    });
    const rain = Array.from({ length: 48 }, (_, index) => (index < 40 ? -20 : -34));
    expect(trimOf('MEASURED', measure({ still, sound: rain }))).toEqual({ first: 0, end: 48 });
    const breath = Array.from({ length: 48 }, (_, index) => (index < 40 ? -20 : -43));
    expect(trimOf('MEASURED', measure({ still, sound: breath }))).toEqual({ first: 0, end: 41 });
    // The sound track is shorter than the picture.
    expect(trimOf('MEASURED', measure({ still, sound: Array<number>(40).fill(-20) }))).toEqual({
      first: 0,
      end: 41,
    });
  });

  it('keep a whisper over black, however loud somebody screams later', () => {
    const black = [{ from: 0, to: 24 }];
    const levels = (whisper: number) =>
      Array.from({ length: 48 }, (_, index) => (index < 24 ? whisper : -14));
    expect(trimOf('MEASURED', measure({ black, sound: levels(-34) }))).toEqual({ first: 0, end: 48 });
    expect(trimOf('MEASURED', measure({ black, sound: levels(-41) }))).toEqual({ first: 0, end: 48 });
    expect(trimOf('MEASURED', measure({ black, sound: levels(-43) }))).toEqual({ first: 12, end: 48 });
    // In a take that is quiet as a whole, only real silence goes.
    const quiet = Array.from({ length: 48 }, (_, index) => (index < 24 ? -45 : -40));
    expect(trimOf('MEASURED', measure({ black, sound: quiet }))).toEqual({ first: 0, end: 48 });
  });

  it('leave a second of every take', () => {
    const short = measure({
      frames: 30,
      light: Array<number>(30).fill(16),
      sound: null,
      black: [
        { from: 0, to: 10 },
        { from: 20, to: 30 },
      ],
    });
    expect(trimOf('MEASURED', short)).toEqual({ first: 6, end: 30 });
    expect(trimOf('RECIPE', { ...short, black: [] })).toEqual({ first: 3, end: 27 });
    expect(trimOf('RECIPE', { ...short, frames: 10, black: [] })).toEqual({ first: 0, end: 10 });
  });

  it('lose 8 frames each when the local model made the take', () => {
    expect(trimOf('RECIPE', measure({ sound: null }))).toEqual({ first: 8, end: 40 });
  });

  it('are not touched when the whole take is black: a person has to see that', () => {
    const black = [{ from: 0, to: 48 }];
    expect(trimOf('MEASURED', measure({ black, sound: null }))).toEqual({ first: 0, end: 48 });
    expect(trimOf('RECIPE', measure({ black, sound: null }))).toEqual({ first: 0, end: 48 });
  });

  describe('and the loudness', () => {
    const loud = (lufs: number | null, peakDb = -20) => measure({ lufs, peakDb });

    it('goes half the way to the middle, at most 4 dB', () => {
      expect(gainsOf([loud(-26), loud(-20), loud(-18)])).toEqual([3, 0, -1]);
      expect(gainsOf([loud(-40), loud(-20), loud(-20), loud(-4)])).toEqual([4, 0, 0, -4]);
      expect(gainsOf([loud(-24), loud(-20)])).toEqual([1, -1]);
      expect(gainsOf([loud(-24)])).toEqual([0]);
      expect(gainsOf([])).toEqual([]);
    });

    it('never pushes a peak over −1 dB', () => {
      expect(gainsOf([loud(-26, -2.5), loud(-20), loud(-20)])[0]).toBe(1.5);
      expect(gainsOf([loud(-26, -0.2), loud(-20), loud(-20)])[0]).toBe(0);
      // Making it quieter is always possible.
      expect(gainsOf([loud(-16, 0), loud(-20), loud(-20)])[0]).toBe(-2);
    });

    it('leaves a take without speech alone, and it does not count', () => {
      expect(gainsOf([loud(-46), loud(null), loud(-20), loud(-24)])).toEqual([0, 0, -1, 1]);
      expect(gainsOf([loud(-60), loud(null)])).toEqual([0, 0]);
    });
  });

  it('are explained in notes', () => {
    const takes = (['MEASURED', 'RECIPE', 'MEASURED', 'MEASURED', 'MEASURED'] as const).map(
      (trim, index) => ({
        shotId: `s${index}`,
        sceneId: index < 4 ? 'a' : 'b',
        trim,
        fit: index === 2 ? ('PAD' as const) : ('COVER' as const),
      }),
    );
    const dark = Array.from({ length: 48 }, (_, index) => (index < 24 ? 120 : 88));
    const film = calculate(takes, [
      measure(),
      measure({ sound: null, lufs: null, peakDb: null }),
      measure({ lufs: -50, light: dark }),
      measure({ black: [{ from: 0, to: 48 }], light: Array<number>(48).fill(16) }),
      // Another scene may look different.
      measure(),
    ]);
    expect(film.notes).toEqual([
      { code: 'NO_SOUND', shotId: 's1' },
      { code: 'TRIMMED', shotId: 's1' },
      { code: 'QUIET', shotId: 's2' },
      { code: 'PADDED', shotId: 's2' },
      { code: 'BLACK', shotId: 's3' },
      { code: 'LIGHT_JUMP', shotId: 's3' },
    ]);
    expect(film.frames).toBe(48 + 32 + 48 + 48 + 48);
    expect(film.parts[1]).toEqual({ first: 8, end: 40, gainDb: 0, hasSound: false });
  });
});
