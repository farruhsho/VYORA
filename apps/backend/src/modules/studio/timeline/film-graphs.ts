import { localInput } from '../../media/ffmpeg/media-tools';
import {
  FILM_SIZES,
  FPS,
  SAMPLES_PER_FRAME,
  SAMPLE_RATE,
  type FilmPart,
  type FilmTake,
  type FrameRange,
  type TakeMeasure,
} from './film-plan';

/**
 * Arguments of ffmpeg for the film of an episode, and what its answers mean. Every name is relative to the work
 * directory, because the `C:` of a Windows path would need escaping inside of a filter. The products are written as
 * numbers: ffmpeg does not calculate them here.
 */

export const LIGHT_FILE = 'light.txt';
export const SOUND_FILE = 'sound.txt';
export const FILM_SOUND = 'film.wav';
export const FILM_FILE = 'film.mp4';

/** 40 ms at both ends of a take: enough against a click, too short to hear as a fade. */
const FADE_SAMPLES = 1920;
/** Of the MP4 segments. 512 of them are one frame. */
const TIMESCALE = 12_288;
const FRAME_TICKS = TIMESCALE / FPS;
const STEREO = 'aformat=sample_fmts=fltp:channel_layouts=stereo';
/** The first sample stands where the picture starts, also when the sound of the file starts later. */
const FROM_ZERO = `aresample=${SAMPLE_RATE}:async=1:first_pts=0`;
const CONCAT = ['-f', 'concat', '-safe', '0', '-protocol_whitelist', 'file,pipe', '-i'];

const name = (prefix: string, index: number, ending: string): string =>
  `${prefix}${String(index + 1).padStart(3, '0')}.${ending}`;
export const pictureSegment = (index: number): string => name('v', index, 'mp4');
export const soundSegment = (index: number): string => name('a', index, 'wav');
/** Input of the concat demuxer. */
export const listOf = (files: readonly string[]): string => files.map((file) => `file '${file}'\n`).join('');

/** Reads a take once: black and still stretches, brightness and level of every frame, loudness. */
export function analysisArgs(source: string, hasSound: boolean): string[] {
  const picture = [
    `[0:v:0]fps=${FPS}:start_time=0`,
    'scale=180:-2:flags=bilinear',
    'format=yuv420p',
    'blackdetect=d=0.04:pic_th=0.98:pix_th=0.06',
    'freezedetect=n=0.0005:d=0.12',
    'signalstats',
    `metadata=mode=print:key=lavfi.signalstats.YAVG:file=${LIGHT_FILE}[v]`,
  ].join(',');
  const sound = [
    `[0:a:0]${FROM_ZERO}`,
    STEREO,
    'ebur128=peak=true:framelog=quiet',
    `asetnsamples=n=${SAMPLES_PER_FRAME}:p=1`,
    'astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=RMS_level',
    `ametadata=mode=print:key=lavfi.astats.Overall.RMS_level:file=${SOUND_FILE}[a]`,
  ].join(',');
  return [
    ...['-v', 'info', '-threads', '2', '-filter_threads', '1', ...localInput(source)],
    ...['-filter_complex', hasSound ? `${picture};${sound}` : picture],
    ...['-map', '[v]', '-f', 'null', '-'],
    ...(hasSound ? ['-map', '[a]', '-f', 'null', '-'] : []),
  ];
}

/** `sound` is null for a take without a sound track. */
export function readAnalysis(log: string, light: string, sound: string | null): TakeMeasure {
  const brightness = valuesOf(light, 'YAVG');
  const frames = brightness.length;
  // The level of the frame behind the picture belongs to sound that is cut off.
  const levels = sound === null ? null : valuesOf(sound, 'RMS_level').slice(0, frames);
  const summary = log.slice(Math.max(0, log.lastIndexOf('Summary:')));
  const lufs = sound === null ? null : numberAfter(summary, /\bI:\s+(-?[\d.]+|-?inf|nan) LUFS/);
  return {
    frames,
    light: brightness,
    sound: levels,
    black: blackRanges(log, brightness),
    still: stillRanges(log, frames),
    // −70 is the gate of EBU R128: it stands for silence.
    lufs: lufs === null || lufs <= -70 ? null : lufs,
    peakDb: sound === null ? null : numberAfter(summary, /\bPeak:\s+(-?[\d.]+|-?inf|nan) dBFS/),
  };
}

