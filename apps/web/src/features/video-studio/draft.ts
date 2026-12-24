/**
 * What a person typed and chose in the composer, kept while the composer itself is gone: on the board while the panel of a
 * shot changes its size or is closed for a moment (memory of the page), in the sandbox also when the page is closed
 * (storage of this tab and of this browser, under the id of the person, until the sign-out). Only words, settings and ids of files are
 * kept: no signed link, no price and no confirmation, so a kept draft can start nothing by itself.
 */
import type { ReferenceKind } from '@platform/contracts';
import {
  HAPPYWAN,
  RECIPE,
  REJECT_NOTE_MAX,
  REJECT_TAGS,
  isHappyWanAspectRatio,
  isHappyWanResolution,
  type StudioMode,
} from '@platform/contracts/dist/video-studio';
import type { CastActor } from '@/features/studio-actors/prompt';
import { DRAFTS } from '@/lib/utils/storage';
import type { KeptClip } from './clipPlan';
import { MAX_PICTURES, isSmaller, type HappyWanResolution } from './cloud';
import { EMPTY_VALUES, withoutFilmWords, type ComposerValues, type FrameRef } from './logic';

/** The model of each mode, so switching to Кадр and back does not lose the choice. */
export type ChosenModels = Record<StudioMode, { modelId: string | null; cloud: boolean }>;
export const NO_MODELS: ChosenModels = {
  VIDEO: { modelId: null, cloud: false },
  IMAGE: { modelId: null, cloud: false },
};

export interface ComposerDraft {
  values: ComposerValues;
  chosen: ChosenModels;
  /** The shot as the server had it. Once that is another one, the draft is older than the shot and is not used. */
  base: string;
  /** The text of the last clip that was ordered here: the next one that is pasted takes its place. */
  ordered?: string | null;
}

export interface DraftStore {
  read: () => ComposerDraft | null;
  write: (draft: ComposerDraft) => void;
}

/** One store per key, for as long as the page is open. */
export function memoryDrafts(): (key: string) => DraftStore {
  const stores = new Map<string, DraftStore>();
  return (key) => {
    let store = stores.get(key);
    if (!store) {
      let kept: ComposerDraft | null = null;
      store = {
        read: () => kept,
        write: (draft) => {
          kept = draft;
        },
      };
      stores.set(key, store);
    }
    return store;
  };
}

/** A kept form must not bring the smaller quality back when a button has named a larger one. */
export function raiseQuality(store: DraftStore, resolution: HappyWanResolution): void {
  const kept = store.read();
  if (kept && isSmaller(kept.values.resolution, resolution))
    store.write({ ...kept, values: { ...kept.values, resolution } });
}

/**
 * The tab first: two open tabs hold two texts, and a phone reloads them by itself. A tab that is new takes what was written
 * last in this browser.
 */
function stores(): Storage[] {
  try {
    return typeof window === 'undefined' ? [] : [window.sessionStorage, window.localStorage];
  } catch {
    return [];
  }
}

const withoutLink = <T extends FrameRef>(frame: T): T => ({ ...frame, thumbnailUrl: null });
/** Only what a take needs: an actor of the series carries much more. */
const withoutLinks = ({ id, name, mainReferences }: CastActor): CastActor => ({
  id,
  name,
  mainReferences: mainReferences.map(({ kind, asset }) => ({
    kind,
    asset: { id: asset.id, thumbnailUrl: null },
  })),
});

export function savedDraft(userId: string, projectId: string): DraftStore {
  const key = `${DRAFTS}${userId}.${projectId}`;
  return {
    read: () => {
      const [tab, browser] = stores();
      for (const store of stores()) {
        try {
          // A sign-out in another tab empties the browser, but cannot reach the copy of this tab.
          if (store === tab && browser?.getItem(key) === null) tab.removeItem(key);
          const found = parseDraft(JSON.parse(store.getItem(key) ?? 'null'));
          if (found) return found;
        } catch {
          // Broken or blocked: the next one may have it.
        }
      }
      return null;
    },
    write: ({ values, chosen, base, ordered }) => {
      const { firstFrame, lastFrame, refs, pictures, actors, clip } = values;
      const kept = JSON.stringify({
        values: {
          ...values,
          firstFrame: firstFrame && withoutLink(firstFrame),
          lastFrame: lastFrame && withoutLink(lastFrame),
          refs: refs.map(withoutLink),
          pictures: pictures.map(withoutLink),
          actors: actors.map(withoutLinks),
          clip: clip && {
            text: clip.text,
            how: clip.how,
            plan: clip.plan,
            ...(clip.isHowChosen ? { isHowChosen: true } : {}),
          },
        },
        chosen,
        base,
        ordered,
      });
      for (const store of stores()) {
        try {
          store.setItem(key, kept);
        } catch {
          // A full or blocked storage: the draft lives only as long as the page, like before.
        }
      }
    },
  };
}

