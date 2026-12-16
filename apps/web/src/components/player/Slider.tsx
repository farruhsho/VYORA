'use client';

import { clsx } from 'clsx';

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
}: SliderProps) {
  const share = (part: number) => `${max > 0 ? Math.min(100, (part / max) * 100) : 0}%`;
  return (
    <div dir="ltr" className="group relative flex h-11 items-center">
      <div className="pointer-events-none absolute inset-x-0 h-(--vy-player-track-height) overflow-hidden rounded-full bg-track transition-[height] duration-(--vy-duration-fast) group-focus-within:h-(--vy-player-track-height-active) group-hover:h-(--vy-player-track-height-active)">
        <div className="absolute inset-y-0 left-0 bg-buffered" style={{ width: share(buffered) }} />
        <div className="absolute inset-y-0 left-0 bg-played" style={{ width: share(value) }} />
      </div>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={valueText}
        min={0}
        max={max || 1}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
        // The player moves in larger steps with the same keys.
        onKeyDown={(event) => event.stopPropagation()}
        className={clsx(
          'relative size-full cursor-pointer appearance-none bg-transparent',
          '[&::-webkit-slider-thumb]:size-(--vy-player-thumb-size) [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-(--vy-player-thumb) [&::-webkit-slider-thumb]:shadow-e1',
          '[&::-moz-range-thumb]:size-(--vy-player-thumb-size) [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-(--vy-player-thumb)',
        )}
      />
    </div>
  );
}
