import type { FeedSignal } from '@platform/contracts';
import { DAY } from '../../../kernel/util/time';
import { sameLanguage } from '../audience';

/** The inputs and formulas of BR-903 and BR-904. Pure functions: one snapshot always gives one result (BR-911). */

export type Signals = Readonly<Record<FeedSignal, number>>;
export type Weights = Readonly<Record<FeedSignal, number>>;

const SIGNALS: readonly FeedSignal[] = ['cont', 'aff', 'qual', 'lang', 'pop', 'fresh', 'eng', 'rewatch'];
const PRIOR_STARTS = 50;
const PRIOR_SECONDS = 60;
const FRESH_HALF_LIFE_DAYS = 7;
/** Used while nobody has started anything: every series then has the same quality. */
const UNKNOWN_COMPLETION = 0.5;

export const score = (signals: Signals, weights: Weights, penalties: readonly number[]): number =>
  SIGNALS.reduce((sum, name) => sum + weights[name] * signals[name], 0) *
  penalties.reduce((product, factor) => product * factor, 1);

export interface GenreAffinity {
  readonly genreId: string;
  readonly watchSeconds: number;
  /** Sum of the "not interested" answers, zero or negative (BR-910). */
  readonly adjustment: number;
}

/** `aff` per genre, normalized so that the strongest genre of this person is 1. */
export function affinitySignal(
  activeGenreIds: readonly string[],
  affinities: readonly GenreAffinity[],
): Map<string, number> {
  const known = new Map(affinities.map((item) => [item.genreId, item]));
  const total = affinities.reduce((sum, { watchSeconds }) => sum + watchSeconds, 0);
  const raw = activeGenreIds.map((id) => {
    const item = known.get(id);
    const share =
      ((item?.watchSeconds ?? 0) + PRIOR_SECONDS) / (total + PRIOR_SECONDS * activeGenreIds.length);
    return [id, share] as const;
  });
  const highest = Math.max(...raw.map(([, share]) => share), Number.MIN_VALUE);
  return new Map(raw.map(([id, share]) => [id, clamp(share / highest + (known.get(id)?.adjustment ?? 0))]));
}

/** The genres a person watches most. Empty without any watch time, so exploration then draws from everything. */
export const topGenres = (affinities: readonly GenreAffinity[], count: number): string[] =>
  affinities
    .filter(({ watchSeconds }) => watchSeconds > 0)
    .sort((a, b) => b.watchSeconds - a.watchSeconds || compare(a.genreId, b.genreId))
    .slice(0, count)
    .map(({ genreId }) => genreId);

export const meanCompletion = (stats: readonly { starts: number; completes: number }[]): number => {
  const starts = stats.reduce((sum, item) => sum + item.starts, 0);
  return starts === 0 ? UNKNOWN_COMPLETION : stats.reduce((sum, item) => sum + item.completes, 0) / starts;
};

/** Bayesian completion of episodes 1 to 3: a new series starts at the platform mean, not at 0 or 1. */
export const qualitySignal = (starts: number, completes: number, platformMean: number): number =>
  clamp((completes + PRIOR_STARTS * platformMean) / (starts + PRIOR_STARTS));

export const freshnessSignal = (latestEpisodeAt: Date, now: Date): number =>
  0.5 ** (Math.max(0, now.getTime() - latestEpisodeAt.getTime()) / DAY / FRESH_HALF_LIFE_DAYS);

export function languageSignal(
  languages: readonly string[],
  audio: readonly string[],
  subtitles: readonly string[],
): number {
  const [first, ...others] = languages;
  const hears = (language: string) => audio.some((code) => sameLanguage(code, language));
  if (first !== undefined && hears(first)) return 1;
  if (others.some(hears)) return 0.8;
  return languages.some((language) => subtitles.some((code) => sameLanguage(code, language))) ? 0.5 : 0;
}

/** Share of the others that are lower. Equal values share a rank, so without any data everybody has 0. */
export function percentileRanks(values: ReadonlyMap<string, number>): Map<string, number> {
  const sorted = [...values.values()].sort((a, b) => a - b);
  const firstIndex = new Map<number, number>();
  sorted.forEach((value, index) => {
    if (!firstIndex.has(value)) firstIndex.set(value, index);
  });
  return new Map(
    [...values].map(([id, value]) => [
      id,
      sorted.length > 1 ? firstIndex.get(value)! / (sorted.length - 1) : value > 0 ? 1 : 0,
    ]),
  );
}

/** BR-904: items of this series that the person swiped away within three seconds in the last week. */
export const skipPenalty = (fastSkips: number): number => (fastSkips >= 2 ? 0.25 : fastSkips === 1 ? 0.5 : 1);
/** BR-904: a locked item the person cannot open right now. */
export const UNAFFORDABLE_PENALTY = 0.8;

export const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const clamp = (value: number): number => Math.min(1, Math.max(0, value));
