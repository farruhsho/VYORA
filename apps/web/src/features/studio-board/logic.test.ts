import type { Script } from '@platform/contracts';
import { screenplayFromText } from '@platform/contracts/dist/script-text';
import { describe, expect, it } from 'vitest';
import { job, result, shot } from '@/features/video-studio/testing';
import {
  approvedScript,
  autoShotsPlan,
  episodeCounts,
  gpuLockOwner,
  isOfOldScript,
  matchesFilter,
  nextSceneNumber,
  nextShotNumber,
  sceneLength,
  scriptBoardPlan,
  needsChoice,
  nextShotOf,
  shotChipOf,
  shotLint,
  shotsToShoot,
  shotWords,
  takeCountsOf,
  usableWindow,
} from './logic';
import { storyMessageKey } from './messages';
import { sceneSummary } from './testing';

const NOW = Date.parse('2026-12-20T10:00:00.000Z');
const take = (takeNo: number) => ({
  result: result(),
  takeNo,
  stage: null,
  modelId: null,
  modelKey: 'wan22.ti2v5b',
  actualCostMicrosUsd: 0,
  prompt: null,
  isSelected: true,
});
const keyRef = {
  kind: 'FIRST_FRAME' as const,
  sortOrder: 0,
  asset: { ...result().asset!, kind: 'IMAGE' as const },
};

describe('shotChipOf: the status chip of a shot card', () => {
  it.each([
    ['draft', shot({ status: 'DRAFT' }), {}, 'shot.status.draft', undefined],
    ['ready', shot({ status: 'READY' }), {}, 'shot.status.ready', undefined],
    [
      'queued with position',
      shot({ activeJob: job({ status: 'QUEUED' }) }),
      { position: 3 },
      'shot.status.queuedAt',
      { n: 3 },
    ],
    ['queued', shot({ activeJob: job({ status: 'QUEUED' }) }), {}, 'shot.status.queued', undefined],
    [
      'shooting with ETA',
      shot({
        status: 'GENERATING',
        activeJob: job({ status: 'RUNNING', startedAt: '2026-12-20T09:58:48.000Z' }),
      }),
      { etaSec: 100, now: NOW },
      'shot.status.shootingEta',
      { elapsed: '1:12', eta: '1:40' },
    ],
    ['takes', shot({ status: 'GENERATED' }), { takeCount: 3 }, 'shot.status.takes', { n: 3 }],
    [
      'chosen take',
      shot({ status: 'SELECTED', selectedTake: take(2) }),
      {},
      'shot.status.selected',
      { n: 2 },
    ],
    [
      'approved scene',
      shot({ status: 'SELECTED', selectedTake: take(2) }),
      { sceneGate: 'APPROVED' as const },
      'shot.status.approved',
      undefined,
    ],
    ['stale', shot({ status: 'STALE', selectedTake: take(1) }), {}, 'shot.status.stale', undefined],
    ['error', shot({ status: 'FAILED' }), {}, 'shot.status.error', undefined],
    [
      'needs review',
      shot({ activeJob: job({ status: 'FAILED_NEEDS_REVIEW' }) }),
      {},
      'shot.status.error',
      undefined,
    ],
    [
      'unknown',
      shot({ activeJob: job({ status: 'UNKNOWN_NEEDS_RECONCILE' }) }),
      {},
      'shot.status.unknown',
      undefined,
    ],
    ['paid', shot({ activeJob: job({ status: 'PENDING_APPROVAL' }) }), {}, 'shot.status.paid', undefined],
  ])('%s', (_name, input, facts, key, values) => {
    const chip = shotChipOf(input, facts);
    expect(chip.key).toBe(key);
    expect(chip.values).toEqual(values);
  });
});

