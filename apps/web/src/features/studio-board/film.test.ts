import { ApiError } from '@platform/contracts/dist/client';
import { describe, expect, it } from 'vitest';
import type { ModelView } from '@/features/video-studio/logic';
import { falPricing, result, shot } from '@/features/video-studio/testing';
import {
  actionOf,
  actionWords,
  errorWords,
  faultyShot,
  gapsOf,
  hasVideo,
  isStatus,
  isUnderWay,
  isVideoOf,
  minutesOf,
  nextSmallShot,
  notesOf,
  outdatedWords,
  phaseOf,
  refusalOf,
  refusalWords,
  smallShotsOf,
  smallWords,
  unchosenOf,
  viewerPriceOf,
  whyNotEpisodeVideo,
} from './film';
import { filmJob } from './testing';

const LATER = '2026-12-20T10:01:00.000Z';
const refused = (currentState: unknown, code = 'INVALID_STATE') =>
  new ApiError({
    code,
    status: 409,
    routeId: 'studio.createRender',
    message: 'Refused',
    details: { currentState },
  });
const take = (id: string) => ({ result: result({ id }), isSelected: true }) as never;

describe('the state of a film and its one button', () => {
  it.each([
    ['no film yet', null, 'none', 'join'],
    ['waits', filmJob({ status: 'QUEUED' }), 'queued', null],
    ['runs', filmJob({ status: 'RUNNING' }), 'running', null],
    ['runs with other takes', filmJob({ status: 'RUNNING' }, { isOutdated: true }), 'running', 'again'],
    ['is stopping', filmJob({ status: 'RUNNING', cancelRequestedAt: LATER }), 'stopping', null],
    ['is ready', filmJob(), 'ready', 'watch'],
    ['is ready, with other takes', filmJob({}, { isOutdated: true }), 'ready', 'again'],
    ['lost its file', filmJob({ outputs: [] }), 'gone', 'again'],
    ['was cancelled', filmJob({ status: 'CANCELLED', outputs: [] }), 'cancelled', 'join'],
    ['failed', filmJob({ status: 'FAILED', outputs: [] }), 'failed', 'retry'],
    [
      'failed, with other takes',
      filmJob({ status: 'FAILED', outputs: [] }, { isOutdated: true }),
      'failed',
      'again',
    ],
  ])('%s', (_, job, phase, action) => {
    expect(phaseOf(job)).toBe(phase);
    expect(actionOf(job)).toBe(action);
  });

  it('is asked for again only on its way', () => {
    expect([filmJob({ status: 'QUEUED' }), filmJob({ status: 'RUNNING' })].every(isUnderWay)).toBe(true);
    expect([null, undefined, filmJob()].some(isUnderWay)).toBe(false);
  });

  it('is joined again after the server refused to repeat it', () => {
    const failed = filmJob({ status: 'FAILED', outputs: [] });
    expect(actionOf(failed, { code: 'NO_PLAN', argument: null })).toBe('again');
    expect(actionOf({ ...failed, film: null })).toBe('again');
  });

  it('promises a whole episode only when every shot has a take', () => {
    expect(actionWords('join', true)).toBe('film.join');
    expect(actionWords('join', false)).toBe('film.joinSome');
    expect(actionWords('watch', true)).toBe('film.watch');
  });
});

