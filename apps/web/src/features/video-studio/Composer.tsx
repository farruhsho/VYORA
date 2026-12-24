'use client';

/**
 * «Снять клип» (docs/design/SIMPLE_UI.md, «Clip»): the one form that makes a take, used by the shot panel of the board and by
 * the page of its own. In sight are what happens in the shot, the actors, a photo, length, quality and the button with its
 * price; the rest stands under «Ещё настройки» (MoreSettings). The model is chosen by `autoModel` and can be changed on one
 * line. The text of the person stays as he typed it: the actors, the shots that the rules make of it (docs/design/ONE_PROMPT.md)
 * and the words of a reshoot join it in `clipRequest`, which is priced, saved, shown and started.
 *
 * Spending follows the two-step rule even at $0 (spend.ts). Sandbox jobs and picture jobs go through `ai.createJobs`; a shot's
 * video goes through `studio.generateShot`, which checks the gates G1 and G2 on the server.
 *
 * With HappyWan (D-045, spec 9.10) a dialog with the exact price asks before anything is bought. Of all reasons that stop a
 * take the most important one is shown, with a link to the screen that solves it.
 */
import type { AiJobItem, AiJobSummary, CharacterContinuity, Shot } from '@platform/contracts';
import { ApiError } from '@platform/contracts/dist/client';
import {
  PROMPT_SUFFIX,
  RECIPE,
  REJECT_TAGS,
  activePresets,
  applyPreset,
  findPreset,
  framesFromDuration,
  lintPrompt,
  removePresetGroup,
  type StudioFraming,
  type StudioMode,
} from '@platform/contracts/dist/video-studio';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { castOfShot } from '@/features/studio-actors/inPicture';
import { currentCast, splitActorLines } from '@/features/studio-actors/prompt';
import { actorsQuery, useActors } from '@/features/studio-actors/useActors';
import { useSession } from '@/lib/session/provider';
import { ActorsRow } from './ActorsRow';
import { api, keys } from './api';
import { modelOf } from './autoModel';
import { ChoiceChips } from './ChoiceChips';
import {
  askedAgain,
  clipOf,
  filmHowOf,
  filmedAs,
  isClipChanged,
  isClipFresh,
  isDivided,
  isUnread,
  isWorthDividing,
  withCards,
  withPlayer,
  withPlayersOf,
  withTextOfCards,
  withoutChanges,
  type Clip,
} from './clipPlan';
import { clipRequest, withRoles, type ClipRequest } from './clipRequest';
import {
  CLOUD_DEFAULTS,
  EXPLAINED_CODES,
  LIMITS,
  actorPartOf,
  cloudBlockers,
  cloudProblems,
  cloudSecondsOf,
  cloudValuesOf,
  isSmaller,
  listPriceOf,
  usesFrames,
  withSource,
  type CloudBlocker,
  type ServerReason,
} from './cloud';
import { CloudChips, type ComposerChange } from './CloudSections';
import { useCostQuestion } from './CostDialog';
import { NO_MODELS, type ChosenModels, type DraftStore } from './draft';
import { FixLink } from './FixLink';
import { useClipTools, useGpuStatus, useModelViews } from './hooks';
import { LintHints, type LintHint } from './LintHints';
import {
  AUTO_SHOT_MS,
  EMPTY_VALUES,
  composerErrors,
  etaOf,
  etaParts,
  generateBlockers,
  isMock,
  isOtherText,
  ownText,
  recipePromptOf,
  takesOf,
  typedOf,
  type ComposerValues,
  type FrameCount,
  type FrameRef,
  type GpuState,
  type ModelView,
} from './logic';
import { ModelRow, ModelSheet } from './ModelPicker';
import { useStudioI18n, type StudioKey } from './messages';
import { Disclosure, MoreSettings } from './MoreSettings';
import { PhotoArea } from './PhotoArea';
import { usePictureUploads } from './pictureUploads';
import { lastModelOf, lastQualityOf, rememberModel, rememberQuality } from './remembered';
import { ClipMessageLine, ShotCards, ShotLines } from './ShotCards';
import { putShot, saveInTurn } from './shotSaves';
import { AnswerLost, runTwoStep, type PendingStart, type RunAnswer } from './spend';
import { ChangedMeanwhile, NotSaved, spendErrorText } from './spendError';
import { useNow } from './TakeCard';

export type ComposerContext =
  | { kind: 'sandbox'; projectId: string }
  | {
      kind: 'shot';
      projectId: string;
      episodeId?: string;
      shot: Shot;
      /** SceneCharacter rows of the shot's scene. Without characters G2 passes. */
      cast?: readonly CharacterContinuity[];
    };

/** Values pushed in from outside, for example by «Повторить настройки». Applied once per `nonce`. */
export interface ComposerApply {
  nonce: number;
  values: Partial<ComposerValues>;
}

export interface ComposerSubmitted {
  outcome: 'STARTED' | 'PENDING_APPROVAL';
  jobs: AiJobSummary[];
  /** Seconds until the last take is done, from the estimate. */
  etaSec: number | null;
  mode: ComposerValues['mode'];
}

export interface ComposerProps {
  context: ComposerContext;
  onSubmitted?: (result: ComposerSubmitted) => void;
  apply?: ComposerApply;
  /** Image takes for «Из дублей-кадров». */
  imageTakes?: readonly FrameRef[];
  /** Milliseconds between autosaves in shot context. */
  autosaveMs?: number;
  /** Where the form is kept while this composer is gone. Without it the form ends with the composer. */
  draft?: DraftStore;
  /** True while a take is being started or a picture is on its way: the form must not be taken away then. */
  onBusy?: (busy: boolean) => void;
  /** Nothing can be shot now: the words can be read, and there is no button with a price. The screen around it says why. */
  locked?: boolean;
  /** «Снять сериал по сценарию», with the text of the form. */
  onScript?: (text: string) => void;
}

/** The API takes 20 000 characters, and the film words for the free model have to fit in as well. */
const PROMPT_MAX = 20_000 - PROMPT_SUFFIX.length - 1;
/** The counter appears only when the end is this near. */
const PROMPT_END = 2_000;
/** The text is read this long after the last key: it is divided into shots and priced then. */
const TYPED_MS = 600;
/** Nobody types so much with one key. */
const PASTED_CHARS = 40;
/** His wish belongs to the film that he saw. */
const NO_WISHES: Pick<ComposerValues, 'rejects' | 'rejectNote'> = { rejects: [], rejectNote: '' };
const FRAMINGS: readonly StudioFraming[] = ['CLOSE_UP', 'TALKING', 'MEDIUM', 'WIDE'];