describe('board rules', () => {
  it('filters as a to-do list', () => {
    const noKey = shot({ id: 'a' });
    const withKey = shot({ id: 'b', references: [keyRef], status: 'GENERATED' });
    const failed = shot({ id: 'c', status: 'FAILED' });
    const stale = shot({ id: 'd', status: 'STALE', selectedTake: take(1) });
    expect([noKey, withKey, failed, stale].filter((s) => matchesFilter(s, 'noKey')).map((s) => s.id)).toEqual(
      ['a', 'c', 'd'],
    );
    expect(matchesFilter(withKey, 'noTake')).toBe(false);
    expect(matchesFilter(noKey, 'noTake')).toBe(true);
    expect(matchesFilter(noKey, 'noTake', 1)).toBe(false);
    expect(matchesFilter(failed, 'errors')).toBe(true);
    expect(matchesFilter(stale, 'stale')).toBe(true);
  });

  it('checks the scene length against 4–6 s', () => {
    expect(sceneLength(sceneSummary(), [shot(), shot()])).toEqual({
      totalMs: 5000,
      targetMs: 5000,
      warning: null,
    });
    expect(sceneLength(sceneSummary(), [shot()]).warning).toBe('short');
    expect(sceneLength(sceneSummary(), [shot(), shot(), shot()]).warning).toBe('long');
    expect(sceneLength(sceneSummary(), []).warning).toBeNull();
  });

  it('plans 2 auto shots only for scenes without shots', () => {
    const plan = autoShotsPlan([
      sceneSummary({ id: 'x', sceneNumber: 1, shotCount: 0 }),
      sceneSummary({ id: 'y', sceneNumber: 2, shotCount: 2 }),
      sceneSummary({ id: 'z', sceneNumber: 3, shotCount: 0 }),
    ]);
    expect(plan).toEqual([
      { sceneId: 'x', sceneNumber: 1 },
      { sceneId: 'z', sceneNumber: 3 },
    ]);
  });

  it('shoots only shots without a usable take', () => {
    const shots = [
      shot({ id: 'a' }),
      shot({ id: 'b', status: 'GENERATED' }),
      shot({ id: 'c', selectedTake: take(1) }),
      shot({ id: 'd', activeJob: job({ status: 'QUEUED' }) }),
    ];
    expect(shotsToShoot(shots).map((s) => s.id)).toEqual(['a']);
  });

  it('counts keys, takes and chosen takes for the stepper', () => {
    const shots = [
      shot({ id: 'a', references: [keyRef] }),
      shot({ id: 'b', selectedTake: take(1) }),
      shot({ id: 'c' }),
    ];
    const counts = episodeCounts([sceneSummary()], shots, new Map([['c', 1]]));
    expect(counts).toEqual({ scenes: 1, shots: 3, keys: 1, takes: 2, selected: 1 });
  });

  it('counts finished video takes per shot and finds a foreign GPU lock', () => {
    const jobs = [
      job({ status: 'SUCCEEDED', shotId: 's1' }),
      job({ status: 'SUCCEEDED', shotId: 's1' }),
      job({ status: 'SUCCEEDED', shotId: 's1', taskType: 'IMAGE_GENERATION' }),
      job({ status: 'QUEUED', shotId: 's2', errorMessage: 'GPU занята: vyora-lab pid 42 host lab' }),
    ];
    expect(takeCountsOf(jobs).get('s1')).toBe(2);
    expect(gpuLockOwner(jobs)).toBe('vyora-lab pid 42 host lab');
    expect(gpuLockOwner([job({ status: 'SUCCEEDED', errorMessage: 'GPU занята: x' })])).toBeNull();
  });

  it('plays the trimmed window of a take, at most the planned shot length', () => {
    // 73 frames at 24 fps = 3.04 s; 8 frames off each end leaves 2.373 s, the shot plans 2.5 s.
    expect(usableWindow(3040, 2500)).toEqual({ start: 0.333, end: 2.707 });
    // A 2 s plan sits in the middle of the usable part.
    const window = usableWindow(3040, 2000);
    expect(window.end - window.start).toBeCloseTo(2, 2);
    expect(window.start).toBeGreaterThan(0.333);
  });
});

