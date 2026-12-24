'use client';

/**
 * The subtitles of a film, below its card (docs/design/VIDEO_STUDIO_SPEC.md, section 9.12): one calm line that is never the
 * yellow step, and a window where the film plays with its lines. A press on a line plays it and opens it: its words can be
 * corrected, it goes a little earlier or later, or away. One button ends it.
 */
import {
  CAPTION,
  captionText,
  cuesOf,
  markOf,
  movedLine,
  returnedLine,
  type CaptionCue,
  type CaptionLine,
} from '@platform/contracts/dist/captions';
import type { EpisodeCaptions } from '@platform/contracts/dist/captions-schema';
import { Captions as CaptionsIcon, Trash2, Undo2 } from 'lucide-react';
import { clsx } from 'clsx';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';
import { useCloseQuestion } from '@/components/ui/useCloseQuestion';
import { DownloadButton } from '@/features/video-studio/DownloadButton';
import { describeError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { useCaptionsI18n } from './captionsMessages';
import { useCaptions, useSaveCaptions } from './useCaptions';
import { useFilmUrl } from './useFilm';

/** «0:05», or «0:05,5» for the line that is being moved: one press moves it by half a second. */
function timeOf(ms: number, localeCode: string, withTenths = false): string {
  const tenths = withTenths ? Math.round(ms / 100) : Math.floor(ms / 1000) * 10;
  const seconds = new Intl.NumberFormat(localeCode, {
    minimumIntegerDigits: 2,
    minimumFractionDigits: withTenths ? 1 : 0,
  }).format((tenths % 600) / 10);
  return `${Math.floor(tenths / 600)}:${seconds}`;
}

export function CaptionsLine({
  episodeId,
  file,
  isOutdated,
  isEpisodeVideo,
}: {
  episodeId: string;
  /** The film that the card shows. */
  file: string;
  /** Other takes were chosen since, so a new film comes first. */
  isOutdated: boolean;
  isEpisodeVideo: boolean;
}) {
  const { c } = useCaptionsI18n();
  const { can } = useSession();
  // The file becomes a track of the episode, so it needs the same right as every other one.
  const mayEdit = can('content.edit');
  const { data, isError, refetch } = useCaptions({ episodeId, file, isEpisodeVideo, enabled: mayEdit });
  /** As they were when he opened them: a newer answer does not change the lines under his hands. */
  const [opened, setOpened] = useState<EpisodeCaptions | null>(null);

  let text: string;
  let actions: ReactNode = null;
  if (!mayEdit) return null;
  if (!data) {
    if (!isError) return null;
    text = c('loadFailed');
    actions = <Button size="sm" label={c('retry')} onClick={() => void refetch()} />;
  } else {
    const { state, reason, forViewers, fileAssetId } = data;
    if (state === 'NONE' && reason !== 'NO_WORDS') return null;
    if (isOutdated && state !== 'SAVED') return null;
    const open = (label: string) => (
      <Button
        size="sm"
        iconStart={CaptionsIcon}
        label={label}
        onClick={() => setOpened(data)}
        testId="captions-open"
      />
    );
    if (state === 'NONE') text = c('noWords');
    else if (state === 'SUGGESTED') {
      text = c('ready');
      actions = open(c('look'));
    } else if (state === 'OUTDATED') {
      text = c('old');
      actions = open(c('renew'));
    } else {
      text = c(`viewers.${forViewers ?? 'saved'}`);
      actions = (
        <>
          {open(c('open'))}
          {fileAssetId && <DownloadButton assetId={fileAssetId} label={c('download')} />}
        </>
      );
    }
  }
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line-subtle pt-3 text-body-sm"
      data-testid="captions-line"
    >
      <p className="min-w-0 text-fg-muted">{text}</p>
      {actions}
      {opened &&
        // The card stands in the page twice, for a wide window and for a phone. Turning the phone hides one of them, and
        // the window with his corrections must not go with it.
        createPortal(
          <CaptionsDialog captions={opened} file={file} onClose={() => setOpened(null)} />,
          document.body,
        )}
    </div>
  );
}

