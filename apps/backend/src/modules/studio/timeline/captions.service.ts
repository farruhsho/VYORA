import type { Screenplay } from '@platform/contracts';
import {
  areInPlace,
  captionText,
  cuesOf,
  linesOf,
  speechesOf,
  srtOf,
  withCorrections,
  type CaptionLine,
  type CaptionShot,
} from '@platform/contracts/dist/captions';
import type {
  CaptionsForViewers,
  EpisodeCaptions,
  SaveCaptionsRequest,
} from '@platform/contracts/dist/captions-schema';
import { boardOfScript, spokenFieldsOf } from '@platform/contracts/dist/script-text';
import { Injectable } from '@nestjs/common';
import type { Episode } from '@prisma/client';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { StaffOperationsService } from '../../../kernel/staff-operations/staff-operations.service';
import { MINUTE, SECOND, iso } from '../../../kernel/util/time';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { MediaAssetsService, type StoredFile } from '../../media/media-assets.service';
import type { RenderParams } from '../../media/media.types';
import { TracksService } from '../../media/tracks.service';
import { inWorkDirectory } from '../../media/work-directory';
import { StoryAccess, refuseSandbox } from '../story/story-access';
import { captionsOf, windowsOf, type FilmCaptions } from './film-captions';
import { filmParamsOf, planFilm, type FilmParams } from './film-plan';
import { FilmPlans } from './film-plans.service';
import { assetIdsOf, existingFiles, fitsEpisode } from './film-views';
import { lockFilms } from './films.service';

type Db = Tx | PrismaService;
type EpisodeRow = Pick<Episode, 'id' | 'status' | 'originalLanguageCode'>;

/** The finished film that the card «Фильм» shows. */
interface Film {
  renderId: string;
  /** The whole row, with keys that `FilmParams` does not know. */
  params: FilmParams;
  assetId: string;
  saved: FilmCaptions | null;
}
type Reading = { view: EpisodeCaptions; film: Film | null };

const STORE_TIMEOUT_MS = 30 * SECOND;
/** The event of a finished package comes within seconds. After this time nobody waits for it any more. */
const ATTACH_MS = 2 * MINUTE;

