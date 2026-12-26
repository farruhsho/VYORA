'use client';

/**
 * The take player of the Stage (spec 3.2): a plain `<video>` (9:16, loop) fed by the signed access URL of our media origin,
 * never by ComfyUI. It plays with sound, because a press starts it; the sound button lies on the picture, and the choice is
 * remembered. Frame step ← →, a scrub slider, 0.5×/1×, full screen, and for takes of the local recipe the usable window: the first and the last 8 frames are shaded «обрезать». Two players in one `SyncGroup` play, pause, seek and
 * change speed together.
 */
import { ChevronLeft, ChevronRight, Maximize, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Slider } from '@/components/player/Slider';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Spinner } from '@/components/ui/Spinner';
import { RECIPE } from '@platform/contracts/dist/video-studio';
import { clock } from './logic';
import { useStudioI18n } from './messages';
import { useRememberedMuted } from './remembered';
import { useAccessUrl } from './TakeCard';

/** Frames cut from each end of a take (spec 3.2). */
export const TRIM_FRAMES = 8;

/**
 * The place of the picture. On a laptop the height of the window sets the size, so the slider and the buttons below stay on
 * the screen. What stands around the picture there is higher in an opened shot, which sets the variable.
 */
export const PREVIEW_FRAME =
  'relative mx-auto aspect-[9/16] w-full max-w-sm overflow-hidden rounded-frame bg-black lg:w-[min(100%,max(11rem,(100dvh-var(--studio-around,23rem))*9/16))]';

/** Players that move together in the 2-up compare. */
export class SyncGroup {
  private readonly members = new Set<HTMLVideoElement>();
  private busy = false;

  add(video: HTMLVideoElement): () => void {
    this.members.add(video);
    return () => this.members.delete(video);
  }

  /** Runs `change` on every other member, without echoing their events back. */
  echo(from: HTMLVideoElement, change: (video: HTMLVideoElement) => void): void {
    if (this.busy) return;
    this.busy = true;
    try {
      for (const video of this.members) if (video !== from) change(video);
    } finally {
      this.busy = false;
    }
  }
}