// ---- reading: the storage belongs to the browser, so nothing in it is taken as it is ---------------------------

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose =>
  typeof value === 'object' && value !== null ? (value as Loose) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const whole = (value: unknown, min: number, max: number, otherwise: number): number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max
    ? (value as number)
    : otherwise;

function frame(value: unknown): FrameRef | null {
  const { assetId, name } = record(value);
  return typeof assetId === 'string' ? { assetId, thumbnailUrl: null, name: textOrNull(name) } : null;
}
const frames = (value: unknown): FrameRef[] => list(value).flatMap((entry) => frame(entry) ?? []);
// A wrong kind is refused by the server, never charged.
const kindOf = (value: unknown): ReferenceKind =>
  (textOrNull(record(value).kind) ?? 'STYLE') as ReferenceKind;

function castActor(value: unknown): CastActor[] {
  const { id, name, mainReferences } = record(value);
  if (typeof name !== 'string') return [];
  return [
    {
      id: textOrNull(id),
      name,
      mainReferences: list(mainReferences).flatMap((entry) => {
        const { id: assetId } = record(record(entry).asset);
        return typeof assetId === 'string'
          ? [{ kind: kindOf(entry), asset: { id: assetId, thumbnailUrl: null } }]
          : [];
      }),
    },
  ];
}

/** The plan itself is checked against its text when the rules are there. */
function keptClip(value: unknown): KeptClip | null {
  const { text: of, how, plan, isHowChosen } = record(value);
  return typeof of === 'string' && (how === 'shots' || how === 'story' || how === 'single')
    ? { text: of, how, plan: plan ?? null, ...(isHowChosen === true ? { isHowChosen } : {}) }
    : null;
}

function parseDraft(raw: unknown): ComposerDraft | null {
  const draft = record(raw);
  if (typeof draft.values !== 'object' || draft.values === null) return null;
  const from = record(draft.values);
  const model = (mode: StudioMode) => {
    const { modelId, cloud } = record(record(draft.chosen)[mode]);
    return { modelId: textOrNull(modelId), cloud: cloud === true };
  };
  return {
    base: text(draft.base),
    ordered: textOrNull(draft.ordered),
    chosen: { VIDEO: model('VIDEO'), IMAGE: model('IMAGE') },
    values: {
      mode: from.mode === 'IMAGE' ? 'IMAGE' : 'VIDEO',
      modelId: textOrNull(from.modelId),
      // A draft of the earlier form had the film words in the text itself.
      prompt: withoutFilmWords(text(from.prompt)),
      negativePrompt: text(from.negativePrompt),
      filmWords: from.filmWords !== false,
      frames: from.frames === 81 || from.frames === 97 ? from.frames : EMPTY_VALUES.frames,
      takes: from.takes === null ? null : whole(from.takes, 1, RECIPE.maxTakes, 1),
      sizeId: from.sizeId === 'draft' ? 'draft' : 'final',
      seed: text(from.seed),
      firstFrame: frame(from.firstFrame),
      lastFrame: frame(from.lastFrame),
      refs: frames(from.refs).slice(0, RECIPE.maxRefs),
      rejects: REJECT_TAGS.flatMap(({ id }) => (list(from.rejects).includes(id) ? [id] : [])),
      rejectNote: text(from.rejectNote).slice(0, REJECT_NOTE_MAX),
      clip: keptClip(from.clip),
      seconds: whole(from.seconds, HAPPYWAN.durationSec.min, HAPPYWAN.durationSec.max, EMPTY_VALUES.seconds),
      resolution: isHappyWanResolution(from.resolution) ? from.resolution : EMPTY_VALUES.resolution,
      ratio: isHappyWanAspectRatio(from.ratio) ? from.ratio : EMPTY_VALUES.ratio,
      sound: from.sound !== false,
      source: from.source === 'pictures' ? 'pictures' : 'frames',
      pictures: list(from.pictures)
        .flatMap((entry) => {
          const picture = frame(entry);
          return picture ? [{ ...picture, kind: kindOf(entry) }] : [];
        })
        .slice(0, MAX_PICTURES),
      actors: from.source === 'pictures' ? list(from.actors).flatMap(castActor).slice(0, MAX_PICTURES) : [],
    },
  };
}
