import { readPlaybackToken, type PlaybackClaims, type TokenProblem } from './playback-token';

/**
 * The media gate (ARCHITECTURE section 10.1): decides from the path alone what a request may read. No framework, no Node
 * module and no database, because the production Worker runs the same file.
 */
export type GateAnswer =
  /** The caller builds the master playlist, because it depends on what is published now. */
  | { kind: 'MASTER'; claims: PlaybackClaims }
  /** An object of the bucket `media`. Its key does not contain the token, so all viewers share one cached copy. */
  | { kind: 'OBJECT'; key: string; contentType: string }
  | { kind: 'REFUSED'; status: 401 | 403 | 404; reason: TokenProblem | 'NOT_ALLOWED' | 'NO_SUCH_PATH' };

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
/** Every name the packager writes. Nothing else exists for the gate, so a path cannot leave the folder of the episode. */
const PACKAGE = String.raw`index\.m3u8|init\.mp4|seg_\d{5}\.m4s`;
const VIDEO = new RegExp(`^v/(${UUID})/(360|540|720|1080)/(${PACKAGE})$`);
const AUDIO = new RegExp(`^a/${UUID}/(${PACKAGE})$`);
const SUBTITLE = new RegExp(`^s/${UUID}/(index\\.m3u8|subtitles\\.vtt)$`);
const PICTURES = new RegExp(String.raw`^t/(${UUID})/(thumbs\.vtt|sprite_\d{3}\.jpg|preview\.mp4)$`);
const PUBLIC_PICTURE = new RegExp(String.raw`^i/${UUID}/\d{2,4}\.webp$`);

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  m3u8: 'application/vnd.apple.mpegurl',
  m4s: 'video/mp4',
  mp4: 'video/mp4',
  vtt: 'text/vtt; charset=utf-8',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};
export const contentTypeOf = (name: string): string =>
  CONTENT_TYPES[name.slice(name.lastIndexOf('.') + 1)] ?? 'application/octet-stream';

const refused = (
  status: 401 | 403 | 404,
  reason: (GateAnswer & { kind: 'REFUSED' })['reason'],
): GateAnswer => ({ kind: 'REFUSED', status, reason });

/**
 * `path` is what follows `/media/v1/`, exactly as it was sent: not decoded and without the query. No valid name contains
 * a percent sign or two dots, so an encoded slash matches nothing.
 */
export async function openGate(path: string, secrets: readonly string[], now: Date): Promise<GateAnswer> {
  const slash = path.indexOf('/');
  if (slash < 0) return refused(404, 'NO_SUCH_PATH');
  const read = await readPlaybackToken(path.slice(0, slash), secrets, now);
  if ('problem' in read) return refused(401, read.problem);
  const { claims } = read;
  const file = path.slice(slash + 1);
  if (file === 'master.m3u8') return { kind: 'MASTER', claims };

  const object: GateAnswer = {
    kind: 'OBJECT',
    key: `e/${claims.ep}/${file}`,
    contentType: contentTypeOf(file),
  };
  const video = VIDEO.exec(file);
  if (video) {
    return video[1] === claims.va && Number(video[2]) <= claims.h ? object : refused(403, 'NOT_ALLOWED');
  }
  const pictures = PICTURES.exec(file);
  if (pictures) return pictures[1] === claims.va ? object : refused(403, 'NOT_ALLOWED');
  // Tracks are stored below their episode, so the track of another episode has no object here.
  return AUDIO.test(file) || SUBTITLE.test(file) ? object : refused(404, 'NO_SUCH_PATH');
}

/** Object of the bucket `public` behind `/media/public/{path}`, which needs no token. */
export const publicObject = (path: string): { key: string; contentType: string } | null =>
  PUBLIC_PICTURE.test(path) ? { key: path, contentType: contentTypeOf(path) } : null;

/** One `Range` header. Several ranges and other units are answered with the whole file, which HTTP allows. */
export function byteRange(
  header: string | undefined,
  sizeBytes: number,
): { start: number; end: number } | 'UNSATISFIABLE' | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!match || (match[1] === '' && match[2] === '')) return null;
  const last = sizeBytes - 1;
  const [start, end] =
    match[1] === ''
      ? [Math.max(0, sizeBytes - Number(match[2])), last]
      : [Number(match[1]), match[2] === '' ? last : Math.min(Number(match[2]), last)];
  return start > end || start > last ? 'UNSATISFIABLE' : { start, end };
}
