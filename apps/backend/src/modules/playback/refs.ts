import type { EpisodeRef, SeriesRef } from '@platform/contracts';
import type { EpisodeView, SeriesView } from '../catalog/catalog.types';

export const seriesRef = ({
  id,
  contentType,
  slug,
  title,
  poster,
  isAiGenerated,
}: SeriesView): SeriesRef => ({
  id,
  contentType,
  slug,
  title,
  poster,
  isAiGenerated,
});

/** Null for a trailer, which has no number. */
export const episodeRef = ({ id, number, title, durationMs, thumbnail }: EpisodeView): EpisodeRef | null =>
  number === null ? null : { id, number, title, durationMs, thumbnail };
