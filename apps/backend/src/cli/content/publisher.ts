import { RightsChecklistItemKeySchema, routes, type AdminPublicationReview } from '@platform/contracts';
import { AuditService } from '../../kernel/audit/audit.service';
import { AccessConfigService } from '../../modules/access/access-config.service';
import { SeriesService } from '../../modules/catalog/series.service';
import { TracksService } from '../../modules/media/tracks.service';
import { PublicationService } from '../../modules/studio/publication/publication.service';
import { RightsChecklistService } from '../../modules/studio-core/rights-checklist.service';
import { PrismaService } from '../../prisma/prisma.service';
import type { Desk } from './desk';
import { chosenCut, type ImportedEpisode, type ImportResult } from './importer';
import type { ImportManifest } from './manifest';

const { admin, studio, localization } = routes;

/** Written on every decision, so nobody takes a demo approval for a real one. */
const NOTE =
  'Demo catalogue: test material of the licensed lab kit. The rights of every file are in its record';

/**
 * Finishes an import of the demo catalogue: the producer confirms the rights, the reviewer verifies them, approves the
 * other languages (G7) and publishes (G6, G8). Two accounts, so the rule that nobody approves their own work holds here too. Real titles never come here:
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
      const languages = await this.approveLanguages(id, number, manifest.series.originalLanguage);
      if (status === 'PUBLISHED') {
        // A dub or subtitles that came to a public episode later go live on their own (BR-1001).
        if (languages > 0) await this.publishEpisode(id, number);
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

  /**
   * Gate G7 of the demo: the reviewer approves the dubs and subtitles of other languages that passed their automated check
   * (BR-1106: a track that failed it is QC_FAILED, never IN_REVIEW). Only tracks of the cut the episode gets: a track of an
   * older cut can never go live. The decision names the reviewer on the track and in the audit log, with the note that
   * it is a demo. Real titles get G7 from a person in the localization desk (W4-6). Returns how many were approved.
   */
  private async approveLanguages(episodeId: string, number: number, original: string): Promise<number> {
    const review: AdminPublicationReview = await this.reviewer.do(
      admin.getPublicationReview,
      undefined,
      (actor) => this.reviewer.get(PublicationService).review(actor, episodeId),
    );
    const cut = chosenCut(review.media.videoAssets);
    const waiting = [
      ...review.media.audioTracks.map((track) => ({ ...track, trackType: 'AUDIO' as const })),
      ...review.media.subtitleTracks.map((track) => ({ ...track, trackType: 'SUBTITLE' as const })),
    ].filter(
      ({ state, languageCode, videoAssetId }) =>
        state === 'IN_REVIEW' && languageCode !== original && cut !== null && videoAssetId === cut.id,
    );
    const byLanguage = new Map<string, typeof waiting>();
    for (const track of waiting)
      byLanguage.set(track.languageCode, [...(byLanguage.get(track.languageCode) ?? []), track]);
    for (const [languageCode, tracks] of [...byLanguage].sort(([a], [b]) => a.localeCompare(b))) {
      await this.reviewer.do(
        localization.decideVersion,
        {
          tracks: tracks.map(({ trackType, id }) => ({ trackType, trackId: id })),
          decision: 'APPROVED',
          comment: NOTE,
        },
        (actor, body) =>
          this.reviewer.get(PrismaService).inTransaction(async (tx) => {
            for (const { trackType, trackId } of body.tracks)
              await this.reviewer
                .get(TracksService)
                .transition(tx, { type: trackType, id: trackId }, 'APPROVED', { userId: actor.userId });
            this.reviewer.get(AuditService).record(tx, {
              action: 'localization.version.decide',
              entityType: 'episode',
              entityId: episodeId,
              after: {
                languageCode,
                decision: body.decision,
                tracks: body.tracks.map(({ trackType, trackId }) => ({ trackType, trackId })),
              },
              reasonText: NOTE,
            });
          }),
      );
      this.changed(`Episode ${number}: ${languageCode} approved (G7)`);
    }
    return waiting.length;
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