/** Subtitles of a film from the words of its script (docs/design/VIDEO_STUDIO_SPEC.md, section 9.12). */
@Injectable()
export class CaptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly operations: StaffOperationsService,
    private readonly assets: MediaAssetsService,
    private readonly tracks: TracksService,
    private readonly access: StoryAccess,
    private readonly plans: FilmPlans,
  ) {}

  async get(actor: UserActor, episodeId: string): Promise<EpisodeCaptions> {
    const { episode } = await this.access.episode(actor, episodeId, 'studio.project.read');
    return (await this.read(this.prisma, episode)).view;
  }

  /**
   * «Готово»: writes the file, and makes it a track when this film is the video of the episode. Otherwise the track follows
   * when it becomes that (`followVideo`). The same lines again change nothing.
   */
  async save(actor: UserActor, episodeId: string, body: SaveCaptionsRequest): Promise<EpisodeCaptions> {
    const { project, episode } = await this.access.episode(actor, episodeId, 'content.edit');
    refuseSandbox(project);
    const lines = body.lines.map(cleaned);
    const before = requireLines(await this.read(this.prisma, episode), body, lines);
    const cues = cuesOf(before.view.shots, lines);
    const stored = await this.store(srtOf(cues));
    let isUsed = false;
    try {
      return await this.prisma.inTransaction((tx) =>
        this.operations.once(tx, async () => {
          await lockFilms(tx, episodeId);
          // Another film may have been finished, or other lines saved, since the file was written.
          const { view, film } = requireLines(await this.read(tx, episode), body, lines);
          const known = film.saved && isSame(film.saved.lines, lines) ? film.saved : null;
          // In an outdated film even the same lines are saved: he has decided for them, and against his newer ones.
          const captions =
            known && view.state === 'SAVED'
              ? known
              : {
                  savedAt: iso(this.clock.now()),
                  assetId: known?.assetId ?? (await this.addFile(tx, film, stored)),
                  lines,
                };
          if (captions !== known) await this.keep(tx, film, captions);
          isUsed = known === null;
          const trackId = await this.addTrack(tx, episode, film.assetId, captions);
          this.audit.record(tx, {
            action: 'studio.captions.save',
            entityType: 'render_job',
            entityId: film.renderId,
            after: {
              episodeId,
              languageCode: episode.originalLanguageCode,
              assetId: captions.assetId,
              trackId,
              lines: cues.length,
              corrected: lines.filter(({ said, text }) => said !== text).length,
              removed: lines.length - cues.length,
              duplicate: captions === known,
            },
          });
          return (await this.read(tx, episode)).view;
        }),
      );
    } catch (error) {
      isUsed = false;
      throw error;
    } finally {
      // A second press, or a refusal. Nothing names this file.
      if (!isUsed) await this.assets.discard(stored).catch(() => {});
    }
  }

  /**
   * A video of an episode is ready to be played. When it is a film whose subtitles somebody has saved before, they become
   * its track now, also in place of older ones of the same film. A track that somebody has uploaded for this video stays.
   * Lines that he has corrected in another film since wait for him: the card says that they are old.
   */
  async followVideo(videoAssetId: string): Promise<void> {
    const video = await this.prisma.videoAsset.findUnique({
      where: { id: videoAssetId },
      select: { episodeId: true, sourceAssetId: true, contentHash: true, episode: true },
    });
    if (!video) return;
    const { episode, episodeId, sourceAssetId, contentHash } = video;
    await this.prisma.inTransaction(async (tx) => {
      await lockFilms(tx, episodeId);
      const films = await this.filmsOf(tx, episodeId);
      const film = films.find(({ outputs }) => assetIdsOf(outputs).includes(sourceAssetId));
      const captions = captionsOf(film?.params);
      if (!film || !captions || !isSame(withNewer(captions, film, films), captions.lines)) return;
      const others = await tx.subtitleTrack.count({
        where: {
          episodeId,
          languageCode: episode.originalLanguageCode,
          kind: 'SUBTITLES',
          state: { not: 'QC_FAILED' },
          videoAsset: { contentHash },
          OR: [
            { assetId: null },
            { localizationJobId: { not: null } },
            { file: { uploadedById: { not: null } } },
          ],
        },
      });
      if (others > 0) return;
      const trackId = await this.addTrack(tx, episode, sourceAssetId, captions);
      if (trackId === null) return;
      this.audit.record(tx, {
        action: 'studio.captions.attach',
        entityType: 'render_job',
        entityId: film.id,
        after: { episodeId, videoAssetId, assetId: captions.assetId, trackId },
      });
    });
  }

  // ---- reading ------------------------------------------------------------------------------------

  private async read(db: Db, episode: EpisodeRow): Promise<Reading> {
    const { id: episodeId, originalLanguageCode: languageCode } = episode;
    const [rows, language] = await Promise.all([
      this.filmsOf(db, episodeId),
      db.language.findUnique({ where: { code: languageCode }, select: { maxReadingCps: true } }),
    ]);
    const files = await existingFiles(
      db,
      rows.flatMap(({ outputs }) => assetIdsOf(outputs)),
    );
    const empty: EpisodeCaptions = {
      episodeId,
      state: 'NONE',
      reason: 'NO_FILM',
      languageCode,
      renderId: null,
      filmAssetId: null,
      shots: [],
      lines: [],
      maxReadingCps: language?.maxReadingCps ?? 20,
      savedAt: null,
      fileAssetId: null,
      forViewers: null,
    };
    const row = rows.find(({ outputs }) => assetIdsOf(outputs).some((id) => files.has(id)));
    const params = filmParamsOf(row?.params);
    if (!row || !params?.report) return { view: empty, film: null };

    const film: Film = {
      renderId: row.id,
      params,
      assetId: assetIdsOf(row.outputs).find((id) => files.has(id))!,
      saved: captionsOf(params),
    };
    const ofFilm = { ...empty, renderId: film.renderId, filmAssetId: film.assetId };
    const windows = windowsOf(params);
    const withLines = (lines: readonly CaptionLine[]) =>
      windows.filter(({ shotId }) => lines.some((line) => line.shotId === shotId));
    if (film.saved) {
      const { savedAt, assetId } = film.saved;
      const lines = withNewer(film.saved, row, rows);
      const view: EpisodeCaptions = {
        ...ofFilm,
        state: isSame(lines, film.saved.lines) ? 'SAVED' : 'OUTDATED',
        reason: null,
        shots: withLines(lines),
        lines,
        savedAt,
        fileAssetId: assetId,
        forViewers: await this.forViewers(db, episode, film, assetId),
      };
      return { view, film };
    }

    const speeches = await this.speeches(db, params);
    const shots = windows.map((window): CaptionShot => ({
      ...window,
      speeches: speeches.get(window.shotId) ?? [],
    }));
    const fresh = linesOf(shots);
    if (fresh.length === 0)
      return { view: { ...ofFilm, reason: await this.whyNone(db, episodeId, params, speeches) }, film };
    const other = lastSaved(rows, row.id);
    const lines = other ? correctedBy(other, fresh, params) : fresh;
    const state = other ? 'OUTDATED' : 'SUGGESTED';
    return { view: { ...ofFilm, state, reason: null, shots: withLines(lines), lines }, film };
  }

  /** «Nobody speaks» is said of a whole episode, and only when every shot of it says so itself. */
  private async whyNone(
    db: Db,
    episodeId: string,
    { takes, skipped, missing }: FilmParams,
    speeches: ReadonlyMap<string, readonly string[]>,
  ): Promise<EpisodeCaptions['reason']> {
    if (takes.some(({ shotId }) => !speeches.has(shotId))) return 'NO_SCRIPT';
    if (skipped.length > 0 || missing.length > 0) return 'NOT_WHOLE';
    // A shot may have been added since the film was joined.
    const now = planFilm(await this.plans.board(episodeId, db));
    return now?.isComplete ? 'NO_WORDS' : 'NOT_WHOLE';
  }

  /** Finished films of an episode, the newest first. */
  private filmsOf(db: Db, episodeId: string) {
    return db.renderJob.findMany({
      where: { episodeId, kind: 'EPISODE_ASSEMBLY', status: 'SUCCEEDED' },
      select: { id: true, params: true, outputs: true },
      orderBy: [{ queuedAt: 'desc' }, { id: 'desc' }],
    });
  }

  /**
   * What is said in each shot of the film. The board has the words of the script, with what a person changed there since;
   * for a shot whose text on the board names no line, the script it was made from is asked. A shot that is in neither is
   * missing, as is one that was deleted.
   */
  private async speeches(db: Db, { takes }: FilmParams): Promise<Map<string, string[]>> {
    const shots = await db.shot.findMany({
      where: { id: { in: takes.map(({ shotId }) => shotId) } },
      select: {
        id: true,
        shotNumber: true,
        description: true,
        scene: { select: { sceneNumber: true, heading: true, scriptVersionId: true } },
      },
    });
    const versions = await db.scriptVersion.findMany({
      where: { id: { in: [...new Set(shots.map(({ scene }) => scene.scriptVersionId))] } },
      select: { id: true, content: true },
    });
    const scripts = new Map(
      versions.map(({ id, content }) => [
        id,
        boardOfScript(content as unknown as Pick<Screenplay, 'scenes'>).scenes,
      ]),
    );
    const result = new Map<string, string[]>();
    for (const { id, shotNumber, description, scene } of shots) {
      const written = scripts
        .get(scene.scriptVersionId)
        ?.find(({ sceneNumber, heading }) => sceneNumber === scene.sceneNumber && heading === scene.heading)
        ?.shots[shotNumber - 1]?.description;
      const fields = [description, written]
        .map((text) => spokenFieldsOf(text ?? ''))
        .find((own) => own.length > 0);
      if (fields) result.set(id, fields.flatMap(speechesOf));
    }
    return result;
  }

  /** The newest video of the episode, when it was made from this film. */
  private async cutOf(db: Db, episodeId: string, filmAssetId: string) {
    const cut = await db.videoAsset.findFirst({
      where: { episodeId, status: { in: ['PENDING', 'PROCESSING', 'READY'] } },
      orderBy: { encodeVersion: 'desc' },
      select: { id: true, sourceAssetId: true, contentHash: true, readyAt: true },
    });
    return cut?.sourceAssetId === filmAssetId ? cut : null;
  }

  private async forViewers(
    db: Db,
    { id: episodeId, status }: EpisodeRow,
    film: Film,
    assetId: string,
  ): Promise<CaptionsForViewers | null> {
    const cut = await this.cutOf(db, episodeId, film.assetId);
    // A film that viewers can never get says nothing about them.
    if (!cut) return fitsEpisode(film.params) ? 'NOT_EPISODE_VIDEO' : null;
    const track = await db.subtitleTrack.findFirst({
      where: { assetId, videoAsset: { contentHash: cut.contentHash } },
      orderBy: { version: 'desc' },
      select: { state: true },
    });
    if (track?.state === 'QC_FAILED' || (!track && (await this.isLate(db, cut)))) return 'FAILED';
    // Somebody has put another file in its place.
    if (track?.state === 'SUPERSEDED') return null;
    if (status !== 'PUBLISHED') return 'WITH_EPISODE';
    return track?.state === 'PUBLISHED' ? 'ON' : 'NOT_RELEASED';
  }

  /** The video has been the one of the episode for so long that its track would be there. */
  private async isLate(db: Db, { id, readyAt }: { id: string; readyAt: Date | null }): Promise<boolean> {
    if (readyAt === null) return false;
    const chosen = await db.episodeAsset.findFirst({
      where: { videoAssetId: id, role: 'MASTER_VIDEO', isCurrent: true },
      select: { updatedAt: true },
    });
    const since = Math.max(readyAt.getTime(), chosen?.updatedAt.getTime() ?? 0);
    return this.clock.now().getTime() - since > ATTACH_MS;
  }

  // ---- writing ------------------------------------------------------------------------------------

  private store(content: string): Promise<StoredFile> {
    return inWorkDirectory(async (directory) => {
      const file = path.join(directory, 'subtitles.srt');
      await writeFile(file, content, 'utf8');
      return this.assets.storeSubtitles(
        { file, directory, mimeType: 'application/x-subrip' },
        AbortSignal.timeout(STORE_TIMEOUT_MS),
      );
    });
  }

  /** The row of the file, with the rights of the film and its name: «Завтра тебя хоронят, серия 1.srt». */
  private async addFile(tx: Tx, film: Film, stored: StoredFile): Promise<string> {
    const source = await tx.mediaAsset.findUniqueOrThrow({
      where: { id: film.assetId },
      select: { id: true, projectId: true, isTest: true, originalFilename: true },
    });
    const name = (source.originalFilename ?? 'dastovia').replace(/\.[^.]+$/, '');
    return this.assets.addDerived(tx, source, { ...stored, filename: `${name}.srt` });
  }

  /** The file that these lines replace goes, unless a track was made from it. */
  private async keep(tx: Tx, { renderId, params, saved }: Film, captions: FilmCaptions): Promise<void> {
    await tx.renderJob.update({
      where: { id: renderId },
      data: { params: { ...params, captions } as unknown as RenderParams },
    });
    if (!saved || saved.assetId === captions.assetId) return;
    const tracks = await tx.subtitleTrack.count({ where: { assetId: saved.assetId } });
    if (tracks === 0) await this.assets.remove(tx, saved.assetId);
  }

  /** Null when there is nothing to add: this film is not the video of the episode, or the track is there already. */
  private async addTrack(
    tx: Tx,
    { id: episodeId, originalLanguageCode: languageCode }: EpisodeRow,
    filmAssetId: string,
    { assetId }: FilmCaptions,
  ): Promise<string | null> {
    const cut = await this.cutOf(tx, episodeId, filmAssetId);
    if (!cut) return null;
    const known = await tx.subtitleTrack.count({
      where: { assetId, state: { not: 'QC_FAILED' }, videoAsset: { contentHash: cut.contentHash } },
    });
    if (known > 0) return null;
    const [file, language] = await Promise.all([
      tx.mediaAsset.findUniqueOrThrow({ where: { id: assetId }, select: { contentSha256: true } }),
      tx.language.findUnique({ where: { code: languageCode }, select: { nativeName: true } }),
    ]);
    const { trackId } = await this.tracks.createVersion(tx, {
      type: 'SUBTITLE',
      episodeId,
      videoAssetId: cut.id,
      languageCode,
      kind: 'SUBTITLES',
      label: language?.nativeName ?? languageCode,
      sourceAssetId: assetId,
      contentHash: file.contentSha256!,
      isAiVoice: false,
      localizationJobId: null,
    });
    return trackId;
  }
}

