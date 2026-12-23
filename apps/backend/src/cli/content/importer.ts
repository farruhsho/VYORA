import {
  routes,
  type AdminEpisodeListItem,
  type AdminSeriesDetail,
  type MediaAsset,
  type MediaEpisode,
  type TrackState,
} from '@platform/contracts';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import path from 'node:path';
import { contentHash } from '../../kernel/util/canonical-json';
import { HOUR } from '../../kernel/util/time';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessConfigService } from '../../modules/access/access-config.service';
import { CatalogReadService } from '../../modules/catalog/catalog-read.service';
import { CatalogService } from '../../modules/catalog/catalog.service';
import { APPROVAL_MISSING } from '../../modules/catalog/catalog.types';
import { EpisodesService } from '../../modules/catalog/episodes.service';
import { SeriesService } from '../../modules/catalog/series.service';
import { TaxonomyService } from '../../modules/catalog/taxonomy.service';
import { EpisodeMediaService } from '../../modules/media/episode-media.service';
import { FilesService } from '../../modules/media/files.service';
import { MediaAssetsService } from '../../modules/media/media-assets.service';
import { QcService } from '../../modules/media/qc.service';
import { UploadsService } from '../../modules/media/upload/uploads.service';
import { RightsService } from '../../modules/rights/rights.service';
import type { Desk } from './desk';
import { rightsOf, typeOfFile, type ImportManifest, type ManifestEpisode } from './manifest';

const { admin, media } = routes;

/** The encodes of a film take long. After this time something is wrong, usually no media worker is running. */
const LONGEST_WAIT_MS = 2 * HOUR;
/** A track in one of these states is not there for the cut: it is added again. */
const GONE_TRACKS: ReadonlySet<TrackState> = new Set(['QC_FAILED', 'SUPERSEDED']);

export interface ImporterOptions {
  /** Called between two looks at work that runs in the background. */
  pause: () => Promise<void>;
  log: (line: string) => void;
  /** Texts of real titles wait for a reviewer. */
  reviewState?: 'IN_REVIEW' | 'APPROVED';
  /**
   * New footage replaces the video of an episode that was submitted or published already, which takes it offline until it
   * is published again, and new pictures replace the poster and the cover of the title. Only the demo does that by itself;
   * for real titles a person decides it in the panel.
   */
  renewsFootage?: boolean;
}
export interface ImportedEpisode {
  id: string;
  number: number;
  status: AdminEpisodeListItem['status'];
  /** Why it could not be submitted. Empty when it waits for its approval or is further already. */
  problems: string[];
}
export interface ImportResult {
  seriesId: string;
  episodes: ImportedEpisode[];
  /** What this run created or changed. Empty when everything was there already. */
  changes: string[];
  /** What a person still has to decide. */
  remarks: string[];
}

/**
 * Puts a folder of finished episodes on the platform the way a person does it in the panel: the same services, the same
 * checks, the same audit log. A second run continues where the first one stopped. It never overwrites what somebody
 * changed in the panel, and it does not touch an episode that has left the state of a draft, unless `renewsFootage`.
 *
 * It ends with READY_FOR_REVIEW. Confirming rights and approving a publication are decisions of people (G6, G8).
 */
export class ContentImporter {
  private readonly changes: string[] = [];
  /** Episodes that left the draft and have another video in the folder. */
  private readonly outdated: { number: number; status: AdminEpisodeListItem['status'] }[] = [];

  constructor(
    private readonly desk: Desk,
    private readonly options: ImporterOptions,
  ) {}

