'use client';

/**
 * The card «Фильм» of the board (docs/design/ONE_PROMPT.md 4): the takes of the episode joined into one film. One line says
 * how far it is, one button does the next thing, and what the film lacks is named with a way to the shot. The film opens
 * large over the page, with its sound. Its subtitles stand below (Captions.tsx). Nothing here costs money, and nothing here
 * publishes.
 */
import type { Shot } from '@platform/contracts';
import { ChevronDown, Clapperboard, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button, type ButtonProps } from '@/components/ui/Button';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { DownloadButton } from '@/features/video-studio/DownloadButton';
import { clock } from '@/features/video-studio/logic';
import { describeError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { CaptionsLine } from './Captions';
import {
  actionOf,
  actionWords,
  errorWords,
  faultyShot,
  gapsOf,
  isSmallFilm,
  isUnderWay,
  minutesOf,
  notesOf,
  outdatedWords,
  phaseOf,
  smallShotsOf,
  smallWords,
  whyNotEpisodeVideo,
  type FilmAction,
  type FilmPhase,
} from './film';
import { useScreensI18n, type ScreensKey } from './messages';
import { useFilmUrl, useList, type Film } from './useFilm';

/** Where a press on the name of a shot leads: into the panel of the board, or on a phone to the page of the shot. */
export type ShotTarget = Pick<ButtonProps, 'href' | 'onClick'>;

const clockOf = (durationMs: number | null | undefined) => clock(Math.round((durationMs ?? 0) / 1000));

const PHASE_WORDS: Partial<Record<FilmPhase, ScreensKey>> = {
  queued: 'film.queued',
  running: 'film.running',
  stopping: 'film.stopping',
  gone: 'film.gone',
  cancelled: 'film.cancelled',
};

export function FilmCard({
  film,
  shots,
  isTaken,
  removed,
  isMain,
  publication,
  onWatch,
  targetOf,
  reshoot,
}: {
  film: Film;
  /** The shots of the film, in its order. */
  shots: readonly Shot[];
  isTaken: (shot: Shot) => boolean;
  /** `removedFromBoard` of the script. */
  removed: readonly string[];
  /** The button of this card is the next step of the board, so it is the yellow one. */
  isMain: boolean;
  /** The page of the episode, where it is sent to the check and published. Null when it is out already. */
  publication: string | null;
  onWatch: () => void;
  /** Null: this person cannot open the shot here, or another button does it. */
  targetOf: (shot: Shot) => ShotTarget | null;
  /** «Снять в 720p»: the first shot that is too small for viewers, with the price of all of them. Null when it cannot be shot. */
  reshoot: { label: string; target: ShotTarget } | null;
}) {
  const { x, s, t, locale } = useScreensI18n();
  const { can } = useSession();
  const list = useList();
  const { job, busy, failure } = film;
  const status = useRef<HTMLParagraphElement>(null);
  const wasPressed = useRef(false);
  const isOnItsWay = isUnderWay(job);
  // The button that started the film goes away with the press, so the focus goes on to the line that says how far it is.
  useEffect(() => {
    if (!isOnItsWay || !wasPressed.current) return;
    wasPressed.current = false;
    if (document.activeElement === document.body) status.current?.focus();
  }, [isOnItsWay]);
  if (job === undefined) {
    return film.loadError ? (
      <Banner
        variant="danger"
        body={`${x('film.title')}: ${describeError(t, film.loadError).message}`}
        action={{ label: x('film.retry'), onClick: film.reload }}
      />
    ) : null;
  }

  const phase = phaseOf(job);
  const mayJoin = can('studio.generate');
  // Without the right to join there is nothing to press here, so there has to be something to see.
  if (!mayJoin && !isOnItsWay && film.file === null) return null;

  const taken = shots.filter(isTaken);
  const isAllTaken = shots.length > 0 && taken.length === shots.length;
  const plan = job?.film ?? null;
  const next = actionOf(job, failure?.refusal);
  const action = next === 'watch' || mayJoin ? next : null;
  const asksForFilm = action === 'join' || action === 'again';
  const isReady = phase === 'ready';
  const gaps = plan && gapsOf(plan, shots, isTaken, removed);
  /** Shots that are too small for viewers. What the film lacks comes first. */
  const small =
    isReady && plan && plan.missing.length === 0 && plan.skippedShotIds.length === 0
      ? smallShotsOf(shots)
      : [];
  const isSmall = plan !== null && isSmallFilm(plan);
  // Once every shot is large the film only has to be joined again.
  const why =
    isReady && plan && !(isSmall && plan.isOutdated && small.length === 0) ? whyNotEpisodeVideo(plan) : null;
  const smaller = isSmall ? null : smallWords(small, list);
  const notes = isReady && plan ? notesOf(plan, shots) : [];
  const faulty = faultyShot(job, failure?.refusal ?? null, shots);
  /** The shot that spoils the film, or the first one that it lacks. */
  const wanted = faulty ?? gaps?.first ?? null;
  const target = wanted && targetOf(wanted);
  /** Joining the same takes again would stop at the same shot: that shot comes first. */
  const isShotFirst = target !== null && faulty !== null && (failure?.refusal != null || !plan?.isOutdated);
  /** Nothing is left to do on the board: the way goes on to the page where the episode is published. */
  const onward = film.isEpisodeVideo && action === 'watch' ? publication : null;
  const again = small.length > 0 ? reshoot : null;
  /**
   * A small film was watched, or some of its shots are large already: the way to viewers goes on with the next shot. After
   * another small take the film is joined first: that is free, and he wants to see it.
   */
  const isAgainFirst =
    !isShotFirst &&
    again !== null &&
    isSmall &&
    (plan!.isOutdated ? small.length < shots.length : film.isSeen);
  /** The film is good and was watched: watching it once more is not the next step. */
  const isPublishFirst = !isShotFirst && !onward && film.mayPublish && film.isSeen;

  let state: string;
  if (phase === 'none')
    state = isAllTaken ? x('film.allTaken') : x('home.shot', { done: taken.length, total: shots.length });
  else if (phase === 'ready') state = x('film.ready', { length: clockOf(plan?.durationMs) });
  // He has just stopped the new film himself. What there is to watch is the one before it.
  else if (phase === 'cancelled' && film.earlier && film.file)
    state = x('film.earlier', { length: clockOf(film.earlier.film?.durationMs) });
  else if (phase === 'failed') {
    const words = errorWords(job!);
    state = x(words.key, words.values);
  } else state = x(PHASE_WORDS[phase]!);

  const press = (which: FilmAction) => {
    wasPressed.current = which !== 'watch';
    ({ join: film.join, again: film.join, retry: film.retry, watch: onWatch })[which]();
  };
  const lines = [
    plan?.isOutdated && gaps && asksForFilm && x(outdatedWords(plan, shots, gaps)),
    gaps && gaps.scenes.length > 0 && x('film.noScenes', { list: list(gaps.scenes), n: gaps.scenes.length }),
    gaps && gaps.shots.length > 0 && x('film.noShots', { list: list(gaps.shots), n: gaps.shots.length }),
    why && x(why.key, why.values),
    smaller && x(smaller.key, smaller.values),
    film.isEpisodeVideo && phase !== 'failed' && x('film.published'),
  ].filter((line) => typeof line === 'string');

  const looks = (isNext: boolean): Pick<ButtonProps, 'variant' | 'size'> =>
    isNext && isMain ? { variant: 'primary' } : { size: 'sm' };
  const openShot = target && (
    <Button
      {...looks(isShotFirst)}
      label={x('film.openShot', { n: `${wanted.sceneNumber}.${wanted.shotNumber}` })}
      {...target}
      testId="film-open-shot"
    />
  );

  const shootAgain = again && (
    <Button {...looks(isAgainFirst)} label={again.label} {...again.target} testId="film-reshoot" />
  );
  const publish = film.mayPublish && (
    <Button
      {...looks(isPublishFirst)}
      label={x('film.publish')}
      loading={busy === 'publish'}
      onClick={film.publish}
      testId="film-publish"
    />
  );

  return (
    <section
      aria-label={x('film.title')}
      className="grid gap-3 rounded-card border border-line-subtle bg-surface-1 p-3"
      data-testid="film-card"
      data-phase={phase}
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="type-title-sm">{x('film.title')}</h2>
        {/* The number changes every two seconds, so it is not a part of what is read out. */}
        <p ref={status} role="status" tabIndex={-1} className="min-w-0 text-body-sm text-fg-muted">
          {state}
        </p>
        {phase === 'running' && (
          <span className="text-body-sm tabular-nums">
            {new Intl.NumberFormat(locale.code, { style: 'percent' }).format(job!.progressPct / 100)}
          </span>
        )}
      </div>
      {phase === 'running' && (
        <div
          role="progressbar"
          aria-label={x('film.running')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={job!.progressPct}
          className="h-2 overflow-hidden rounded-full bg-surface-3"
        >
          <div className="h-full bg-success" style={{ width: `${job!.progressPct}%` }} />
        </div>
      )}
      {lines.length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm">
          {lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
      {failure && <Banner variant="danger" body={failure.message} />}
      <div className="flex flex-wrap items-center gap-2 empty:hidden">
        {isShotFirst && openShot}
        {onward && <Button {...looks(true)} label={x('film.onward')} href={onward} testId="film-onward" />}
        {isAgainFirst && shootAgain}
        {isPublishFirst && publish}
        {action && (
          <Button
            {...looks(!isShotFirst && !onward && !isAgainFirst && !isPublishFirst)}
            iconStart={action === 'watch' ? Play : Clapperboard}
            label={x(actionWords(action, isAllTaken))}
            loading={busy === 'join' || busy === 'retry'}
            onClick={() => press(action)}
            testId="film-main"
          />
        )}
        {film.file && action !== 'watch' && (
          <Button size="sm" iconStart={Play} label={x('film.watch')} onClick={onWatch} testId="film-watch" />
        )}
        {film.file && <DownloadButton assetId={film.file} />}
        {!isPublishFirst && publish}
        {!isAgainFirst && shootAgain}
        {!isShotFirst && openShot}
        {(phase === 'queued' || phase === 'running') && (mayJoin || can('ai.queue.manage')) && (
          <Button
            size="sm"
            variant="ghost"
            label={x('film.cancel')}
            loading={busy === 'cancel'}
            onClick={film.cancel}
            testId="film-cancel"
          />
        )}
        {asksForFilm && (
          <span className="text-caption text-fg-muted">{x('film.free', { n: minutesOf(taken) })}</span>
        )}
      </div>
      {notes.length > 0 && (
        <details className="group text-caption">
          <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 text-label-md text-fg-muted">
            {s('shot.more')}
            <ChevronDown size={16} aria-hidden className="group-open:rotate-180" />
          </summary>
          <ul className="grid gap-1 text-fg-muted">
            {notes.map(({ code, shots: own }) => (
              <li key={code}>{x(`film.note.${code}`, { list: list(own), n: own.length })}</li>
            ))}
          </ul>
        </details>
      )}
      {isReady && film.file && (
        <CaptionsLine
          // Another film starts anew.
          key={film.file}
          episodeId={job!.episodeId!}
          file={film.file}
          isOutdated={plan?.isOutdated === true}
          isEpisodeVideo={film.isEpisodeVideo}
        />
      )}
    </section>
  );
}

/** Large, and never higher than the window: a laptop of 768 lines and a phone of 360 pixels show all of it. */
function FilmPlayer({ assetId, onClose }: { assetId: string; onClose: () => void }) {
  const { x, t } = useScreensI18n();
  const url = useFilmUrl(assetId);
  const [isBroken, setIsBroken] = useState(false);
  const problem = url.isError ? describeError(t, url.error).message : isBroken ? x('film.playFailed') : null;
  return (
    <Dialog open onClose={onClose} title={x('film.title')} testId="film-player">
      {problem ? (
        <Banner
          variant="danger"
          body={problem}
          action={{
            label: x('film.retry'),
            loading: url.isFetching,
            // The address lives for some minutes only, so a new one is asked for.
            onClick: () => void url.refetch().then(() => setIsBroken(false)),
          }}
        />
      ) : (
        <div className="mx-auto aspect-[9/16] w-[min(100%,calc((100dvh_-_12rem)*9/16))]">
          {url.data && (
            <video
              src={url.data.url}
              className="size-full rounded-frame bg-black object-contain"
              autoPlay
              controls
              playsInline
              onError={() => setIsBroken(true)}
            />
          )}
        </div>
      )}
    </Dialog>
  );
}

/** The windows of the card. The board has two cards and one of these. */
export function FilmDialogs({
  film,
  isWatching,
  onClose,
}: {
  film: Film;
  isWatching: boolean;
  onClose: () => void;
}) {
  const { x } = useScreensI18n();
  const list = useList();
  return (
    <>
      {isWatching && film.file && <FilmPlayer assetId={film.file} onClose={onClose} />}
      <ConfirmDialog
        open={film.question !== null}
        onClose={() => film.answer(false)}
        onConfirm={() => film.answer(true)}
        title={x(film.question === 'takes' ? 'film.takesTitle' : 'film.replaceTitle')}
        body={
          film.question === 'takes'
            ? x('film.takesBody', { list: list(film.unchosen), n: film.unchosen.length })
            : x('film.replaceBody')
        }
        confirmLabel={x(film.question === 'takes' ? 'film.takesConfirm' : 'film.replaceConfirm')}
      />
    </>
  );
}
