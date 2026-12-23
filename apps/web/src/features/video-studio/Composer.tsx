'use client';

/**
 * «Снять клип» (docs/design/SIMPLE_UI.md, «Clip»): the one form that makes a take, used by the shot panel of the board and by
 * the page of its own. In sight are what happens in the shot, the actors, a photo, length, quality and the button with its
 * price; the rest stands under «Ещё настройки» (MoreSettings). The model is chosen by `autoModel` and can be changed on one
 * line. The actors never touch the text of the person: their lines and photos join it when a take is priced, saved or started.
 *
 * Spending follows the two-step rule even at $0 (spend.ts). Sandbox jobs and Кадр jobs go through `ai.createJobs`; a shot's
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
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { actorsNamedIn, currentCast, splitActorLines } from '@/features/studio-actors/prompt';
import { useActors } from '@/features/studio-actors/useActors';
import { useSession } from '@/lib/session/provider';
import { ActorsRow } from './ActorsRow';
import { api, keys } from './api';
import { modelOf } from './autoModel';
import { ChoiceChips } from './ChoiceChips';
import {
  EXPLAINED_CODES,
  LIMITS,
  actorPartOf,
  cloudBlockers,
  cloudProblems,
  cloudSecondsOf,
  cloudValuesOf,
  hasCyrillic,
  listPriceOf,
  usesFrames,
  withSource,
  type CloudBlocker,
} from './cloud';
import { CloudChips, CyrillicNote, type ComposerChange } from './CloudSections';
import { useCostQuestion } from './CostDialog';
import { NO_MODELS, type ChosenModels, type DraftStore } from './draft';
import { FixLink } from './FixLink';
import { useGpuStatus, useModelViews } from './hooks';
import { LintHints, type LintHint } from './LintHints';
import {
  AUTO_SHOT_MS,
  EMPTY_VALUES,
  composerErrors,
  etaOf,
  etaParts,
  generateBlockers,
  isMock,
  ownText,
  promptOf,
  referencesOf,
  settingsOf,
  takesOf,
  withoutFilmWords,
  type ComposerValues,
  type FrameCount,
  type FrameRef,
  type GpuState,
  type ModelView,
} from './logic';
import { ModelPicker } from './ModelPicker';
import { useStudioI18n, type StudioKey } from './messages';
import { Disclosure, MoreSettings } from './MoreSettings';
import { PhotoArea } from './PhotoArea';
import { usePictureUploads } from './pictureUploads';
import { lastModelOf, rememberModel } from './remembered';
import { putShot, saveInTurn } from './shotSaves';
import { AnswerLost, runTwoStep, type PendingStart, type RunAnswer } from './spend';
import { spendErrorText } from './spendError';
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
}

/** The API takes 20 000 characters, and the film words for the free model have to fit in as well. */
const PROMPT_MAX = 20_000 - PROMPT_SUFFIX.length - 1;
/** The counter appears only when the end is this near. */
const PROMPT_END = 2_000;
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
    prompt: withoutFilmWords(prompt),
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