  async run(folder: string, manifest: ImportManifest): Promise<ImportResult> {
    this.changes.length = 0;
    this.outdated.length = 0;
    const genreIds = await this.genres(manifest.series.genres);
    const found = await this.find(manifest.series.slug);
    this.requirePermissions(manifest, found);
    const series = await this.series(folder, manifest, genreIds, found);

    const known = new Map((await this.episodesOf(series.id)).map((item) => [item.episodeNumber, item]));
    const drafts: { id: string; number: number; sourceId: string }[] = [];
    const done: ImportedEpisode[] = [];
    for (const episode of [...manifest.episodes].sort((a, b) => a.number - b.number)) {
      const { number } = episode;
      const item = known.get(number);
      // A demo brings every episode to its folder again, also one that a run before was interrupted with.
      const isKept =
        item && item.status !== 'DRAFT' && (!this.options.renewsFootage || item.status === 'REMOVED');
      if (item && isKept) {
        if (item.status !== 'REMOVED' && (await this.hasNewFootage(folder, episode, item.id)))
          this.outdated.push({ number, status: item.status });
        done.push({ id: item.id, number, status: item.status, problems: [] });
        continue;
      }
      const id = item?.id ?? (await this.createEpisode(series.id, manifest, episode));
      drafts.push({ id, number, sourceId: await this.fill(folder, manifest, episode, id) });
    }
    // The encodes run in the background while the files of the next episodes are still on their way.
    for (const draft of drafts) done.push(await this.submit(draft));
    done.sort((a, b) => a.number - b.number);
    return {
      seriesId: series.id,
      episodes: done,
      changes: [...this.changes],
      remarks: await this.remarks(series.id, manifest),
    };
  }

  /** What the title still lacks against its manifest. Asked again after somebody else changed the title. */
  async remarks(seriesId: string, { series }: ImportManifest): Promise<string[]> {
    const footage = this.outdated.map(
      ({ number, status }) =>
        `Episode ${number} is ${status}, and the folder has another video for it. A producer replaces the video in the panel`,
    );
    if (series.contentType === 'FILM') return footage;
    const { freeEpisodeCount } = await this.desk.do(admin.getSeries, undefined, (actor) =>
      this.titles.get(actor, seriesId),
    );
    return freeEpisodeCount === series.freeEpisodeCount
      ? footage
      : [
          `${freeEpisodeCount} episodes are free, and the manifest says ${series.freeEpisodeCount}. The owner changes this in the panel`,
          ...footage,
        ];
  }

  // ---- series -----------------------------------------------------------------------------------

  /** The search of the panel matches parts of slugs, so the exact one is looked for on every page. */
  private async find(slug: string): Promise<AdminSeriesDetail | null> {
    let cursor: string | null = null;
    do {
      const query = admin.listSeries.query.parse({ q: slug, limit: 100, ...(cursor && { cursor }) });
      const page = await this.desk.do(admin.listSeries, undefined, (actor) => this.titles.list(actor, query));
      const row = page.items.find((item) => item.slug === slug);
      if (row) return this.desk.do(admin.getSeries, undefined, (actor) => this.titles.get(actor, row.id));
      cursor = page.nextCursor;
    } while (cursor);
    return null;
  }

  private async genres(slugs: readonly string[]): Promise<string[]> {
    const { items } = await this.desk.do(admin.listGenres, undefined, () =>
      this.desk.get(TaxonomyService).genres(),
    );
    const unknown = slugs.filter((slug) => !items.some((genre) => genre.slug === slug));
    if (unknown.length > 0)
      throw new Error(
        `Unknown genres: ${unknown.join(', ')}. The platform has ${items.map(({ slug }) => slug).join(', ')}`,
      );
    return slugs.map((slug) => items.find((genre) => genre.slug === slug)!.id);
  }

  /** Before the first file is sent, so nobody waits an hour to learn that the last step is not allowed. */
  private requirePermissions({ series }: ImportManifest, found: AdminSeriesDetail | null): void {
    const needed = [admin.createSeries, media.createUpload, media.setEpisodeSource, admin.submitEpisode];
    const refused = needed.filter((route) => !this.desk.may(route));
    if (refused.length > 0)
      throw new Error(
        `This account may not do ${refused.map(({ id }) => id).join(', ')}. Ask the owner for a role`,
      );
    if (found && found.contentType !== series.contentType)
      throw new Error(`"${series.slug}" exists already and is a ${found.contentType}`);
    if (found && found.originalLanguageCode !== series.originalLanguage)
      throw new Error(`"${series.slug}" exists already, and its language is ${found.originalLanguageCode}`);
  }

