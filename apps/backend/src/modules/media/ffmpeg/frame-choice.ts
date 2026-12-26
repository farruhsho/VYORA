import { MINUTE, SECOND } from '../../../kernel/util/time';

/**
 * Which moment of an episode becomes its picture. Pure arithmetic on small copies of the frames, so equal videos always
 * give the same picture and the rules can be tested without a video.
 */

/** Size of the copies that are measured, in planar YUV 4:2:0. Large enough to tell a sharp face from a blurred one. */
export const PROBE = { width: 270, height: 480 } as const;
const LUMA_BYTES = PROBE.width * PROBE.height;
const CHROMA_BYTES = (PROBE.width / 2) * (PROBE.height / 2);
export const PROBE_BYTES = LUMA_BYTES + 2 * CHROMA_BYTES;

/** The part of a video that is looked at, and how often. */
export interface FrameWindow {
  startMs: number;
  endMs: number;
  /** Frames per second that are measured. */
  rate: number;
}

/** Logos, title cards and fades stand in the first seconds. */
const OPENING_MS = 2.5 * SECOND;
/** In a very short clip this share of it. */
const OPENING_SHARE = 0.15;
/**
 * BR-114: everybody sees the picture, also before the episode is opened, so it comes from the first third. The middle
 * and the ending of an episode never appear on it.
 */
export const SPOILER_FREE_SHARE = 1 / 3;
/** Enough to choose from. A film is not decoded for half an hour. */
const LONGEST_WINDOW_MS = 40 * SECOND;
const FEWEST_FRAMES = 16;

export function windowOf(durationMs: number): FrameWindow {
  const endOfFirstThird = durationMs * SPOILER_FREE_SHARE;
  const startMs = Math.round(Math.min(OPENING_MS, durationMs * OPENING_SHARE));
  const endMs = Math.round(Math.min(endOfFirstThird, startMs + LONGEST_WINDOW_MS));
  const seconds = (endMs - startMs) / SECOND;
  return { startMs, endMs, rate: Math.min(12, Math.max(4, Math.ceil(FEWEST_FRAMES / seconds))) };
}

export interface FrameMeasure {
  /** Average brightness, 0 black to 1 white. */
  brightness: number;
  /** Standard deviation of the brightness. */
  contrast: number;
  /** Share of the picture without any detail: an empty frame, or a card with a text on one colour. */
  flat: number;
  /** Detail in the sharpest parts. A face in front of a soft background counts as sharp. */
  sharpness: number;
  /** Share of the upper middle, where faces stand in a vertical picture, that has the colour of skin. */
  skin: number;
  /** Average change against the frame before. 0 for the first one. */
  change: number;
}

const BLOCK = 10;
const COLUMNS = PROBE.width / BLOCK;
const ROWS = PROBE.height / BLOCK;
/** Luma goes from 16 to 235 in video. */
const light = (luma: number): number => Math.min(1, Math.max(0, (luma - 16) / 219));

export function measureFrame(frame: Uint8Array, before: Uint8Array | null): FrameMeasure {
  const { width } = PROBE;
  let sum = 0;
  let squares = 0;
  let change = 0;
  for (let i = 0; i < LUMA_BYTES; i++) {
    const value = frame[i]!;
    sum += value;
    squares += value * value;
    if (before) change += Math.abs(value - before[i]!);
  }
  const mean = sum / LUMA_BYTES;

  let flat = 0;
  const details: number[] = [];
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      let lowest = 255;
      let highest = 0;
      let detail = 0;
      // One pixel inside of the block, so that every neighbour exists.
      for (let y = row * BLOCK + 1; y < (row + 1) * BLOCK - 1; y++) {
        for (let x = column * BLOCK + 1; x < (column + 1) * BLOCK - 1; x++) {
          const at = y * width + x;
          const value = frame[at]!;
          if (value < lowest) lowest = value;
          if (value > highest) highest = value;
          detail += Math.abs(
            4 * value - frame[at - 1]! - frame[at + 1]! - frame[at - width]! - frame[at + width]!,
          );
        }
      }
      if (highest - lowest <= 5) flat += 1;
      details.push(detail / (BLOCK - 2) ** 2);
    }
  }
  details.sort((a, b) => b - a);
  const sharpest = details.slice(0, Math.round(details.length * 0.15));

  return {
    brightness: light(mean),
    contrast: Math.sqrt(Math.max(0, squares / LUMA_BYTES - mean * mean)) / 219,
    flat: flat / details.length,
    sharpness: sharpest.reduce((total, value) => total + value, 0) / sharpest.length / 219,
    skin: skinShare(frame),
    change: change / LUMA_BYTES / 219,
  };
}

