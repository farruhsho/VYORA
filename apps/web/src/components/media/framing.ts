import type { ImageFocus } from '@platform/contracts';

/** Where the main face stands in an upright picture, in fractions of the height of the picture (QUALITY_BAR 4). */
export interface FaceFrame {
  brow: number;
  eye: number;
  lip: number;
  chin: number;
}

/** A portrait as our key art is composed. Good enough to keep a face free; a measured frame is better. */
const USUAL: FaceFrame = { brow: 0.24, eye: 0.3, lip: 0.44, chin: 0.52 };
const HEAD_TO_BROW = 0.1;

/** What the editor marked. Parts that nobody marked follow from the others, in the proportions of a usual portrait. */
export function faceOf(focus: ImageFocus | null | undefined): FaceFrame {
  if (!focus) return USUAL;
  const { head, brows, lips, chin } = focus;
  const moved =
    brows !== undefined
      ? brows - USUAL.brow
      : lips !== undefined
        ? lips - USUAL.lip
        : chin !== undefined
          ? chin - USUAL.chin
          : head! - (USUAL.brow - HEAD_TO_BROW);
  const brow = brows ?? USUAL.brow + moved;
  const lip = lips ?? USUAL.lip + moved;
  return { brow, eye: brow + (lip - brow) * 0.3, lip, chin: chin ?? USUAL.chin + moved };
}

/** Part of the frame that the top bar hides. */
const TOP_BAR = 56;
/** The bar is transparent: hair may reach below it. */
const UNDER_BAR = 40;

export interface Placement {
  scale: number;
  /** Pixels by which the picture moves up (negative) or down. */
  shift: number;
}

/**
 * Moves the picture so that the face stands between the top bar and a sheet: down to the chin, else down to the mouth,
 * else the eyes alone. The picture never ends above the edge of the sheet.
 */
export function placeFace(
  frame: { width: number; height: number; sheet: number },
  picture: { width: number; height: number },
  face: FaceFrame,
): Placement {
  const scale = frame.width / picture.width;
  const height = picture.height * scale;
  const edge = frame.height - frame.sheet;
  const low = edge - 12;
  const fits = (shift: number) => shift + face.brow * height >= UNDER_BAR;

  let shift = low - face.chin * height;
  if (!fits(shift)) shift = low - face.lip * height;
  if (!fits(shift)) shift = (TOP_BAR + low) / 2 - ((face.brow + face.eye) / 2) * height;
  // Round corners of the sheet show 24 px more of the picture.
  return { scale, shift: Math.min(0, Math.max(shift, edge + 24 - height)) };
}

/** Size of a picture that fills the frame. */
export function coverSize(
  frame: { width: number; height: number },
  ratio: number,
): { width: number; height: number } {
  const width = Math.max(frame.width, frame.height * ratio);
  return { width, height: width / ratio };
}
