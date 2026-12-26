import {
  PROBE,
  PROBE_BYTES,
  SPOILER_FREE_SHARE,
  chooseFrame,
  isUsable,
  measureFrame,
  windowOf,
  type FrameMeasure,
} from './frame-choice';

const LUMA = PROBE.width * PROBE.height;

/** A frame from the brightness of each pixel, without colour. */
function frameOf(luma: (x: number, y: number) => number, chroma: [number, number] = [128, 128]): Uint8Array {
  const frame = new Uint8Array(PROBE_BYTES);
  for (let y = 0; y < PROBE.height; y++)
    for (let x = 0; x < PROBE.width; x++) frame[y * PROBE.width + x] = luma(x, y);
  frame.fill(chroma[0], LUMA, LUMA + LUMA / 4);
  frame.fill(chroma[1], LUMA + LUMA / 4);
  return frame;
}
/** Fine lines over a slope of light, like a lit scene in focus. */
const scene = (x: number, y: number) => 60 + (y / PROBE.height) * 90 + ((x + y) % 4 < 2 ? 25 : 0);
/** The same scene out of focus. */
const soft = (_x: number, y: number) => 72 + (y / PROBE.height) * 90;
/** White letters on one dark colour. */
const card = (x: number, y: number) => (y > 220 && y < 260 && x > 40 && x < 230 && x % 12 < 5 ? 235 : 40);

const good: FrameMeasure = {
  brightness: 0.35,
  contrast: 0.22,
  flat: 0.1,
  sharpness: 0.12,
  skin: 0.2,
  change: 0.05,
};

describe('the part of an episode that a picture may come from', () => {
  it.each([3_000, 9_125, 24_600, 61_917, 150_000, 95 * 60_000])(
    'of %i ms is behind the opening and never past the first third',
    (durationMs) => {
      const { startMs, endMs, rate } = windowOf(durationMs);
      expect(startMs).toBeGreaterThan(0);
      expect(endMs).toBeGreaterThan(startMs);
      expect(endMs).toBeLessThanOrEqual(Math.ceil(durationMs * SPOILER_FREE_SHARE));
      const frames = ((endMs - startMs) / 1000) * rate;
      expect(frames).toBeGreaterThanOrEqual(6);
      // All of them together fit into the memory that a worker has for them.
      expect((frames + 1) * PROBE_BYTES).toBeLessThan(40 * 1024 ** 2);
    },
  );
});

describe('a frame', () => {
  it('that is black, empty or a card with a text is no picture', () => {
    expect(
      isUsable(
        measureFrame(
          frameOf(() => 16),
          null,
        ),
      ),
    ).toBe(false);
    expect(
      isUsable(
        measureFrame(
          frameOf(() => 200),
          null,
        ),
      ),
    ).toBe(false);
    expect(isUsable(measureFrame(frameOf(card), null))).toBe(false);
    expect(isUsable(measureFrame(frameOf(scene), null))).toBe(true);
  });

  it('is sharper with fine detail, and changes against the one before', () => {
    const sharp = measureFrame(frameOf(scene), null);
    const blurred = measureFrame(frameOf(soft), frameOf(scene));
    expect(sharp.sharpness).toBeGreaterThan(5 * blurred.sharpness);
    expect(sharp.change).toBe(0);
    expect(blurred.change).toBeGreaterThan(0.03);
  });

  it('shows a person by the colour of skin, whatever the complexion', () => {
    const face = (luma: number) =>
      measureFrame(
        frameOf(() => luma, [110, 150]),
        null,
      ).skin;
    expect(face(70)).toBe(1);
    expect(face(190)).toBe(1);
    expect(
      measureFrame(
        frameOf(() => 120),
        null,
      ).skin,
    ).toBe(0);
  });
});

describe('the choice', () => {
  it('takes no frame when none is good', () => {
    expect(chooseFrame([])).toBeNull();
    expect(
      chooseFrame([
        { ...good, brightness: 0.02 },
        { ...good, flat: 0.9 },
      ]),
    ).toBeNull();
  });

  it('prefers the sharp, bright and moving frame, and a person', () => {
    const better = (patch: Partial<FrameMeasure>) => chooseFrame([{ ...good, ...patch }, good, good]);
    expect(better({ sharpness: 0.04 })).toBe(1);
    expect(better({ brightness: 0.1 })).toBe(1);
    expect(better({ skin: 0 })).toBe(1);
    // Everything glows: a fire, not a face.
    expect(better({ skin: 0.9 })).toBe(1);
    expect(chooseFrame([{ ...good, change: 0 }, { ...good, change: 0 }, good])).toBe(1);
  });

  it('does not take a cut to another shot for movement', () => {
    const still = { ...good, change: 0.01 };
    expect(chooseFrame([still, still, { ...still, change: 0.4 }, still, { ...good }])).toBe(3);
  });
});
