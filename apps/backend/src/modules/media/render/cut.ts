import type { MediaAsset } from '@prisma/client';
import { PermanentJobError } from '../../../kernel/jobs/job-handler';
import type { VideoFacts } from '../ffmpeg/probe';
import { readReport } from '../upload/validation';

/** Samples per second of every audio rendition. */
export const SAMPLE_RATE = 48_000;
/** Samples in one AAC packet. */
const PACKET_SAMPLES = 1024;

/** Measures of one encode. Video and audio are packaged apart, so both must come to the same numbers. */
export interface Cut {
  /** Frames per second as FFmpeg reads it, for example `30000/1001`. */
  rate: string;
  fps: number;
  /** Two seconds, so that a cut every four seconds always falls on a key frame. */
  keyframeInterval: number;
  frames: number;
  durationMs: number;
  /** Audio samples, a whole number of AAC packets. */
  samples: number;
}

const RATES = [
  { num: 24000, den: 1001 },
  { num: 24, den: 1 },
  { num: 25, den: 1 },
  { num: 30000, den: 1001 },
  { num: 30, den: 1 },
];

/** 50 and 60 frames become 25 and 30: the ladder has no bits for more. Odd rates of phones go to the closest one. */
function deliveryRate({ rate }: VideoFacts): { num: number; den: number } {
  let fps = rate.num / Math.max(1, rate.den);
  while (fps > 33) fps /= 2;
  return RATES.reduce((best, item) =>
    Math.abs(item.num / item.den - fps) < Math.abs(best.num / best.den - fps) ? item : best,
  );
}

export function cutOf(source: Pick<MediaAsset, 'durationMs' | 'validationReport'>): Cut {
  const video = readReport(source.validationReport).facts.video;
  if (!video) throw new PermanentJobError('NO_PICTURE', 'The source of this cut is not a checked video');
  const { num, den } = deliveryRate(video);
  const fps = num / den;
  const frames = Math.max(1, Math.round(((video.durationMs ?? source.durationMs ?? 0) * fps) / 1000));
  const seconds = frames / fps;
  return {
    rate: `${num}/${den}`,
    fps,
    keyframeInterval: Math.round(fps * 2),
    frames,
    durationMs: Math.round(seconds * 1000),
    samples: Math.floor((seconds * SAMPLE_RATE) / PACKET_SAMPLES) * PACKET_SAMPLES,
  };
}

/** One step of the ladder (NFR-PERF-08). `step` names it everywhere: 1080 means 1080 pixels across. */
export interface LadderStep {
  step: 360 | 540 | 720 | 1080;
  width: number;
  height: number;
  bitrateKbps: number;
  maxBitrateKbps: number;
  bufferKbits: number;
  level: string;
}
const LADDER: readonly LadderStep[] = [
  {
    step: 1080,
    width: 1080,
    height: 1920,
    bitrateKbps: 4500,
    maxBitrateKbps: 5000,
    bufferKbits: 9000,
    level: '4.0',
  },
  {
    step: 720,
    width: 720,
    height: 1280,
    bitrateKbps: 2500,
    maxBitrateKbps: 2800,
    bufferKbits: 5000,
    level: '3.1',
  },
  {
    step: 540,
    width: 540,
    height: 960,
    bitrateKbps: 1300,
    maxBitrateKbps: 1450,
    bufferKbits: 2600,
    level: '3.1',
  },
  {
    step: 360,
    width: 360,
    height: 640,
    bitrateKbps: 600,
    maxBitrateKbps: 680,
    bufferKbits: 1200,
    level: '3.0',
  },
];
/** Steps that do not enlarge the source. The smallest one always exists. */
export function ladderFor(sourceWidth: number): LadderStep[] {
  const steps = LADDER.filter(({ width }) => width <= sourceWidth);
  return steps.length > 0 ? steps : [LADDER.at(-1)!];
}
