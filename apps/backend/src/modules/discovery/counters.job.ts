import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { JobHandler, type JobHandlerOf } from '../../kernel/jobs/job-handler';
import { CatalogService } from '../catalog/catalog.service';
import type { EpisodeView, SeriesCounters, SeriesView } from '../catalog/catalog.types';
import { EngagementService } from '../engagement/engagement.service';
import { CatalogIndex } from './catalog-index.service';
import { AffinityService } from './feed/affinity.service';

const SERIES = 50;
const PEOPLE = 500;

/**
 * Every hour. Writes the number of likes, favorites and follows into the catalog, counted from the rows, so a lost or
 * repeated change corrects itself. Also counts the 30 days of taste again for people who stopped watching.
 */
@Injectable()
@JobHandler('discovery.counters')
export class CountersHandler implements JobHandlerOf<'discovery.counters'> {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly index: CatalogIndex,
    private readonly engagement: EngagementService,
    private readonly affinity: AffinityService,
  ) {}

  async handle(): Promise<void> {
    const series = await this.index.series('en-US');
    for (let start = 0; start < series.length; start += SERIES) {
      await this.count(series.slice(start, start + SERIES));
    }
    await this.affinity.refreshStale(PEOPLE);
  }

  private async count(series: readonly SeriesView[]): Promise<void> {
    const ids = series.map(({ id }) => id);
    const [counts, likes, episodes] = await Promise.all([
      this.engagement.countsOf(ids),
      this.engagement.episodeLikesOf(ids),
      this.index.episodesOfMany(ids, 'en-US'),
    ]);
    for (const view of series) {
      const own = episodes.get(view.id)!;
      const counted = likes.get(view.id) ?? {};
      const episodeLikes = Object.fromEntries(own.map(({ id }) => [id, counted[id] ?? 0]));
      const counters = { ...counts.get(view.id)!, episodeLikes };
      if (isCurrent(view, own, counters)) continue;
      await this.prisma.inTransaction((tx) => this.catalog.setCounters(tx, view.id, counters));
    }
  }
}

const isCurrent = (
  view: SeriesView,
  episodes: readonly EpisodeView[],
  { likes, favorites, follows, episodeLikes }: Required<SeriesCounters>,
): boolean =>
  view.likeCount === likes &&
  view.favoriteCount === favorites &&
  view.followCount === follows &&
  episodes.every(({ id, likeCount }) => likeCount === episodeLikes[id]);
