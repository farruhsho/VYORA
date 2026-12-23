/**
 * The AI registry from `production/models/registry.json` (spec 9.3). Safe to repeat: rows are upserted by key, prices are
 * only inserted, and what the owner may change in the panel (provider status, a model switched off, routing) is only
 * set when the row is created.
 *
 * Nothing here can spend money. Every paid model is switched off and its provider waits for configuration, except the
 * rows with a `studio` block (HappyWan at two sellers, D-045): those are switched on once, when the grant is new, because
 * the founder asked for them. They still need his key, and his spending limits, which are 0 until he sets them. The local
 * models have explicit $0 prices, because a missing price is never zero (BR-1202).
 *
 * Prices in a `studio` block are rows with a start and an end. A price that is in the database is never changed; the
 * registry can only end it and add a later one.
 *
 * A local model whose weights are gone (`runtime.local.installed: false`, e.g. Wan 2.2 TI2V-5B since D-038) is switched
 * off on every run and is no default: a platform default that still points at it is made inactive.
 */
import type {
  AiAuthScheme,
  AiCostClass,
  AiModality,
  AiModelLifecycle,
  AiTaskType,
  Prisma,
  PriceUnit,
  PrismaClient,
} from '@prisma/client';
import { HAPPYWAN } from '@platform/contracts/dist/video-studio';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { conditionsKeyOf, isGranted, type ModelBilling } from '../../src/modules/ai/ai-prices';

type Db = PrismaClient | Prisma.TransactionClient;

export interface SeedAiRegistryOptions {
  /** Default: `production/models/registry.json` of this repository. */
  registryPath?: string;
  /** Default: process.env.COMFYUI_URL. The local provider is ACTIVE when it is set; `configured()` stays the truth. */
  comfyuiUrl?: string | null;
  /** The dev-mock provider and its two models. Default: ENABLE_DEV_MOCK_PROVIDERS outside production. Never in production. */
  devMock?: boolean;
  /** For tests. */
  now?: Date;
}

export interface SeedAiRegistryResult {
  providers: number;
  models: number;
  skipped: string[];
  pricesInserted: number;
}

interface RegistryModel {
  key: string;
  provider: string;
  family: string;
  version: string;
  providerModelId: string;
  modality: string;
  tasks: string[];
  runtime: {
    kind: string;
    local?: {
      tool?: string;
      files?: { name: string; sha256?: string | null }[];
      /** False when the weights were deleted from the production machine: the model is kept, never offered. */
      installed?: boolean;
    };
  };
  license: { name?: string; commercialUse: 'yes' | 'conditional' | 'unknown' | string; conditions?: string };
  pricing: { unit: string; usd: number; tier?: string; source?: string }[];
  limits: {
    resolutions?: string[];
    durationSec?: { min: number | null; max: number | null };
    fps?: number | null;
  };
  capabilities: {
    t2v?: boolean;
    i2v?: boolean;
    r2v?: boolean;
    extend?: boolean;
    edit?: boolean;
    nativeAudio?: boolean;
    refImagesMax?: number | null;
    languages?: string[];
  };
  hardware?: { minVramGb?: number | null; fitsThisMachine?: string; notes?: string };
  status: 'pinned' | 'candidate' | 'unverified' | 'rejected' | string;
  sources?: string[];
  lastVerified?: string;
  notes?: string;
  studio?: StudioOffer;
}

/** A paid model that the owner may start in the Video Studio (D-045). */
interface StudioOffer {
  grant: string;
  seller: string;
  /** Position in the model list. */
  order: number;
  checkedAt: string;
  tax: { percent: number; note: string; source: string } | null;
  note: string | null;
  commercialUse: { allowed: boolean; basis: string; source: string; checkedAt: string };
  prices: {
    region: string;
    resolution: string;
    /** Per second of output, before tax. */
    usd: number;
    from: string;
    to: string | null;
    source: string;
  }[];
}

const LOCAL_PROVIDER = 'local-oss';
export const WAN_5B_KEY = 'local-oss.wan@2.2-ti2v-5b-fp16+longlive-4step';
export const KLEIN_KEY = 'local-oss.flux2@klein-4b-fp8';
export const DEV_MOCK_VIDEO_KEY = 'dev-mock.testsrc@video';
export const DEV_MOCK_IMAGE_KEY = 'dev-mock.testsrc@image';