describe('what a person does next', () => {
  const chosen = { status: 'SELECTED' as const, selectedTake: take(1) };

  it('needs a choice only when takes are there', () => {
    expect(needsChoice(shot())).toBe(false);
    expect(needsChoice(shot(), 2)).toBe(true);
    expect(needsChoice(shot({ status: 'GENERATED' }))).toBe(true);
    expect(needsChoice(shot(chosen), 2)).toBe(false);
  });

  it('goes to the first shot without a chosen take, and not to one that is being shot', () => {
    const shots = [
      shot({ id: 'a', ...chosen }),
      shot({ id: 'b', activeJob: job({ status: 'RUNNING' }) }),
      shot({ id: 'c' }),
    ];
    expect(nextShotOf(shots)?.id).toBe('c');
    expect(nextShotOf(shots.slice(0, 2))).toBeNull();
    // A take that failed is not under way any more.
    expect(nextShotOf([shot({ id: 'd', activeJob: job({ status: 'FAILED_NEEDS_REVIEW' }) })])?.id).toBe('d');
  });

  it('says what happens in a shot, without the number of the script', () => {
    expect(shotWords(shot({ description: '01 · Рука\nКапля падает.' }))).toBe('Рука');
    expect(shotWords(shot({ description: 'Она ждёт.' }))).toBe('Она ждёт.');
    expect(shotWords(shot({ description: null }))).toBe('');
  });

  it('judges a prompt by the rules of the free model only when it is made for that model', () => {
    const prompt = 'Девушка в красном платье стоит у окна.';
    const cloud = { aspectRatio: '9:16', resolution: '480p', durationSec: 5, fps: 24, nativeAudio: true };
    expect(shotLint(shot({ prompt })).length).toBeGreaterThan(0);
    expect(shotLint(shot({ prompt, settings: cloud as never }))).toEqual([]);
  });
});