/** A reason of the server why a take cannot start: its code, and its own words when it has some. */
interface ServerBlocker {
  code: string;
  message: string | null;
}
const NO_BLOCKERS: readonly ServerBlocker[] = [];
/** These are solved in the list of models, so they get a button that opens it. */
const SOLVED_BY_MODEL: ReadonlySet<StudioKey> = new Set<StudioKey>([
  'generate.blocked.noModel',
  'generate.blocked.noFiles',
  'generate.blocked.paid',
]);
/** Nothing is wrong: it is the next step, or a moment to wait. */
const NEXT_STEP: ReadonlySet<StudioKey> = new Set<StudioKey>([
  'generate.blocked.prompt',
  'generate.blocked.pictureLoading',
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

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function codeOf(error: unknown): string | null {
  return error instanceof ApiError ? error.code : null;
}

export function Composer({
  context,
  onSubmitted,
  apply,
  imageTakes = [],
  autosaveMs = 10_000,
  draft,
  onBusy,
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
  const [form, setForm] = useState<ComposerValues>(() => kept?.values ?? initialValues(context));
  /** A form that nobody touched is never saved: opening a shot must not change it. A kept draft was touched. */
  const [opened, setOpened] = useState(kept ? null : form);
  const [appliedNonce, setAppliedNonce] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // The answer of the last start call, tagged with the values and the GPU state it was given for. It counts only
  // while both are unchanged: an edit or ComfyUI coming back clears it, so it can never lock Generate for good.
  const [server, setServer] = useState<{
    blockers: ServerBlocker[];
    message: string | null;
    values: ComposerValues;
    gpu: GpuState;
    at: number;
  } | null>(null);
  const cost = useCostQuestion();
  const [chosen, setChosen] = useState<ChosenModels>(kept?.chosen ?? NO_MODELS);
  const [picking, setPicking] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const uploads = usePictureUploads(context.projectId);
  const pending = useRef<PendingStart | null>(null);

  // Values from «Повторить настройки» and friends, applied once per nonce while rendering (no effect needed).
  if (apply && apply.nonce !== appliedNonce) {
    setAppliedNonce(apply.nonce);
    const { mode, modelId, firstFrame, source } = apply.values;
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
  const replaced = model !== null && form.modelId !== null && model.modelId !== form.modelId;
  /** HappyWan makes this take: a paid seller on the internet instead of our GPU. */
  const cloud = form.mode === 'VIDEO' && Boolean(model?.cloud);
  /** The actors of the series: a take gets the photos that they have now. */
  const { data: actorsNow } = useActors(cloud ? context.projectId : '');
  // The script names who plays, so a shot without any take yet opens with them. After that the choice is the person's.
  const [isCastFound, setCastFound] = useState(() => kept !== null || !isNewShot(shot));
  if (!isCastFound && cloud && actorsNow) {
    setCastFound(true);
    const named = actorsNamedIn(`${shot!.description ?? ''}\n${shot!.prompt ?? ''}`, actorsNow).filter(
      ({ mainReferences }) => mainReferences.length > 0,
    );
    if (named.length > 0 && form.actors.length === 0 && form.pictures.length === 0 && !usesFrames(form)) {
      const next = { ...form, ...withSource(form, 'pictures'), actors: named };
      setForm(next);
      if (form === opened) setOpened(next);
    }
  }
  /** Chosen for this take and deleted from the series since: a take without the hero must not be bought by surprise. */
  const goneActors = actorsNow
    ? form.actors.filter((one) => currentCast([one], actorsNow).length === 0).map(({ name }) => name)
    : [];
  const values = useMemo(() => {
    const now = replaced ? { ...form, modelId: null, takes: null } : form;
    return now.actors.length === 0 || !actorsNow
      ? now
      : { ...now, actors: currentCast(now.actors, actorsNow) };
  }, [form, replaced, actorsNow]);
  const change: ComposerChange = (update) =>
    setForm((form) => {
      const now = replaced ? { ...form, modelId: null, takes: null } : form;
      return { ...now, ...(typeof update === 'function' ? update(now) : update) };
    });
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
  const gpu = useGpuStatus();
  // A failure seen before the GPU state settled takes the first settled state (render-time update, like `apply`).
  if (server && server.gpu === 'unknown' && gpu.state !== 'unknown') setServer({ ...server, gpu: gpu.state });
  const live =
    server && server.values === values && (server.gpu === gpu.state || gpu.state === 'unknown')
      ? server
      : null;
  const serverMessage = live?.message ?? null;

  const cast = context.kind === 'shot' ? (context.cast ?? []) : [];
  const unlockedCast = cast.filter((member) => member.identityVersionId === null).map((m) => m.characterName);
  const framing =
    shot?.framing && (FRAMINGS as readonly string[]).includes(shot.framing)
      ? (shot.framing as StudioFraming)
      : null;
  const problems = cloud ? cloudProblems({ ...values, takes }) : [];
  // The hints of the local recipe (cfg 1, particles, frame counts) were measured on local models only.
  const found: readonly LintHint[] = cloud
    ? problems.filter(({ severity }) => severity === 'warn')
    : lintPrompt({
        prompt: promptOf(values, false),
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
  /** One hint stands under the text and the rest under «Ещё настройки». */
  const inSight = 1;
  /** Good to know and stops nothing, so any real hint goes before it. */
  const foreign = cloud && lint.length === 0 && hasCyrillic(ownText(values.prompt));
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

  const item = (forValues: ComposerValues): AiJobItem => ({
    taskType: forValues.mode === 'IMAGE' ? 'IMAGE_GENERATION' : 'VIDEO_GENERATION',
    target,
    input: {
      prompt: promptOf(forValues, cloud),
      ...(forValues.negativePrompt.trim() && !cloud
        ? { negativePrompt: forValues.negativePrompt.trim() }
        : {}),
      ...(forValues.instruction ? { instruction: forValues.instruction } : {}),
      references: referencesOf(forValues, cloud),
      settings: settingsOf(forValues, cloud),
    },
    // The model that the form names, also when nobody chose it by hand.
    ...(model ? { modelId: model.modelId } : {}),
    qualityStage: 'DRAFT',
  });

  // The ETA on the button: an estimate of the current settings. It starts nothing (BR-1202).
  const debouncedPrompt = useDebounced(values.prompt.trim(), 800);
  const blockersOf = (
    answers: readonly ServerBlocker[],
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
  const estimateBody = useMemo(
    () => ({ items: [item({ ...values, prompt: debouncedPrompt || PROMPT_SUFFIX })] }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `item` is rebuilt every render; these are its inputs
    [
      debouncedPrompt,
      values.mode,
      values.filmWords,
      model?.modelId,
      values.frames,
      values.takes,
      values.sizeId,
      values.firstFrame,
      values.lastFrame,
      values.refs,
      values.seconds,
      values.resolution,
      values.ratio,
      values.sound,
      values.source,
      values.pictures,
      values.actors,
      cloud,
      target,
    ],
  );
  const estimate = useQuery({
    // The GPU state is part of the key: a failed estimate is asked again once ComfyUI is back. A paid seller needs no GPU.
    queryKey: [...keys.estimate(estimateBody), cloud ? 'cloud' : gpu.state],
    queryFn: ({ signal }) => api.ai.createEstimate({ body: estimateBody }, { signal }),
    enabled: localBlockers.length === 0 && model !== null && model.available,
    // The limits change in another tab and the price can change by itself, so a paid price is asked again.
    staleTime: cloud ? 0 : 60_000,
    refetchInterval: cloud ? 60_000 : false,
    retry: false,
  });
  const estimateError = codeOf(estimate.error);
  // A newer estimate knows better than the last start call: the key or the limit may be there by now.
  const startAnswers =
    cloud && live && estimate.dataUpdatedAt > live.at ? [] : (live?.blockers ?? NO_BLOCKERS);
  const blockers = blockersOf(
    [
      ...startAnswers,
      ...(estimate.data?.blockers ?? NO_BLOCKERS),
      ...(estimateError ? [{ code: estimateError, message: null }] : []),
    ],
    estimate.data?.budgets ?? [],
  );
  const etaSec = etaOf(estimate.data);
  const eta = etaParts(etaSec);
  const etaText =
    eta.unit === 'sec'
      ? s('generate.etaSec', { n: eta.value })
      : eta.unit === 'min'
        ? s('generate.etaMin', { n: eta.value })
        : s('generate.etaUnknown');
  const total = estimate.data?.totalMicrosUsd;
  const clockNow = useNow(cloud, 60_000);
  // The price of the server, and until it answers the same sum from the price list. Null: no price is known.
  const cloudPrice = cloud ? total || listPriceOf(model?.pricing, { ...values, takes }, clockNow) : null;
  const generateLabel = cloud
    ? cloudPrice === null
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
    estimate.data?.budgets.find((budget) => budget.scope === scope)?.remainingAfterMicrosUsd ?? null;
  const [dayLeft, monthLeft] = [leftIn(LIMITS.day), leftIn(LIMITS.month)];

  // ---- autosave of the shot (spec 3.1(9)) ------------------------------------------------------------

  const latest = useRef({ form, values });
  const lastSaved = useRef<string | null>(null);
  const cameraSaved = useRef<string | null>(shot?.cameraMovement ?? null);
  useEffect(() => {
    latest.current = { form, values };
  }, [form, values]);
  useEffect(() => {
    if (form !== opened) draft?.write({ values, chosen, base });
  }, [draft, form, opened, values, chosen, base]);
  const occupied = submitting || uploads.busy;
  useEffect(() => {
    if (!occupied || !onBusy) return;
    onBusy(true);
    return () => onBusy(false);
  }, [occupied, onBusy]);

  const storedAsCloud = shot !== null && cloudValuesOf(shot.settings) !== null;
  /**
   * Which kind of video settings the autosave writes: a shot that was made with HappyWan keeps its seconds and pictures while
   * only its text is edited, until another model is chosen. In Кадр mode the kind of its video mode stays.
   */
  const savedAsCloud =
    values.mode === 'VIDEO'
      ? cloud || (storedAsCloud && values.modelId === shot.selectedModelId)
      : chosen.VIDEO.cloud;
  const shotPayload = (forValues: ComposerValues, forCloud: boolean) => ({
    prompt: promptOf(forValues, forCloud),
    negativePrompt: forValues.negativePrompt.trim() || null,
    settings: settingsOf({ ...forValues, mode: 'VIDEO' }, forCloud),
    references: referencesOf({ ...forValues, mode: 'VIDEO' }, forCloud),
  });

  /** The other screens and a form opened later start from this shot, and the kept draft now belongs to it. */
  const shotSaved = (saved: Shot) => {
    if (context.kind !== 'shot') return;
    putShot(client, saved);
    const draftNow = draft?.read();
    if (draftNow?.base === base) draft?.write({ ...draftNow, base: baseOf({ ...context, shot: saved }) });
  };
  const saveShot = async (forValues: ComposerValues, forCloud: boolean): Promise<boolean> => {
    if (!shot || ownText(forValues.prompt) === '') return true;
    const payload = shotPayload(forValues, forCloud);
    const snapshot = JSON.stringify(payload);
    const camera = activePresets(forValues.prompt).camera;
    const cameraRu = camera && camera !== 'custom' ? (findPreset(camera)?.cameraMovementRu ?? null) : null;
    const params = { shotId: shot.id };
    try {
      await saveInTurn(shot.id, async () => {
        if (snapshot !== lastSaved.current) {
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
  // Which settings belong to the shot is known only when the list of models is there.
  const autosave = async () => {
    if (!modelsLoading && latest.current.form !== opened) {
      await saveShot(latest.current.values, savedAsCloud);
    }
  };
  const autosaveRef = useRef(autosave);
  useEffect(() => {
    autosaveRef.current = autosave;
  });

  useEffect(() => {
    if (context.kind !== 'shot') return;
    // With the text exactly as the server has it: the free model takes its words from the stored shot, so a text without them
    // is saved once more before such a take.
    lastSaved.current = JSON.stringify({
      ...shotPayload(initialValues(context), storedAsCloud),
      prompt: context.shot.prompt ?? '',
    });
    const timer = setInterval(() => void autosaveRef.current(), autosaveMs);
    return () => {
      clearInterval(timer);
      // The form has links to other pages, for example to the actors: the last words must not stay behind.
      void autosaveRef.current();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one timer per shot
  }, [context.kind, shot?.id, autosaveMs]);

  // ---- generate ---------------------------------------------------------------------------------------

  const generate = async () => {
    if (submitting || blockers.length > 0 || !model) return;
    const snapshot = values;
    setSubmitting(true);
    setServer(null);
    const failed = (answers: ServerBlocker[], message: string | null) => {
      // For HappyWan the known reasons have a line and a link of their own, so only the others need the server's words.
      const own = cloud && answers.some(({ code }) => EXPLAINED_CODES.has(code));
      setServer({
        blockers: answers,
        message: own ? null : message,
        values: snapshot,
        gpu: gpu.state,
        at: Date.now(),
      });
      // The price or a limit may be another one now.
      if (cloud) void client.invalidateQueries({ queryKey: keys.all });
    };
    try {
      // The server makes the take from the stored shot. What was saved last is not asked: the page may remember it wrongly.
      lastSaved.current = null;
      if (shot && !(await saveShot(snapshot, snapshot.mode === 'VIDEO' ? cloud : savedAsCloud)))
        throw new Error('save');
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
              ...(snapshot.instruction ? { instruction: snapshot.instruction } : {}),
              ...token,
            },
            idempotencyKey,
          })) as RunAnswer;
        }
        return (await api.ai.createJobs({
          body: { items: [item(snapshot)], ...token },
          idempotencyKey,
        })) as RunAnswer;
      };
      const result = await runTwoStep(call, {
        pending,
        confirm: (forEstimate) =>
          cost.ask({
            estimate: forEstimate,
            ...(cloud ? { modelName: model.name, sound: snapshot.sound } : {}),
            // A clip on its own can do without people. In a series the person has to know that nobody plays.
            ...(cloud && (shot || snapshot.actors.length > 0)
              ? { actors: snapshot.actors.map(({ name }) => name) }
              : {}),
          }),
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
      toast.show({
        variant: 'success',
        message:
          result.outcome === 'PENDING_APPROVAL'
            ? s('generate.pendingApproval')
            : s('generate.started', { n: result.jobs.length }),
      });
      if (snapshot.instruction) change({ instruction: null });
      void client.invalidateQueries({ queryKey: keys.all });
      onSubmitted?.({
        outcome: result.outcome,
        jobs: result.jobs,
        etaSec: etaOf(result.estimate) ?? etaSec,
        mode: snapshot.mode,
      });
    } catch (error) {
      const code = codeOf(error);
      const message =
        error instanceof Error && error.message === 'save'
          ? s('generate.saveFailed')
          : spendErrorText({ s, t }, error);
      failed(code ? [{ code, message }] : [], message);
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

  const kind = cloud ? 'cloud' : model?.local ? 'recipe' : null;
  const video = values.mode === 'VIDEO';
  const [blocker] = blockers;
  const summary = [
    ...(cloud && values.ratio !== EMPTY_VALUES.ratio && !usesFrames(values) ? [values.ratio] : []),
    ...(cloud && !values.sound ? [s('more.noSound')] : []),
    ...(video && values.lastFrame && (!cloud || values.source === 'frames') ? [s('more.lastFrame')] : []),
  ].join(' · ');

  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={onKeyDown} data-testid="studio-composer">
      <div className="grid flex-1 content-start gap-6 overflow-y-auto p-4">
        <section className="grid gap-2">
          <FormField
            label={s(video ? 'prompt.title' : 'prompt.titleImage')}
            {...(values.prompt.length > promptMax - PROMPT_END
              ? { counter: { current: values.prompt.length, max: promptMax } }
              : {})}
          >
            <Input
              multiline
              value={values.prompt}
              onChange={(prompt) => change({ prompt })}
              placeholder={s(video ? 'prompt.placeholder' : 'prompt.placeholderImage')}
              maxLength={promptMax}
              testId="studio-prompt"
            />
          </FormField>
          {values.instruction && (
            <p
              className="flex flex-wrap items-center gap-2 text-caption text-fg-muted"
              data-testid="studio-instruction"
            >
              {s('prompt.instruction', { text: values.instruction })}
              <Button
                size="sm"
                variant="ghost"
                label={s('prompt.clearInstruction')}
                onClick={() => change({ instruction: null })}
              />
            </p>
          )}
          {foreign && <CyrillicNote />}
          <LintHints hints={lint.slice(0, inSight)} onFix={togglePreset} testId="studio-lint" />
        </section>

        {video && (kind !== null || modelsLoading) && (
          <ActorsRow
            projectId={context.projectId}
            values={values}
            onChange={change}
            cloud={kind === null ? null : cloud}
            gone={goneActors}
            sandbox={context.kind === 'sandbox'}
          />
        )}

        <PhotoArea values={values} onChange={change} cloud={cloud} uploads={uploads} />

        {cloud && <CloudChips values={values} onChange={change} />}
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

        <div className="grid gap-1">
          <ModelPicker
            taskType={taskType}
            projectId={context.projectId}
            value={model}
            loading={modelsLoading}
            hasModels={views.some((view) => !isMock(view))}
            open={picking}
            onOpenChange={setPicking}
            onChange={chooseModel}
          />
          <Disclosure name="more" label={s('more.title')} summary={summary} testId="studio-more">
            <MoreSettings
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
      </div>

      <footer className="sticky bottom-0 z-(--vy-z-sticky) grid gap-2 border-t border-line-subtle bg-surface-raised p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button
          variant="primary"
          size="lg"
          fullWidth
          label={generateLabel}
          loading={submitting}
          // Nothing can start before the list of models is there, and then the button names the price.
          disabled={blocker !== undefined || model === null}
          describedBy={blocker ? `${reasonsId}-blocker` : undefined}
          onClick={() => void generate()}
          testId="studio-generate"
        />
        {/* One reason at a time, the most important first: when it is solved, the next one comes. */}
        <div aria-live="polite" className="empty:hidden">
          {blocker && (
            <div
              className={clsx(
                'flex flex-wrap items-center gap-2 text-caption',
                NEXT_STEP.has(blocker.key) ? 'text-fg-muted' : 'text-danger',
              )}
              data-testid="studio-generate-blockers"
            >
              <span
                id={`${reasonsId}-blocker`}
                dir={blocker.key === 'generate.blocked.server' ? 'auto' : undefined}
              >
                {s(blocker.key, blocker.values)}
              </span>
              {blocker.fix && <FixLink fix={blocker.fix} button />}
              {SOLVED_BY_MODEL.has(blocker.key) && (
                <Button
                  variant="secondary"
                  size="sm"
                  label={s('model.openList')}
                  onClick={() => setPicking(true)}
                  testId="studio-choose-model"
                />
              )}
              {blocker.key === 'generate.blocked.comfyDown' && gpu.recheck && (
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
          <p role="alert" className="text-caption text-danger" data-testid="studio-generate-error" dir="auto">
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

      {cost.dialog}
    </div>
  );
}
