import { beforeEach, describe, expect, it } from 'vitest';
import { clipOf, loadClipTools } from './clipPlan';
import { NO_MODELS, sessionDraft } from './draft';
import { EMPTY_VALUES, type ComposerValues } from './logic';
import { BRIDGE } from './testing';

const store = () => sessionDraft('person-1', 'project-1');
const write = (values: unknown) =>
  store().write({ values: values as ComposerValues, chosen: NO_MODELS, base: '' });

beforeEach(() => sessionStorage.clear());

describe('the draft of the clip form', () => {
  it('keeps the cards and what was wrong with the take, and nothing that the rules can find again', async () => {
    const tools = await loadClipTools();
    const clip = clipOf({ ...EMPTY_VALUES, prompt: BRIDGE }, tools, false);
    write({ ...EMPTY_VALUES, prompt: BRIDGE, clip, rejects: ['tears'] });
    expect(store().read()!.values).toMatchObject({
      prompt: BRIDGE,
      clip: { text: BRIDGE, how: 'shots', plan: clip.plan },
      rejects: ['tears'],
    });
    expect(store().read()!.values.clip).not.toHaveProperty('division');
  });

  it('takes nothing from the storage that is not what the form knows', () => {
    write({ ...EMPTY_VALUES, prompt: 'She turns.', clip: { text: 1, how: 'x' }, rejects: ['tears', 'x', 1] });
    expect(store().read()!.values).toEqual({ ...EMPTY_VALUES, prompt: 'She turns.', rejects: ['tears'] });
    write({ ...EMPTY_VALUES, rejects: 'tears' });
    expect(store().read()!.values).toEqual(EMPTY_VALUES);
  });
});