/** An empty line is a removed one. Its words stay, for the case that he brings it back. */
function cleaned(line: CaptionLine): CaptionLine {
  const text = captionText(line.text);
  return text === '' ? { ...line, text: line.said, isRemoved: true } : { ...line, text };
}

const isSame = (a: readonly CaptionLine[], b: readonly CaptionLine[]): boolean =>
  a.length === b.length &&
  a.every((line, index) => {
    const other = b[index]!;
    return line.text === other.text && line.atMs === other.atMs && line.isRemoved === other.isRemoved;
  });

type FilmRow = { id: string; params: unknown };
type SavedFilm = { captions: FilmCaptions; params: unknown };

/** What he has saved last in another film of the episode. */
const lastSaved = (films: readonly FilmRow[], id: string): SavedFilm | undefined =>
  films
    .flatMap((film): SavedFilm[] => {
      const captions = film.id === id ? null : captionsOf(film.params);
      return captions ? [{ captions, params: film.params }] : [];
    })
    .sort((a, b) => (a.captions.savedAt < b.captions.savedAt ? 1 : -1))[0];

/** `lines` of the film with these `params`, with what he has corrected in the other one. */
function correctedBy(other: SavedFilm, lines: readonly CaptionLine[], params: unknown): CaptionLine[] {
  const takeIn = (own: unknown, shotId: string) =>
    filmParamsOf(own)?.takes.find((take) => take.shotId === shotId)?.resultId;
  return withCorrections(
    lines,
    other.captions.lines,
    (shotId) => takeIn(other.params, shotId) === takeIn(params, shotId),
  );
}

