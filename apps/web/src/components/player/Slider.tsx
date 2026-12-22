'use client';

import { clsx } from 'clsx';
import { useState } from 'react';

export interface SliderProps {
  label: string;
  /** Spoken value: "1:05 of 2:10". */
  valueText: string;
  value: number;
  max: number;
  /** How much is loaded, in the unit of `value`. */
  buffered?: number;
  step: number;
  onChange: (value: number) => void;
  onCommit?: () => void;
  /**
   * `edge`: a hairline along the bottom of the picture, as in a feed of short videos. The knob and a bubble with the
   * time appear while a finger or the mouse drags it.
   */
  variant?: 'standard' | 'edge';
  /** Shown above the knob while it is dragged: "0:21 / 1:01". */
  preview?: string;
  /** A drag starts or ends: the player clears the picture so the time can be read. */
  onScrub?: (scrubbing: boolean) => void;
}

/**
 * Position of the video. A native range, so a tap, a drag and the arrow keys all work. Time runs from left to right in
 * every language, so it is not mirrored (BRAND 7).
 */
export function Slider({
  label,
  valueText,
  value,
  max,
  buffered = 0,
  step,
  onChange,
  onCommit,
  variant = 'standard',
  preview,
  onScrub,
}: SliderProps) {
  const [scrubbing, setScrubbing] = useState(false);
  const share = (part: number) => `${max > 0 ? Math.min(100, (part / max) * 100) : 0}%`;
  const edge = variant === 'edge';
  const scrub = (next: boolean) => {
    if (next === scrubbing) return;
    setScrubbing(next);
    onScrub?.(next);
  };
  const end = () => {
    scrub(false);
    onCommit?.();
  };
  return (
    <div
      dir="ltr"
      data-scrubbing={scrubbing || undefined}
      className={clsx('group relative flex items-center', edge ? 'h-8' : 'h-11')}
    >
      <div
        className={clsx(
          'pointer-events-none absolute inset-x-0 h-(--vy-player-track-height) overflow-hidden rounded-full bg-track transition-[height] duration-(--vy-duration-fast)',
          'group-focus-within:h-(--vy-player-track-height-active) group-hover:h-(--vy-player-track-height-active) group-data-scrubbing:h-(--vy-player-track-height-active)',
        )}
      >
        <div className="absolute inset-y-0 left-0 bg-buffered" style={{ width: share(buffered) }} />
        <div className="absolute inset-y-0 left-0 bg-played" style={{ width: share(value) }} />
      </div>
      {preview && scrubbing && (
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-full mb-2 -translate-x-1/2 animate-vy-fade-in rounded-control bg-black/72 px-2.5 py-1 text-label-lg whitespace-nowrap text-media-fg tabular-nums"
          // Never past the edge of the frame, also at 0:00 and at the end.
          style={{ left: `clamp(2.75rem, ${share(value)}, calc(100% - 2.75rem))` }}
          data-testid="app-player-scrub-time"
        >
          {preview}
        </span>
      )}
      <input
        type="range"
        aria-label={label}
        aria-valuetext={valueText}
        min={0}
        max={max || 1}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerDown={() => scrub(true)}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={() => scrub(false)}
        onKeyUp={onCommit}
        // The player moves in larger steps with the same keys.
        onKeyDown={(event) => event.stopPropagation()}
        className={clsx(
          // A sideways drag on the bar is a seek, never the start of a swipe to the next video.
          'relative size-full cursor-pointer touch-none appearance-none bg-transparent',
          '[&::-webkit-slider-thumb]:size-(--vy-player-thumb-size) [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-(--vy-player-thumb) [&::-webkit-slider-thumb]:shadow-e1',
          '[&::-moz-range-thumb]:size-(--vy-player-thumb-size) [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-(--vy-player-thumb)',
          // The hairline has no knob until somebody takes it.
          edge &&
            '[&::-webkit-slider-thumb]:scale-0 [&::-webkit-slider-thumb]:transition-transform group-hover:[&::-webkit-slider-thumb]:scale-100 group-focus-within:[&::-webkit-slider-thumb]:scale-100 group-data-scrubbing:[&::-webkit-slider-thumb]:scale-100 [&::-moz-range-thumb]:scale-0 group-hover:[&::-moz-range-thumb]:scale-100 group-focus-within:[&::-moz-range-thumb]:scale-100 group-data-scrubbing:[&::-moz-range-thumb]:scale-100',
        )}
      />
    </div>
  );
}
