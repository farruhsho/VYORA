import { MediaTools, MediaToolError, localInput, type ToolOptions } from './media-tools';

/** Headroom below the limit of −1 dBTP, because the AAC encoder adds a little. */
const TARGET_PEAK_DBTP = -1.5;
const TARGET_RANGE_LU = 11;

/** First pass of `loudnorm` (EBU R128). */
export interface LoudnessMeasurement {
  integratedLufs: number;
  truePeakDbtp: number;
  rangeLu: number;
  thresholdLufs: number;
  offsetLu: number;
}

/** Null when the file is silent: there is nothing to measure. */
export async function measureLoudness(
  tools: MediaTools,
  file: string,
  targetLufs: number,
  options: ToolOptions,
): Promise<LoudnessMeasurement | null> {
  const { log } = await tools.ffmpeg(
    [
      '-v',
      'info',
      ...localInput(file),
      '-map',
      '0:a:0',
      '-af',
      `loudnorm=I=${targetLufs}:TP=${TARGET_PEAK_DBTP}:LRA=${TARGET_RANGE_LU}:print_format=json`,
      '-f',
      'null',
      '-',
    ],
    options,
  );
  const json = /\{[^{}]*"input_i"[^{}]*\}/.exec(log)?.[0];
  if (!json) throw new MediaToolError('FFmpeg gave no loudness measurement', log.slice(-2000));
  const raw = JSON.parse(json) as Record<string, string>;
  const value = (name: string) => Number(raw[name]);
  const measurement: LoudnessMeasurement = {
    integratedLufs: value('input_i'),
    truePeakDbtp: value('input_tp'),
    rangeLu: value('input_lra'),
    thresholdLufs: value('input_thresh'),
    offsetLu: value('target_offset'),
  };
  return Object.values(measurement).every(Number.isFinite) && measurement.integratedLufs > -70
    ? measurement
    : null;
}

/** Second pass: moves the whole track by one gain, and compresses only when the peaks would not fit. */
export const loudnessFilter = (measured: LoudnessMeasurement, targetLufs: number): string =>
  [
    `loudnorm=I=${targetLufs}`,
    `TP=${TARGET_PEAK_DBTP}`,
    `LRA=${TARGET_RANGE_LU}`,
    `measured_I=${measured.integratedLufs}`,
    `measured_TP=${measured.truePeakDbtp}`,
    `measured_LRA=${measured.rangeLu}`,
    `measured_thresh=${measured.thresholdLufs}`,
    `offset=${measured.offsetLu}`,
    'linear=true',
  ].join(':');
