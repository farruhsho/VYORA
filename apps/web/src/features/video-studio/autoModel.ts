/**
 * Which model the clip form starts with (docs/design/SIMPLE_UI.md, «Clip»): nobody has to choose one. Pure, so every step has
 * a plain unit test. A paid model may be the answer: the button names its price, and nothing is bought without the price
 * dialog.
 */
import { HAPPYWAN } from '@platform/contracts/dist/video-studio';
import { listPriceOf } from './cloud';
import { defaultModel, isMock, sellerRank, type ModelView } from './logic';

const isReady = (view: ModelView): boolean => view.available && (view.local || view.cloud);
const mayStart = (view: ModelView): boolean => !view.reasons.includes('model.reason.ownerOnly');

/** One second in the cheapest quality: the choice must not jump when a person changes the quality. */
const pricePerSecond = (view: ModelView, now: number): number =>
  listPriceOf(view.pricing, { resolution: HAPPYWAN.defaultResolution, seconds: 1, takes: 1 }, now) ??
  Number.POSITIVE_INFINITY;

function cheapestFirst(views: readonly ModelView[], now: number): ModelView[] {
  const price = new Map(views.map((view) => [view.modelId, pricePerSecond(view, now)]));
  return [...views].sort((a, b) => {
    const [first, second] = [price.get(a.modelId)!, price.get(b.modelId)!];
    return first === second ? sellerRank(a) - sellerRank(b) : first < second ? -1 : 1;
  });
}

/**
 * 1. the model this person used last on this computer, if it still works;
 * 2. the only ready one;
 * 3. the cheapest ready HappyWan;
 * 4. a ready free one, as the routing chooses;
 * 5. the cheapest HappyWan although it is not ready: the form then says «Подключите HappyWan» and where;
 * 6. a free one that only waits for ComfyUI, or a HappyWan that somebody else has to start.
 * Null when the list has nothing that this form can work with.
 */
export function autoModel(
  all: readonly ModelView[],
  lastUsedId: string | null,
  now = Date.now(),
): ModelView | null {
  const views = all.filter((view) => !isMock(view));
  const last = views.find((view) => view.modelId === lastUsedId);
  if (last?.available && (last.cloud || !last.paid)) return last;

  const ready = views.filter(isReady);
  if (ready.length === 1) return ready[0]!;
  const cloud = cheapestFirst(
    views.filter((view) => view.cloud),
    now,
  );
  return (
    cloud.find(isReady) ??
    (ready.length > 0 ? defaultModel(views) : null) ??
    cloud.find(mayStart) ??
    defaultModel(views) ??
    cloud[0] ??
    null
  );
}

/**
 * The model of the form: the one that was chosen by hand or came with a repeated take, as long as it can be used or only
 * waits for something the person can solve (ComfyUI, a key, a limit). A model whose files are gone gives way to the
 * automatic choice.
 */
export function modelOf(
  views: readonly ModelView[],
  chosenId: string | null,
  lastUsedId: string | null,
  now?: number,
): ModelView | null {
  const chosen = chosenId === null ? undefined : views.find((view) => view.modelId === chosenId);
  if (chosen && (chosen.available || chosen.cloud || chosen.group === 'local')) return chosen;
  return autoModel(views, lastUsedId, now);
}