function initialValues(context: ComposerContext): ComposerValues {
  if (context.kind === 'sandbox') return EMPTY_VALUES;
  const { shot } = context;
  const frames = shot.settings.durationSec
    ? framesFromDuration(shot.settings.durationSec, shot.settings.fps ?? RECIPE.fps)
    : RECIPE.defaultFrames;
  const frame = (kind: 'FIRST_FRAME' | 'LAST_FRAME'): FrameRef | null => {
    const ref = shot.references.find((entry) => entry.kind === kind);
    return ref
      ? { assetId: ref.asset.id, thumbnailUrl: ref.asset.thumbnailUrl, name: ref.asset.originalFilename }
      : null;
  };
  const draft = RECIPE.sizes.find((size) => size.id === 'draft')!;
  // Pictures of a HappyWan take of this shot, and the settings of it. The shot does not say which model made it.
  const stored = shot.references
    .filter(({ kind }) => kind !== 'FIRST_FRAME' && kind !== 'LAST_FRAME' && kind !== 'VOICE_SAMPLE')
    .map((ref) => ({
      assetId: ref.asset.id,
      thumbnailUrl: ref.asset.thumbnailUrl,
      name: ref.asset.originalFilename,
      kind: ref.kind,
    }));
  const { prompt, actors, pictures } = splitActorLines(shot.prompt ?? '', stored);
  const [firstFrame, lastFrame] = [frame('FIRST_FRAME'), frame('LAST_FRAME')];
  const source = stored.length > 0 && !firstFrame && !lastFrame ? 'pictures' : 'frames';
  return {
    ...EMPTY_VALUES,
    // The script says how long the shot is, until HappyWan has settings of its own for it.
    ...(shot.durationMs === AUTO_SHOT_MS ? {} : { seconds: cloudSecondsOf(shot.durationMs) }),
    ...cloudValuesOf(shot.settings),
    modelId: shot.selectedModelId,
    ...typedOf(prompt, shot.settings),
    negativePrompt: shot.negativePrompt ?? '',
    frames: frames === 81 || frames === 97 ? frames : 73,
    sizeId: shot.settings.resolution === `${draft.width}x${draft.height}` ? 'draft' : 'final',
    seed: shot.settings.seed !== undefined ? String(shot.settings.seed) : '',
    firstFrame,
    lastFrame,
    pictures,
    actors: source === 'pictures' ? actors : [],
    source,
  };
}

/** Nothing was made for it yet, so nobody has decided who plays. */
const isNewShot = (shot: Shot | null): boolean => shot?.status === 'DRAFT' || shot?.status === 'READY';

/**
 * The form of a shot that nobody has shot yet, or of a new clip, starts with the quality of the last take in the series: one
 * small take makes the whole film small. The script writes the cheapest quality into its shots, so that one is nobody's
 * choice, and any other one is. A shot that was shot smaller than the last take starts with it too: whoever shoots a
 * series again for viewers chooses 720p once, not in every shot. The price of it stands on the button.
 */
function openedValues(context: ComposerContext, userId: string | undefined): ComposerValues {
  const values = initialValues(context);
  const last = lastQualityOf(userId, context.projectId);
  if (!last) return values;
  const isUnshot = context.kind === 'sandbox' || isNewShot(context.shot);
  const takesLast = isUnshot
    ? values.resolution === CLOUD_DEFAULTS.resolution
    : isSmaller(values.resolution, last);
  return takesLast ? { ...values, resolution: last } : values;
}

/** What of the shot the form shows, as the server has it. */
const baseOf = (context: ComposerContext): string =>
  context.kind === 'sandbox'
    ? ''
    : JSON.stringify([
        context.shot.prompt,
        context.shot.negativePrompt,
        context.shot.settings,
        context.shot.references.map(({ kind, asset }) => [kind, asset.id]),
      ]);

const NO_BLOCKERS: readonly ServerReason[] = [];
/** These are solved in the list of models, so they get a button that opens it. */
const SOLVED_BY_MODEL: ReadonlySet<StudioKey> = new Set<StudioKey>([
  'generate.blocked.noModel',
  'generate.blocked.noFiles',
  'generate.blocked.paid',
]);

/**
 * «0,13 $»: the button rounds to cents, always up and always with «≈», so it never names less than the dialog, which has the
 * exact sum.
 */
export function roundPrice(
  micros: number,
  format: Pick<ReturnType<typeof useStudioI18n>['format'], 'number'>,
) {
  return format.number(Math.ceil(micros / 10_000) / 100, {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
  });
}

/** A refusal of the server, with the word of the text that it is about. */
function reasonOf(error: ApiError, message: string | null): ServerReason {
  return { code: error.code, message, ...(error.is('PROMPT_BLOCKED') ? { found: error.details } : {}) };
}

