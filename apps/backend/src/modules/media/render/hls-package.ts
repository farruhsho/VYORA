import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import type { StorageService } from '../../../kernel/storage/storage.service';
import { MediaToolError, type MediaTools, type ToolOptions } from '../ffmpeg/media-tools';
import { contentTypeOf } from '../gate/media-gate';

export const PLAYLIST = 'index.m3u8';
export const TARGET_DURATION = 4;
const UPLOADS_AT_ONCE = 8;
/** Packages are written once. A new encode gets a new folder. */
export const IMMUTABLE = 'public, max-age=31536000, immutable';

/**
 * FMP4 segments of four seconds. Without an edit list and with negative composition offsets the first picture and the
 * first sound are at exactly 0, so subtitles need no offset and a switch of the language stays in sync.
 */
export const hlsOutput = (
  directory: string,
  { negativeOffsets = false }: { negativeOffsets?: boolean } = {},
): string[] => [
  '-f',
  'hls',
  '-hls_time',
  String(TARGET_DURATION),
  '-hls_playlist_type',
  'vod',
  '-hls_segment_type',
  'fmp4',
  '-hls_flags',
  'independent_segments',
  '-hls_segment_options',
  negativeOffsets ? 'movflags=+negative_cts_offsets:use_editlist=0' : 'use_editlist=0',
  '-hls_fmp4_init_filename',
  'init.mp4',
  '-hls_segment_filename',
  `${directory}/seg_%05d.m4s`,
  `${directory}/${PLAYLIST}`,
];

export interface HlsSegment {
  name: string;
  durationMs: number;
  sizeBytes: number;
}
export interface HlsPackage {
  directory: string;
  targetDuration: number;
  segments: HlsSegment[];
  durationMs: number;
  /** Bits per second. */
  bandwidth: number;
  averageBandwidth: number;
}

/** Names of the files that a playlist points to. */
export function filesOf(playlist: string): string[] {
  const init = /#EXT-X-MAP:URI="([^"]+)"/.exec(playlist)?.[1];
  const segments = playlist.split('\n').filter((line) => line !== '' && !line.startsWith('#'));
  return [...(init ? [init] : []), ...segments];
}

/** Reads a finished package back from the disk. Throws when a file of the playlist is missing or empty. */
export async function readPackage(directory: string): Promise<HlsPackage> {
  const file = path.join(directory, PLAYLIST);
  const written = await readFile(file, 'utf8');
  if (!written.includes('#EXT-X-ENDLIST'))
    throw new MediaToolError('The playlist has no end', written.slice(-500));
  // FFmpeg writes a smaller number when the whole cut is shorter than one segment. All renditions of a cut need the
  // same one (RFC 8216, section 4.4.3.1).
  const playlist = written.replace(/(#EXT-X-TARGETDURATION:)([0-3])(?=\r?\n)/, `$1${TARGET_DURATION}`);
  if (playlist !== written) await writeFile(file, playlist);
  const durations = [...playlist.matchAll(/#EXTINF:([\d.]+)/g)].map((match) => Number(match[1]) * 1000);
  const [init, ...names] = filesOf(playlist);
  if (!init || names.length === 0 || names.length !== durations.length) {
    throw new MediaToolError('The playlist is not complete', playlist.slice(0, 500));
  }
  const segments: HlsSegment[] = [];
  for (const [i, name] of names.entries()) {
    const { size } = await stat(path.join(directory, name));
    if (size === 0) throw new MediaToolError(`${name} is empty`, '');
    segments.push({ name, durationMs: durations[i]!, sizeBytes: size });
  }
  const durationMs = segments.reduce((sum, segment) => sum + segment.durationMs, 0);
  const bits = segments.reduce((sum, { sizeBytes }) => sum + sizeBytes * 8, 0);
  // A short rest at the end would make the peak look far higher than any player ever sees it.
  const full = segments.filter((segment) => segment.durationMs >= 1000);
  const peaks = (full.length > 0 ? full : segments).map((item) => (item.sizeBytes * 8000) / item.durationMs);
  const averageBandwidth = Math.ceil((bits * 1000) / durationMs);
  return {
    directory,
    targetDuration: Number(/#EXT-X-TARGETDURATION:(\d+)/.exec(playlist)?.[1]),
    segments,
    durationMs: Math.round(durationMs),
    bandwidth: Math.max(averageBandwidth, Math.ceil(Math.max(...peaks))),
    averageBandwidth,
  };
}

/** `avc1.PPCCLL` from the decoder configuration in the init segment, as RFC 6381 writes it. */
export async function videoCodecOf(directory: string): Promise<string> {
  const init = await readFile(path.join(directory, 'init.mp4'));
  const at = init.indexOf('avcC', 0, 'latin1');
  if (at < 0) throw new MediaToolError('The init segment has no H.264 configuration', '');
  return `avc1.${init.subarray(at + 5, at + 8).toString('hex')}`;
}

/** Every packet of the package, with the key frames at the start of the segments checked. */
export async function checkVideoPackage(
  tools: MediaTools,
  hls: HlsPackage,
  frames: number,
  options: ToolOptions,
): Promise<void> {
  const probe = (await tools.ffprobe(
    [
      '-select_streams',
      'v:0',
      '-show_entries',
      'packet=pts_time,flags',
      '-protocol_whitelist',
      'file,pipe',
      path.join(hls.directory, PLAYLIST),
    ],
    options,
  )) as { packets?: { pts_time: string; flags: string }[] };
  const packets = probe.packets ?? [];
  // One frame may be missing at the end: the last one of a recording is often incomplete.
  if (Math.abs(packets.length - frames) > 1) {
    throw new MediaToolError(`The package has ${packets.length} pictures instead of ${frames}`, '');
  }
  const first = Number(packets[0]?.pts_time);
  const keyTimes = packets
    .filter(({ flags }) => flags.startsWith('K'))
    .map(({ pts_time }) => Math.round((Number(pts_time) - first) * 1000));
  let startMs = 0;
  for (const segment of hls.segments) {
    if (!keyTimes.some((ms) => Math.abs(ms - startMs) <= 5)) {
      throw new MediaToolError(`${segment.name} does not start with a key frame`, '');
    }
    startMs += segment.durationMs;
  }
  if (hls.targetDuration !== TARGET_DURATION) {
    throw new MediaToolError(
      `The target duration is ${hls.targetDuration} s instead of ${TARGET_DURATION} s`,
      '',
    );
  }
}

/** Uploads all files of a directory. The playlist goes last, so whoever finds it finds the rest as well. */
export async function uploadDirectory(
  storage: StorageService,
  directory: string,
  prefix: string,
  signal: AbortSignal,
  onFile: () => Promise<void> = async () => {},
): Promise<void> {
  const names = (await readdir(directory)).sort((a, b) => Number(a === PLAYLIST) - Number(b === PLAYLIST));
  const playlist = names.at(-1) === PLAYLIST ? names.pop() : undefined;
  const put = async (name: string) => {
    signal.throwIfAborted();
    await storage.put(
      { bucket: 'media', key: `${prefix}/${name}` },
      createReadStream(path.join(directory, name)),
      {
        contentType: contentTypeOf(name),
        cacheControl: IMMUTABLE,
      },
    );
    await onFile();
  };
  const waiting = [...names];
  await Promise.all(
    Array.from({ length: UPLOADS_AT_ONCE }, async () => {
      for (let name = waiting.shift(); name !== undefined; name = waiting.shift()) await put(name);
    }),
  );
  if (playlist) await put(playlist);
}
