import { Injectable } from '@nestjs/common';
import type { SeriesShelfPort, ShelfEntry } from '../engagement/engagement.types';
import { unavailableBecause } from './audience';
import { Cards } from './cards.service';
import { CatalogIndex } from './catalog-index.service';
import { Viewers } from './viewers.service';
import { WatchStates, completedOf, resumeOf } from './watching/watch-state.service';

/** Cards with the progress of the person, for the lists of `engagement`. */
@Injectable()
export class SeriesShelf implements SeriesShelfPort {
  constructor(
    private readonly viewers: Viewers,
    private readonly index: CatalogIndex,
    private readonly watching: WatchStates,
    private readonly cards: Cards,
  ) {}

  async entries(seriesIds: readonly string[], locale?: string): Promise<Map<string, ShelfEntry>> {
    const viewer = await this.viewers.current(locale);
    const views = [...(await this.index.seriesByIds(seriesIds, viewer.locale)).values()].filter(
      (view) => unavailableBecause(view, viewer) === null,
    );
    const watched = await this.watching.of(
      viewer.actor,
      views.map(({ id }) => id),
    );
    // Only titles with progress need their episodes: for the others there is nothing to resume.
    const episodes = await this.index.episodesOfMany([...watched.keys()], viewer.locale);
    const toCard = await this.cards.mapper();
    return new Map(
      views.map((view) => {
        const state = watched.get(view.id);
        const published = new Set(episodes.get(view.id)?.map(({ id }) => id));
        return [
          view.id,
          {
            series: toCard(view),
            completedEpisodes: [...completedOf(state)].filter((id) => published.has(id)).length,
            lastWatchedAt: state?.lastWatchedAt ?? null,
            resume: state ? (resumeOf(state, episodes.get(view.id)!)?.resume ?? null) : null,
          },
        ];
      }),
    );
  }
}
