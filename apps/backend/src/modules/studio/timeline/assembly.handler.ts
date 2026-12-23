import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { MediaAsset } from '@prisma/client';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isAppError } from '../../../common/errors/app-error';
import { PermanentJobError } from '../../../kernel/jobs/job-handler';
import { PortsService } from '../../../kernel/ports/ports';
import { StorageService } from '../../../kernel/storage/storage.service';
import { MINUTE, SECOND } from '../../../kernel/util/time';
import { PrismaService, type Tx } from '../../../prisma/prisma.service';
import { loudnessFilter, measureLoudness } from '../../media/ffmpeg/loudness';
import { MediaTools, isOutOfMemory, type ToolOptions } from '../../media/ffmpeg/media-tools';
import { probe } from '../../media/ffmpeg/probe';
import { MediaAssetsService, type StoredFile } from '../../media/media-assets.service';
import {
  EPISODE_DIRECTORY,
  RenderHandlers,
  type EpisodeDirectoryPort,
  type RenderHandler,
  type RenderJobView,
  type RenderParams,
  type RenderResult,
  type RenderWork,
} from '../../media/media.types';
import { fetchSource } from '../../media/render/source-file';
import {
  FILM_FILE,
  FILM_SOUND,
  LIGHT_FILE,
  SOUND_FILE,
  analysisArgs,
  checkArgs,
  filmFault,
  joinArgs,
  joinSoundArgs,
  listOf,
  pictureSegment,
  readAnalysis,
  segmentArgs,
  soundSegment,
} from './film-graphs';
import { FilmLimits, MemoryLow, diskFull, diskNeedOf, isDiskFull } from './film-limits';
import { filmName } from './film-name';
import {
  FPS,
  MAX_FILM_MS,
  MAX_SHOTS,
  blackShots,
  calculate,
  filmParamsOf,
  nameOf,
  type FilmCalculation,
  type FilmParams,
  type FilmReport,
  type FilmTake,
  type TakeMeasure,
} from './film-plan';
import { FilmsService } from './films.service';

/** How often the job says how far it is. The answer is also what tells it that the person pressed «Отменить». */
const PULSE_MS = 3 * SECOND;
/** Where each step ends, in percent. */
const DONE = { analysis: 20, takes: 85, loudness: 90, film: 95, check: 97, stored: 99 } as const;

interface FilmSource {
  take: FilmTake;
  asset: MediaAsset;
  seconds: number;
}
/** What every step of one run needs. */
interface Bench {
  directory: string;
  signal: AbortSignal;
  /** Remembers how far the film is. The next pulse says it. */
  reached: (percent: number) => void;
}

/**
 * Joins the takes of an episode into one film (docs/design/one-prompt/join.md, sections 5 to 9). One ffmpeg and one take
 * at a time, so memory and disk do not grow with the number of shots. The picture is encoded once per take and copied
 * into the film, all cuts are counted in frames, and the film is stored last, so a job that fails or is cancelled leaves
 * nothing. A killed process does: `params.stored` names its film for the next attempt, and `RenderService.recover`
 * deletes its work directory.
 */
