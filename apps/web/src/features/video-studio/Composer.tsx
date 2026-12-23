'use client';

/**
 * The one composer of the studio (spec 3.1), used by the board's shot panel and by the sandbox generator. One column, top
 * to bottom, nothing hidden in tabs: mode, model, cast (shot only), frames, refs (Кадр only), prompt with lint chips,
 * presets, parameters and the sticky Generate button with its ETA and every reason it is disabled.
 *
 * Spending follows the two-step rule even at $0 (spend.ts). Sandbox jobs and Кадр jobs go through `ai.createJobs`; a shot's
 * video goes through `studio.generateShot`, which checks the gates G1 and G2 on the server.
 *
 * With HappyWan chosen (D-045, spec 9.10) the controls of the local recipe give way to CloudSections: whole seconds, quality
 * with its price, sound and pictures. The button names the exact price, a dialog asks before anything is bought, and every
 * reason that stops the take links to the screen that solves it.
 */
import type { AiJobItem, AiJobSummary, CharacterContinuity, Shot } from '@platform/contracts';
import { ApiError } from '@platform/contracts/dist/client';
import {
  PRESETS,
  PRESET_GROUPS,
  PROMPT_SUFFIX,
  RECIPE,
  activePresets,
  applyPreset,
  findPreset,
  framesFromDuration,
  lintPrompt,
  removePresetGroup,
  type PresetGroup,
  type StudioFraming,
  type StudioMode,
} from '@platform/contracts/dist/video-studio';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Lock, LockOpen, Wand2 } from 'lucide-react';
import { clsx } from 'clsx';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Dropzone } from '@/components/ui/Dropzone';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { RadioCards } from '@/components/ui/RadioCards';
import { Tabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { api, keys } from './api';
import {
  EXPLAINED_CODES,
  LIMITS,
  cloudBlockers,
  cloudProblems,
  cloudValuesOf,
  listPriceOf,
  type CloudBlocker,
} from './cloud';
import { CloudParams, CloudPictures, CloudPromptNote, type CloudSectionProps } from './CloudSections';
import { useCostQuestion } from './CostDialog';
import { NO_MODELS, type ChosenModels, type DraftStore } from './draft';
import { FixLink } from './FixLink';
import { FrameSlot, FrameThumb, PictureCheck, refusalOf } from './FrameSlot';
import { useGpuStatus, useModelViews } from './hooks';
import {
  EMPTY_VALUES,
  composerErrors,
  defaultModel,
  etaOf,
  etaParts,
  generateBlockers,
  isMock,
  offersCloud,
  ownText,
  referencesOf,
  settingsOf,
  type ComposerValues,
  type FrameCount,
  type FrameRef,
  type GpuState,
  type ModelView,
} from './logic';
import { ModelPicker } from './ModelPicker';
import { useStudioI18n, type StudioKey } from './messages';
import { IMAGE_MAX_MB, usePictureUploads } from './pictureUploads';
import { AnswerLost, runTwoStep, type PendingStart, type RunAnswer } from './spend';
import { spendErrorText } from './spendError';
import { useNow } from './TakeCard';
import { IMAGE_MAX_BYTES, IMAGE_TYPES } from './upload';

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

const PROMPT_MAX = 20_000;
const FRAMINGS: readonly StudioFraming[] = ['CLOSE_UP', 'TALKING', 'MEDIUM', 'WIDE'];

const GROUP_KEY: Record<PresetGroup, StudioKey> = {
  camera: 'presets.group.camera',
  light: 'presets.group.light',
  lens: 'presets.group.lens',
  physics: 'presets.group.physics',
};

function initialValues(context: ComposerContext): ComposerValues {
  if (context.kind === 'sandbox') return { ...EMPTY_VALUES, prompt: PROMPT_SUFFIX };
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
  // Pictures of a HappyWan take of this shot, and the settings of it. The model itself is chosen by hand every time.
  const pictures = shot.references
    .filter(({ kind }) => kind !== 'FIRST_FRAME' && kind !== 'LAST_FRAME' && kind !== 'VOICE_SAMPLE')
    .map((ref) => ({
      assetId: ref.asset.id,
      thumbnailUrl: ref.asset.thumbnailUrl,
      name: ref.asset.originalFilename,
      kind: ref.kind,
    }));
  const [firstFrame, lastFrame] = [frame('FIRST_FRAME'), frame('LAST_FRAME')];
  return {
    ...EMPTY_VALUES,
    ...cloudValuesOf(shot.settings),
    modelId: shot.selectedModelId,
    prompt: shot.prompt ?? PROMPT_SUFFIX,
    negativePrompt: shot.negativePrompt ?? '',
    frames: frames === 81 || frames === 97 ? frames : 73,
    sizeId: shot.settings.resolution === `${draft.width}x${draft.height}` ? 'draft' : 'final',
    seed: shot.settings.seed !== undefined ? String(shot.settings.seed) : '',
    firstFrame,
    lastFrame,
    pictures,
    source: pictures.length > 0 && !firstFrame && !lastFrame ? 'pictures' : 'frames',
  };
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

/** A reason of the server why a take cannot start: its code, and its own words when it has some. */
interface ServerBlocker {
  code: string;
  message: string | null;
}
const NO_BLOCKERS: readonly ServerBlocker[] = [];
/** These are solved in the list of models, so they get a button that opens it. */
const SOLVED_BY_MODEL: ReadonlySet<StudioKey> = new Set<StudioKey>([
  'generate.blocked.chooseModel',
  'generate.blocked.noModel',
  'generate.blocked.noFiles',
]);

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
  const toast = useToast();
  const client = useQueryClient();
  const reasonsId = useId();
  const base = baseOf(context);
  const [kept] = useState(() => {
    const found = draft?.read() ?? null;
    return found?.base === base ? found : null;
  });
  const [values, setValues] = useState<ComposerValues>(() => kept?.values ?? initialValues(context));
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
    setValues((now) => ({
      ...now,
      ...(mode && mode !== now.mode && modelId === undefined ? { modelId: chosen[mode].modelId } : {}),
      ...(firstFrame && !source ? { source: 'frames' as const } : {}),
      ...apply.values,
    }));
  }

  const set = <K extends keyof ComposerValues>(key: K, value: ComposerValues[K]) =>
    setValues((now) => ({ ...now, [key]: value }));

  const change: CloudSectionProps['onChange'] = (update) =>
    setValues((now) => ({ ...now, ...(typeof update === 'function' ? update(now) : update) }));
  const setMode = (mode: StudioMode) => {
    if (mode === values.mode) return;
    setChosen({ ...chosen, [values.mode]: { modelId: values.modelId, cloud: savedAsCloud } });
    change({ mode, modelId: chosen[mode].modelId });
  };

  const shot = context.kind === 'shot' ? context.shot : null;
  const taskType = values.mode === 'IMAGE' ? 'IMAGE_GENERATION' : 'VIDEO_GENERATION';
  const { views, loading: modelsLoading } = useModelViews(taskType, context.projectId);
  const model: ModelView | null = useMemo(
    () =>
      values.modelId ? (views.find((view) => view.modelId === values.modelId) ?? null) : defaultModel(views),
    [views, values.modelId],
  );
  /** HappyWan makes this take: a paid seller on the internet instead of our GPU. */
  const cloud = values.mode === 'VIDEO' && Boolean(model?.cloud);
  const chooseModel = (view: ModelView) =>
    change({
      modelId: view.modelId,
      // Every take of a paid model costs money, so it starts with one. A local model gets its usual number back.
      ...(view.cloud !== cloud ? { takes: view.cloud ? 1 : EMPTY_VALUES.takes } : {}),
    });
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
  const problems = cloud ? cloudProblems(values) : [];
  // The hints of the local recipe (cfg 1, particles, frame counts) were measured on local models only.
  const lint: { ruleId: string; messageKey: string; fixPresetId?: string | undefined }[] = cloud
    ? problems.filter(({ severity }) => severity === 'warn')
    : lintPrompt({
        prompt: values.prompt,
        negativePrompt: values.negativePrompt,
        mode: values.mode,
        framing,
        hasFirstFrame: values.firstFrame !== null,
        cfg: RECIPE.cfg,
        frames: values.mode === 'VIDEO' ? values.frames : null,
      });
  const errors = composerErrors(values);
  const active = activePresets(values.prompt);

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
      prompt: forValues.prompt.trim(),
      ...(forValues.negativePrompt.trim() && !cloud
        ? { negativePrompt: forValues.negativePrompt.trim() }
        : {}),
      ...(forValues.instruction ? { instruction: forValues.instruction } : {}),
      references: referencesOf(forValues, cloud),
      settings: settingsOf(forValues, cloud),
    },
    ...(forValues.modelId ? { modelId: forValues.modelId } : {}),
    qualityStage: 'DRAFT',
  });

  // The ETA on the button: an estimate of the current settings. It starts nothing (BR-1202).
  const debouncedPrompt = useDebounced(values.prompt.trim(), 800);
  const promptEmpty = ownText(values.prompt) === '';
  const blockersOf = (
    answers: readonly ServerBlocker[],
    budgets: Parameters<typeof cloudBlockers>[0]['budgets'],
  ): CloudBlocker[] => [
    // A take that starts now would be made, and paid for, without the picture that is on the screen.
    ...(uploads.busy ? [{ key: 'generate.blocked.pictureLoading' as const }] : []),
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
          offersCloud: offersCloud(views),
        })),
  ];
  const localBlockers = blockersOf([], []);
  const estimateBody = useMemo(
    () => ({ items: [item({ ...values, prompt: debouncedPrompt || PROMPT_SUFFIX })] }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `item` is rebuilt every render; these are its inputs
    [
      debouncedPrompt,
      values.mode,
      values.modelId,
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
  const priceText =
    total === undefined || total === 0 || total === null ? s('generate.free') : format.usdMicros(total);
  const clockNow = useNow(cloud, 60_000);
  // The price of the server, and until it answers the same sum from the price list. Null: no price is known.
  const cloudPrice = cloud ? total || listPriceOf(model?.pricing, values, clockNow) : null;
  const generateLabel = cloud
    ? cloudPrice === null
      ? s('generate.cloudNoPrice')
      : s(values.takes > 1 ? 'generate.cloudMany' : 'generate.cloud', {
          ...(values.takes > 1 ? { n: values.takes } : {}),
          price: format.usd(cloudPrice),
        })
    : model === null
      ? // Without a model nobody knows whether it is free.
        s('generate.cloudNoPrice')
      : s(values.mode === 'IMAGE' ? 'generate.image' : 'generate.video', {
          n: values.takes,
          price: model?.paid ? format.usdMicros(model.price?.amountMicrosUsd ?? 0) : priceText,
          eta: etaText,
        });
  const leftIn = (scope: string): number | null =>
    estimate.data?.budgets.find((budget) => budget.scope === scope)?.remainingAfterMicrosUsd ?? null;
  const [dayLeft, monthLeft] = [leftIn(LIMITS.day), leftIn(LIMITS.month)];

  // ---- autosave of the shot (spec 3.1(9)) ------------------------------------------------------------

  const latest = useRef(values);
  // A form that nobody touched is never saved: opening a shot must not change it. A kept draft was touched.
  const opened = useRef(kept ? null : values);
  const lastSaved = useRef<string | null>(null);
  const cameraSaved = useRef<string | null>(shot?.cameraMovement ?? null);
  useEffect(() => {
    latest.current = values;
  }, [values]);
  useEffect(() => {
    if (values !== opened.current) draft?.write({ values, chosen, base });
  }, [draft, values, chosen, base]);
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
    prompt: forValues.prompt.trim(),
    negativePrompt: forValues.negativePrompt.trim() || null,
    settings: settingsOf({ ...forValues, mode: 'VIDEO' }, forCloud),
    references: referencesOf({ ...forValues, mode: 'VIDEO' }, forCloud),
  });

  const saveShot = async (forValues: ComposerValues, forCloud: boolean): Promise<boolean> => {
    if (!shot || forValues.prompt.trim() === '') return true;
    const payload = shotPayload(forValues, forCloud);
    const snapshot = JSON.stringify(payload);
    const camera = activePresets(forValues.prompt).camera;
    const cameraRu = camera && camera !== 'custom' ? (findPreset(camera)?.cameraMovementRu ?? null) : null;
    try {
      if (snapshot !== lastSaved.current) {
        await api.studio.setShotPrompt({ params: { shotId: shot.id }, body: payload });
        lastSaved.current = snapshot;
      }
      if (cameraRu && cameraRu !== cameraSaved.current) {
        await api.studio.updateShot({ params: { shotId: shot.id }, body: { cameraMovement: cameraRu } });
        cameraSaved.current = cameraRu;
      }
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
    if (!modelsLoading && latest.current !== opened.current) await saveShot(latest.current, savedAsCloud);
  };
  const autosaveRef = useRef(autosave);
  useEffect(() => {
    autosaveRef.current = autosave;
  });

  useEffect(() => {
    if (context.kind !== 'shot') return;
    lastSaved.current = JSON.stringify(shotPayload(initialValues(context), storedAsCloud));
    const timer = setInterval(() => void autosaveRef.current(), autosaveMs);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one timer per shot
  }, [context.kind, shot?.id, autosaveMs]);

  // ---- generate ---------------------------------------------------------------------------------------

  const generate = async () => {
    if (submitting || blockers.length > 0) return;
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
              takes: snapshot.takes,
              ...(snapshot.modelId ? { modelId: snapshot.modelId } : {}),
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
            ...(cloud && model ? { modelName: model.name, sound: snapshot.sound } : {}),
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
    setValues((now) => {
      const on = activePresets(now.prompt)[preset.group] === preset.id;
      if (on) return { ...now, prompt: removePresetGroup(now.prompt, preset.group) };
      return {
        ...now,
        prompt: applyPreset(now.prompt, preset, now.mode),
        ...(preset.sets?.frames ? { frames: preset.sets.frames } : {}),
      };
    });
  };

  const refUpload = uploads.slot('refs', (frame) =>
    setValues((now) => ({ ...now, refs: [...now.refs, frame].slice(0, RECIPE.maxRefs) })),
  );
  const talkingHint = active.physics === 'physics.talking' && !cloud;
  const lastFrameReason = model?.lastFrame === true ? null : s('frames.lastUnsupported');
  const castReady = cast.length === 0;

  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={onKeyDown} data-testid="studio-composer">
      <div className="grid flex-1 content-start gap-6 overflow-y-auto p-4">
        {/* 1. Режим */}
        <Tabs
          variant="segmented"
          label={s('composer.mode')}
          value={values.mode}
          onChange={(id) => setMode(id === 'IMAGE' ? 'IMAGE' : 'VIDEO')}
          items={[
            { id: 'VIDEO', label: s('composer.mode.video') },
            { id: 'IMAGE', label: s('composer.mode.image') },
          ]}
        />

        {/* 2. Модель */}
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

        {/* 3. В кадре */}
        {context.kind === 'shot' && (
          <section aria-labelledby={`${reasonsId}-cast`} className="grid gap-2">
            <h3 id={`${reasonsId}-cast`} className="type-title-sm">
              {s('cast.title')}
            </h3>
            {castReady ? (
              <p className="text-caption text-fg-muted">{s('cast.none')}</p>
            ) : (
              <ul className="flex flex-wrap gap-2" data-testid="studio-cast">
                {cast.map((member) => {
                  const locked = member.identityVersionId !== null;
                  return (
                    <li
                      key={member.characterId}
                      className={clsx(
                        'inline-flex min-h-8 items-center gap-1.5 rounded-chip border px-3 text-label-md',
                        locked ? 'border-line bg-surface-1' : 'border-danger bg-danger-subtle text-danger',
                      )}
                      data-locked={locked}
                    >
                      {locked ? (
                        <Lock size={14} aria-label={s('cast.locked')} />
                      ) : (
                        <LockOpen size={14} aria-hidden />
                      )}
                      <bdi>{member.characterName}</bdi>
                      {!locked && <span>· {s('cast.unlocked')}</span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {/* 4. Кадры / 5. Ссылки */}
        {cloud ? (
          <CloudPictures
            values={values}
            onChange={change}
            uploads={uploads}
            imageTakes={imageTakes}
            onGenerateFrame={() => setMode('IMAGE')}
          />
        ) : values.mode === 'VIDEO' ? (
          <section aria-labelledby={`${reasonsId}-frames`} className="grid gap-3">
            <h3 id={`${reasonsId}-frames`} className="type-title-sm">
              {s('frames.title')}
            </h3>
            <FrameSlot
              label={s('frames.first')}
              upload={uploads.slot('first', (frame) => set('firstFrame', frame))}
              value={values.firstFrame}
              onChange={(frame) => set('firstFrame', frame)}
              imageTakes={imageTakes}
              onGenerateFrame={() => setMode('IMAGE')}
              testId="studio-frame-first"
            />
            {!values.firstFrame && <p className="text-caption text-fg-muted">{s('frames.t2vHint')}</p>}
            <FrameSlot
              label={s('frames.last')}
              upload={uploads.slot('last', (frame) => set('lastFrame', frame))}
              value={values.lastFrame}
              onChange={(frame) => set('lastFrame', frame)}
              imageTakes={imageTakes}
              disabledReason={lastFrameReason}
              testId="studio-frame-last"
            />
          </section>
        ) : (
          <section aria-labelledby={`${reasonsId}-refs`} className="grid gap-2">
            <h3 id={`${reasonsId}-refs`} className="type-title-sm">
              {s('refs.title')}
            </h3>
            <p className="text-caption text-fg-muted">{s('refs.hint', { n: RECIPE.maxRefs })}</p>
            <div className="flex flex-wrap gap-2">
              {values.refs.map((ref) => (
                <div key={ref.assetId} className="grid gap-1">
                  <FrameThumb frame={ref} label={ref.name ?? s('refs.title')} />
                  <Button
                    size="sm"
                    variant="ghost"
                    label={s('frames.remove')}
                    onClick={() =>
                      set(
                        'refs',
                        values.refs.filter((entry) => entry.assetId !== ref.assetId),
                      )
                    }
                  />
                </div>
              ))}
              {refUpload.checking.map((picture) => (
                <PictureCheck key={picture.id} picture={picture} />
              ))}
            </div>
            {values.refs.length < RECIPE.maxRefs ? (
              <Dropzone
                label={s('refs.add')}
                hint={s('frames.uploadHint', { mb: IMAGE_MAX_MB })}
                accept={IMAGE_TYPES}
                maxBytes={IMAGE_MAX_BYTES}
                busy={refUpload.checking.length > 0}
                onFiles={refUpload.start}
                onReject={(reason) => refUpload.refuse(refusalOf(reason))}
              />
            ) : (
              <p className="text-caption text-fg-muted">{s('refs.full', { n: RECIPE.maxRefs })}</p>
            )}
            {refUpload.error && (
              <span role="alert" className="text-caption text-danger">
                {refUpload.error}
              </span>
            )}
          </section>
        )}

        {/* 6. Промпт */}
        <section className="grid gap-2">
          <FormField label={s('prompt.title')} counter={{ current: values.prompt.length, max: PROMPT_MAX }}>
            <Input
              multiline
              value={values.prompt}
              onChange={(prompt) => set('prompt', prompt)}
              placeholder={s('prompt.placeholder')}
              maxLength={PROMPT_MAX}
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
                onClick={() => set('instruction', null)}
              />
            </p>
          )}
          {lint.length > 0 && (
            <ul aria-label={s('prompt.lintTitle')} className="flex flex-wrap gap-2" data-testid="studio-lint">
              {lint.map((finding) => (
                <li
                  key={finding.ruleId}
                  className="inline-flex min-h-7 items-center gap-1.5 rounded-chip bg-warning-subtle px-2.5 text-label-md text-warning"
                  data-rule={finding.ruleId}
                >
                  <AlertTriangle size={14} aria-hidden />
                  {sKey(finding.messageKey)}
                  {finding.fixPresetId && (
                    <button
                      type="button"
                      className="hit-area underline underline-offset-2"
                      onClick={() => togglePreset(finding.fixPresetId!)}
                    >
                      {s('prompt.fix', { preset: sKey(findPreset(finding.fixPresetId)?.labelKey ?? '') })}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {cloud ? (
            <CloudPromptNote prompt={values.prompt} />
          ) : (
            <p className="text-caption text-fg-muted">{s('prompt.negativeHidden')}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              iconStart={Wand2}
              label={s('prompt.enhance')}
              disabled
              describedBy={`${reasonsId}-enhance`}
            />
            <span id={`${reasonsId}-enhance`} className="text-caption text-fg-subtle">
              {s('prompt.enhanceDisabled')}
            </span>
          </div>
        </section>

        {/* 7. Пресеты */}
        <section aria-labelledby={`${reasonsId}-presets`} className="grid gap-3">
          <h3 id={`${reasonsId}-presets`} className="type-title-sm">
            {s('presets.title')}
          </h3>
          {PRESET_GROUPS.map((group) => (
            <div key={group} role="group" aria-label={s(GROUP_KEY[group])} className="grid gap-1.5">
              <span className="text-caption text-fg-muted">
                {s(GROUP_KEY[group])}
                {active[group] === 'custom' ? ` · ${s('presets.custom')}` : ''}
              </span>
              <div className="flex flex-wrap gap-2">
                {PRESETS.filter((preset) => preset.group === group).map((preset) => (
                  <Chip
                    key={preset.id}
                    label={sKey(preset.labelKey)}
                    selected={active[group] === preset.id}
                    onClick={() => togglePreset(preset.id)}
                  />
                ))}
              </div>
            </div>
          ))}
          {talkingHint && <p className="text-caption text-fg-muted">{s('presets.physics.talkingHint')}</p>}
        </section>

        {/* 8. Параметры */}
        <section aria-labelledby={`${reasonsId}-params`} className="grid gap-4">
          <h3 id={`${reasonsId}-params`} className="type-title-sm">
            {s('params.title')}
          </h3>
          {cloud && model && <CloudParams values={values} onChange={change} model={model} />}
          {values.mode === 'VIDEO' && !cloud && (
            <>
              <RadioCards
                legend={s('params.duration')}
                value={String(values.frames)}
                onChange={(value) => set('frames', Number(value) as FrameCount)}
                className="grid-cols-3"
                options={RECIPE.frameOptions.map((option) => ({
                  value: String(option.frames),
                  content: <span className="text-label-md">{sKey(option.labelKey)}</span>,
                }))}
              />
              {values.frames > RECIPE.longFramesAbove && (
                <p role="note" className="text-caption text-warning">
                  {s('params.longWarning')}
                </p>
              )}
            </>
          )}
          {!cloud && (
            <RadioCards
              legend={s(values.mode === 'IMAGE' ? 'params.keys' : 'params.takes')}
              value={String(values.takes)}
              onChange={(value) => set('takes', Number(value))}
              className="grid-cols-4"
              options={Array.from({ length: RECIPE.maxTakes }, (_, index) => ({
                value: String(index + 1),
                content: <span className="text-label-md tabular-nums">{format.number(index + 1)}</span>,
              }))}
            />
          )}
          {values.mode === 'VIDEO' && !cloud && (
            <RadioCards
              legend={s('params.size')}
              value={values.sizeId}
              onChange={(value) => set('sizeId', value === 'draft' ? 'draft' : 'final')}
              className="grid-cols-2"
              options={RECIPE.sizes
                .filter((size) => size.id !== 'key')
                .map((size) => ({
                  value: size.id,
                  content: <span className="text-label-md">{sKey(size.labelKey)}</span>,
                }))}
            />
          )}
          {!cloud && (
            <details className="rounded-card border border-line-subtle p-3">
              <summary className="cursor-pointer text-label-lg">{s('params.advanced')}</summary>
              <div className="mt-3 grid gap-3">
                <FormField label={s('params.seed')} helper={s('params.seedHint')}>
                  <Input
                    type="number"
                    value={values.seed}
                    onChange={(seed) => set('seed', seed.replace(/[^0-9]/g, ''))}
                  />
                </FormField>
                <p className="text-caption text-fg-muted">
                  {s('params.recipe', {
                    steps: RECIPE.steps,
                    cfg: RECIPE.cfg,
                    shift: RECIPE.shift,
                    few: format.number(RECIPE.loraFew, { minimumFractionDigits: 1 }),
                    loraCfg: format.number(RECIPE.loraCfg, { minimumFractionDigits: 1 }),
                  })}
                </p>
              </div>
            </details>
          )}
        </section>
      </div>

      {/* 9. Generate */}
      <footer className="sticky bottom-0 z-(--vy-z-sticky) grid gap-2 border-t border-line-subtle bg-surface-raised p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button
          variant="primary"
          size="lg"
          fullWidth
          label={generateLabel}
          loading={submitting}
          disabled={blockers.length > 0}
          describedBy={blockers.length > 0 ? `${reasonsId}-blockers` : undefined}
          onClick={() => void generate()}
          testId="studio-generate"
        />
        {blockers.length > 0 && (
          <ul
            id={`${reasonsId}-blockers`}
            className="grid gap-0.5 text-caption text-danger"
            data-testid="studio-generate-blockers"
          >
            {blockers.map((blocker) => (
              <li
                key={blocker.key}
                className={clsx(
                  'flex flex-wrap items-center gap-2',
                  // Nothing is wrong yet: it is the next step.
                  blocker.key === 'generate.blocked.chooseModel' && 'text-fg-muted',
                )}
              >
                <span dir={blocker.key === 'generate.blocked.server' ? 'auto' : undefined}>
                  {s(blocker.key, blocker.values)}
                </span>
                {blocker.fix && <FixLink fix={blocker.fix} />}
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
              </li>
            ))}
          </ul>
        )}
        {serverMessage && (
          <p role="alert" className="text-caption text-danger" data-testid="studio-generate-error" dir="auto">
            {serverMessage}
          </p>
        )}
        {cloud && blockers.length === 0 && dayLeft !== null && monthLeft !== null && (
          <p className="text-caption text-fg-muted" data-testid="studio-limit-left">
            {s('cloud.left', { day: format.usd(dayLeft), month: format.usd(monthLeft) })}
          </p>
        )}
        <p className="flex justify-between gap-2 text-caption text-fg-subtle">
          <span className="max-md:hidden">{s('generate.shortcut')}</span>
          {context.kind === 'shot' && (
            <span data-testid="studio-saved" aria-live="polite">
              {saveFailed
                ? s('generate.saveFailed')
                : savedAt
                  ? s('generate.saved', { time: format.date(savedAt, 'time') })
                  : ''}
            </span>
          )}
        </p>
      </footer>

      {cost.dialog}
    </div>
  );
}
