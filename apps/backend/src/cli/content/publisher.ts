import { RightsChecklistItemKeySchema, routes, type AdminPublicationReview } from '@platform/contracts';
import { AccessConfigService } from '../../modules/access/access-config.service';
import { SeriesService } from '../../modules/catalog/series.service';
import { PublicationService } from '../../modules/studio/publication/publication.service';
import { RightsChecklistService } from '../../modules/studio-core/rights-checklist.service';
import type { Desk } from './desk';
import type { ImportedEpisode, ImportResult } from './importer';
import type { ImportManifest } from './manifest';

const { admin, studio } = routes;

/** Written on every decision, so nobody takes a demo approval for a real one. */
const NOTE =
  'Demo catalogue: test material of the licensed lab kit. The rights of every file are in its record';

/**
 * Finishes an import of the demo catalogue: the producer confirms the rights, the reviewer verifies them and publishes
 * (G6, G8). Two accounts, so the rule that nobody approves their own work holds here too. Real titles never come here:
 * their producer and the owner decide in the panel.
 */
export class DemoPublisher {
  private readonly changes: string[] = [];

  constructor(
    private readonly producer: Desk,
    private readonly reviewer: Desk,
    private readonly log: (line: string) => void,
  ) {}

  /** The episodes as they are now, and what changed: nothing on a second run. */
  async publish(
    manifest: ImportManifest,
    { seriesId, episodes }: ImportResult,
  ): Promise<{ episodes: ImportedEpisode[]; changes: string[] }> {
    this.changes.length = 0;
    const blocked = episodes.filter(({ problems }) => problems.length > 0);
    if (blocked.length > 0)
      throw new Error(
        blocked.map(({ number, problems }) => `Episode ${number}: ${problems.join('; ')}`).join('\n'),
      );
    await this.freeEpisodes(seriesId, manifest);
    const now: ImportedEpisode[] = [];
    for (const episode of episodes) {
      const { id, number, status } = episode;
      if (status === 'PUBLISHED') {
        now.push(episode);
        continue;
      }
      if (status !== 'READY_FOR_REVIEW' && status !== 'APPROVED')
        throw new Error(
          `Episode ${number} is ${status}, and a demo publishes only what waits for its review`,
        );
      await this.verifyRights(id, number);
      now.push({ ...episode, status: await this.publishEpisode(id, number) });
    }
    await this.publishSeries(seriesId);
    return { episodes: now, changes: [...this.changes] };
  }

  /** Before the first publication, which fixes what a viewer was promised. */
  private async freeEpisodes(seriesId: string, { series }: ImportManifest): Promise<void> {
    if (series.contentType === 'FILM') return;
    const title = await this.reviewer.do(admin.getSeries, undefined, (actor) =>
      this.reviewer.get(SeriesService).get(actor, seriesId),
    );
    const { freeEpisodeCount, freeEpisodeCountAuto } = title.access;
    if (freeEpisodeCount === series.freeEpisodeCount && !freeEpisodeCountAuto) return;
    await this.reviewer.do(
      admin.updateSeriesAccess,
      { freeEpisodeCount: series.freeEpisodeCount, dryRun: false, note: NOTE },
      (_actor, body) => this.reviewer.get(AccessConfigService).updateSeries(seriesId, body),
    );
    this.changed(`Free episodes: ${series.freeEpisodeCount}`);
  }

  private async verifyRights(episodeId: string, number: number): Promise<void> {
    const checklists = this.producer.get(RightsChecklistService);
    let checklist = await this.producer.do(studio.getRightsChecklist, undefined, (actor) =>
      checklists.get(actor, episodeId),
    );
    if (checklist.status === 'VERIFIED') return;
    if (checklist.status !== 'SUBMITTED') {
      const items = RightsChecklistItemKeySchema.options.map((key) => ({ key, confirmed: true, note: NOTE }));
      await this.producer.do(studio.setRightsChecklist, { items }, (actor, body) =>
        checklists.set(actor, episodeId, body),
      );
      checklist = await this.producer.do(studio.submitRightsChecklist, undefined, (actor) =>
        checklists.submit(actor, episodeId),
      );
    }
    await this.reviewer.do(
      admin.verifyRightsChecklist,
      { decision: 'VERIFY', checklistId: checklist.id, comment: NOTE },
      (actor, body) => this.reviewer.get(PublicationService).verifyRights(actor, episodeId, body),
    );
    this.changed(`Episode ${number}: rights verified`);
  }

  /** With the tracks of other languages that passed their own gate (G7). The others wait for it. */
  private async publishEpisode(episodeId: string, number: number): Promise<ImportedEpisode['status']> {
    const publication = this.reviewer.get(PublicationService);
    const review: AdminPublicationReview = await this.reviewer.do(
      admin.getPublicationReview,
      undefined,
      (actor) => publication.review(actor, episodeId),
    );
    const { audioTracks, subtitleTracks } = review.media;
    const trackIds = [...audioTracks, ...subtitleTracks]
      .filter(({ state }) => state === 'APPROVED')
      .map(({ id }) => id);
    const { episode } = await this.reviewer.do(
      admin.publishEpisode,
      { contentHash: review.contentHash, trackIds, comment: NOTE },
      (actor, body) => publication.publish(actor, episodeId, body),
    );
    this.changed(`Episode ${number} is public`);
    return episode.status;
  }

  private async publishSeries(seriesId: string): Promise<void> {
    const titles = this.reviewer.get(SeriesService);
    const { status, slug } = await this.reviewer.do(admin.getSeries, undefined, (actor) =>
      titles.get(actor, seriesId),
    );
    if (status === 'PUBLISHED') return;
    await this.reviewer.do(admin.publishSeries, undefined, (actor) => titles.publish(actor, seriesId));
    this.changed(`${slug} is public`);
  }

  private changed(line: string): void {
    this.changes.push(line);
    this.log(line);
  }
}