@Injectable()
export class AssemblyHandler implements RenderHandler, OnModuleInit {
  readonly kind = 'EPISODE_ASSEMBLY' as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly ports: PortsService,
    private readonly tools: MediaTools,
    private readonly assets: MediaAssetsService,
    private readonly handlers: RenderHandlers,
    private readonly limits: FilmLimits,
    private readonly films: FilmsService,
  ) {}

  onModuleInit(): void {
    this.handlers.add(this);
  }

  async run(work: RenderWork): Promise<RenderResult> {
    const film = filmParamsOf(work.job.params);
    if (!film || film.takes.length === 0 || !work.job.episodeId)
      throw new PermanentJobError('NO_PLAN', 'This job does not say what to join');
    let percent = 0;
    const stop = new AbortController();
    // `progress` rejects when the job was cancelled. Waiting for the heartbeat of the queue would take 20 seconds.
    const pulse = setInterval(() => {
      work.progress(percent).catch((error: unknown) => stop.abort(error));
    }, PULSE_MS);
    const signal = AbortSignal.any([work.signal, stop.signal]);
    const bench: Bench = {
      directory: work.directory,
      signal,
      reached: (value) => (percent = Math.max(percent, value)),
    };
    try {
      return await this.join(work.job, film, bench);
    } catch (error) {
      // An aborted program or timer reports that it was stopped, not why.
      throw signal.aborted ? signal.reason : error;
    } finally {
      clearInterval(pulse);
    }
  }

  /** Nobody tries this job again, so nobody else would delete the film of a killed attempt. */
  failed(tx: Tx, job: RenderJobView): Promise<void> {
    const stored = filmParamsOf(job.params)?.stored;
    if (stored) this.prisma.afterCommit(tx, () => this.assets.discard(stored));
    return Promise.resolve();
  }

  private async join(job: RenderJobView, film: FilmParams, bench: Bench): Promise<RenderResult> {
    if (film.stored) await this.assets.discard(film.stored);
    const sources = await this.sourcesOf(film);
    const seconds = sources.reduce((sum, source) => sum + source.seconds, 0);
    if (sources.length > MAX_SHOTS || seconds * SECOND > MAX_FILM_MS)
      throw new PermanentJobError('FILM_TOO_LONG', 'The film has too many shots or is too long');
    const need = diskNeedOf({
      width: film.width,
      seconds,
      largestTakeBytes: Math.max(...sources.map(({ asset }) => Number(asset.sizeBytes ?? 0))),
    });
    await this.limits.requireDisk(bench.directory, need);
    try {
      const measures = await this.analyse(sources, bench);
      const plan = calculate(film.takes, measures);
      const report = reportOf(film, plan, measures);
      requireNoBlackTake(film, report);
      await this.cut(sources, film, plan, bench);
      report.hasSound = await this.assemble(film, plan.frames, bench);
      await this.check(film, plan.frames, bench);
      const stored = await this.assets.storeVideo(
        { file: path.join(bench.directory, FILM_FILE), directory: bench.directory, mimeType: 'video/mp4' },
        bench.signal,
        (names) => this.announce(job, names),
      );
      bench.reached(DONE.stored);
      return {
        outputs: [{ assetId: stored.id, role: 'FILM' }],
        commit: (tx) => this.finish(tx, job, stored, report),
        discard: () => this.assets.discard(stored),
      };
    } catch (error) {
      // Another program filled the disk in the meantime. The half film goes with the work directory.
      if (isDiskFull(error)) throw diskFull(need.workBytes + need.storageBytes);
      if (isOutOfMemory(error)) throw new MemoryLow();
      throw error;
    }
  }

  // ---- steps --------------------------------------------------------------------------------------

  private async sourcesOf(film: FilmParams): Promise<FilmSource[]> {
    const rows = await this.prisma.mediaAsset.findMany({
      where: { id: { in: film.takes.map(({ assetId }) => assetId) } },
    });
    const assets = new Map(rows.map((row) => [row.id, row]));
    return film.takes.map((take) => {
      const asset = assets.get(take.assetId);
      if (asset?.status !== 'READY') throw notReadable(take);
      return { take, asset, seconds: (asset.durationMs ?? 0) / SECOND };
    });
  }

  private async analyse(sources: readonly FilmSource[], bench: Bench): Promise<TakeMeasure[]> {
    const measures: TakeMeasure[] = [];
    for (const [index, source] of sources.entries()) {
      measures.push(await this.measure(source, bench));
      bench.reached((DONE.analysis * (index + 1)) / sources.length);
    }
    return measures;
  }

  private async measure(source: FilmSource, bench: Bench): Promise<TakeMeasure> {
    await this.limits.waitForMemory(bench.signal);
    const file = await this.fetch(source, bench);
    const options = optionsOf(bench, source.seconds);
    const { video, audio } = await probe(this.tools, file, options);
    if (!video) throw notReadable(source.take);
    const { log } = await this.tools.ffmpeg(analysisArgs('source', audio !== null), options);
    const read = (name: string) => readFile(path.join(bench.directory, name), 'utf8');
    const measure = readAnalysis(log, await read(LIGHT_FILE), audio ? await read(SOUND_FILE) : null);
    if (measure.frames === 0) throw new Error('FFmpeg did not measure a single frame');
    await rm(file);
    return measure;
  }

  /**
   * The take exactly as it passed its checks. Only a lost or changed file is the fault of the take: whatever ffmpeg says
   * about an intact one comes from this computer, and nobody should film it again for that.
   */
  private async fetch({ take, asset }: FilmSource, bench: Bench): Promise<string> {
    try {
      return await fetchSource(this.storage, asset, bench.directory, bench.signal, take.sha256);
    } catch (error) {
      throw isLost(error) ? notReadable(take) : error;
    }
  }

  /** One take after another, each in its own file and in the format of the film. */
  private async cut(
    sources: readonly FilmSource[],
    film: FilmParams,
    { frames, parts }: FilmCalculation,
    bench: Bench,
  ): Promise<void> {
    let done = 0;
    for (const [index, source] of sources.entries()) {
      const part = parts[index]!;
      const own = part.end - part.first;
      const reached = (written: number) =>
        bench.reached(DONE.analysis + ((DONE.takes - DONE.analysis) * (done + written)) / frames);
      await this.limits.waitForMemory(bench.signal);
      const file = await this.fetch(source, bench);
      await this.tools.ffmpeg(segmentArgs('source', index, source.take, part, film), {
        ...optionsOf(bench, source.seconds),
        onPosition: (milliseconds) => reached(Math.min(own, (milliseconds / SECOND) * FPS)),
      });
      await rm(file);
      done += own;
      reached(0);
    }
  }

  /** Returns whether anything can be heard in the film. */
  private async assemble(film: FilmParams, frames: number, bench: Bench): Promise<boolean> {
    const options = optionsOf(bench, frames / FPS);
    const remove = (names: readonly string[]) =>
      Promise.all(names.map((name) => rm(path.join(bench.directory, name))));
    const write = (name: string, files: readonly string[]) =>
      writeFile(path.join(bench.directory, name), listOf(files));
    const pictures = film.takes.map((_, index) => pictureSegment(index));
    const sounds = film.takes.map((_, index) => soundSegment(index));
    await write('v.txt', pictures);
    await write('a.txt', sounds);
    await this.tools.ffmpeg(joinSoundArgs('a.txt'), options);
    await remove(sounds);
    const measured = await measureLoudness(this.tools, FILM_SOUND, film.targetLufs, options);
    bench.reached(DONE.loudness);
    await this.limits.waitForMemory(bench.signal);
    const loudness = measured && loudnessFilter(measured, film.targetLufs);
    await this.tools.ffmpeg(joinArgs('v.txt', frames, loudness), options);
    await remove([...pictures, FILM_SOUND]);
    bench.reached(DONE.film);
    return measured !== null;
  }

  private async check(film: FilmParams, frames: number, bench: Bench): Promise<void> {
    const answer = await this.tools.ffprobe(checkArgs(FILM_FILE), optionsOf(bench, frames / FPS));
    const fault = filmFault(answer, { ...film, frames });
    if (fault) throw new PermanentJobError('FILM_LENGTH_WRONG', fault);
    bench.reached(DONE.check);
  }

  /** Before the first byte is stored. A killed process cannot delete its film, and no row of a file names it. */
  private async announce({ id }: RenderJobView, { id: assetId, ref, facts }: StoredFile): Promise<void> {
    const names: Required<Pick<FilmParams, 'stored'>> = { stored: { id: assetId, ref, facts } };
    await this.prisma.$executeRaw`
      UPDATE render_jobs SET params = params || ${JSON.stringify(names)}::jsonb WHERE id = ${id}::uuid`;
  }

  /**
   * The row of the job is locked. The locked episode keeps an older film from becoming its video at the same moment:
   * `EpisodeMediaService` looks for the file again under this lock.
   */
  private async finish(tx: Tx, job: RenderJobView, stored: StoredFile, report: FilmReport): Promise<void> {
    const row = await tx.renderJob.findUniqueOrThrow({ where: { id: job.id } });
    // Read again: FINAL may have been asked for while the film was being joined.
    const { stored: _, ...film } = filmParamsOf(row.params)!;
    requireNoBlackTake(film, report);
    const episode = await this.ports.require<EpisodeDirectoryPort>(EPISODE_DIRECTORY).find(film.targetId, tx);
    if (!episode?.projectId) throw new PermanentJobError('NO_EPISODE', 'This episode was deleted');
    await this.assets.addFilm(
      tx,
      {
        projectId: episode.projectId,
        filename: await nameOfFilm(tx, film.targetId, episode.projectId),
        takeAssetIds: film.takes.map(({ assetId }) => assetId),
      },
      stored,
    );
    const params: FilmParams = { ...film, report };
    await tx.renderJob.update({
      where: { id: job.id },
      data: { params: params as unknown as RenderParams },
    });
    await this.films.removeOlder(tx, film.targetId, job.id);
  }
}