/** The saved lines of a film. When he has come back to it, with the words that he corrected in another one since. */
function withNewer(
  { savedAt, lines }: FilmCaptions,
  { id, params }: FilmRow,
  films: readonly FilmRow[],
): CaptionLine[] {
  const other = lastSaved(films, id);
  return other && other.captions.savedAt > savedAt ? correctedBy(other, lines, params) : lines;
}

/** Only what the screen can make: the lines of this film, all of them, each in its shot. */
function requireLines(
  { view, film }: Reading,
  { renderId, savedAt }: Pick<SaveCaptionsRequest, 'renderId' | 'savedAt'>,
  lines: readonly CaptionLine[],
): { view: EpisodeCaptions; film: Film } {
  if (!film) throw invalid('NO_FILM');
  const isOfFilm =
    film.renderId === renderId &&
    lines.length === view.lines.length &&
    lines.every(({ shotId, said }, index) => {
      const own = view.lines[index]!;
      return own.shotId === shotId && own.said === said;
    });
  if (!isOfFilm) throw invalid('FILM_CHANGED');
  // Another window has saved since this one was opened, and its corrections stay. A second press sends what is saved.
  if (view.savedAt !== savedAt && !(film.saved && isSame(film.saved.lines, lines)))
    throw invalid('LINES_CHANGED');
  if (lines.every(({ isRemoved }) => isRemoved)) throw invalid('NO_LINES');
  if (!areInPlace(view.shots, lines)) throw invalid('LINES_OUT_OF_PLACE');
  return { view, film };
}

const invalid = (currentState: string) => new AppError('INVALID_STATE', { currentState });
