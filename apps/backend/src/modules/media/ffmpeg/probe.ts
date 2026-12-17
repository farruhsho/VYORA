import { MediaTools, localInput, type ToolOptions } from './media-tools';

export interface VideoFacts {
  codec: string;
  /** Length of the picture alone. The sound of a file is often a little longer. */
  durationMs: number | null;
  startMs: number;
  /** As the viewer sees it: turned by the rotation flag and corrected by the pixel shape. */
  width: number;
  height: number;
  /** Frames per second as a fraction, such as 30000/1001. */
  rate: { num: number; den: number };
  /** False when the real rate differs from the nominal one. */
  isConstantRate: boolean;
  isHdr: boolean;
}
export interface AudioFacts {
  codec: string;
  channels: number;
  sampleRateHz: number;
  durationMs: number | null;
  startMs: number;
}
export interface MediaFacts {
  format: string;
  durationMs: number;
  video: VideoFacts | null;
  audio: AudioFacts | null;
}

interface RawStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  sample_aspect_ratio?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  color_transfer?: string;
  duration?: string;
  start_time?: string;
  channels?: number;
  sample_rate?: string;
  disposition?: { attached_pic?: number };
  side_data_list?: { rotation?: number }[];
}
interface RawProbe {
  format?: { format_name?: string; duration?: string };
  streams?: RawStream[];
}

const HDR_TRANSFERS = new Set(['smpte2084', 'arib-std-b67']);

const fraction = (text: string | undefined, separator: '/' | ':'): { num: number; den: number } | null => {
  const [num = 0, den = 0] = (text ?? '').split(separator).map(Number);
  return num > 0 && den > 0 ? { num, den } : null;
};
const milliseconds = (seconds: string | undefined): number | null => {
  const value = Math.round(Number(seconds) * 1000);
  return Number.isFinite(value) && value >= 0 ? value : null;
};

/** What a file contains, from its headers. It says nothing about whether the content can be decoded. */
export async function probe(tools: MediaTools, file: string, options: ToolOptions): Promise<MediaFacts> {
  const raw = (await tools.ffprobe(
    ['-show_format', '-show_streams', ...localInput(file)],
    options,
  )) as RawProbe;
  const streams = raw.streams ?? [];
  // A cover picture in a music file is a video stream too.
  const video = streams.find((item) => item.codec_type === 'video' && !item.disposition?.attached_pic);
  const audio = streams.find((item) => item.codec_type === 'audio');
  return {
    format: raw.format?.format_name ?? '',
    durationMs:
      milliseconds(raw.format?.duration) ??
      milliseconds(video?.duration) ??
      milliseconds(audio?.duration) ??
      0,
    video: video ? videoFacts(video) : null,
    audio: audio
      ? {
          codec: audio.codec_name ?? '',
          channels: audio.channels ?? 0,
          sampleRateHz: Number(audio.sample_rate ?? 0),
          durationMs: milliseconds(audio.duration),
          startMs: milliseconds(audio.start_time) ?? 0,
        }
      : null,
  };
}

function videoFacts(stream: RawStream): VideoFacts {
  const pixel = fraction(stream.sample_aspect_ratio, ':') ?? { num: 1, den: 1 };
  const width = Math.round(((stream.width ?? 0) * pixel.num) / pixel.den);
  const height = stream.height ?? 0;
  const rotation = stream.side_data_list?.find((item) => item.rotation !== undefined)?.rotation ?? 0;
  const isTurned = Math.abs(rotation) % 180 === 90;
  const average = fraction(stream.avg_frame_rate, '/');
  const nominal = fraction(stream.r_frame_rate, '/');
  const rate = average ?? nominal ?? { num: 0, den: 1 };
  return {
    codec: stream.codec_name ?? '',
    durationMs: milliseconds(stream.duration),
    startMs: milliseconds(stream.start_time) ?? 0,
    width: isTurned ? height : width,
    height: isTurned ? width : height,
    rate,
    isConstantRate:
      average !== null &&
      nominal !== null &&
      Math.abs(average.num / average.den - nominal.num / nominal.den) < 0.01,
    isHdr: HDR_TRANSFERS.has(stream.color_transfer ?? ''),
  };
}