/** One take, cut and in the format of the film. Its sound is exactly as long as its picture. */
export function segmentArgs(
  source: string,
  index: number,
  take: Pick<FilmTake, 'fit'>,
  part: FilmPart,
  size: { width: number; height: number },
): string[] {
  const { width, height } = size;
  const frames = part.end - part.first;
  const samples = frames * SAMPLES_PER_FRAME;
  const maxRate = maxRateOf(size);
  const scaling = 'flags=lanczos+accurate_rnd:out_color_matrix=bt709:out_range=tv';
  const fitted =
    take.fit === 'COVER'
      ? [
          `scale=${width}:${height}:force_original_aspect_ratio=increase:${scaling}`,
          `crop=${width}:${height}`,
        ]
      : [
          `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2:${scaling}`,
          `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black`,
        ];
  const picture = [
    `[0:v:0]fps=${FPS}:start_time=0`,
    `trim=start_frame=${part.first}:end_frame=${part.end}`,
    'setpts=PTS-STARTPTS',
    ...fitted,
    'setsar=1',
    'format=yuv420p',
    'setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709[v]',
  ].join(',');
  const sound = part.hasSound
    ? [
        `[0:a:0]${FROM_ZERO}`,
        STEREO,
        `atrim=start_sample=${part.first * SAMPLES_PER_FRAME}:end_sample=${part.end * SAMPLES_PER_FRAME}`,
        'asetpts=PTS-STARTPTS',
        `volume=${part.gainDb}dB`,
        `apad=whole_len=${samples}`,
        `atrim=end_sample=${samples}`,
        `afade=t=in:ss=0:ns=${FADE_SAMPLES}:curve=qsin`,
        `afade=t=out:ss=${samples - FADE_SAMPLES}:ns=${FADE_SAMPLES}:curve=qsin[a]`,
      ].join(',')
    : `anullsrc=r=${SAMPLE_RATE}:cl=stereo,atrim=end_sample=${samples}[a]`;
  return [
    ...['-v', 'error', '-threads', '4', '-filter_threads', '2', ...localInput(source)],
    ...['-filter_complex', `${picture};${sound}`],
    ...['-map', '[v]', '-frames:v', String(frames), '-an', '-c:v', 'libx264', '-preset', 'fast'],
    ...['-crf', '18', '-maxrate', `${maxRate}M`, '-bufsize', `${2 * maxRate}M`, '-profile:v', 'high'],
    ...['-g', '48', '-bf', '2', '-flags', '+cgop', '-x264-params', 'rc-lookahead=24', '-threads', '4'],
    ...['-video_track_timescale', String(TIMESCALE), '-map_metadata', '-1', pictureSegment(index)],
    ...['-map', '[a]', '-vn', '-c:a', 'pcm_s24le', '-map_metadata', '-1', soundSegment(index)],
  ];
}

export const joinSoundArgs = (list: string): string[] => [
  ...['-v', 'error', ...CONCAT, list, '-c', 'copy', FILM_SOUND],
];

/** The picture is not encoded a second time. `loudness` is null for a silent film. */
export function joinArgs(list: string, frames: number, loudness: string | null): string[] {
  const samples = frames * SAMPLES_PER_FRAME;
  const onFrames = (time: 'PTS' | 'DTS') => `round(${time}/${FRAME_TICKS})*${FRAME_TICKS}`;
  const sound = [
    ...(loudness === null ? [] : [loudness]),
    `aresample=${SAMPLE_RATE}`,
    STEREO,
    `apad=whole_len=${samples}`,
    `atrim=end_sample=${samples}`,
  ].join(',');
  return [
    ...['-v', 'warning', ...CONCAT, list, ...localInput(FILM_SOUND)],
    ...['-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy'],
    ...['-bsf:v', `setts=pts=${onFrames('PTS')}:dts=${onFrames('DTS')}:duration=${FRAME_TICKS}`],
    ...['-af', sound, '-c:a', 'aac', '-b:a', '256k', '-map_metadata', '-1', '-movflags', '+faststart'],
    FILM_FILE,
  ];
}

export const checkArgs = (file: string): string[] => [
  '-count_packets',
  '-show_entries',
  'stream=codec_type,start_time,nb_read_packets,width,height',
  ...localInput(file),
];

/** Null when the film is what was planned, otherwise what is wrong with it. */
export function filmFault(
  answer: unknown,
  planned: { frames: number; width: number; height: number },
): string | null {
  const { streams = [] } = answer as { streams?: Record<string, string | number>[] };
  const picture = streams.find((stream) => stream.codec_type === 'video');
  const sound = streams.find((stream) => stream.codec_type === 'audio');
  if (!picture || !sound) return 'The film has no picture or no sound';
  if (Number(picture.nb_read_packets) !== planned.frames)
    return `The film has ${picture.nb_read_packets} frames instead of ${planned.frames}`;
  if (picture.width !== planned.width || picture.height !== planned.height)
    return `The film is ${picture.width}x${picture.height} instead of ${planned.width}x${planned.height}`;
  if (Number(picture.start_time) !== 0 || Number(sound.start_time) !== 0)
    return 'Picture and sound do not start together';
  return null;
}

/** Highest rate of the picture. It makes the calculated need of disk a real limit. */
export const maxRateOf = ({ width }: { width: number }): number =>
  FILM_SIZES.find((size) => size.width === width)!.maxRateMbit;

/** Lines of the `metadata` filter: `lavfi.signalstats.YAVG=16`. */
const valuesOf = (text: string, key: string): number[] =>
  [...text.matchAll(new RegExp(`${key}=(\\S+)`, 'g'))].map(([, value]) => levelOf(value!));

/** ffmpeg writes digital silence as `-inf`, and sometimes as `nan`. */
const levelOf = (value: string): number => {
  const level = Number(value);
  return Number.isFinite(level) ? level : -Infinity;
};
const numberAfter = (text: string, pattern: RegExp): number | null => {
  const level = levelOf(pattern.exec(text)?.[1] ?? 'none');
  return Number.isFinite(level) ? level : null;
};
const frameAt = (seconds: string): number => Math.round(Number(seconds) * FPS);

function blackRanges(log: string, light: readonly number[]): FrameRange[] {
  const last = light.length - 1;
  return [...log.matchAll(/black_start:(-?[\d.]+) black_end:(-?[\d.]+)/g)].map(([, start, end]) => {
    const to = frameAt(end!);
    // At the end of a file the filter names the last black frame instead of the one behind it. Its light tells which.
    const isToTheEnd = to === last && light[last]! <= light[last - 1]! + 1;
    return { from: frameAt(start!), to: isToTheEnd ? to + 1 : to };
  });
}

/** A stretch that lasts to the end of the take has no end in the log. */
function stillRanges(log: string, frames: number): FrameRange[] {
  const ranges: FrameRange[] = [];
  for (const [, edge, at] of log.matchAll(/freeze_(start|end): (-?[\d.]+)/g)) {
    if (edge === 'start') ranges.push({ from: frameAt(at!), to: frames });
    else if (ranges.length > 0) ranges.at(-1)!.to = frameAt(at!);
  }
  return ranges;
}