const PROVIDERS: Record<string, { displayName: string; authScheme: AiAuthScheme }> = {
  'local-oss': { displayName: 'Локальные модели (ComfyUI)', authScheme: 'NONE' },
  alibaba: { displayName: 'Alibaba Cloud Model Studio', authScheme: 'BEARER_API_KEY' },
  'fal-ai': { displayName: 'fal.ai', authScheme: 'HEADER_API_KEY' },
  bytedance: { displayName: 'ByteDance (Volcengine)', authScheme: 'JWT_AK_SK' },
  kling: { displayName: 'Kling AI', authScheme: 'JWT_AK_SK' },
  google: { displayName: 'Google Vertex AI', authScheme: 'GCP_SERVICE_ACCOUNT' },
  pixverse: { displayName: 'PixVerse', authScheme: 'HEADER_API_KEY' },
  lightricks: { displayName: 'Lightricks LTX', authScheme: 'BEARER_API_KEY' },
  anthropic: { displayName: 'Anthropic', authScheme: 'HEADER_API_KEY' },
};

const TASKS: Record<string, AiTaskType[]> = {
  'video.t2v': ['VIDEO_GENERATION'],
  'video.i2v': ['VIDEO_GENERATION'],
  'video.r2v': ['VIDEO_GENERATION'],
  'video.extend': ['VIDEO_GENERATION'],
  'video.edit': ['VIDEO_GENERATION'],
  'image.t2i': ['IMAGE_GENERATION'],
  'image.edit': ['IMAGE_GENERATION'],
  'speech.tts': ['TTS'],
  'speech.stt': ['STT'],
  lipsync: ['LIP_SYNC'],
  music: ['MUSIC'],
  'text.reasoning': ['SCENE_BREAKDOWN', 'SHOT_PROMPTS', 'EPISODE_SUMMARY'],
  'text.screenplay': ['SCRIPT_CONCEPT', 'SCRIPT_OUTLINE', 'SCRIPT_SCREENPLAY', 'SCRIPT_REVISION'],
  'text.critic': ['QUALITY_REVIEW'],
  'vision.review': ['QUALITY_REVIEW', 'IDENTITY_CHECK'],
};

const UNITS: Record<string, PriceUnit> = {
  '1M_input_tokens': 'PER_1M_INPUT_TOKENS',
  '1M_output_tokens': 'PER_1M_OUTPUT_TOKENS',
  image: 'PER_IMAGE',
  second: 'PER_OUTPUT_SECOND',
  '1K_chars': 'PER_1K_CHARACTERS',
};

/** Measured on this machine (spec 9.6, RECIPE.md). */
const TIMINGS = {
  [WAN_5B_KEY]: {
    etaSec: [
      { width: 704, height: 1280, frames: 73, sec: 100 },
      { width: 704, height: 1280, frames: 81, sec: 140 },
      { width: 704, height: 1280, frames: 97, sec: 207 },
      { width: 480, height: 832, frames: 73, sec: 50 },
    ],
    note: 'RTX 8 GB: 34 s sampling per shot in a batch of 3 + 67 s VAE decode at 704x1280x73',
  },
  [KLEIN_KEY]: {
    etaSec: [
      { refs: 0, sec: 7 },
      { refs: 1, sec: 13 },
      { refs: 2, sec: 19 },
      { refs: 3, sec: 32 },
    ],
    note: 'Warm ComfyUI, 1088x1920, 4 steps; 32-67 s per still when the model is loaded cold',
  },
} as const;

/** The production recipe (spec 1: 704x1280, 73 frames, 4 steps, cfg 1, shift 5, LoRA 1.0 / 0.5, tile 512, 24 fps). */
const RECIPES: Record<string, Record<string, unknown>> = {
  [WAN_5B_KEY]: {
    steps: 4,
    cfg: 1,
    shift: 5,
    width: 704,
    height: 1280,
    frames: 73,
    fps: 24,
    vaeTile: 512,
    loras: [
      { name: 'longlive_plug_wan22_5b_few-step_comfy.safetensors', strength: 1.0 },
      { name: 'longlive_plug_wan22_5b_cfg_comfy.safetensors', strength: 0.5 },
    ],
  },
  [KLEIN_KEY]: { steps: 4, width: 1088, height: 1920 },
};

export function defaultRegistryPath(): string {
  // prisma/seed -> prisma -> backend -> apps -> repository root
  return resolve(__dirname, '..', '..', '..', '..', 'production', 'models', 'registry.json');
}