function CaptionsDialog({
  captions,
  file,
  onClose,
}: {
  captions: EpisodeCaptions;
  file: string;
  onClose: () => void;
}) {
  const { c } = useCaptionsI18n();
  const { shots, maxReadingCps, state, forViewers } = captions;
  const [lines, setLines] = useState<CaptionLine[]>(captions.lines);
  const [selected, setSelected] = useState<number | null>(null);
  /** The line on the picture. */
  const [current, setCurrent] = useState<number | null>(null);
  const player = useRef<HTMLVideoElement>(null);
  const cues = useMemo(() => cuesOf(shots, lines), [shots, lines]);
  const { save, isSaving, error } = useSaveCaptions(captions, file, onClose);
  const isDirty = lines !== captions.lines;
  const { close, question } = useCloseQuestion(isDirty, onClose);

  // `timeupdate` comes four times a second, too late to judge whether a line stands right.
  useEffect(() => {
    let frame = 0;
    const look = () => {
      const ms = (player.current?.currentTime ?? 0) * 1000;
      setCurrent(cues.find(({ startMs, endMs }) => ms >= startMs && ms < endMs)?.index ?? null);
      frame = requestAnimationFrame(look);
    };
    frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
  }, [cues]);

  const playFrom = (all: readonly CaptionCue[], index: number) => {
    const cue = all.find((own) => own.index === index);
    if (!player.current || !cue) return;
    player.current.currentTime = cue.startMs / 1000;
    // A browser may refuse to start a film; its own button is there.
    void player.current.play()?.catch(() => {});
  };
  const change = (index: number, part: Partial<CaptionLine>) =>
    setLines(lines.map((line, at) => (at === index ? { ...line, ...part } : line)));
  /** He hears at once whether the line stands right now. */
  const place = (index: number, next: CaptionLine[]) => {
    setLines(next);
    playFrom(cuesOf(shots, next), index);
  };
  const isNew = state !== 'SAVED' || forViewers === 'FAILED';

  return (
    <>
      <Dialog
        open
        onClose={close}
        // A refusal has to find him here, with his corrections.
        dismissible={!isSaving}
        title={c('title')}
        size="lg"
        primaryAction={{
          label: c('done'),
          loading: isSaving,
          disabled: cues.length === 0,
          // Nothing is new: there is nothing to save.
          onClick: () => (isDirty || isNew ? save(lines) : onClose()),
          testId: 'captions-done',
        }}
        testId="captions-dialog"
      >
        <div className="flex h-[calc(100dvh-15rem)] min-h-80 flex-col gap-3 sm:flex-row sm:gap-5">
          <Player captions={captions} player={player} cue={cues.find(({ index }) => index === current)} />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
            {error && <Banner variant="danger" body={error} />}
            {state !== 'SAVED' && <p className="text-body-sm text-fg-muted">{c('hint')}</p>}
            {cues.length === 0 && (
              <p role="status" className="text-body-sm text-warning">
                {c('noLines')}
              </p>
            )}
            <ol
              aria-label={c('lines')}
              className="-mx-2 grid min-h-0 content-start gap-1 overflow-y-auto px-2"
            >
              {lines.map((line, index) => (
                <LineItem
                  key={`${line.shotId}-${index}`}
                  line={line}
                  startMs={shots.find(({ shotId }) => shotId === line.shotId)!.startMs + line.atMs}
                  mark={markFor(cues, index, maxReadingCps)}
                  isCurrent={index === current}
                  isSelected={index === selected}
                  onSelect={() => {
                    setSelected(index);
                    playFrom(cues, index);
                  }}
                  onText={(text) => {
                    // He writes down what he has just heard.
                    player.current?.pause();
                    change(index, { text });
                  }}
                  earlier={movedLine(shots, lines, index, -1)}
                  later={movedLine(shots, lines, index, 1)}
                  onMove={(next) => place(index, next)}
                  onRemove={() => {
                    setSelected(null);
                    change(index, { isRemoved: true });
                  }}
                  onReturn={() => {
                    setSelected(index);
                    place(index, returnedLine(shots, lines, index));
                  }}
                />
              ))}
            </ol>
          </div>
        </div>
      </Dialog>
      {question}
    </>
  );
}

function markFor(cues: readonly CaptionCue[], index: number, maxReadingCps: number) {
  const cue = cues.find((own) => own.index === index);
  return cue ? markOf(cue, maxReadingCps) : null;
}

