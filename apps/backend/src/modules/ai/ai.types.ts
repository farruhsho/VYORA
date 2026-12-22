import type { AiJobItem } from '@platform/contracts';
import type { AiExclusionReasonSchema } from '@platform/contracts';
import type { AiModel, AiModelPrice, AiProvider } from '@prisma/client';
import type { z } from 'zod';
import type { ModelRecipe } from './adapters/adapter.types';

type ContractExclusion = z.infer<typeof AiExclusionReasonSchema>;

/**
 * Why a model cannot take a job, in the order the registry checks them (spec 9.4). `label` is the text the studio shows;
 * `code` is the nearest reason of the contract enum, which has no text field.
 */
export const EXCLUSIONS = {
  MODEL_DISABLED: { label: 'модель выключена', code: 'MODEL_DISABLED' },
  PROVIDER_NOT_CONFIGURED: { label: 'провайдер ожидает настройки', code: 'PROVIDER_NOT_CONFIGURED' },
  NO_ADAPTER: { label: 'нет адаптера', code: 'PROVIDER_NOT_CONFIGURED' },
  NO_OWNER_GRANT: { label: 'нет разрешения владельца (D-032)', code: 'BUDGET_NOT_RESERVABLE' },
  OWNER_ONLY: { label: 'платная модель: запускает только владелец (D-045)', code: 'BUDGET_NOT_RESERVABLE' },
  NO_PRICE: { label: 'нет цены', code: 'BUDGET_NOT_RESERVABLE' },
  NO_COMMERCIAL_USE: { label: 'коммерческое использование не подтверждено', code: 'NO_COMMERCIAL_USE' },
  NO_MODEL_FILES: { label: 'нет файлов модели', code: 'PROVIDER_NOT_CONFIGURED' },
} as const satisfies Record<string, { label: string; code: ContractExclusion }>;
export type ExclusionReason = keyof typeof EXCLUSIONS;

export type ModelRow = AiModel & { provider: AiProvider; prices: AiModelPrice[] };

export interface Candidate {
  model: ModelRow;
  /** The price rows of the model that apply now. */
  prices: AiModelPrice[];
  /** Highest price version that applies now. */
  priceVersion: number | null;
}

/** A model that takes money. Null-price models never get this far. */
export const isPaid = (candidate: Pick<Candidate, 'prices'>): boolean =>
  candidate.prices.some((price) => price.amountMicrosUsd > 0n);

export interface Excluded {
  modelId: string;
  modelKey: string;
  /** The first reason in the spec order. */
  reason: ExclusionReason;
  /** Every reason that applies, in order. */
  reasons: ExclusionReason[];
}

export interface CandidateList {
  eligible: Candidate[];
  excluded: Excluded[];
}

/**
 * What a caller asks the gateway to start. `POST /ai/jobs` passes the contract items as they are; the studio builds them
 * from stored shots after its own gate checks (spec 9.1: ai cannot import studio).
 */
export interface GatewayCommand {
  items: AiJobItem[];
  /** BR-1337: a publishable project only takes models whose commercial use is confirmed. */
  forPublication: boolean;
  /** Bound into the estimate token, so a token of one action cannot start another, e.g. `studio.generateShot:<shotId>`. */
  action: string;
  estimateToken?: string | undefined;
  costCapMicrosUsd?: number | undefined;
  /**
   * The caller has already checked that the target belongs to the actor (the studio resolves the project itself). When
   * false the gateway checks the project membership.
   */
  targetChecked?: boolean;
}

/** `capabilities.timings` of a registry model: measured seconds per take, matched on the closest row. */
export interface ModelTimings {
  etaSec: { width?: number; height?: number; frames?: number; refs?: number; sec: number }[];
  note?: string;
}

/** The registry JSON of `ai_models.capabilities` beyond the contract keys. */
export interface StoredCapabilities extends Record<string, unknown> {
  recipe?: ModelRecipe;
  timings?: ModelTimings;
  /** Seller and tax of a paid cloud model (`billingOf` in ai-prices.ts). */
  billing?: unknown;
}

/** Seconds one take of this model needs, from the measured timings. Null when nothing was measured. */
export function etaFromTimings(
  capabilities: unknown,
  input: { width: number; height: number; frames: number | null; refs: number },
): number | null {
  const timings = (capabilities as StoredCapabilities | null)?.timings;
  const rows = Array.isArray(timings?.etaSec) ? timings.etaSec : [];
  if (rows.length === 0) return null;
  const distance = (row: ModelTimings['etaSec'][number]) =>
    Math.abs((row.width ?? input.width) * (row.height ?? input.height) - input.width * input.height) / 1e5 +
    Math.abs((row.frames ?? input.frames ?? 0) - (input.frames ?? 0)) +
    Math.abs((row.refs ?? input.refs) - input.refs) * 10;
  const best = [...rows].sort((a, b) => distance(a) - distance(b))[0]!;
  return best.sec;
}

/** Video frame counts of Wan are 4k+1. */
export const framesFor = (durationSec: number, fps: number): number =>
  Math.max(5, Math.round((durationSec * fps - 1) / 4) * 4 + 1);

/** `704x1280` → {704, 1280}. Null when it is not a size. */
export function parseResolution(value: string | undefined): { width: number; height: number } | null {
  const match = /^(\d{2,5})x(\d{2,5})/.exec(value ?? '');
  return match ? { width: Number(match[1]), height: Number(match[2]) } : null;
}
