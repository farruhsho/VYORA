import type { AdminAccessImpact, AdminSeriesAccess } from '@platform/contracts';
import type { EpisodeAccessFacts } from '../catalog/catalog.types';
import { effectiveType, type EffectiveType } from './access-rules';

/** The part of an episode that a change of the access settings can touch. */
export interface EpisodeSetting extends Pick<
  EpisodeAccessFacts,
  'episodeId' | 'kind' | 'sequenceIndex' | 'accessOverride' | 'earlyAccessUntil'
> {
  coinPrice: number | null;
  wasPublic: boolean;
}

/** Access settings of a series with all its episodes, as they are at one moment. */
export interface SeriesSetting {
  access: AdminSeriesAccess;
  episodes: readonly EpisodeSetting[];
}

const typeOf = ({ access }: SeriesSetting, episode: EpisodeSetting): EffectiveType =>
  effectiveType({
    ...episode,
    accessTier: access.accessTier,
    freeEpisodeCount: access.freeEpisodeCount,
  });

/** What viewers see: the type, and the price while the episode can be opened with coins. */
function shownOf(setting: SeriesSetting, episode: EpisodeSetting) {
  const { coinUnlockEnabled, coinPriceDefault, platformDefaultPrice } = setting.access;
  const access = typeOf(setting, episode);
  const price = episode.coinPrice ?? coinPriceDefault ?? platformDefaultPrice;
  return { access, coinPrice: access === 'LOCKED' && coinUnlockEnabled ? price : null };
}

/** Episodes that everybody could watch before and that are closed now (BR-106). */
export function closedEpisodes(before: SeriesSetting, after: SeriesSetting): string[] {
  const now = new Map(after.episodes.map((episode) => [episode.episodeId, episode]));
  return before.episodes
    .filter((episode) => episode.wasPublic && typeOf(before, episode) === 'FREE')
    .filter(({ episodeId }) => {
      const next = now.get(episodeId);
      return next !== undefined && typeOf(after, next) !== 'FREE';
    })
    .map(({ episodeId }) => episodeId);
}

/** "Episodes 1-10 free, 11-62 locked, 50 coins", how many change, and what looks like a mistake. */
export function impactOf(
  before: SeriesSetting,
  after: SeriesSetting,
): Pick<AdminAccessImpact, 'ranges' | 'episodesChanged' | 'warnings'> {
  const old = new Map(before.episodes.map((episode) => [episode.episodeId, episode]));
  const numbered = after.episodes
    .filter(({ kind, sequenceIndex }) => kind === 'EPISODE' && sequenceIndex !== null)
    .sort((a, b) => a.sequenceIndex! - b.sequenceIndex!);
  const ranges: AdminAccessImpact['ranges'] = [];
  for (const episode of numbered) {
    const index = episode.sequenceIndex!;
    const { access, coinPrice } = shownOf(after, episode);
    const last = ranges.at(-1);
    if (last?.toIndex === index - 1 && last.access === access && last.coinPrice === coinPrice)
      last.toIndex = index;
    else ranges.push({ fromIndex: index, toIndex: index, access, coinPrice });
  }
  const isFreeOf = numbered.map((episode) => typeOf(after, episode) === 'FREE');
  const hasUnlockMethod = after.access.coinUnlockEnabled || after.access.adUnlockEnabled;
  return {
    ranges,
    episodesChanged: after.episodes.filter((episode) => {
      const was = old.get(episode.episodeId);
      return was !== undefined && isChanged(before, was, after, episode);
    }).length,
    warnings: [
      ...(numbered.some((episode) => typeOf(after, episode) === 'LOCKED') && !hasUnlockMethod
        ? (['NO_UNLOCK_METHOD'] as const)
        : []),
      ...(numbered.length > 0 && isFreeOf.every(Boolean) ? (['WHOLE_SERIES_FREE'] as const) : []),
      ...(numbered.length > 0 && !isFreeOf.some(Boolean) ? (['NO_FREE_EPISODE'] as const) : []),
    ],
  };
}

const isChanged = (
  before: SeriesSetting,
  was: EpisodeSetting,
  after: SeriesSetting,
  is: EpisodeSetting,
): boolean => {
  const [old, now] = [shownOf(before, was), shownOf(after, is)];
  return (
    old.access !== now.access ||
    old.coinPrice !== now.coinPrice ||
    was.earlyAccessUntil?.getTime() !== is.earlyAccessUntil?.getTime()
  );
};
