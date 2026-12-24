import { beforeEach, describe, expect, it } from 'vitest';
import { forgetDrafts } from '@/lib/utils/storage';
import { clipOf, loadClipTools } from './clipPlan';
import { NO_MODELS, savedDraft } from './draft';
import { EMPTY_VALUES, type ComposerValues } from './logic';
import { BRIDGE } from './testing';

const store = () => savedDraft('person-1', 'project-1');
const write = (values: unknown) =>
  store().write({ values: values as ComposerValues, chosen: NO_MODELS, base: '' });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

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

  it('is the one of this tab, and in a new tab the last one of the browser', () => {
    write({ ...EMPTY_VALUES, prompt: 'The text of this tab.' });
    // Another tab has written its own since: only the storage of the browser is shared.
    const key = Object.keys({ ...localStorage })[0]!;
    localStorage.setItem(key, localStorage.getItem(key)!.replace('this tab', 'another tab'));
    expect(store().read()!.values.prompt).toBe('The text of this tab.');
    sessionStorage.clear();
    expect(store().read()!.values.prompt).toBe('The text of another tab.');
    write({ ...EMPTY_VALUES, prompt: 'New words.' });
    // A sign-out in another tab.
    localStorage.clear();
    expect(store().read()).toBeNull();
    expect(sessionStorage).toHaveLength(0);
    write({ ...EMPTY_VALUES, prompt: 'New words.' });
    forgetDrafts();
    expect(store().read()).toBeNull();
  });

  it('takes nothing from the storage that is not what the form knows', () => {
    write({ ...EMPTY_VALUES, prompt: 'She turns.', clip: { text: 1, how: 'x' }, rejects: ['tears', 'x', 1] });
    expect(store().read()!.values).toEqual({ ...EMPTY_VALUES, prompt: 'She turns.', rejects: ['tears'] });
    write({ ...EMPTY_VALUES, rejects: 'tears' });
    expect(store().read()!.values).toEqual(EMPTY_VALUES);
  });
});