/** The film with the line of this moment over it, in the rows that the file has. */
function Player({
  captions,
  player,
  cue,
}: {
  captions: EpisodeCaptions;
  player: React.RefObject<HTMLVideoElement | null>;
  cue: CaptionCue | undefined;
}) {
  const { c, t } = useCaptionsI18n();
  const url = useFilmUrl(captions.filmAssetId!);
  const [isBroken, setIsBroken] = useState(false);
  const problem = url.isError ? describeError(t, url.error).message : isBroken ? c('playFailed') : null;
  if (problem) {
    return (
      <div className="sm:w-60">
        <Banner
          variant="danger"
          body={problem}
          action={{
            label: c('retry'),
            loading: url.isFetching,
            onClick: () => void url.refetch().then(() => setIsBroken(false)),
          }}
        />
      </div>
    );
  }
  return (
    // On a phone the frame is as wide as the window: a full row stays readable over a small picture.
    <div className="@container relative h-[45%] w-full shrink-0 overflow-hidden rounded-frame bg-black sm:aspect-[9/16] sm:h-auto sm:max-h-full sm:w-60 sm:self-start md:w-72">
      {url.data && (
        <video
          ref={player}
          src={url.data.url}
          aria-label={c('film')}
          className="size-full object-contain"
          autoPlay
          controls
          // Full screen shows the film without the line over it.
          controlsList="nofullscreen"
          playsInline
          onError={() => setIsBroken(true)}
        />
      )}
      {cue && (
        <p
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-[28%] text-center text-[min(4.6cqw,0.9375rem)] leading-snug font-semibold text-media-fg sm:bottom-[20%]"
          data-testid="captions-overlay"
        >
          {cue.rows.map((row) => (
            <span key={row} className="mx-auto block w-fit bg-subtitle-bg px-1.5">
              {row}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

function LineItem({
  line,
  startMs,
  mark,
  isCurrent,
  isSelected,
  onSelect,
  onText,
  earlier,
  later,
  onMove,
  onRemove,
  onReturn,
}: {
  line: CaptionLine;
  startMs: number;
  mark: ReturnType<typeof markOf>;
  isCurrent: boolean;
  /** Its words and its buttons are open. Of all others only the words are there. */
  isSelected: boolean;
  onSelect: () => void;
  onText: (text: string) => void;
  /** The lines after such a press. Null: there is no room. */
  earlier: CaptionLine[] | null;
  later: CaptionLine[] | null;
  onMove: (lines: CaptionLine[]) => void;
  onRemove: () => void;
  onReturn: () => void;
}) {
  const { c, locale } = useCaptionsI18n();
  const item = useRef<HTMLLIElement>(null);
  useEffect(() => {
    // The list follows the film, but never moves the field in which he is typing.
    if (isCurrent && !(document.activeElement instanceof HTMLTextAreaElement))
      item.current?.scrollIntoView({ block: 'nearest' });
  }, [isCurrent]);
  useEffect(() => {
    // Its field and its buttons need more room than the line had.
    if (isSelected) item.current?.scrollIntoView({ block: 'nearest' });
  }, [isSelected]);
  const at = timeOf(startMs, locale.code, isSelected);
  const time = <span className="shrink-0 text-fg-muted tabular-nums">{at}</span>;

  if (line.isRemoved) {
    return (
      <li className="flex min-h-11 items-center gap-3 ps-3 text-body-md">
        {time}
        <span className="min-w-0 flex-1 text-fg-muted line-through">{line.text || line.said}</span>
        <Button
          size="sm"
          variant="ghost"
          iconStart={Undo2}
          label={c('return')}
          ariaLabel={`${c('return')}: ${line.said}`}
          onClick={onReturn}
        />
      </li>
    );
  }
  return (
    <li
      ref={item}
      aria-current={isCurrent || undefined}
      className={clsx(
        'rounded-control border-s-4',
        isCurrent ? 'border-accent bg-surface-3' : 'border-transparent',
        isSelected && 'bg-surface-3',
      )}
    >
      <button
        type="button"
        aria-expanded={isSelected}
        aria-label={c('line', { time: at, text: captionText(line.text) })}
        className="flex min-h-11 w-full items-center gap-3 px-2 py-2 text-start text-body-md"
        onClick={onSelect}
      >
        {time}
        {!isSelected && <span className="min-w-0">{line.text}</span>}
      </button>
      {isSelected && (
        <div className="grid gap-2 px-2 pb-2">
          <Input
            multiline
            short
            value={line.text}
            onChange={onText}
            maxLength={CAPTION.maxTextChars}
            ariaLabel={c('text')}
            enterKeyHint="done"
            testId="captions-text"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              label={c('earlier')}
              disabled={earlier === null}
              onClick={() => earlier && onMove(earlier)}
            />
            <Button
              size="sm"
              label={c('later')}
              disabled={later === null}
              onClick={() => later && onMove(later)}
            />
            <Button size="sm" variant="ghost" iconStart={Trash2} label={c('remove')} onClick={onRemove} />
          </div>
        </div>
      )}
      {mark && <p className="px-2 pb-2 text-body-sm text-warning">{c(mark)}</p>}
    </li>
  );
}