export function Composer({
  context,
  onSubmitted,
  apply,
  imageTakes = [],
  autosaveMs = 10_000,
  draft,
  onBusy,
  locked = false,
  onScript,
}: ComposerProps) {
  const { s, sKey, t, format } = useStudioI18n();
  const { me } = useSession();
  const toast = useToast();
  const client = useQueryClient();
  const reasonsId = useId();
  const base = baseOf(context);
  const [kept] = useState(() => {
    const found = draft?.read() ?? null;
    return found?.base === base ? found : null;
  });
  const [form, setForm] = useState<ComposerValues>(() => kept?.values ?? openedValues(context, me?.id));
  /** A form that nobody touched is never saved: opening a shot must not change it. A kept draft was touched. */
  const [opened, setOpened] = useState(kept ? null : form);
  /** The form as it was before another text came into it; `isWhole`: with other settings and pictures as well. */
  const [replaced, setReplaced] = useState<{ form: ComposerValues; isWhole: boolean } | null>(null);
  /** The text of the last clip that was ordered here. */
  const [ordered, setOrdered] = useState<string | null>(kept?.ordered ?? null);
  const [appliedNonce, setAppliedNonce] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // The answer of the last start call, tagged with the form and the GPU state it was given for. It counts only
  // while both are unchanged: an edit or ComfyUI coming back clears it, so it can never lock Generate for good.
  const [server, setServer] = useState<{
    blockers: ServerReason[];
    message: string | null;
    form: ComposerValues;
    gpu: GpuState;
    at: number;
  } | null>(null);
  const cost = useCostQuestion();
  const [chosen, setChosen] = useState<ChosenModels>(kept?.chosen ?? NO_MODELS);
  const [picking, setPicking] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  /** The text of the last key, until nothing was typed for a moment. */
  const [typed, setTyped] = useState<string | null>(null);
  const isTyping = typed !== null;
  /** The text came in one piece, so its cards are looked at next, not its words. */
  const [isPasted, setPasted] = useState(false);
  useEffect(() => {
    if (typed === null) return;
    const timer = setTimeout(() => setTyped(null), TYPED_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const textPart = useRef<HTMLElement>(null);
  const actorsRow = useRef<HTMLDivElement>(null);
  const uploads = usePictureUploads(context.projectId);
  const pending = useRef<PendingStart | null>(null);

  // Values from «Повторить настройки» and friends, applied once per nonce while rendering (no effect needed).
  if (apply && apply.nonce !== appliedNonce) {
    setAppliedNonce(apply.nonce);
    const { mode, modelId, firstFrame, source, prompt } = apply.values;
    if (prompt !== undefined) {
      // It comes from a finished take.
      setOrdered(prompt.trim());
      const isLost = ownText(form.prompt) !== '' && form.prompt.trim() !== prompt.trim();
      setReplaced(isLost ? { form, isWhole: true } : null);
    }
    setForm((now) => ({
      ...now,
      ...(mode && mode !== now.mode && modelId === undefined ? { modelId: chosen[mode].modelId } : {}),
      ...(firstFrame && !source ? { source: 'frames' as const, actors: [] } : {}),
      ...apply.values,
    }));
  }

  const shot = context.kind === 'shot' ? context.shot : null;
  const taskType = form.mode === 'IMAGE' ? 'IMAGE_GENERATION' : 'VIDEO_GENERATION';
  const { views, loading: modelsLoading } = useModelViews(taskType, context.projectId);
  // Read when the form opens: the choice must not move while somebody works in it.
  const lastUsed = useMemo(() => lastModelOf(me?.id, form.mode), [me?.id, form.mode]);
  const model: ModelView | null = useMemo(
    () => modelOf(views, form.modelId, lastUsed),
    [views, form.modelId, lastUsed],
  );
  /**
   * The model of a repeated take is gone, so another one stands in for it. It gets its usual number of takes: two free ones
   * must not come back as two paid ones.
   */
  const isModelGone = model !== null && form.modelId !== null && model.modelId !== form.modelId;
  /** HappyWan makes this take: a paid seller on the internet instead of our GPU. */
  const cloud = form.mode === 'VIDEO' && Boolean(model?.cloud);
  /** The actors of the series: a take gets the photos that they have now. */
  const { data: actorsNow, isPending: actorsPending } = useActors(cloud ? context.projectId : '');
  /** Whom the texts of this shot show, and who is only named there. */
  const written = ownText(form.prompt);
  const inText = useMemo(
    () => castOfShot({ description: shot?.description ?? '', prompt: written }, actorsNow ?? []),
    [shot?.description, written, actorsNow],
  );
  // The script says who is in the picture, so a shot without any take yet opens with them. After that the choice is the
  // person's.
  const [isCastFound, setCastFound] = useState(() => kept !== null || !isNewShot(shot));
  /** What the form fills in by itself. The person has not touched it by that. */
  let settled = form;
  if (!isCastFound && cloud && actorsNow) {
    setCastFound(true);
    const found = inText.inPicture.filter(({ mainReferences }) => mainReferences.length > 0);
    if (found.length > 0 && form.actors.length === 0 && form.pictures.length === 0 && !usesFrames(form)) {
      settled = { ...form, ...withSource(form, 'pictures'), actors: found };
    }
  }
  /** Chosen for this take and deleted from the series since: a take without the hero must not be bought by surprise. */
  const goneActors = actorsNow
    ? form.actors.filter((one) => currentCast([one], actorsNow).length === 0).map(({ name }) => name)
    : [];
  const values = useMemo(() => {
    const now = isModelGone ? { ...form, modelId: null, takes: null } : form;
    return now.actors.length === 0 || !actorsNow
      ? now
      : { ...now, actors: currentCast(now.actors, actorsNow) };
  }, [form, isModelGone, actorsNow]);
  /** Heroes whom the text names and nobody has chosen: a video that starts with a photo cannot have them anyway. */
  const unchosen = usesFrames(values)
    ? []
    : [...inText.inPicture, ...inText.maybe]
        .filter((one) => !values.actors.some(({ id }) => id === one.id))
        .map(({ name }) => name);
  const change: ComposerChange = (update) =>
    setForm((form) => {
      const now = isModelGone ? { ...form, modelId: null, takes: null } : form;
      return { ...now, ...(typeof update === 'function' ? update(now) : update) };
    });
  const storedAsCloud = shot !== null && cloudValuesOf(shot.settings) !== null;
  /**
   * Which kind of video settings the autosave writes: a shot that was made with HappyWan keeps its seconds and pictures while
   * only its text is edited, until another model is chosen. In picture mode the kind of its video mode stays.
   */
  const savedAsCloud =
    values.mode === 'VIDEO'
      ? cloud || (storedAsCloud && values.modelId === shot.selectedModelId)
      : chosen.VIDEO.cloud;
  const setMode = (mode: StudioMode) => {
    if (mode === values.mode) return;
    setChosen({ ...chosen, [values.mode]: { modelId: values.modelId, cloud: savedAsCloud } });
    change({ mode, modelId: chosen[mode].modelId });
  };
  const takes = takesOf(values, cloud);
  const chooseModel = (view: ModelView) => {
    rememberModel(me?.id, values.mode, view.modelId);
    // The usual number of takes of the other kind: every take of a paid model costs money.
    change({ modelId: view.modelId, ...(view.cloud !== cloud ? { takes: null } : {}) });
  };
  // ---- the shots of his text and the request (docs/design/ONE_PROMPT.md 1) -------------------------------

  /** Null while the text needs no rules, and when they cannot be loaded: then a new text is filmed without cards. */
  const needsTools = (cloud || savedAsCloud) && isWorthDividing(form.prompt);
  const { tools, isLoading: areToolsLoading, retry: loadToolsAgain } = useClipTools(needsTools);
  /** Saved or sold now, a shot would lose the cards that it has: nobody can read them. */
  const isUnreadable = needsTools && tools === null && isUnread(form);
  /** Sold now, his text would go out without the cards that come in a moment. */
  const waitsForCards = isUnreadable || (areToolsLoading && cloud);
  const isShot = shot !== null;
  /** The cards are older than the text or the photo. */
  const isStale = cloud && tools !== null && !isClipFresh(form);
  if (isStale && !isTyping) settled = { ...settled, clip: clipOf(settled, tools, isShot) };
  // Who is taken out of the take is asked for again when he comes back.
  if (cloud && tools && isDivided(settled.clip)) {
    // A renamed actor is known under both names.
    const names = [...settled.actors, ...values.actors].map(({ name }) => name);
    const clip = withPlayersOf(settled.clip, names, tools);
    if (clip !== settled.clip) settled = { ...settled, clip };
  }
  if (settled !== form) {
    setForm(settled);
    if (form === opened) setOpened(settled);
  }
  const requestOf = (forValues: ComposerValues) => clipRequest(forValues, tools, { cloud, isShot });
  const request: ClipRequest = useMemo(() => {
    const kind = { cloud, isShot };
    if (!isStale) return clipRequest(values, tools, kind);
    // Until the new cards are there the old ones stand on the screen, or his text when there are none yet.
    const old = withTextOfCards(values);
    return clipRequest(old ?? values, old && tools, kind);
  }, [values, tools, cloud, isShot, isStale]);
  const { clip } = request;
  const film = clip && filmHowOf(clip);
  const cards = tools && clip?.plan && film ? { tools, plan: clip.plan, how: film } : null;
  const changeClip = (update: (clip: Clip) => Clip) => {
    if (clip) change({ clip: update(clip) });
  };

  const gpu = useGpuStatus();
  // A failure seen before the GPU state settled takes the first settled state (render-time update, like `apply`).
  if (server && server.gpu === 'unknown' && gpu.state !== 'unknown') setServer({ ...server, gpu: gpu.state });
  const live =
    server && server.form === form && (server.gpu === gpu.state || gpu.state === 'unknown') ? server : null;
  const serverMessage = live?.message ?? null;

  const cast = context.kind === 'shot' ? (context.cast ?? []) : [];
  const unlockedCast = cast.filter((member) => member.identityVersionId === null).map((m) => m.characterName);
  const framing =
    shot?.framing && (FRAMINGS as readonly string[]).includes(shot.framing)
      ? (shot.framing as StudioFraming)
      : null;
  const problems = cloud ? cloudProblems(request.input, values.negativePrompt) : [];
  // The hints of the local recipe (cfg 1, particles, frame counts) were measured on local models only.
  const found: readonly LintHint[] = cloud
    ? problems.filter(({ severity }) => severity === 'warn')
    : lintPrompt({
        prompt: recipePromptOf(values),
        negativePrompt: values.negativePrompt,
        mode: values.mode,
        framing,
        hasFirstFrame: values.firstFrame !== null,
        cfg: RECIPE.cfg,
        frames: values.mode === 'VIDEO' ? values.frames : null,
      });
  // Nothing to say about a text that is not there yet.
  const promptEmpty = ownText(values.prompt) === '';
  const lint = promptEmpty ? [] : found;
  /** One line about the text at a time: the message of the cards, a hint, the missing photo. */
  const isAsked = request.message !== null && request.message !== 'no-photo';
  /** The rest of the hints stands under «Ещё настройки». */
  const inSight = isAsked ? 0 : 1;
  const message = isAsked || lint.length === 0 ? request.message : null;
  /** What the new take will do better, in his language. The model gets it in English, with his own words as they are. */
  const wishes = [
    ...REJECT_TAGS.flatMap(({ id, labelKey }) =>
      id !== 'other' && values.rejects.includes(id) ? [sKey(labelKey)] : [],
    ),
    values.rejectNote.trim(),
  ].filter(Boolean);
  const errors = composerErrors(values);
  /** The lines about the actors go in front of the text and need room as well. */
  const promptMax = PROMPT_MAX - (cloud ? actorPartOf(values).lines.length : 0);

  // ---- the request ----------------------------------------------------------------------------------

  const target = useMemo(
    () =>
      context.kind === 'sandbox'
        ? { projectId: context.projectId }
        : {
            projectId: context.projectId,
            ...(context.episodeId ? { episodeId: context.episodeId } : {}),
            sceneId: context.shot.sceneId,
            shotId: context.shot.id,
          },
    [context],
  );

  /** One body for the price on the button, the question about the price and the start. */
  const bodyOf = ({ input }: ClipRequest): { items: AiJobItem[] } => ({
    items: [
      {
        taskType,
        target,
        input,
        // The model that the form names, also when nobody chose it by hand.
        ...(model ? { modelId: model.modelId } : {}),
        qualityStage: 'DRAFT',
      },
    ],
  });

  const blockersOf = (
    answers: readonly ServerReason[],
    budgets: Parameters<typeof cloudBlockers>[0]['budgets'],
  ): CloudBlocker[] => [
    ...(cloud
      ? cloudBlockers({
          seller: model!.seller ?? model!.name,
          reasons: model!.reasons,
          unlockedCast,
          promptEmpty,
          problems,
          server: answers,
          budgets,
          usd: format.usd,
        })
      : generateBlockers({
          model,
          gpu: gpu.state,
          unlockedCast,
          serverCodes: answers.map(({ code }) => code),
          promptEmpty,
          recipeErrors: errors,
          modelsLoading,
        })),
    // A take that starts now would be made, and paid for, without the picture that is on the screen.
    ...(uploads.busy ? [{ key: 'generate.blocked.pictureLoading' as const }] : []),
  ];
  const localBlockers = blockersOf([], []);
  const estimateBody = bodyOf(request);
  /** The price and the ETA on the button. It starts nothing (BR-1202). */
  const estimate = useQuery({
    // The GPU state is part of the key: a failed estimate is asked again once ComfyUI is back. A paid seller needs no GPU.
    queryKey: [...keys.estimate(estimateBody), model?.modelId, cloud ? 'cloud' : gpu.state],
    queryFn: ({ signal }) => api.ai.createEstimate({ body: estimateBody }, { signal }),
    enabled:
      !isTyping &&
      !isStale &&
      !waitsForCards &&
      !request.isStopped &&
      localBlockers.length === 0 &&
      model !== null &&
      model.available,
    // The limits change in another tab and the price can change by itself, so a paid price is asked again.
    staleTime: cloud ? 0 : 60_000,
    refetchInterval: cloud ? 60_000 : false,
    retry: false,
    placeholderData: (before, query) => (query?.queryKey.includes(model?.modelId) ? before : undefined),
  });
  /** The answer is for exactly this request. Only then its price counts. */
  const isPriced = !estimate.isPlaceholderData && !isStale;
  /** What stopped the last request stays in sight until the answer for this one is there. */
  const answer = isPriced || isTyping || isStale || estimate.isFetching ? estimate.data : undefined;
  // A newer estimate knows better than the last start call: the key or the limit may be there by now.
  const startAnswers =
    cloud && live && estimate.dataUpdatedAt > live.at ? [] : (live?.blockers ?? NO_BLOCKERS);
  const blockers = blockersOf(
    [
      ...startAnswers,
      ...(answer?.blockers ?? NO_BLOCKERS),
      ...(estimate.error instanceof ApiError ? [reasonOf(estimate.error, null)] : []),
    ],
    answer?.budgets ?? [],
  );
  const etaSec = etaOf(answer);
  const eta = etaParts(etaSec);
  const etaText =
    eta.unit === 'sec'
      ? s('generate.etaSec', { n: eta.value })
      : eta.unit === 'min'
        ? s('generate.etaMin', { n: eta.value })
        : s('generate.etaUnknown');
  const total = isPriced ? answer?.totalMicrosUsd : undefined;
  const clockNow = useNow(cloud, 60_000);
  // The price of the server, and until it answers the same sum from the price list. Null: no price is known, or the cards of
  // this text are not there yet.
  const cloudPrice =
    cloud && !isStale && !waitsForCards
      ? total || listPriceOf(model?.pricing, { ...values, seconds: request.seconds, takes }, clockNow)
      : null;
  const generateLabel = cloud
    ? // Without a text there is nothing to buy yet.
      cloudPrice === null || promptEmpty
      ? s('generate.noPrice')
      : s('generate.cloud', { n: takes, price: roundPrice(cloudPrice, format) })
    : model?.local
      ? s(values.mode === 'IMAGE' ? 'generate.image' : 'generate.video', {
          n: takes,
          price: total ? format.usdMicros(total) : s('generate.free'),
          eta: etaText,
        })
      : // Without a model nobody knows whether it is free.
        s('generate.noPrice');
  const leftIn = (scope: string): number | null =>
    (isPriced ? answer?.budgets : undefined)?.find((budget) => budget.scope === scope)
      ?.remainingAfterMicrosUsd ?? null;
  const [dayLeft, monthLeft] = [leftIn(LIMITS.day), leftIn(LIMITS.month)];

  // ---- autosave of the shot (spec 3.1(9)) ------------------------------------------------------------

  const latest = useRef({ form, values });
  const lastSaved = useRef<string | null>(null);
  const cameraSaved = useRef<string | null>(shot?.cameraMovement ?? null);
  useEffect(() => {
    latest.current = { form, values };
  }, [form, values]);
  useEffect(() => {
    if (form !== opened) draft?.write({ values, chosen, base, ordered });
  }, [draft, form, opened, values, chosen, base, ordered]);
  const occupied = submitting || uploads.busy;
  useEffect(() => {
    if (!occupied || !onBusy) return;
    onBusy(true);
    return () => onBusy(false);
  }, [occupied, onBusy]);

  const shotPayload = (forValues: ComposerValues, forCloud: boolean) => {
    const { prompt, settings, references } = clipRequest({ ...forValues, mode: 'VIDEO' }, tools, {
      cloud: forCloud,
      isShot: true,
    }).input;
    return {
      prompt,
      negativePrompt: forValues.negativePrompt.trim() || null,
      settings,
      references,
    };
  };

  /** The other screens and a form opened later start from this shot, and the kept draft now belongs to it. */
  const shotSaved = (saved: Shot) => {
    if (context.kind !== 'shot') return;
    putShot(client, saved);
    const draftNow = draft?.read();
    if (draftNow?.base === base) draft?.write({ ...draftNow, base: baseOf({ ...context, shot: saved }) });
  };
  /** `always`: also when this page has saved the same before. Another tab may have written the shot since. */
  const saveShot = async (
    forValues: ComposerValues,
    forCloud: boolean,
    { always = false } = {},
  ): Promise<boolean> => {
    if (!shot || ownText(forValues.prompt) === '') return true;
    const payload = shotPayload(forValues, forCloud);
    const snapshot = JSON.stringify(payload);
    const camera = activePresets(forValues.prompt).camera;
    const cameraRu = camera && camera !== 'custom' ? (findPreset(camera)?.cameraMovementRu ?? null) : null;
    const params = { shotId: shot.id };
    try {
      await saveInTurn(shot.id, async () => {
        if (always || snapshot !== lastSaved.current) {
          shotSaved(await api.studio.setShotPrompt({ params, body: payload }));
          lastSaved.current = snapshot;
        }
        if (cameraRu && cameraRu !== cameraSaved.current) {
          shotSaved(await api.studio.updateShot({ params, body: { cameraMovement: cameraRu } }));
          cameraSaved.current = cameraRu;
        }
      });
      setSavedAt(new Date().toISOString());
      setSaveFailed(false);
      return true;
    } catch {
      setSaveFailed(true);
      return false;
    }
  };
  // Which settings belong to the shot is known only when the list of models is there, and its text only with the cards.
  const autosave = async () => {
    if (!modelsLoading && !isUnreadable && latest.current.form !== opened) {
      await saveShot(latest.current.values, savedAsCloud);
    }
  };
  const autosaveRef = useRef(autosave);
  const submittingRef = useRef(submitting);
  useEffect(() => {
    autosaveRef.current = autosave;
    submittingRef.current = submitting;
  });

  useEffect(() => {
    if (context.kind !== 'shot') return;
    // With the text exactly as the server has it: the free model takes its words from the stored shot, so a text without them
    // is saved once more before such a take.
    lastSaved.current = JSON.stringify({
      ...shotPayload(initialValues(context), storedAsCloud),
      prompt: context.shot.prompt ?? '',
    });
    const timer = setInterval(() => {
      // While a take is being priced, confirmed and started the server has to keep the shot that the question names.
      if (!submittingRef.current) void autosaveRef.current();
    }, autosaveMs);
    return () => {
      clearInterval(timer);
      // The form has links to other pages, for example to the actors: the last words must not stay behind.
      void autosaveRef.current();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one timer per shot
  }, [context.kind, shot?.id, autosaveMs]);

  // ---- generate ---------------------------------------------------------------------------------------

  /** The script chooses who plays as soon as the actors are there. Before that nobody can know what is bought. */
  const waitsForCast = !isCastFound && cloud && actorsPending;
  const isWaiting = waitsForCast || waitsForCards;

  /** The photos as the series has them at this moment. The page may have read them minutes ago. */
  const withPhotosOfNow = async (chosen: ComposerValues): Promise<ComposerValues> => {
    if (!cloud || chosen.actors.length === 0) return chosen;
    const now = await client.fetchQuery({ ...actorsQuery(context.projectId), staleTime: 0 });
    const fresh = { ...chosen, actors: currentCast(chosen.actors, now) };
    // Somebody is gone, has no photo any more or another name: the person has to see that before the price.
    if (actorPartOf(fresh).shown.join() !== actorPartOf(chosen).shown.join()) throw new ChangedMeanwhile();
    return fresh;
  };

  const generate = async () => {
    if (locked || submitting || isStopped || blockers.length > 0 || !model || isWaiting) return;
    // Pressed before the cards of the last words were there: they come now, and the price is asked for exactly them.
    const pressed = isStale ? { ...values, clip: clipOf(values, tools, isShot) } : values;
    if (isStale) {
      change({ clip: pressed.clip });
      setTyped(null);
      if (requestOf(pressed).isStopped) return;
    }
    setSubmitting(true);
    setServer(null);
    const failed = (answers: ServerReason[], message: string | null) => {
      // For HappyWan the known reasons have a line and a link of their own, so only the others need the server's words.
      const own = cloud && answers.some(({ code }) => EXPLAINED_CODES.has(code));
      setServer({
        blockers: answers,
        message: own ? null : message,
        // It stays until the next change of the form, whatever was typed or read again on the way here.
        form: latest.current.form,
        gpu: gpu.state,
        at: Date.now(),
      });
      // The price or a limit may be another one now.
      if (cloud) void client.invalidateQueries({ queryKey: keys.all });
    };
    try {
      const snapshot = await withPhotosOfNow(pressed);
      const asked = requestOf(snapshot);
      const body = bodyOf(asked);
      /** The server makes a video from the stored shot. What this page saved last is not asked: it may be wrong by now. */
      const store = async () => {
        const forCloud = snapshot.mode === 'VIDEO' ? cloud : savedAsCloud;
        if (shot && !(await saveShot(snapshot, forCloud, { always: true }))) throw new NotSaved();
      };
      await store();
      const call = async ({
        estimateToken,
        idempotencyKey,
      }: {
        estimateToken?: string;
        idempotencyKey: string;
      }) => {
        const token = estimateToken ? { estimateToken } : {};
        if (shot && snapshot.mode === 'VIDEO') {
          return (await api.studio.generateShot({
            params: { shotId: shot.id },
            body: {
              takes,
              modelId: model.modelId,
              ...(asked.instruction ? { instruction: asked.instruction } : {}),
              ...token,
            },
            idempotencyKey,
          })) as RunAnswer;
        }
        return (await api.ai.createJobs({
          body: { ...body, ...token },
          idempotencyKey,
        })) as RunAnswer;
      };
      const result = await runTwoStep(call, {
        pending,
        confirm: async (forEstimate) => {
          const { shown } = actorPartOf(snapshot);
          const askedFilm = asked.clip && filmHowOf(asked.clip);
          const isConfirmed = await cost.ask({
            estimate: forEstimate,
            ...(cloud ? { modelName: model.name, sound: snapshot.sound, unchosen } : {}),
            ...(wishes.length > 0 ? { wishes: wishes.join('; ') } : {}),
            ...(askedFilm && asked.clip?.plan && tools
              ? { shots: <ShotLines plan={asked.clip.plan} how={askedFilm} tools={tools} /> }
              : {}),
            // A clip on its own can do without people. In a series the person has to know that nobody plays.
            ...(cloud && (shot || shown.length > 0) ? { actors: withRoles(shown, asked.cast?.roles) } : {}),
          });
          // Another tab may have written the shot while the question stood there. With the shot of the question in its place
          // again, the server starts exactly that one, or nothing when the price was for something else.
          if (isConfirmed && snapshot.mode === 'VIDEO') await store();
          return isConfirmed;
        },
      });
      if (result.kind === 'blocked') {
        failed(
          result.estimate.blockers,
          result.estimate.blockers.map((blocker) => blocker.message).join('; ') || null,
        );
        return;
      }
      if (result.kind === 'declined') return;
      rememberModel(me?.id, snapshot.mode, model.modelId);
      if (cloud) rememberQuality(me?.id, context.projectId, snapshot.resolution);
      toast.show({
        variant: 'success',
        message:
          result.outcome === 'PENDING_APPROVAL'
            ? s('generate.pendingApproval')
            : s('generate.started', { n: result.jobs.length }),
      });
      if (wishes.length > 0) change(NO_WISHES);
      setOrdered(snapshot.prompt.trim());
      setReplaced(null);
      void client.invalidateQueries({ queryKey: keys.all });
      onSubmitted?.({
        outcome: result.outcome,
        jobs: result.jobs,
        etaSec: etaOf(result.estimate) ?? etaSec,
        mode: snapshot.mode,
      });
    } catch (error) {
      const message = spendErrorText({ s, t }, error);
      failed(error instanceof ApiError ? [reasonOf(error, message)] : [], message);
      // The takes may have started all the same: the list shows them.
      if (error instanceof AnswerLost) void client.invalidateQueries({ queryKey: keys.all });
    } finally {
      setSubmitting(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void generate();
    }
  };

  // ---- presets ----------------------------------------------------------------------------------------

  const togglePreset = (id: string) => {
    const preset = findPreset(id);
    if (!preset) return;
    change((now) => {
      const on = activePresets(now.prompt)[preset.group] === preset.id;
      if (on) return { prompt: removePresetGroup(now.prompt, preset.group) };
      return {
        prompt: applyPreset(now.prompt, preset, now.mode),
        ...(preset.sets?.frames ? { frames: preset.sets.frames } : {}),
      };
    });
  };

  // ---- what is shown ----------------------------------------------------------------------------------

  const filmAs = (how: Clip['how']) => changeClip((now) => filmedAs(now, how));
  const toText = () => textPart.current?.querySelector('textarea')?.focus();
  const typeText = (prompt: string) => {
    const isOther = isOtherText(form.prompt, prompt);
    change({ prompt, ...(isOther ? NO_WISHES : {}) });
    setTyped(prompt);
    // A word that he deletes by hand is no text to bring back.
    setReplaced(isOther && form.prompt.trim().length > PASTED_CHARS ? { form, isWhole: false } : null);
    setPasted(prompt.length - values.prompt.length > PASTED_CHARS);
  };
  /** The text goes, and one press brings it back with its cards. What had to be better in the last take goes with it. */
  const replaceText = (prompt: string) => {
    typeText(prompt);
    change({ prompt, ...NO_WISHES });
    if (!promptEmpty) setReplaced({ form, isWhole: false });
  };
  /**
   * The next clip: its text is pasted into the field where the last one still stands. Without this it would land in the
   * middle of the old words. A short piece, or a paste over marked words, is an edit of the old text.
   */
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const { selectionStart, selectionEnd } = event.currentTarget;
    const pasted = event.clipboardData.getData('text/plain').slice(0, promptMax);
    if (promptEmpty || form.prompt.trim() !== ordered) return;
    if (selectionStart !== selectionEnd || pasted.trim().length <= PASTED_CHARS) return;
    event.preventDefault();
    replaceText(pasted);
  };
  const clearText = () => {
    replaceText('');
    setTyped(null);
    toText();
  };
  const bringBack = () => {
    if (!replaced) return;
    const { prompt, clip, rejects, rejectNote } = replaced.form;
    // A photo, an actor or a length that he has chosen since then stays, unless they came with the other text.
    if (replaced.isWhole) setForm(replaced.form);
    else change({ prompt, clip, rejects, rejectNote });
    setReplaced(null);
    setTyped(null);
    toText();
  };
  /** The question stands above the actors, often out of sight. */
  const isQuestionNext = useRef(false);
  const askRole = (actor: string) => {
    if (!tools) return;
    isQuestionNext.current = true;
    changeClip((now) => askedAgain(now, actor, tools));
  };
  useEffect(() => {
    if (!isQuestionNext.current) return;
    isQuestionNext.current = false;
    textPart.current?.parentElement?.querySelector<HTMLElement>('[data-message="who-plays"] button')?.focus();
  });
  const toActors = () => actorsRow.current?.querySelector<HTMLElement>('button, a')?.focus();

  const kind = cloud ? 'cloud' : model?.local ? 'recipe' : null;
  const video = values.mode === 'VIDEO';
  /** The message of the cards says what to do first. */
  const isStopped = request.isStopped && !isStale;
  const blocker = isStopped ? undefined : blockers[0];
  /** The empty field with its example says that a text is missing. */
  const reason = blocker?.key === 'generate.blocked.prompt' ? undefined : blocker;
  const summary = [
    ...(model && !cloud ? [model.name] : []),
    ...(cloud && values.ratio !== EMPTY_VALUES.ratio && !usesFrames(values) ? [values.ratio] : []),
    ...(cloud && !values.sound ? [s('more.noSound')] : []),
    ...(video && values.lastFrame && (!cloud || values.source === 'frames') ? [s('more.lastFrame')] : []),
  ].join(' · ');

  return (
    <>
      <fieldset
        disabled={locked}
        className={clsx('h-full min-w-0', locked && 'opacity-60')}
        data-testid="studio-composer"
      >
        <div className="flex h-full min-h-0 flex-col" onKeyDown={onKeyDown}>
          {/* The columns may be narrower than their words: a long name of a model is cut, it does not widen the panel. */}
          <div className="grid flex-1 grid-cols-[minmax(0,1fr)] content-start gap-6 overflow-y-auto p-4">
            <section ref={textPart} className="grid gap-2">
              <FormField
                label={s(video ? 'prompt.title' : 'prompt.titleImage')}
                {...(promptEmpty
                  ? {}
                  : {
                      action: (
                        <Button
                          size="sm"
                          variant="ghost"
                          iconStart={X}
                          label={s('prompt.clear')}
                          onClick={clearText}
                          testId="studio-prompt-clear"
                        />
                      ),
                    })}
                {...(values.prompt.length > promptMax - PROMPT_END
                  ? { counter: { current: values.prompt.length, max: promptMax } }
                  : {})}
              >
                <Input
                  multiline
                  value={values.prompt}
                  onChange={typeText}
                  onPaste={onPaste}
                  // The cards have to be seen before anything is paid.
                  short={cards !== null || isPasted}
                  placeholder={s(video ? 'prompt.placeholder' : 'prompt.placeholderImage')}
                  maxLength={promptMax}
                  testId="studio-prompt"
                />
              </FormField>
              {replaced && (
                <Button
                  size="sm"
                  variant="link"
                  label={s('prompt.back')}
                  onClick={bringBack}
                  testId="studio-prompt-back"
                />
              )}
              {wishes.length > 0 && (
                <p
                  className="flex flex-wrap items-center gap-2 text-caption text-fg-muted"
                  data-testid="studio-instruction"
                >
                  <span dir="auto">{s('prompt.instruction', { text: wishes.join('; ') })}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    label={s('prompt.clearInstruction')}
                    onClick={() => change(NO_WISHES)}
                  />
                </p>
              )}
              <LintHints hints={lint.slice(0, inSight)} onFix={togglePreset} testId="studio-lint" />
              {!film && message && (
                <ClipMessageLine
                  message={message}
                  minor={request.minor}
                  {...(onScript ? { onScript: () => onScript(ownText(form.prompt)) } : {})}
                  onAnyway={() => {
                    filmAs('single');
                    // As long as the script says, up to the longest clip.
                    const seconds = tools?.secondsOfScript(form.prompt) ?? 0;
                    if (seconds > 0) change({ seconds: cloudSecondsOf(seconds * 1000) });
                    // The pressed button goes away with its line.
                    toText();
                  }}
                />
              )}
              {loadToolsAgain && (
                <p
                  role="alert"
                  className="flex flex-wrap items-center gap-2 text-body-sm text-fg-muted"
                  data-testid="studio-shots-failed"
                >
                  {s('onePrompt.failed')}
                  <Button
                    variant="secondary"
                    label={s('onePrompt.press.again')}
                    onClick={loadToolsAgain}
                    testId="studio-shots-again"
                  />
                </p>
              )}
            </section>

            {cards && clip && (
              <ShotCards
                {...cards}
                message={message}
                minor={request.minor}
                cast={request.cast}
                isStale={isStale}
                isDisabled={submitting}
                onChange={(plan) => changeClip((now) => withCards(now, plan, cards.tools))}
                onHow={filmAs}
                {...(isClipChanged(clip)
                  ? { onUndo: () => changeClip((now) => withoutChanges(now, cards.tools)) }
                  : {})}
                onPlays={(actor, name) => changeClip((now) => withPlayer(now, actor, name, cards.tools))}
                onActors={toActors}
              />
            )}

            {video && (kind !== null || modelsLoading) && (
              <div ref={actorsRow}>
                <ActorsRow
                  projectId={context.projectId}
                  values={values}
                  onChange={change}
                  cloud={kind === null ? null : cloud}
                  gone={goneActors}
                  // The message about the photo says the same.
                  unchosen={message === 'no-photo' ? [] : unchosen}
                  roles={request.cast?.roles ?? []}
                  onAskRole={askRole}
                />
              </div>
            )}

            <PhotoArea values={values} onChange={change} cloud={cloud} uploads={uploads} />

            {cloud && <CloudChips values={values} onChange={change} hasLength={!film} />}
            {kind === 'recipe' && video && (
              <>
                <ChoiceChips
                  legend={s('params.duration')}
                  value={String(values.frames)}
                  onChange={(value) => change({ frames: Number(value) as FrameCount })}
                  options={RECIPE.frameOptions.map((option) => ({
                    value: String(option.frames),
                    label: sKey(option.labelKey),
                    testId: `studio-frames-${option.frames}`,
                  }))}
                />
                <ChoiceChips
                  legend={s('params.size')}
                  value={values.sizeId}
                  onChange={(value) => change({ sizeId: value === 'draft' ? 'draft' : 'final' })}
                  options={RECIPE.sizes
                    .filter((size) => size.id !== 'key')
                    .map((size) => ({ value: size.id, label: sKey(size.labelKey) }))}
                />
              </>
            )}

            <Disclosure name="more" label={s('more.title')} summary={summary} testId="studio-more">
              <MoreSettings
                model={
                  <ModelRow
                    value={model}
                    loading={modelsLoading}
                    hasModels={views.some((view) => !isMock(view))}
                    onOpen={() => setPicking(true)}
                  />
                }
                values={{ ...values, takes }}
                onChange={change}
                onMode={setMode}
                kind={kind}
                lastFrame={model?.lastFrame === true}
                uploads={uploads}
                imageTakes={imageTakes}
                cast={cast}
                hints={lint.slice(inSight)}
                onPreset={togglePreset}
                how={clip?.plan ? clip.how : null}
                onHow={filmAs}
                sent={{
                  sent: request.sent,
                  changed: cards ? cards.tools.changesIn(cards.plan, cards.how) : [],
                }}
                left={
                  cloud && blockers.length === 0 && dayLeft !== null && monthLeft !== null
                    ? {
                        day: format.usdCents(dayLeft, Math.floor),
                        month: format.usdCents(monthLeft, Math.floor),
                      }
                    : null
                }
              />
            </Disclosure>
          </div>

          {!locked && (
            <footer
              className="sticky bottom-[calc(-1*var(--sheet-end,0px))] z-(--vy-z-sticky) mb-[calc(-1*var(--sheet-end,0px))] grid gap-2 border-t border-line-subtle bg-surface-raised p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
              data-price-bar
            >
              <Button
                variant="primary"
                size="lg"
                fullWidth
                label={generateLabel}
                loading={submitting}
                // Nothing can start before the list of models is there, and then the button names the price.
                disabled={isStopped || blocker !== undefined || model === null || isWaiting}
                describedBy={reason ? `${reasonsId}-blocker` : undefined}
                onClick={() => void generate()}
                testId="studio-generate"
              />
              {/* One reason at a time, the most important first: when it is solved, the next one comes. */}
              <div aria-live="polite" className="empty:hidden">
                {reason && (
                  <div
                    className={clsx(
                      'flex flex-wrap items-center gap-2 text-caption',
                      // Nothing is wrong, it is a moment to wait.
                      reason.key === 'generate.blocked.pictureLoading' ? 'text-fg-muted' : 'text-danger',
                    )}
                    data-testid="studio-generate-blockers"
                  >
                    <span
                      id={`${reasonsId}-blocker`}
                      dir={reason.key === 'generate.blocked.server' ? 'auto' : undefined}
                    >
                      {s(reason.key, reason.values)}
                    </span>
                    {reason.fix && <FixLink fix={reason.fix} button />}
                    {SOLVED_BY_MODEL.has(reason.key) && (
                      <Button
                        variant="secondary"
                        size="sm"
                        label={s('model.openList')}
                        onClick={() => setPicking(true)}
                        testId="studio-choose-model"
                      />
                    )}
                    {reason.key === 'generate.blocked.comfyDown' && gpu.recheck && (
                      <Button
                        variant="secondary"
                        size="sm"
                        label={s('provider.test')}
                        loading={gpu.checking}
                        onClick={gpu.recheck}
                        testId="studio-generate-recheck"
                      />
                    )}
                  </div>
                )}
              </div>
              {!blocker && serverMessage && (
                <p
                  role="alert"
                  className="text-caption text-danger"
                  data-testid="studio-generate-error"
                  dir="auto"
                >
                  {serverMessage}
                </p>
              )}
              {context.kind === 'shot' && (
                <p
                  className="text-end text-caption text-fg-subtle empty:hidden"
                  data-testid="studio-saved"
                  aria-live="polite"
                >
                  {saveFailed
                    ? s('generate.saveFailed')
                    : savedAt
                      ? s('generate.saved', { time: format.date(savedAt, 'time') })
                      : ''}
                </p>
              )}
            </footer>
          )}
        </div>
      </fieldset>
      {cost.dialog}
      <ModelSheet
        taskType={taskType}
        projectId={context.projectId}
        value={model}
        open={picking}
        onClose={() => setPicking(false)}
        onChange={chooseModel}
      />
    </>
  );
}