/** By chroma alone, which people of every complexion share; the brightness only has to be enough to see something. */
function skinShare(frame: Uint8Array): number {
  const width = PROBE.width / 2;
  const height = PROBE.height / 2;
  let found = 0;
  let all = 0;
  for (let y = Math.round(height * 0.1); y < height * 0.6; y++) {
    for (let x = Math.round(width * 0.15); x < width * 0.85; x++) {
      const at = y * width + x;
      const blue = frame[LUMA_BYTES + at]!;
      const red = frame[LUMA_BYTES + CHROMA_BYTES + at]!;
      const luma = frame[y * 2 * PROBE.width + x * 2]!;
      all += 1;
      if (luma > 45 && luma < 225 && blue >= 90 && blue <= 126 && red >= 133 && red <= 168) found += 1;
    }
  }
  return found / all;
}

/** Below these a frame is black, empty, or a text on a plain background. */
const DARKEST = 0.08;
const LEAST_CONTRAST = 0.07;
const FLATTEST = 0.85;
/** More change than this is a cut to another shot. */
const CUT = 0.16;
/** From here on more of it makes no better picture. Sparks and rain are the sharpest frames, and rarely the best. */
const ENOUGH = { sharpness: 0.14, brightness: 0.32, contrast: 0.22, skin: 0.18, change: 0.05 } as const;
/** So much of this colour is no person any more but the light of a fire. */
const TINTED = { from: 0.5, to: 0.75 } as const;

export const isUsable = ({ brightness, contrast, flat }: FrameMeasure): boolean =>
  brightness >= DARKEST && contrast >= LEAST_CONTRAST && flat <= FLATTEST;

const share = (value: number, enough: number): number =>
  enough > 0 ? Math.min(1, Math.max(0, value / enough)) : 0;

/** Position of the best frame. Null: every frame is dark or empty, and no picture is better than such a picture. */
export function chooseFrame(frames: readonly FrameMeasure[]): number | null {
  const usable = frames.filter(isUsable);
  if (usable.length === 0) return null;
  // Against the other frames, because a soft lens or grain changes the numbers of a whole episode.
  const sharp = Math.min(ENOUGH.sharpness, Math.max(...usable.map(({ sharpness }) => sharpness)));
  let best: { index: number; score: number } | null = null;
  for (const [index, frame] of frames.entries()) {
    if (!isUsable(frame)) continue;
    const next = frames[index + 1];
    const movement = [frame.change, next?.change ?? 0].filter((change) => change < CUT);
    const score =
      0.3 * share(frame.sharpness, sharp) +
      0.2 * share(frame.brightness, ENOUGH.brightness) +
      0.1 * share(frame.contrast, ENOUGH.contrast) +
      0.25 * share(frame.skin, ENOUGH.skin) * (1 - share(frame.skin - TINTED.from, TINTED.to - TINTED.from)) +
      0.15 * share(Math.max(0, ...movement), ENOUGH.change);
    if (!best || score > best.score) best = { index, score };
  }
  return best?.index ?? null;
}

/** Longest time that measuring a window may take. */
export const FRAME_TIMEOUT_MS = 5 * MINUTE;
