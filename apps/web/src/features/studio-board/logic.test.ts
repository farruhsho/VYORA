import { describe, expect, it } from 'vitest';
import { job, result, shot } from '@/features/video-studio/testing';
import {
  autoShotsPlan,
  episodeCounts,
  gpuLockOwner,
  matchesFilter,
  sceneLength,
  screenplayFromText,
  shotChipOf,
  shotsToShoot,
  takeCountsOf,
  textFromScreenplay,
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

describe('script text', () => {
  it('reads headings, dialogue and action, and writes them back', () => {
    const content = screenplayFromText(
      'ИНТ. КРЫША — НОЧЬ\nОна подходит к краю.\nСмотрит вниз.\n\nЛЕНА: Не иди за мной.\n\nEXT. STREET - DAY\nRain.',
      (n) => `Сцена ${n}`,
    );
    expect(content.scenes).toHaveLength(2);
    expect(content.scenes[0]!.heading).toEqual({
      setting: 'INT',
      locationId: null,
      locationName: 'КРЫША',
      timeOfDay: 'НОЧЬ',
    });
    expect(content.scenes[0]!.blocks).toEqual([
      { id: 'b1', type: 'ACTION', text: 'Она подходит к краю. Смотрит вниз.' },
      { id: 'b2', type: 'DIALOGUE', characterId: null, speaker: 'ЛЕНА', text: 'Не иди за мной.' },
    ]);
    expect(content.scenes[1]!.heading.setting).toBe('EXT');
    const text = textFromScreenplay(content, 'ru');
    expect(screenplayFromText(text, (n) => `Сцена ${n}`)).toEqual(content);
  });

  it('puts text without a heading into a first scene', () => {
    const content = screenplayFromText('Просто действие.', (n) => `Сцена ${n}`);
    expect(content.scenes[0]!.heading.locationName).toBe('Сцена 1');
    expect(content.scenes[0]!.blocks[0]).toEqual({ id: 'b1', type: 'ACTION', text: 'Просто действие.' });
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