describe('scenes and shots from the script', () => {
  const version = {
    id: 'v2',
    content: screenplayFromText(
      'ИНТ. ЗАЛ — НОЧЬ\nШОТ 01 · 5 с · крупный · Рука\nПРОМПТ: A hand.\n\nШОТ 02 · 5 с · Вода\n\nИНТ. КОРИДОР\nПусто.',
      (n) => `Сцена ${n}`,
    ),
  };
  const onBoard = (id: string, sceneNumber: number, scriptVersionId = 'v2', heading = 'ЗАЛ — НОЧЬ') => ({
    id,
    sceneNumber,
    scriptVersionId,
    heading,
  });

  it('makes everything on an empty board, and scenes of an older version do not count', () => {
    for (const scenes of [[], [onBoard('old', 1, 'v1')]]) {
      const plan = scriptBoardPlan(version, scenes, []);
      expect(plan.map(({ existingId, shots }) => [existingId, shots.map((s) => s.shotNumber)])).toEqual([
        [null, [1, 2]],
        [null, []],
      ]);
      expect(plan[0]!.scene.heading).toBe('ЗАЛ — НОЧЬ');
    }
  });

  it('continues where it stopped and offers nothing once all is there', () => {
    const made = (shotNumber: number, prompt: string | null) => ({
      id: `shot-${shotNumber}`,
      sceneId: 'a',
      shotNumber,
      prompt,
      description: 'Рука',
    });
    const half = (prompt: string | null) =>
      scriptBoardPlan(version, [onBoard('a', 1)], [made(1, prompt)]).map(({ existingId, shots }) => [
        existingId,
        shots.map((s) => [s.shotNumber, s.existingId]),
      ]);
    expect(half('A hand, changed by a person.')).toEqual([
      ['a', [[2, null]]],
      [null, []],
    ]);
    // The connection broke between the shot and its prompt.
    expect(half(null)).toEqual([
      [
        'a',
        [
          [1, 'shot-1'],
          [2, null],
        ],
      ],
      [null, []],
    ]);
    // The second shot of the script has no prompt, so nothing is missing without one.
    const all = [made(1, 'A hand.'), made(2, null)];
    expect(scriptBoardPlan(version, [onBoard('a', 1), onBoard('b', 2)], all)).toEqual([]);
  });

  it('fills a shot that was added by hand and says nothing, and leaves one with words alone', () => {
    const added = (description: string | null) => ({
      id: 'own',
      sceneId: 'a',
      shotNumber: 2,
      prompt: null,
      description,
    });
    const second = (description: string | null) =>
      scriptBoardPlan(version, [onBoard('a', 1)], [added(description)])[0]!.shots.map(
        ({ shotNumber, existingId, isBlank }) => [shotNumber, existingId, isBlank],
      );
    expect(second(null)).toEqual([
      [1, null, false],
      [2, 'own', true],
    ]);
    expect(second('Мои слова')).toEqual([[1, null, false]]);
  });

  it('keeps the numbers of the script free for its own scenes and shots', () => {
    const plan = scriptBoardPlan(version, [onBoard('a', 1)], []);
    expect(nextSceneNumber([{ sceneNumber: 1 }], plan)).toBe(3);
    expect(nextSceneNumber([], [])).toBe(1);
    expect(nextShotNumber('a', [], plan)).toBe(3);
    expect(nextShotNumber('a', [{ sceneId: 'a', shotNumber: 7 }], plan)).toBe(8);
    // Nothing is left for this scene: the server counts.
    expect(nextShotNumber('b', [], plan)).toBeNull();
  });

  it('gives a script without shots its shots by rule, but never over scenes that a person made', () => {
    const film = {
      id: 'v2',
      content: screenplayFromText('ИНТ. ЗАЛ — НОЧЬ\nВода стоит.\n\nКАЙ: Ты здесь?', (n) => `Сцена ${n}`),
    };
    const [step, ...others] = scriptBoardPlan(film, [], []);
    expect(others).toEqual([]);
    expect(step!.shots.map(({ shot }) => [shot.label, shot.title])).toEqual([['01', 'Вода стоит']]);
    expect(step!.shots[0]!.shot.prompt).toContain('КАЙ speaks in Russian: "Ты здесь?"');
    expect(scriptBoardPlan(film, [onBoard('a', 1)], [])).toHaveLength(1);
    expect(scriptBoardPlan(film, [onBoard('a', 1, 'v2', 'Моя сцена')], [])).toEqual([]);
  });

  it('gives no auto shots to a scene of an older script version', () => {
    const old = sceneSummary({ staleReasons: ['SCRIPT_VERSION_SUPERSEDED:1'] });
    expect(autoShotsPlan([old, sceneSummary({ id: 'b' })]).map(({ sceneId }) => sceneId)).toEqual(['b']);
  });

  it('knows only the approved text, and which scenes are of an older one', () => {
    const current = { version: 2 } as NonNullable<Script['current']>;
    expect(approvedScript({ current, approvedVersion: 2 } as Script)).toBe(current);
    expect(approvedScript({ current, approvedVersion: 1 } as Script)).toBeNull();
    expect(approvedScript(undefined)).toBeNull();
    expect(isOfOldScript({ staleReasons: ['SCRIPT_VERSION_SUPERSEDED:1'] })).toBe(true);
    expect(isOfOldScript({ staleReasons: ['SCENE_STALE'] })).toBe(false);
  });

  it('measures a scene of several shots against its own plan', () => {
    const shots = [1, 2, 3].map(() => ({ durationMs: 5000 }));
    expect(sceneLength({ durationTargetMs: 15_000 }, shots).warning).toBeNull();
    expect(sceneLength({ durationTargetMs: 25_000 }, shots).warning).toBe('short');
    expect(sceneLength({ durationTargetMs: null }, shots).warning).toBe('long');
  });
});

describe('story messages', () => {
  it('maps server codes with and without an argument', () => {
    expect(storyMessageKey('NO_SHOTS')).toEqual({ key: 'storyMessages.NO_SHOTS', value: null });
    expect(storyMessageKey('NO_SELECTED_TAKE:1.2')).toEqual({
      key: 'storyMessages.NO_SELECTED_TAKE',
      value: '1.2',
    });
    expect(storyMessageKey('SCRIPT_NOT_FROZEN:3')).toEqual({
      key: 'storyMessages.SCRIPT_NOT_FROZEN.arg',
      value: '3',
    });
    expect(storyMessageKey('SOMETHING_NEW')).toEqual({ key: null, value: null });
  });
});