export async function seedAiRegistry(
  db: Db,
  options: SeedAiRegistryOptions = {},
): Promise<SeedAiRegistryResult> {
  const path = options.registryPath ?? defaultRegistryPath();
  const registry = JSON.parse(readFileSync(path, 'utf8')) as { updated?: string; models: RegistryModel[] };
  const comfyuiUrl =
    options.comfyuiUrl === undefined ? (process.env.COMFYUI_URL ?? null) : options.comfyuiUrl;
  const production = process.env.NODE_ENV === 'production';
  const devMock = !production && (options.devMock ?? process.env.ENABLE_DEV_MOCK_PROVIDERS === 'true');
  const now = options.now ?? new Date();
  const result: SeedAiRegistryResult = { providers: 0, models: 0, skipped: [], pricesInserted: 0 };

  const providerIds = new Map<string, string>();
  const providerKeys = [...new Set(registry.models.map((model) => model.provider))];
  for (const key of providerKeys) {
    const spec = PROVIDERS[key] ?? { displayName: key, authScheme: 'BEARER_API_KEY' as const };
    const local = key === LOCAL_PROVIDER;
    const row = await db.aiProvider.upsert({
      where: { key },
      create: {
        key,
        displayName: spec.displayName,
        // Most paid providers have no adapter in this build: the registry shows «нет адаптера» until one exists.
        adapterKey: local ? 'comfyui' : key,
        status: local && comfyuiUrl ? 'ACTIVE' : 'AWAITING_CONFIGURATION',
        authScheme: spec.authScheme,
        baseUrl: null,
        commercialUseAllowed: local ? true : null,
        termsCheckedAt: local ? dateOf(registry.updated) : null,
      },
      update: local
        ? { adapterKey: 'comfyui', status: comfyuiUrl ? 'ACTIVE' : 'AWAITING_CONFIGURATION' }
        : {},
    });
    providerIds.set(key, row.id);
    result.providers++;
  }

  const modelIds = new Map<string, string>();
  const removedIds: string[] = [];
  for (const model of registry.models) {
    if (model.status === 'rejected') {
      result.skipped.push(model.key);
      continue;
    }
    const taskTypes = [...new Set(model.tasks.flatMap((task) => TASKS[task] ?? []))];
    if (taskTypes.length === 0) {
      result.skipped.push(model.key);
      continue;
    }
    const local = model.provider === LOCAL_PROVIDER;
    const comfy = local && model.runtime.local?.tool === 'comfyui';
    const generator = taskTypes.includes('VIDEO_GENERATION') || taskTypes.includes('IMAGE_GENERATION');
    const installed = model.runtime.local?.installed !== false;
    const enabledOnCreate = local && comfy && generator && installed && model.status === 'pinned';
    const offer = model.studio;
    const commercial = model.license.commercialUse === 'yes' || offer?.commercialUse.allowed === true;
    const video = taskTypes.includes('VIDEO_GENERATION');
    const data = {
      providerId: providerIds.get(model.provider)!,
      modelFamily: model.family.slice(0, 64),
      providerModelId: model.providerModelId.slice(0, 200),
      version: model.version.slice(0, 64),
      modality: modalityOf(model),
      taskTypes,
      lifecycle: (model.status === 'pinned' ? 'GA' : 'PREVIEW') as AiModelLifecycle,
      costClass: (video ? 'EXPENSIVE' : 'CHEAP') as AiCostClass,
      capabilities: capabilitiesOf(model) as Prisma.InputJsonValue,
      supportedLanguages: model.capabilities.languages ?? [],
      commercialUseAllowed: commercial,
      termsCheckedAt: commercial ? dateOf(offer?.commercialUse.checkedAt ?? model.lastVerified) : null,
      // fal.ai runs 2 requests of a new account at once.
      maxConcurrency: local ? 1 : offer ? 2 : null,
      // A paid task stays known to its seller for 24 hours, and giving up earlier would throw the paid video away.
      wallTimeoutSec: offer ? 86_400 : video ? 1800 : taskTypes.includes('IMAGE_GENERATION') ? 300 : null,
      sourceUrls: (model.sources ?? [])
        .filter((url) => /^https?:\/\//.test(url))
        .map((url) => url.slice(0, 512)),
      verifiedAt: dateOf(model.lastVerified),
      adminNotes: model.notes ? model.notes.slice(0, 2000) : null,
    };
    const granted =
      offer !== undefined &&
      isGranted({ modelFamily: data.modelFamily, provider: { adapterKey: model.provider } });
    const before = granted
      ? await db.aiModel.findUnique({ where: { key: model.key }, select: { capabilities: true } })
      : null;
    // The grant is new when the row had no seller yet. Afterwards the owner's own switch stays as he left it.
    const newGrant = granted && !(before?.capabilities as { billing?: unknown } | null)?.billing;
    const row = await db.aiModel.upsert({
      where: { key: model.key },
      create: { key: model.key, ...data, isEnabled: enabledOnCreate || granted },
      // Any other paid model is always off: switching it on is the owner's decision (D-032), never a seed's. So is a
      // local one without its weights.
      update: {
        ...data,
        ...(newGrant ? { isEnabled: true } : granted || (local && installed) ? {} : { isEnabled: false }),
      },
    });
    modelIds.set(model.key, row.id);
    if (!installed) removedIds.push(row.id);
    result.models++;
    result.pricesInserted += offer
      ? await seedOfferPrices(db, row.id, offer, now)
      : await seedPrices(db, row.id, model, local, video, now);
  }

  if (devMock) {
    const mock = await db.aiProvider.upsert({
      where: { key: 'dev-mock' },
      create: {
        key: 'dev-mock',
        displayName: 'Dev mock (FFmpeg test pattern)',
        adapterKey: 'dev-mock',
        status: 'ACTIVE',
        authScheme: 'NONE',
        isMock: true,
        commercialUseAllowed: true,
      },
      update: { isMock: true, adapterKey: 'dev-mock' },
    });
    result.providers++;
    for (const [key, taskType, modality] of [
      [DEV_MOCK_VIDEO_KEY, 'VIDEO_GENERATION', 'VIDEO'],
      [DEV_MOCK_IMAGE_KEY, 'IMAGE_GENERATION', 'IMAGE'],
    ] as const) {
      const data = {
        providerId: mock.id,
        modelFamily: 'testsrc',
        providerModelId: `ffmpeg-testsrc-${modality.toLowerCase()}`,
        version: '1',
        modality,
        taskTypes: [taskType],
        lifecycle: 'GA' as const,
        costClass: 'CHEAP' as const,
        capabilities: {
          resolutions: ['704x1280', '480x832', '1088x1920'],
          supports9x16: true,
          seed: true,
          selfHosted: true,
          note: 'FFmpeg test pattern. Not generation: every result is is_test with the ТЕСТ badge.',
          recipe:
            modality === 'VIDEO'
              ? { width: 704, height: 1280, frames: 73, fps: 24 }
              : { width: 1088, height: 1920 },
          timings: { etaSec: [{ sec: 2 }] },
        } as Prisma.InputJsonValue,
        commercialUseAllowed: true,
        maxConcurrency: 4,
        wallTimeoutSec: 120,
      };
      const row = await db.aiModel.upsert({
        where: { key },
        create: { key, ...data, isEnabled: true },
        update: data,
      });
      modelIds.set(key, row.id);
      result.models++;
      const priced = await db.aiModelPrice.count({ where: { modelId: row.id } });
      if (priced === 0) {
        await db.aiModelPrice.create({
          data: {
            modelId: row.id,
            priceVersion: 1,
            unit: modality === 'VIDEO' ? 'PER_VIDEO' : 'PER_IMAGE',
            amountMicrosUsd: 0n,
            effectiveFrom: startedBy(registry.updated, now),
            verifiedAt: startedBy(registry.updated, now),
          },
        });
        result.pricesInserted++;
      }
    }
  }

  // A default whose weights are gone would hide every other model: PINNED routing never falls back.
  if (removedIds.length > 0) {
    await db.aiConfiguration.updateMany({
      where: { scope: 'PLATFORM', isActive: true, defaultModelId: { in: removedIds } },
      data: { isActive: false },
    });
  }

  // Platform routing: the pinned local models. Created once; the owner changes it in the panel afterwards.
  for (const [taskType, key] of [
    ['VIDEO_GENERATION', WAN_5B_KEY],
    ['IMAGE_GENERATION', KLEIN_KEY],
  ] as const) {
    const modelId = modelIds.get(key);
    if (!modelId || removedIds.includes(modelId)) continue;
    const existing = await db.aiConfiguration.findFirst({
      where: { taskType, scope: 'PLATFORM', projectId: null },
    });
    if (!existing) {
      await db.aiConfiguration.create({
        data: {
          taskType,
          scope: 'PLATFORM',
          defaultModelId: modelId,
          routingMode: 'PINNED',
          fallbackEnabled: false,
        },
      });
    }
  }
  return result;
}

/** Insert-only. A model that has prices keeps them: price changes are new versions made in the panel (BR-1202). */
async function seedPrices(
  db: Db,
  modelId: string,
  model: RegistryModel,
  local: boolean,
  video: boolean,
  now: Date,
): Promise<number> {
  const existing = await db.aiModelPrice.count({ where: { modelId } });
  if (existing > 0) return 0;
  const effectiveFrom = startedBy(model.lastVerified, now);
  if (local) {
    const unit: PriceUnit = video ? 'PER_VIDEO' : model.modality === 'image' ? 'PER_IMAGE' : 'PER_REQUEST';
    await db.aiModelPrice.create({
      data: { modelId, priceVersion: 1, unit, amountMicrosUsd: 0n, effectiveFrom, verifiedAt: effectiveFrom },
    });
    return 1;
  }
  let inserted = 0;
  const seen = new Set<string>();
  for (const price of model.pricing) {
    const unit = UNITS[price.unit];
    if (!unit || !(price.usd >= 0)) continue;
    const tier = price.tier?.trim() ?? '';
    const conditionsKey = tier ? `tier:${createHash('sha256').update(tier).digest('hex').slice(0, 16)}` : '';
    if (seen.has(`${unit}|${conditionsKey}`)) continue;
    seen.add(`${unit}|${conditionsKey}`);
    await db.aiModelPrice.create({
      data: {
        modelId,
        priceVersion: 1,
        unit,
        amountMicrosUsd: BigInt(Math.round(price.usd * 1_000_000)),
        conditions: (tier ? { tier: tier.slice(0, 32) } : {}) as Prisma.InputJsonValue,
        conditionsKey,
        effectiveFrom,
        sourceUrl: price.source ? price.source.slice(0, 512) : null,
        verifiedAt: effectiveFrom,
      },
    });
    inserted++;
  }
  return inserted;
}

/**
 * Prices per second by region and resolution, each with its start and end. The rows of the general price list that an
 * earlier seed made have no region, so they are ended.
 */
async function seedOfferPrices(db: Db, modelId: string, offer: StudioOffer, now: Date): Promise<number> {
  for (const old of await db.aiModelPrice.findMany({
    where: { modelId, effectiveTo: null, NOT: { conditionsKey: { startsWith: 'region=' } } },
  })) {
    const effectiveTo = new Date(Math.max(now.getTime(), old.effectiveFrom.getTime() + 1));
    await db.aiModelPrice.update({ where: { id: old.id }, data: { effectiveTo } });
  }
  let inserted = 0;
  const prices = [...offer.prices].sort((a, b) => a.from.localeCompare(b.from));
  for (const { region, resolution, usd, from, to, source } of prices) {
    if (!(usd > 0)) throw new Error(`The price of ${region} ${resolution} is not a price`);
    const conditions = { region, resolution };
    const conditionsKey = conditionsKeyOf(conditions);
    const effectiveFrom = new Date(from);
    const effectiveTo = to === null ? null : new Date(to);
    const last = await db.aiModelPrice.findFirst({
      where: { modelId, unit: 'PER_OUTPUT_SECOND', conditionsKey },
      orderBy: { effectiveFrom: 'desc' },
    });
    if (last && last.effectiveFrom >= effectiveFrom) {
      // Known. Only an end that was announced later is added.
      const known = last.effectiveFrom.getTime() === effectiveFrom.getTime();
      if (known && effectiveTo && last.effectiveTo === null) {
        await db.aiModelPrice.update({ where: { id: last.id }, data: { effectiveTo } });
      }
      continue;
    }
    if (last && (last.effectiveTo === null || last.effectiveTo > effectiveFrom)) {
      await db.aiModelPrice.update({ where: { id: last.id }, data: { effectiveTo: effectiveFrom } });
    }
    await db.aiModelPrice.create({
      data: {
        modelId,
        priceVersion: (last?.priceVersion ?? 0) + 1,
        unit: 'PER_OUTPUT_SECOND',
        amountMicrosUsd: BigInt(Math.round(usd * 1_000_000)),
        conditions,
        conditionsKey,
        effectiveFrom,
        effectiveTo,
        sourceUrl: source,
        verifiedAt: dateOf(offer.checkedAt),
      },
    });
    inserted++;
  }
  return inserted;
}

const billingOfOffer = (offer: StudioOffer): ModelBilling & { grant: string; commercialUse: unknown } => ({
  seller: offer.seller,
  order: offer.order,
  tax: offer.tax ? { percent: offer.tax.percent, note: offer.tax.note, sourceUrl: offer.tax.source } : null,
  note: offer.note,
  checkedAt: dateOf(offer.checkedAt)!.toISOString(),
  grant: offer.grant,
  commercialUse: offer.commercialUse,
});

function modalityOf(model: RegistryModel): AiModality {
  switch (model.modality) {
    case 'video':
      return 'VIDEO';
    case 'image':
      return 'IMAGE';
    case 'lipsync':
      return 'LIPSYNC';
    case 'music':
      return 'MUSIC';
    case 'speech':
      return model.tasks.includes('speech.tts') ? 'TTS' : 'STT';
    default:
      return 'TEXT';
  }
}

/** The contract keys, then what only the server reads: recipe, timings, modes, hardware, licence. */
function capabilitiesOf(model: RegistryModel): Record<string, unknown> {
  const caps = model.capabilities;
  const generator = model.modality === 'video' || model.modality === 'image';
  const resolutions = (model.limits.resolutions ?? []).map((value) => value.slice(0, 32)).slice(0, 20);
  const files = (model.runtime.local?.files ?? []).map(({ name, sha256 }) => ({
    name,
    ...(sha256 ? { sha256 } : {}),
  }));
  const timings = TIMINGS[model.key as keyof typeof TIMINGS];
  const recipe = RECIPES[model.key];
  const fps = model.limits.fps ?? null;
  const durationMax = model.limits.durationSec?.max ?? null;
  return {
    ...(generator
      ? {
          resolutions: resolutions.length > 0 ? resolutions : null,
          supports9x16:
            resolutions.some((value) => /9:16|704x1280|1088x1920|480x832|720x1280|1080x1920/.test(value)) ||
            null,
          references: {
            imagesMax: caps.refImagesMax ?? null,
            videosMax: null,
            audioMax: null,
            firstFrame: caps.i2v ?? null,
            lastFrame: null,
          },
          negativePrompt: model.provider === LOCAL_PROVIDER && model.modality === 'video' ? true : null,
          seed: model.provider === LOCAL_PROVIDER ? true : null,
          edit: caps.edit ?? null,
          extend: caps.extend ?? null,
        }
      : {}),
    ...(model.modality === 'video'
      ? {
          durationSec: { min: model.limits.durationSec?.min ?? null, max: durationMax },
          maxFps: fps,
          nativeAudio: caps.nativeAudio ?? null,
        }
      : {}),
    ...(model.studio
      ? {
          // What our adapter offers, not everything the model could do.
          resolutions: ['480p', '720p', '1080p'],
          aspectRatios: ['9:16', '16:9', '1:1', '3:4'],
          supports9x16: true,
          references: {
            imagesMax: HAPPYWAN.maxReferenceImages,
            videosMax: 0,
            audioMax: 0,
            firstFrame: true,
            lastFrame: true,
          },
          negativePrompt: false,
          seed: false,
          edit: false,
          extend: false,
          billing: billingOfOffer(model.studio),
        }
      : {}),
    selfHosted: model.provider === LOCAL_PROVIDER,
    license: model.license.name ? model.license.name.slice(0, 120) : null,
    // Server-side only (the contract has no fields for these yet).
    modes: ['t2v', 'i2v', 'r2v', 'extend', 'edit'].filter((mode) => caps[mode as keyof typeof caps] === true),
    ...(model.modality === 'video' && fps && durationMax
      ? { maxFrames: Math.floor((durationMax * fps) / 4) * 4 + 1 }
      : {}),
    fps,
    vramGb: model.hardware?.minVramGb ?? null,
    fitsThisMachine: model.hardware?.fitsThisMachine ?? null,
    licence: { name: model.license.name ?? null, conditions: model.license.conditions ?? null },
    commercialUse:
      model.license.commercialUse === 'yes' || model.studio?.commercialUse.allowed ? 'yes' : 'check',
    ...(timings ? { timings } : {}),
    ...(recipe || files.length > 0
      ? { recipe: { ...(recipe ?? {}), files, ...(timings ? { timings } : {}) } }
      : {}),
  };
}

/** The day a price was read, but never later than today in UTC: a date written in Bishkek is ahead of it at night. */
function startedBy(value: string | undefined, now: Date): Date {
  const date = dateOf(value);
  return date && date <= now ? date : dateOf(now.toISOString().slice(0, 10))!;
}

function dateOf(value: string | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value);
  return Number.isNaN(date.getTime()) ? null : date;
}