  private async series(
    folder: string,
    manifest: ImportManifest,
    genreIds: string[],
    found: AdminSeriesDetail | null,
  ): Promise<AdminSeriesDetail> {
    const { series } = manifest;
    const title = found ?? (await this.createSeries(manifest, genreIds));
    const { id } = title;
    for (const [languageCode, { tagline = null, ...texts }] of Object.entries(series.translations)) {
      if (title.translations.some((text) => text.languageCode === languageCode)) continue;
      await this.desk.do(
        admin.putSeriesTranslation,
        { ...texts, tagline, reviewState: this.reviewState },
        (actor, body) => this.titles.putTranslation(actor, id, languageCode, body),
      );
      this.changed(`Title in ${languageCode}: ${texts.title}`);
    }
    // A demo takes new pictures of its folder like new footage. An unchanged file keeps its id, so nothing happens then.
    const pictureOf = async (now: { assetId: string } | null, name: string) => {
      if (now && !this.options.renewsFootage) return null;
      const assetId = await this.upload(folder, manifest, name);
      return assetId === now?.assetId ? null : assetId;
    };
    const posterAssetId = await pictureOf(title.poster, series.poster);
    const coverAssetId = await pictureOf(title.cover, series.cover);
    const pictures = { ...(posterAssetId && { posterAssetId }), ...(coverAssetId && { coverAssetId }) };
    if (Object.keys(pictures).length > 0) {
      await this.desk.do(admin.updateSeries, pictures, (actor, body) => this.titles.update(actor, id, body));
      this.changed('Poster and cover');
    }
    return title;
  }

  private async createSeries(manifest: ImportManifest, genreIds: string[]): Promise<AdminSeriesDetail> {
    const { series, episodes } = manifest;
    const { slug, contentType, originalLanguage, rating, completion, isAiGenerated, freeEpisodeCount } =
      series;
    const { title, synopsis, tagline } = series.translations[originalLanguage]!;
    const created = await this.desk.do(
      admin.createSeries,
      {
        slug,
        contentType,
        originalLanguageCode: originalLanguage,
        title,
        synopsis,
        ...(tagline ? { tagline } : {}),
        rating,
        completion,
        isAiGenerated,
        genreIds,
        aiDisclosure: isAiGenerated
          ? {
              aiVideo: true,
              aiAudio: episodes.some(({ audio }) => audio.some(({ isAiVoice }) => isAiVoice)),
              aiTranslation: episodes.some(({ subtitles }) =>
                subtitles.some(({ isMachineTranslated }) => isMachineTranslated),
              ),
              labelText: null,
            }
          : null,
      },
      (actor, body) => this.titles.create(actor, body),
    );
    this.changed(`${contentType === 'FILM' ? 'Film' : 'Series'} ${slug}: ${title}`);
    // Owners only (economy.config.edit). Without that permission the number stays a remark in the result.
    if (contentType === 'SERIES' && this.desk.may(admin.updateSeriesAccess)) {
      await this.desk.do(
        admin.updateSeriesAccess,
        { freeEpisodeCount, dryRun: false, note: 'The number of free episodes of the import manifest' },
        (_actor, body) => this.desk.get(AccessConfigService).updateSeries(created.id, body),
      );
      this.changed(`Free episodes: ${freeEpisodeCount}`);
    }
    return created;
  }

  // ---- episodes ---------------------------------------------------------------------------------