describe('what went wrong', () => {
  it.each([
    ['DISK_FULL', 'Free 3 GB on the disk', { key: 'film.error.DISK_FULL', values: { n: '3' } }],
    ['DISK_FULL', 'No space', { key: 'film.error.diskFull' }],
    ['MEMORY_LOW', 'Free 1200 MB of memory', { key: 'film.error.MEMORY_LOW' }],
    [
      'TAKE_NOT_READABLE',
      'Shot 2.3 cannot be read',
      { key: 'film.error.TAKE_NOT_READABLE', values: { n: '2.3' } },
    ],
    ['TAKE_BLACK', 'Shot 12.10 is black', { key: 'film.error.TAKE_BLACK', values: { n: '12.10' } }],
    // Without its number the sentence would name nothing.
    ['TAKE_BLACK', null, { key: 'film.error.other' }],
    ['WORKER_LOST', 'Boom', { key: 'film.error.other' }],
    [null, null, { key: 'film.error.other' }],
  ])('%s: %s', (errorCode, errorMessage, words) => {
    expect(errorWords({ errorCode, errorMessage })).toEqual(words);
  });

  it('reads the code and the argument of a refusal', () => {
    expect(refusalOf(refused('NO_TAKES'))).toEqual({ code: 'NO_TAKES', argument: null });
    expect(refusalOf(refused('SHOTS_NOT_READY:1.1,2.3'))).toEqual({
      code: 'SHOTS_NOT_READY',
      argument: '1.1,2.3',
    });
    expect(refusalOf(refused('NO_TAKES', 'FORBIDDEN'))).toBeNull();
    expect(refusalOf(refused(undefined))).toBeNull();
    expect(refusalOf(new Error('offline'))).toBeNull();
    expect(isStatus({ code: 'SUCCEEDED', argument: null })).toBe(true);
    expect(isStatus({ code: 'NO_TAKES', argument: null })).toBe(false);
  });

  it('has words for a refusal, with its number and its shots', () => {
    const list = (parts: readonly string[]) => parts.join(' + ');
    expect(refusalWords({ code: 'FILM_TOO_LONG', argument: '10' }, list)).toMatchObject({
      key: 'film.refused.FILM_TOO_LONG',
      values: { value: '10' },
    });
    expect(refusalWords({ code: 'SHOTS_NOT_READY', argument: '1.1,2.3' }, list)).toMatchObject({
      key: 'film.refused.SHOTS_NOT_READY',
      values: { list: '1.1 + 2.3', n: 2 },
    });
    expect(refusalWords({ code: 'LANGUAGE_NOT_AVAILABLE', argument: null }, list)).toEqual({
      key: 'film.refused.other',
    });
  });

  it('finds the shot that spoils the film', () => {
    const shots = [shot({ id: 'a', shotNumber: 1 }), shot({ id: 'b', shotNumber: 3 })];
    const failed = filmJob({ status: 'FAILED', errorMessage: 'Shot 1.3 is black' });
    expect(faultyShot(failed, null, shots)?.id).toBe('b');
    expect(faultyShot(null, { code: 'RIGHTS_DIFFER', argument: '1.1' }, shots)?.id).toBe('a');
    expect(faultyShot(filmJob(), null, shots)).toBeNull();
    // It was deleted since.
    expect(faultyShot(failed, null, [shots[0]!])).toBeNull();
  });
});

describe('what a film lacks', () => {
  const shots = [
    shot({ id: 'a', shotNumber: 1 }),
    shot({ id: 'b', sceneNumber: 2, shotNumber: 3 }),
    shot({ id: 'c', sceneNumber: 10, shotNumber: 1 }),
  ];
  const film = (change = {}) => filmJob({}, change).film!;
  const none = () => false;

  it('names the skipped and the missing ones together, in the order of the film', () => {
    const gaps = gapsOf(
      film({
        skippedShotIds: ['c', 'b'],
        missing: [
          { sceneNumber: 3, shotNumber: null },
          { sceneNumber: 2, shotNumber: 12 },
        ],
      }),
      shots,
      none,
      [],
    );
    expect(gaps.scenes).toEqual(['3']);
    expect(gaps.shots).toEqual(['2.3', '2.12', '10.1']);
    expect(gaps.first?.id).toBe('b');
    expect(gapsOf(film(), shots, none, [])).toEqual({ scenes: [], shots: [], first: null, hasNew: false });
  });

  it('forgets what has come since, and what a person removed on purpose', () => {
    const missing = [
      { sceneNumber: 2, shotNumber: 3 },
      { sceneNumber: 2, shotNumber: 4 },
      { sceneNumber: 5, shotNumber: null },
      { sceneNumber: 10, shotNumber: null },
    ];
    const old = film({ skippedShotIds: ['a'], missing });
    // 1.1 has a take now, 2.3 and the first shot of scene 10 stand on the board and wait for one.
    const gaps = gapsOf(old, shots, ({ id }) => id === 'a', ['2.4', '5']);
    expect(gaps).toEqual({ scenes: [], shots: ['2.3', '10.1'], first: shots[1], hasNew: true });
    expect(gapsOf(old, shots, () => true, [])).toMatchObject({ scenes: ['5'], shots: ['2.4'], first: null });
  });

  it('says why the film is not the newest one', () => {
    const gaps = (hasNew: boolean) => ({ scenes: [], shots: [], first: null, hasNew });
    const takes = [{ shotId: 'a', resultId: 'r1' }];
    const chosen = (id: string) => [shot({ id: 'a', selectedTake: take(id) })];
    expect(outdatedWords(film({ takes }), chosen('r1'), gaps(true))).toBe('film.newShots');
    expect(outdatedWords(film({ takes }), chosen('r2'), gaps(false))).toBe('film.outdated');
    // A newer take that nobody has chosen, or a shot that was deleted.
    expect(outdatedWords(film({ takes }), [shot({ id: 'a' })], gaps(false))).toBe('film.changed');
    expect(outdatedWords(film({ takes }), [], gaps(false))).toBe('film.changed');
  });

  it('says why it cannot be the video of the episode, once', () => {
    expect(whyNotEpisodeVideo(film())).toBeNull();
    expect(whyNotEpisodeVideo(film({ canBeEpisodeVideo: false, width: 480 }))).toEqual({
      key: 'film.small',
      values: { p: 480, need: 720 },
    });
    expect(whyNotEpisodeVideo(film({ canBeEpisodeVideo: false }))).toEqual({ key: 'film.silent' });
    // The gaps are named already.
    expect(whyNotEpisodeVideo(film({ canBeEpisodeVideo: false, skippedShotIds: ['a'] }))).toBeNull();
  });

  it('gathers the notes, and forgets those of deleted shots', () => {
    const notes = ['a', 'b', 'gone'].map((shotId) => ({ code: 'QUIET' as const, shotId }));
    expect(notesOf({ notes: [...notes, { code: 'BLACK', shotId: 'c' }] }, shots)).toEqual([
      { code: 'QUIET', shots: ['1.1', '2.3'] },
      { code: 'BLACK', shots: ['10.1'] },
    ]);
  });
});