const optionsOf = ({ directory, signal }: Bench, seconds: number): ToolOptions => ({
  signal,
  cwd: directory,
  timeoutMs: MINUTE + 20 * seconds * SECOND,
  isBackground: true,
});

const reportOf = (
  film: FilmParams,
  { frames, parts, notes }: FilmCalculation,
  measures: readonly TakeMeasure[],
): FilmReport => ({
  frames,
  hasSound: false,
  parts: parts.map(({ first, end, gainDb }, index) => ({
    shotId: film.takes[index]!.shotId,
    first,
    end,
    gainDb,
    lufs: measures[index]!.lufs,
  })),
  notes,
});

async function nameOfFilm(tx: Tx, episodeId: string, projectId: string): Promise<string> {
  const [{ episodeNumber, originalLanguageCode }, { title }] = await Promise.all([
    tx.episode.findUniqueOrThrow({
      where: { id: episodeId },
      select: { episodeNumber: true, originalLanguageCode: true },
    }),
    tx.productionProject.findUniqueOrThrow({ where: { id: projectId }, select: { title: true } }),
  ]);
  return filmName(title, episodeNumber, originalLanguageCode);
}

/** A film for publishing may not contain a take that shows nothing. */
function requireNoBlackTake(film: Pick<FilmParams, 'quality' | 'takes'>, report: FilmReport): void {
  const [black] = film.quality === 'FINAL' ? blackShots(film, report) : [];
  if (black) throw new PermanentJobError('TAKE_BLACK', `Shot ${nameOf(black)} is black. Film it again`);
}
const notReadable = (take: FilmTake): PermanentJobError =>
  new PermanentJobError('TAKE_NOT_READABLE', `Shot ${nameOf(take)} does not open. Film it again`);

/** Deleted, missing in the storage, or no longer the bytes that were checked. */
const isLost = (error: unknown): boolean =>
  isAppError(error, 'NOT_FOUND') ||
  (error instanceof PermanentJobError && ['SOURCE_NOT_READY', 'SOURCE_DAMAGED'].includes(error.code));