  private async episodesOf(seriesId: string): Promise<AdminEpisodeListItem[]> {
    const items: AdminEpisodeListItem[] = [];
    let cursor: string | null = null;
    do {
      const query = admin.listEpisodes.query.parse({
        seriesId,
        kind: 'EPISODE',
        limit: 50,
        ...(cursor && { cursor }),
      });
      const page = await this.desk.do(admin.listEpisodes, undefined, (actor) =>
        this.episodes.list(actor, query),
      );
      items.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    return items;
  }

  private async createEpisode(
    seriesId: string,
    { series }: ImportManifest,
    { number, translations }: ManifestEpisode,
  ): Promise<string> {
    const { title, synopsis } = translations[series.originalLanguage]!;
    const { id } = await this.desk.do(
      admin.createEpisode,
      {
        seriesId,
        episodeNumber: number,
        title,
        ...(synopsis ? { synopsis } : {}),
        isAiGenerated: series.isAiGenerated,
      },
      (actor, body) => this.episodes.create(actor, body),
    );
    this.changed(`Episode ${number}: ${title}`);
    return id;
  }

  /** Adds what the draft does not have yet. Returns the file of its picture. */
  private async fill(
    folder: string,
    manifest: ImportManifest,
    { number, video, translations, audio, subtitles }: ManifestEpisode,
    id: string,
  ): Promise<string> {
    const { translations: known } = await this.desk.do(admin.getEpisode, undefined, (actor) =>
      this.episodes.get(actor, id),
    );
    for (const [languageCode, { title, synopsis = null }] of Object.entries(translations)) {
      if (known.some((text) => text.languageCode === languageCode)) continue;
      await this.desk.do(
        admin.putEpisodeTranslation,
        { title, synopsis, reviewState: this.reviewState },
        (actor, body) => this.episodes.putTranslation(actor, id, languageCode, body),
      );
      this.changed(`Episode ${number} in ${languageCode}: ${title}`);
    }

    const sourceId = await this.upload(folder, manifest, video);
    const { videoAssets } = await this.mediaOf(id);
    if (chosenCut(videoAssets)?.sourceAssetId !== sourceId) {
      await this.desk.do(media.setEpisodeSource, { assetId: sourceId }, (actor, body) =>
        this.files.setSource(actor, id, body.assetId),
      );
      this.changed(`Episode ${number}: picture ${video}`);
    }
    for (const { language, file, isAiVoice } of audio) {
      const assetId = await this.upload(folder, manifest, file);
      if (await this.isTrackOf(id, assetId)) continue;
      const isOriginal = language === manifest.series.originalLanguage;
      await this.desk.do(
        media.addEpisodeAudioTrack,
        {
          assetId,
          languageCode: language,
          kind: isOriginal ? 'ORIGINAL' : 'DUB',
          label: await this.nameOf(language),
          isDefault: isOriginal,
          isAiVoice,
        },
        (actor, body) => this.files.addAudioTrack(actor, id, body),
      );
      this.changed(`Episode ${number}: sound ${language}`);
    }
    for (const { language, file, isMachineTranslated } of subtitles) {
      const assetId = await this.upload(folder, manifest, file);
      if (await this.isTrackOf(id, assetId)) continue;
      await this.desk.do(
        media.addEpisodeSubtitleTrack,
        {
          assetId,
          languageCode: language,
          kind: 'SUBTITLES',
          label: await this.nameOf(language),
          isMachineTranslated,
        },
        (actor, body) => this.files.addSubtitleTrack(actor, id, body),
      );
      this.changed(`Episode ${number}: subtitles ${language}`);
    }
    return sourceId;
  }

  /** Waits for the encodes and the quality check, then puts the episode into the publishing queue. */
  private async submit(draft: { id: string; number: number; sourceId: string }): Promise<ImportedEpisode> {
    const { id, number } = draft;
    const problems = await this.until(`Episode ${number}`, () => this.problemsOf(draft));
    const { status: now } = await this.desk.do(admin.getEpisode, undefined, (actor) =>
      this.episodes.get(actor, id),
    );
    if (problems.length > 0) return { id, number, status: now, problems };
    // New footage takes a public episode offline, and it goes back into the queue. Every other one stays where it is.
    if (now !== 'DRAFT' && now !== 'UNPUBLISHED') return { id, number, status: now, problems: [] };
    const { status } = await this.desk.do(admin.submitEpisode, undefined, (actor) =>
      this.episodes.submit(actor, id),
    );
    this.changed(`Episode ${number} waits for its review`);
    return { id, number, status, problems: [] };
  }

  /** Null while something is still running. */
  private async problemsOf({ id, sourceId }: { id: string; sourceId: string }): Promise<string[] | null> {
    const { videoAssets, audioTracks, subtitleTracks } = await this.mediaOf(id);
    const [cut] = videoAssets
      .filter(({ sourceAssetId }) => sourceAssetId === sourceId)
      .sort((a, b) => b.encodeVersion - a.encodeVersion);
    if (cut?.status === 'FAILED')
      return [`The video could not be packaged: ${cut.failedReason ?? 'no reason'}`];
    if (cut?.status !== 'READY') return null;
    const tracks = [...audioTracks, ...subtitleTracks];
    if (tracks.some(({ state }) => state === 'GENERATING')) return null;
    if (!(await this.desk.get(QcService).latestOfVideo(cut.id))) return null;
    const blockers = await this.desk
      .get(PrismaService)
      .inTransaction((tx) => this.desk.get(CatalogService).publicationBlockers(tx, id));
    // The gate hears about the finished check a moment later.
    if (blockers.some(({ code }) => code === 'QC_NOT_RECORDED')) return null;
    return blockers.filter(({ code }) => code !== APPROVAL_MISSING).map(({ message }) => message);
  }

  private mediaOf(episodeId: string) {
    return this.desk.do(media.getEpisodeMedia, undefined, (actor) =>
      this.files.get(actor, episodeId, ['content.preview', 'content.edit']),
    );
  }

  /** A track of this file for the cut that the episode gets. Tracks belong to one cut. */
  private async isTrackOf(episodeId: string, assetId: string): Promise<boolean> {
    const { videoAssets, audioTracks, subtitleTracks } = await this.mediaOf(episodeId);
    const cut = chosenCut(videoAssets);
    const own = new Set(
      [...audioTracks, ...subtitleTracks]
        .filter(({ videoAssetId, state }) => videoAssetId === cut?.id && !GONE_TRACKS.has(state))
        .map(({ id }) => id),
    );
    const { uses } = await this.asset(assetId);
    return uses.some(({ entityId }) => own.has(entityId));
  }

  /** Whether the folder has another video than the one the episode plays, or is being packaged for it. */
  private async hasNewFootage(
    folder: string,
    { video }: ManifestEpisode,
    episodeId: string,
  ): Promise<boolean> {
    const cut = chosenCut((await this.mediaOf(episodeId)).videoAssets);
    if (!cut) return true;
    const source = await this.desk.get(MediaAssetsService).views([cut.sourceAssetId]);
    return source.get(cut.sourceAssetId)?.sha256 !== (await hashOf(path.join(folder, video)));
  }

  private async nameOf(languageCode: string): Promise<string> {
    const languages = await this.desk.get(CatalogReadService).languages();
    return languages.find(({ code }) => code === languageCode)?.nativeName ?? languageCode;
  }

  // ---- files ------------------------------------------------------------------------------------

  /** Sends a file in parts, like the panel, and waits until it passed the checks. A known file is not sent again. */
  private async upload(folder: string, manifest: ImportManifest, name: string): Promise<string> {
    const file = path.join(folder, name);
    const sha256 = await hashOf(file);
    const rights = rightsOf(manifest, name);
    const known = await this.known(sha256);
    if (known) {
      await this.keepRights(known, name, rights);
      return known;
    }
    const { kind, mimeType } = typeOfFile(name)!;
    const { size: sizeBytes } = await stat(file);
    const session = await this.desk.do(
      media.createUpload,
      { kind, mimeType: mimeType as never, filename: path.posix.basename(name), sizeBytes, sha256, rights },
      (actor, body) => this.uploads.create(actor, body),
    );
    const { uploadId, partCount, partSizeBytes } = session;
    this.options.log(`Sending ${name} (${(sizeBytes / 1024 / 1024).toFixed(1)} MB)`);
    const parts: { partNumber: number; etag: string }[] = [];
    for (let partNumber = 1; partNumber <= partCount; partNumber++) {
      const start = (partNumber - 1) * partSizeBytes;
      const length = Math.min(partSizeBytes, sizeBytes - start);
      const etag =
        session.transport === 'API'
          ? await this.sendToApi(uploadId, partNumber, file, start, length)
          : await this.sendToStorage(uploadId, partNumber, file, start, length);
      parts.push({ partNumber, etag });
    }
    await this.desk.do(media.completeUpload, { parts }, (actor, body) =>
      this.uploads.complete(actor, uploadId, body),
    );
    await this.until(name, async () => {
      const { status, rejectionReason } = await this.asset(uploadId);
      if (status === 'REJECTED') throw new Error(`${name} was refused: ${rejectionReason ?? 'no reason'}`);
      if (status === 'DELETED') throw new Error(`Somebody deleted ${name} while it was being checked`);
      return status === 'READY' || null;
    });
    this.changed(`File ${name}`);
    return uploadId;
  }

  private async sendToApi(
    uploadId: string,
    partNumber: number,
    file: string,
    start: number,
    length: number,
  ): Promise<string> {
    const bytes = createReadStream(file, { start, end: start + length - 1 });
    const { etag } = await this.desk.do(media.uploadPart, undefined, (actor) =>
      this.uploads.writePart(actor, uploadId, partNumber, bytes, length),
    );
    return etag;
  }

  private async sendToStorage(
    uploadId: string,
    partNumber: number,
    file: string,
    start: number,
    length: number,
  ): Promise<string> {
    const { parts } = await this.desk.do(
      media.createUploadPartUrls,
      { partNumbers: [partNumber] },
      (actor, body) => this.uploads.partUrls(actor, uploadId, body.partNumbers),
    );
    const { url, headers } = parts[0]!;
    const answer = await fetch(url, { method: 'PUT', headers, body: await readPart(file, start, length) });
    const etag = answer.headers.get('etag');
    if (!answer.ok || !etag) throw new Error(`The storage answered ${answer.status} to part ${partNumber}`);
    return etag;
  }

  /** The same bytes from an earlier run of the same account. */
  private async known(sha256: string): Promise<string | null> {
    const { userId, isTestAccount } = this.desk.actor;
    const scan = await this.desk.get(PrismaService).uploadScan.findFirst({
      where: {
        contentSha256: sha256,
        asset: { uploadedById: userId, isTest: isTestAccount, status: 'READY' },
      },
      orderBy: { scannedAt: 'desc' },
      select: { assetId: true },
    });
    return scan?.assetId ?? null;
  }

  /** A correction in the manifest must reach the record, or the platform would show a licence that nobody gave. */
  private async keepRights(
    assetId: string,
    name: string,
    rights: ReturnType<typeof rightsOf>,
  ): Promise<void> {
    const { rights: record } = await this.asset(assetId);
    const before = record && media.setAssetRights.body.safeParse(withoutNulls(record)).data;
    if (before && contentHash(before) === contentHash(rights)) return;
    await this.desk.do(media.setAssetRights, rights, (actor, body) =>
      this.desk.get(RightsService).setAssetRights(actor, assetId, body),
    );
    this.changed(`Rights of ${name}`);
  }

  private asset(assetId: string): Promise<MediaAsset> {
    return this.desk.do(media.getAsset, undefined, (actor) =>
      this.desk.get(FilesService).get(actor, assetId),
    );
  }

  // ---- helpers ----------------------------------------------------------------------------------

  private async until<T>(what: string, look: () => Promise<T | null>): Promise<T> {
    const started = Date.now();
    for (;;) {
      const found = await look();
      if (found !== null) return found;
      if (Date.now() - started > LONGEST_WAIT_MS)
        throw new Error(
          `${what} is not finished after two hours. Is a process with PROCESS_ROLE=worker-media running?`,
        );
      await this.options.pause();
    }
  }

  private changed(line: string): void {
    this.changes.push(line);
    this.options.log(line);
  }

  private get reviewState() {
    return this.options.reviewState ?? 'IN_REVIEW';
  }
  private get titles() {
    return this.desk.get(SeriesService);
  }
  private get episodes() {
    return this.desk.get(EpisodesService);
  }
  private get files() {
    return this.desk.get(EpisodeMediaService);
  }
  private get uploads() {
    return this.desk.get(UploadsService);
  }
}

/** The cut that viewers get or will get when its package is done: the newest one that did not fail or was replaced. */
export function chosenCut(
  videoAssets: MediaEpisode['videoAssets'],
): MediaEpisode['videoAssets'][number] | null {
  return (
    videoAssets
      .filter(({ status }) => status === 'PENDING' || status === 'PROCESSING' || status === 'READY')
      .sort((a, b) => b.encodeVersion - a.encodeVersion)[0] ?? null
  );
}

export async function hashOf(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

async function readPart(file: string, start: number, length: number): Promise<Uint8Array<ArrayBuffer>> {
  const handle = await open(file);
  try {
    const bytes = new Uint8Array(length);
    await handle.read(bytes, 0, length, start);
    return bytes;
  } finally {
    await handle.close();
  }
}

/** The fields that a person writes, without those that the platform adds. */
const withoutNulls = ({
  rightsType,
  licensor,
  licenseRef,
  territories,
  startsAt,
  endsAt,
  documentAssetId,
  notes,
}: NonNullable<MediaAsset['rights']>) =>
  Object.fromEntries(
    Object.entries({
      rightsType,
      licensor,
      licenseRef,
      territories,
      startsAt,
      endsAt,
      documentAssetId,
      notes,
    }).filter(([, value]) => value !== null),
  );