describe('shots that are too small for viewers', () => {
  const sized = (id: string, shotNumber: number, width: number | null) => {
    const made = result({ id: `take-${id}` });
    return shot({
      id,
      shotNumber,
      durationMs: 5000,
      selectedTake: { result: { ...made, asset: { ...made.asset!, width } }, isSelected: true } as never,
    });
  };
  const list = (parts: readonly string[]) => parts.join(', ');
  const [a, b, c] = [sized('a', 1, 480), sized('b', 2, 720), sized('c', 3, 480)];

  it('names them, and leaves out what nobody has chosen or measured', () => {
    const shots = [a, b, c, shot({ id: 'd' }), sized('e', 5, null)];
    expect(smallShotsOf(shots)).toEqual([a, c]);
    expect(smallWords([a, c], list)).toEqual({
      key: 'film.smallShots',
      values: { list: '1.1, 1.3', n: 2, p: 480 },
    });
    expect(smallWords([], list)).toBeNull();
  });

  it('goes on to the next one only while a small film is shot again', () => {
    const small = filmJob({}, { width: 480 });
    expect(nextSmallShot(small, [a, b, c], b)).toBe(a);
    expect(nextSmallShot(small, [b, sized('c', 3, 720)], b)).toBeNull();
    // Another small take of a small shot is no step to viewers, and a large film can have a small shot on purpose.
    expect(nextSmallShot(small, [a, b, c], a)).toBeNull();
    expect(nextSmallShot(filmJob(), [a, b, c], b)).toBeNull();
    expect(nextSmallShot(null, [a, b, c], b)).toBeNull();
    expect(nextSmallShot(small, [a, b, c], null)).toBeNull();
  });

  it('adds up what they cost in 720p, or names no price', () => {
    const view = (change: Partial<ModelView> = {}) =>
      ({
        modelId: 'fal',
        key: 'fal-ai.happywan@2026-12-07',
        cloud: true,
        paid: true,
        available: true,
        group: 'cloud',
        reasons: [],
        pricing: falPricing,
        ...change,
      }) as unknown as ModelView;
    const at = Date.parse('2026-12-20T10:00:00.000Z');
    // Two shots of 5 seconds, 0.05 $ a second.
    expect(viewerPriceOf([view()], [a, c], null, at)).toBe(500_000);
    expect(viewerPriceOf([view()], [], null, at)).toBe(0);
    expect(viewerPriceOf([view({ pricing: null } as never)], [a], null, at)).toBeNull();
    expect(viewerPriceOf([], [a], null, at)).toBeNull();
  });
});

describe('the video of the episode', () => {
  it('finds the takes that nobody has chosen', () => {
    const shots = [
      shot({ id: 'a', shotNumber: 1, selectedTake: take('r1') }),
      shot({ id: 'b', shotNumber: 2 }),
    ];
    const takes = [
      { shotId: 'a', resultId: 'r1' },
      { shotId: 'b', resultId: 'r2' },
      { shotId: 'gone', resultId: 'r3' },
    ];
    expect(unchosenOf({ takes }, shots).map(({ number, resultId }) => [number, resultId])).toEqual([
      ['1.2', 'r2'],
    ]);
  });

  it('counts a video only while it is in use', () => {
    const media = (status: string) => ({ videoAssets: [{ status, sourceAssetId: 'film-file' }] as never });
    expect(['PENDING', 'PROCESSING', 'READY'].every((one) => hasVideo(media(one)))).toBe(true);
    expect(['FAILED', 'SUPERSEDED'].some((one) => hasVideo(media(one)))).toBe(false);
    expect(isVideoOf(media('READY'), 'film-file')).toBe(true);
    expect(isVideoOf(media('READY'), 'other')).toBe(false);
    expect(isVideoOf(media('SUPERSEDED'), 'film-file')).toBe(false);
  });

  it('says about how long the work takes, at least a minute', () => {
    expect(minutesOf([])).toBe(1);
    const long = Array.from({ length: 16 }, () => shot({ durationMs: 5000 }));
    expect(minutesOf(long)).toBe(2);
  });
});
