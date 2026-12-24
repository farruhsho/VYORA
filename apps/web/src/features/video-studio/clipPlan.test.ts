import type { ClipPlan } from '@platform/contracts/dist/one-prompt';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  clipOf,
  filmHowOf,
  filmedAs,
  isClipChanged,
  isClipFresh,
  isWorthDividing,
  loadClipTools,
  onePromptOf,
  withCards,
  withoutChanges,
  type Clip,
  type ClipTools,
  type KeptClip,
} from './clipPlan';
import { BRIDGE, CAR, DOORS } from './testing';

let tools: ClipTools;
beforeAll(async () => {
  tools = await loadClipTools();
});

const photo = { assetId: 'photo' };
const form = (prompt: string, clip: Clip | KeptClip | null = null, firstFrame: unknown = null) => ({
  prompt,
  clip,
  source: 'frames' as const,
  firstFrame,
});
const divided = (prompt: string, clip: Clip | KeptClip | null = null, firstFrame: unknown = null) =>
  clipOf(form(prompt, clip, firstFrame), tools, false);
const ids = (clip: Clip) => clip.plan!.shots.map(({ id }) => id);
const changed = (clip: Clip, change: (plan: ClipPlan) => ClipPlan) =>
  withCards(clip, change(clip.plan!), tools);

describe('when the rules are asked', () => {
  it('not for a short sentence, but for a second one and for a long one', () => {
    expect(
      ['', '  ', 'She turns.', 'Она молчит…', 'She turns to the window.\n'].map(isWorthDividing),
    ).toEqual([false, false, false, false, false]);
    expect(isWorthDividing('She turns. He leaves.')).toBe(true);
    expect(isWorthDividing('Она молчит\nОн уходит')).toBe(true);
    expect(isWorthDividing('She turns to the window and he leaves the room')).toBe(true);
  });
});

describe('the cards of a text', () => {
  it('starts with the shots when the rules are sure, otherwise with his whole text', () => {
    expect(divided(BRIDGE)).toMatchObject({ how: 'shots', isHowChosen: false });
    expect(ids(divided(BRIDGE))).toEqual(['s1', 's2']);
    expect(divided(DOORS)).toMatchObject({ how: 'story' });
    const one = divided('A sunset over the sea. Golden light, slow waves.');
    expect(one).toMatchObject({ plan: null, how: 'single' });
    expect(filmHowOf(one)).toBeNull();
  });

  it('films a story that is too long as a whole, and keeps the cards that he removed for another visit', () => {
    const long = Array.from({ length: 26 }, (_, i) => `Anna opens door number ${i + 1}.`).join(' ');
    const clip = divided(long);
    expect(clip.how).toBe('story');
    expect(clip.plan!.notes).toContain('too-long');
    const fewer = withCards(filmedAs(clip, 'shots'), tools.removeShot(clip.plan!, 's3'), tools);
    const { text, how, plan } = JSON.parse(JSON.stringify(fewer)) as Clip;
    const again = clipOf(form(long, { text, how, plan }), tools, false);
    expect(again.how).toBe('shots');
    expect(again.plan!.shots).toHaveLength(25);
    expect(ids(again)).not.toContain('s3');
  });

  it('divides nothing on the board, and knows that there are several moments', () => {
    const clip = clipOf(form(BRIDGE), tools, true);
    expect(clip.how).toBe('single');
    expect(filmHowOf(clip)).toBeNull();
    expect(ids(clip)).toEqual(['s1', 's2']);
  });

  it('is the same object until the text or the photo changes', () => {
    const divide = vi.spyOn(tools, 'divide');
    const clip = divided(CAR);
    expect(divide).toHaveBeenCalledTimes(1);
    expect(isClipFresh(form(` ${CAR} `, clip))).toBe(true);
    expect(divided(` ${CAR} `, clip)).toBe(clip);
    expect(isClipFresh(form(`${CAR} She drives on.`, clip))).toBe(false);
    expect(isClipFresh(form(CAR, clip, photo))).toBe(false);
    // The photo needs no second look at the text.
    divided(CAR, clip, photo);
    expect(divide).toHaveBeenCalledTimes(1);
    divide.mockRestore();
  });

  it('begins with his photo, and the view of the studio comes back without it', () => {
    const clip = divided(CAR);
    expect(ids(clip)).toEqual(['studio', 's1', 's2']);
    const withPhoto = divided(CAR, clip, photo);
    expect(ids(withPhoto)).toEqual(['s1', 's2']);
    expect(withPhoto.plan!.offerOutside).toBe(false);
    // Neither a change of a card nor one of the view itself brings it back before the photo.
    const longer = changed(withPhoto, (plan) => tools.changeShot(plan, 's1', { seconds: 6 }));
    expect(longer.plan!.offerOutside).toBe(false);
    const own = changed(clip, (plan) => tools.changeShot(plan, 'studio', { seconds: 5 }));
    expect(ids(divided(CAR, own, photo))).toEqual(['s1', 's2']);
    expect(ids(divided(CAR, withPhoto))).toEqual(['studio', 's1', 's2']);
  });
});

