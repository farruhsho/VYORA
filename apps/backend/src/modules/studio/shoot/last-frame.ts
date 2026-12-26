import type { FrameMeasure } from '../../media/ffmpeg/frame-choice';

/** Below this a frame is one colour: the black or white that some takes end with. A dark night has more than that. */
const EMPTY_CONTRAST = 0.008;

/**
 * The position of the frame that the next scene goes on from: the last one that shows something. When all of them are empty
 * the take really ends in one colour, so it is the very last one. Null without any frame.
 */
export function lastPicture(frames: readonly Pick<FrameMeasure, 'contrast'>[]): number | null {
  if (frames.length === 0) return null;
  const found = frames.findLastIndex(({ contrast }) => contrast > EMPTY_CONTRAST);
  return found === -1 ? frames.length - 1 : found;
}
