import type { Screenplay } from '@platform/contracts';
import { isReservedTitle, isSandbox, sandboxOwnerOf, sandboxTitle } from './sandbox';
import { isTestTake, sceneGateSubject, sceneG4Missing, sceneOutputHash } from './story-artifacts';
import { defaultEpisodeTitle, storyMessage } from './story-messages';
import { plainTextOf, runtimeOf } from './story-scripts.service';

const USER = '0199a000-0000-7000-8000-00000000abcd';

describe('sandbox convention', () => {
  it('names one sandbox per person and reserves the prefix', () => {
    expect(sandboxTitle(USER.toUpperCase())).toBe(`sandbox-${USER}`);
    expect(sandboxOwnerOf(`sandbox-${USER}`)).toBe(USER);
    expect(sandboxOwnerOf(' Sandbox-' + USER.toUpperCase() + ' ')).toBe(USER);
    expect(sandboxOwnerOf('sandbox-test')).toBeNull();
    expect(isReservedTitle('SANDBOX-test')).toBe(true);
    expect(isReservedTitle('Песочница')).toBe(false);
  });

  it('is a sandbox only when not publishable and named after its owner', () => {
    const project = { title: `sandbox-${USER}`, publishable: false, ownerId: USER };
    expect(isSandbox(project)).toBe(true);
    expect(isSandbox({ ...project, publishable: true })).toBe(false);
    expect(isSandbox({ ...project, ownerId: '0199a000-0000-7000-8000-000000000001' })).toBe(false);
  });
});

describe('scene output hash (G4)', () => {
  const scene = {
    id: 'scene',
    version: 1,
    shots: [
      { id: 'b', selectedResultId: 'r2' },
      { id: 'a', selectedResultId: null },
    ],
  };

  it('does not depend on the order of the shots', () => {
    expect(sceneOutputHash(scene)).toBe(sceneOutputHash({ ...scene, shots: [...scene.shots].reverse() }));
  });

  it('changes with another selection, another shot or another scene version', () => {
    const base = sceneOutputHash(scene);
    expect(
      sceneOutputHash({ ...scene, shots: [scene.shots[0]!, { id: 'a', selectedResultId: 'r1' }] }),
    ).not.toBe(base);
    expect(sceneOutputHash({ ...scene, shots: [scene.shots[0]!] })).not.toBe(base);
    expect(sceneOutputHash({ ...scene, version: 2 })).not.toBe(base);
  });
});

describe('G4 readiness of a scene', () => {
  const shot = (shotNumber: number, selectedResultId: string | null, selectedIsTest = false) => ({
    id: `shot-${shotNumber}`,
    shotNumber,
    selectedResultId,
    selectedIsTest,
  });
  const scene = { id: 'scene', version: 3, status: 'GENERATED' };

  it('is READY only when every shot has a selected take that is not a test take', () => {
    expect(sceneGateSubject(scene, [shot(1, 'r1'), shot(2, 'r2')])).toMatchObject({
      undecided: 'READY',
      missing: [],
      version: 3,
    });
    expect(sceneGateSubject(scene, [shot(2, null), shot(1, 'r1', true)])).toMatchObject({
      undecided: 'NOT_READY',
      missing: ['TEST_TAKE:1', 'NO_SELECTED_TAKE:2'],
    });
  });

  it('names a scene without shots and a stale scene', () => {
    expect(sceneG4Missing(scene, [])).toEqual(['NO_SHOTS']);
    expect(sceneG4Missing({ status: 'STALE' }, [shot(1, 'r1')])).toEqual(['SCENE_STALE']);
  });

  it('hashes the same output as sceneOutputHash', () => {
    const shots = [shot(1, 'r1')];
    expect(sceneGateSubject(scene, shots).hash).toBe(sceneOutputHash({ id: 'scene', version: 3, shots }));
  });

  it('treats a take from a test job or a test asset as a test take', () => {
    expect(isTestTake(null)).toBe(false);
    expect(isTestTake({ job: { isTest: false }, asset: { isTest: false } })).toBe(false);
    expect(isTestTake({ job: { isTest: true }, asset: { isTest: false } })).toBe(true);
    expect(isTestTake({ job: { isTest: false }, asset: { isTest: true } })).toBe(true);
    expect(isTestTake({ job: { isTest: false }, asset: null })).toBe(false);
  });
});

describe('story messages', () => {
  it('are stable codes with one optional argument', () => {
    expect(storyMessage('SCENE_STALE')).toBe('SCENE_STALE');
    expect(storyMessage('IDENTITY_NOT_LOCKED', 'Айла: старшая')).toBe('IDENTITY_NOT_LOCKED:Айла: старшая');
  });

  it('names an untitled episode in the language of the project', () => {
    expect(defaultEpisodeTitle('ru', 3)).toBe('Эпизод 3');
    expect(defaultEpisodeTitle('ky', 3)).toBe('3-бөлүм');
    expect(defaultEpisodeTitle('uz-Latn', 2)).toBe('2-qism');
    expect(defaultEpisodeTitle('en-US', 1)).toBe('Episode 1');
    expect(defaultEpisodeTitle('xx', 4)).toBe('Episode 4');
  });
});

describe('screenplay estimates', () => {
  const screenplay: Screenplay = {
    title: 'Пепел',
    scenes: [
      {
        id: 's1',
        heading: { setting: 'INT_EXT', locationId: null, locationName: 'Двор', timeOfDay: 'УТРО' },
        blocks: [
          { id: 'a', type: 'ACTION', text: 'one two three four five six seven eight' },
          { id: 'd', type: 'DIALOGUE', characterId: null, speaker: 'АЙЛА', text: 'one two three four five' },
          { id: 'c', type: 'CAMERA', text: 'slow push in' },
        ],
      },
      {
        id: 's2',
        heading: { setting: 'EXT', locationId: null, locationName: 'Крыша', timeOfDay: 'НОЧЬ' },
        estimatedDurationSec: 10,
        blocks: [],
      },
    ],
  };

  it('counts words of dialogue and action, and trusts the writer when he gives a duration', () => {
    // 8 action words / 4 = 2 s, 5 spoken words / 2.5 = 2 s, camera notes take no time, then 10 s.
    expect(runtimeOf(screenplay)).toBe(14);
    expect(runtimeOf({ scenes: [] })).toBe(0);
  });

  it('writes the screenplay as plain text', () => {
    expect(plainTextOf(screenplay).split('\n')).toEqual([
      'Пепел',
      'INT/EXT. Двор - УТРО',
      'one two three four five six seven eight',
      'АЙЛА: one two three four five',
      'slow push in',
      'EXT. Крыша - НОЧЬ',
    ]);
  });
});