describe('his changes', () => {
  it('stay while he goes on typing, as long as the sentence is there', () => {
    const own = changed(divided(BRIDGE), (plan) => tools.changeShot(plan, 's2', { seconds: 8 }));
    expect(isClipChanged(own)).toBe(true);
    const longer = divided(`${BRIDGE} The rain stops.`, own);
    expect(longer.plan!.shots.find(({ src }) => src === 'She walks away.')!.seconds).toBe(8);
    const without = divided(BRIDGE.replace(' She walks away.', ' She sits down on the ground.'), own);
    expect(isClipChanged(without)).toBe(false);
  });

  it('stay through a moment in which there is nothing to divide', () => {
    const own = changed(divided(BRIDGE), (plan) => tools.changeShot(plan, 's2', { seconds: 8 }));
    const short = divided('She walks away.', own);
    expect(short.plan).toBeNull();
    expect(divided(BRIDGE, short).plan!.shots[1]!.seconds).toBe(8);
  });

  it('keep the cards in sight when the longer text leaves a doubt', () => {
    const removed = changed(divided(BRIDGE), (plan) => tools.removeShot(plan, 's2'));
    const doubtful = divided(`${BRIDGE} The barman pours a drink.`, removed);
    expect(doubtful.plan!.sure).toBe(false);
    expect(doubtful.how).toBe('shots');
    expect(divided(doubtful.text).how).toBe('story');
    expect(doubtful.plan!.shots.map(({ src }) => src)).not.toContain('She walks away.');
  });

  it('take the seconds of a removed card off the length of his whole text, also while he goes on typing', () => {
    const clip = divided(DOORS);
    const before = tools.totalSeconds(clip.plan!, 'story');
    const gone = clip.plan!.shots.find(({ id }) => id !== 'studio')!;
    const fewer = changed(clip, (plan) => tools.removeShot(plan, gone.id));
    const after = tools.totalSeconds(fewer.plan!, 'story');
    expect(after).toBeLessThanOrEqual(before - gone.seconds);
    // This is no length of his own: a new sentence adds its time again.
    const more = divided(`${DOORS} She cries.`, fewer);
    expect(more.plan!.removed).toEqual([gone.src]);
    expect(tools.totalSeconds(more.plan!, 'story')).toBeGreaterThan(after);
    expect(withoutChanges(fewer, tools).plan!.wholeSeconds).toBe(clip.plan!.wholeSeconds);
  });

  it('keep the length of his whole text', () => {
    const own = changed(divided(DOORS), (plan) => tools.changeShot(plan, 'whole', { seconds: 20 }));
    expect(isClipChanged(own)).toBe(true);
    expect(divided(`${DOORS} She cries.`, own)).toMatchObject({ how: 'story', plan: { wholeSeconds: 20 } });
  });

  it('can be taken back, and the first cards are there again', () => {
    const clip = divided(CAR);
    const removed = changed(clip, (plan) => tools.removeShot(plan, 'studio'));
    expect(ids(removed)).toEqual(['s1', 's2']);
    const back = withoutChanges(removed, tools);
    expect(back.plan).toEqual(clip.plan);
    expect(isClipChanged(back)).toBe(false);
  });

  it('and his way of filming end with the story', () => {
    const own = filmedAs(
      changed(divided(BRIDGE), (plan) => tools.changeShot(plan, 's1', { seconds: 9 })),
      'single',
    );
    expect(divided(`${BRIDGE} The rain stops.`, own).how).toBe('single');
    const other = divided(CAR, own);
    expect(other.how).toBe('shots');
    expect(isClipChanged(other)).toBe(false);
    expect(divided(CAR, divided('', own)).how).toBe('shots');
  });
});

describe('what a shot, a job and a draft keep', () => {
  const kept = (clip: Clip): KeptClip =>
    JSON.parse(JSON.stringify(onePromptOf(clip.text, 'what was sent', clip))) as KeptClip;

  it('comes back with the text, the cards and the way of filming', () => {
    const own = changed(divided(CAR), (plan) => tools.changeShot(plan, 's1', { seconds: 9 }));
    const again = divided(CAR, kept(own));
    expect(again.plan).toEqual(own.plan);
    expect(again).toMatchObject({ how: 'shots', isHowChosen: true });
    expect(withoutChanges(again, tools).plan).toEqual(divided(CAR).plan);
    const single = divided(CAR, kept(filmedAs(divided(CAR), 'single')));
    expect(single).toMatchObject({ how: 'single', isHowChosen: true });
    expect(ids(single)).toEqual(['studio', 's1', 's2']);
    // What the rules chose is no choice of his.
    expect(divided(DOORS, kept(divided(DOORS)))).toMatchObject({ how: 'story', isHowChosen: false });
  });

  it('is divided again when the plan does not fit', () => {
    const own = kept(changed(divided(CAR), (plan) => tools.changeShot(plan, 's1', { seconds: 9 })));
    expect(divided(CAR, { ...own, plan: { v: 0 } }).plan).toEqual(divided(CAR).plan);
    expect(divided(CAR, { ...own, plan: 'x' }).plan).toEqual(divided(CAR).plan);
    // He typed on after it was kept.
    expect(divided(`${CAR} The rain stops.`, own).plan!.shots[1]!.seconds).toBe(9);
  });

  it('is nothing when the text was sent as he typed it, and never more than fits', () => {
    expect(onePromptOf('She turns.', 'She turns.', null)).toBeUndefined();
    expect(onePromptOf('She turns.', 'She turns. Slowly.', null)).toEqual({
      text: 'She turns.',
      how: 'single',
      plan: null,
    });
    expect(onePromptOf('a'.repeat(4001), 'b', null)).toBeUndefined();
    const long = divided(Array.from({ length: 25 }, (_, i) => `Anna opens door number ${i + 1}.`).join(' '));
    expect(onePromptOf(long.text, 'b', long)).toMatchObject({ how: 'story', plan: null });
    expect(onePromptOf(CAR, 'b', filmedAs(divided(CAR), 'single'))).toMatchObject({
      how: 'single',
      plan: null,
    });
  });
});