export function StudioPreview({
  assetId,
  label,
  fps = RECIPE.fps,
  sync,
  trim = true,
  silent = false,
}: {
  assetId: string;
  /** Accessible name of the video, for example «Дубль 3». */
  label: string;
  fps?: number;
  sync?: SyncGroup;
  /** False for a paid take: its seconds were ordered and paid for, and the window was measured on the local model. */
  trim?: boolean;
  /** The second of two players that run together: two voices at once are noise. */
  silent?: boolean;
}) {
  const { s, format } = useStudioI18n();
  const url = useAccessUrl(assetId);
  const video = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [isMuted, setMuted] = useRememberedMuted();
  /** The browser refused the sound: this clip plays without it until he asks for it. */
  const [isRefused, setRefused] = useState(false);
  const muted = silent || isMuted || isRefused;
  const [rate, setRate] = useState(1);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = video.current;
    if (!sync || !element) return;
    return sync.add(element);
  }, [sync, url.data?.url]);

  const frame = 1 / fps;
  const step = (frames: number) => {
    const element = video.current;
    if (!element) return;
    element.pause();
    const next = Math.min(Math.max(0, element.currentTime + frames * frame), element.duration || 0);
    element.currentTime = next;
    setTime(next);
    sync?.echo(element, (other) => {
      other.pause();
      other.currentTime = next;
    });
  };

  const toggle = () => {
    const element = video.current;
    if (!element) return;
    if (!element.paused) {
      element.pause();
      return;
    }
    element.play().catch((error: unknown) => {
      if (!(error instanceof DOMException) || error.name !== 'NotAllowedError' || element.muted) return;
      element.muted = true;
      setRefused(true);
      element.play().catch(() => {});
    });
  };
  const switchSound = () => {
    setRefused(false);
    setMuted(!muted);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      step(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      step(1);
    }
  };

  // The browser adds its own controls there, and Escape leads back.
  const fullScreen = () => {
    const element: (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null = video.current;
    // An iPhone opens only the video itself, in its own player.
    if (element?.requestFullscreen) element.requestFullscreen().catch(() => {});
    else element?.webkitEnterFullscreen?.();
  };

  const trimShare = trim && duration > 0 ? Math.min(0.5, (TRIM_FRAMES * frame) / duration) : 0;

  return (
    <div className="grid gap-2" data-testid="studio-preview" onKeyDown={onKeyDown}>
      <div className={PREVIEW_FRAME}>
        {url.data && !failed ? (
          <video
            ref={video}
            src={url.data.url}
            aria-label={label}
            className="size-full object-contain"
            loop
            muted={muted}
            playsInline
            preload="metadata"
            onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || 0)}
            onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
            onPlay={(event) => {
              setPlaying(true);
              sync?.echo(event.currentTarget, (other) => void other.play().catch(() => {}));
            }}
            onPause={(event) => {
              setPlaying(false);
              sync?.echo(event.currentTarget, (other) => other.pause());
            }}
            onRateChange={(event) => {
              const next = event.currentTarget.playbackRate;
              sync?.echo(event.currentTarget, (other) => {
                other.playbackRate = next;
              });
            }}
            onError={() => setFailed(true)}
          />
        ) : (
          <span className="grid size-full place-items-center p-4 text-center text-caption text-media-fg-muted">
            {url.isError || failed ? s('preview.error') : <Spinner label={s('preview.loading')} />}
          </span>
        )}
        {url.data && !failed && (
          <button
            type="button"
            className="absolute inset-0 grid place-items-center outline-offset-[-2px]!"
            aria-label={s('preview.surface')}
            onClick={toggle}
            data-testid="studio-preview-surface"
          >
            {!playing && (
              <span className="grid size-14 place-items-center rounded-full bg-black/60 text-white">
                <Play size={26} aria-hidden />
              </span>
            )}
          </button>
        )}
        {url.data && !failed && !silent && (
          <span className="absolute end-2 top-2">
            <IconButton
              icon={muted ? VolumeX : Volume2}
              variant="media"
              label={s(muted ? 'preview.unmute' : 'preview.mute')}
              onClick={switchSound}
              testId="studio-preview-sound"
            />
          </span>
        )}
      </div>
      <div className="relative" dir="ltr">
        <Slider
          label={s('preview.scrub')}
          valueText={s('preview.position', { current: clock(time), total: clock(duration) })}
          value={time}
          max={duration}
          step={frame}
          onChange={(next) => {
            const element = video.current;
            if (!element) return;
            element.currentTime = next;
            setTime(next);
            sync?.echo(element, (other) => {
              other.currentTime = next;
            });
          }}
        />
        {trimShare > 0 && (
          <>
            <span
              className="pointer-events-none absolute inset-y-3 left-0 rounded-s bg-warning/40"
              style={{ width: `${trimShare * 100}%` }}
              title={s('stage.trim')}
              data-testid="studio-trim-start"
            />
            <span
              className="pointer-events-none absolute inset-y-3 right-0 rounded-e bg-warning/40"
              style={{ width: `${trimShare * 100}%` }}
              title={s('stage.trim')}
              data-testid="studio-trim-end"
            />
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-1">
        <IconButton icon={ChevronLeft} label={s('preview.prevFrame')} onClick={() => step(-1)} />
        <IconButton
          icon={playing ? Pause : Play}
          label={s(playing ? 'preview.pause' : 'preview.play')}
          onClick={toggle}
        />
        <IconButton icon={ChevronRight} label={s('preview.nextFrame')} onClick={() => step(1)} />
        {/* A phone has one row for the buttons. */}
        <span className="max-md:hidden">
          <Button
            size="sm"
            variant="ghost"
            label={s('preview.speed', { rate: format.number(rate === 1 ? 0.5 : 1) })}
            onClick={() => {
              const next = rate === 1 ? 0.5 : 1;
              setRate(next);
              if (video.current) video.current.playbackRate = next;
            }}
          />
        </span>
        <IconButton icon={Maximize} label={s('preview.fullscreen')} onClick={fullScreen} />
      </div>
      {trim && (
        <p className="text-center text-caption text-fg-muted">
          {s('stage.usableHint')}
          {trimShare > 0 ? ` · ${s('stage.trimNote', { n: TRIM_FRAMES })}` : ''}
        </p>
      )}
    </div>
  );
}
