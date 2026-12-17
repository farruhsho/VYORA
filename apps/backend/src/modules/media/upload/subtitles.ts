export interface Cue {
  startMs: number;
  endMs: number;
  /** Position settings of WebVTT, such as `line:10%`. Empty for most cues. */
  settings: string;
  text: string;
}

/** The text is not a subtitle file that a player can show. The message is for the person who uploads. */
export class SubtitleError extends Error {
  constructor(
    readonly line: number | null,
    message: string,
  ) {
    super(line === null ? message : `Line ${line}: ${message}`);
    this.name = 'SubtitleError';
  }
}

const TIME = String.raw`(?:(\d{1,3}):)?([0-5]\d):([0-5]\d)[.,](\d{3})`;
const TIMING = new RegExp(String.raw`^${TIME}[ \t]+-->[ \t]+${TIME}(?:[ \t]+(.*))?$`);
const SETTING =
  /^(vertical:(rl|lr)|line:-?\d+(\.\d+)?%?(,(start|center|end))?|position:\d+(\.\d+)?%(,[a-z-]+)?|size:\d+(\.\d+)?%|align:(start|center|end|left|right))$/;
/** Tags that WebVTT knows. Others, such as `<font>` of SRT, would be shown as text by some players. */
const FOREIGN_TAG = /<(?!\/?(?:b|i|u|ruby|rt|lang|v|c)(?:[.\s>]))[^<>]*>/gi;

/** Subtitle files come from many editors. UTF-8 is expected; UTF-16 with a mark at the start is understood. */
export function decodeSubtitles(bytes: Buffer): string {
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? 'utf-16be'
        : 'utf-8';
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    throw new SubtitleError(null, 'The file is not saved as UTF-8');
  }
}

/** Reads WebVTT and SubRip. Styles, regions and comments are dropped: the look is the choice of the viewer. */
export function parseSubtitles(content: string): Cue[] {
  const lines = content.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  const cues: Cue[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i]!.includes('-->')) continue;
    const timing = TIMING.exec(lines[i]!.trim());
    if (!timing) throw new SubtitleError(i + 1, 'The time of this subtitle cannot be read');
    const at = i + 1;
    const startMs = toMs(timing.slice(1, 5));
    const endMs = toMs(timing.slice(5, 9));
    if (endMs <= startMs) throw new SubtitleError(at, 'This subtitle ends before it starts');
    const text: string[] = [];
    while (i + 1 < lines.length && lines[i + 1]!.trim() !== '') {
      if (lines[i + 1]!.includes('-->'))
        throw new SubtitleError(i + 2, 'An empty line is missing before this time');
      text.push(lines[++i]!);
    }
    const clean = cleanText(text.join('\n'));
    if (clean === '') continue;
    const settings = (timing[9] ?? '').split(/\s+/).filter((item) => SETTING.test(item));
    cues.push({ startMs, endMs, settings: settings.join(' '), text: clean });
  }
  if (cues.length === 0) throw new SubtitleError(null, 'The file contains no subtitles');
  return cues.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
}

/** First cue that starts while the one before it is still on screen (BR-1010), or null. */
export function firstOverlap(cues: readonly Cue[]): { atMs: number; byMs: number } | null {
  let endMs = 0;
  for (const cue of cues) {
    if (cue.startMs < endMs) return { atMs: cue.startMs, byMs: endMs - cue.startMs };
    endMs = cue.endMs;
  }
  return null;
}

/** The file players get. The map ties its clock to the video, whose first picture is at 0. */
export function toWebVtt(cues: readonly Cue[]): string {
  const blocks = cues.map(
    ({ startMs, endMs, settings, text }) =>
      `${vttTime(startMs)} --> ${vttTime(endMs)}${settings ? ` ${settings}` : ''}\n${text}`,
  );
  return `WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:0,LOCAL:00:00:00.000\n\n${blocks.join('\n\n')}\n`;
}

export function vttTime(ms: number): string {
  const part = (value: number, digits = 2) => String(value).padStart(digits, '0');
  const seconds = Math.floor(ms / 1000);
  return `${part(Math.floor(seconds / 3600))}:${part(Math.floor(seconds / 60) % 60)}:${part(seconds % 60)}.${part(ms % 1000, 3)}`;
}

const toMs = ([hours, minutes, seconds, ms]: readonly (string | undefined)[]): number =>
  ((Number(hours ?? 0) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 + Number(ms);

const cleanText = (text: string): string =>
  text
    .replace(FOREIGN_TAG, '')
    // Position codes of SubStation Alpha that many SRT files contain.
    .replace(/\{\\[^{}]*\}/g, '')
    .replace(/[\u0000-\u0008\u000b-\u001f]/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join('\n');
