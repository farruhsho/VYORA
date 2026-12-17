import type { AudioTrackKind, SubtitleKind } from '@prisma/client';

export interface MasterRendition {
  uri: string;
  /** Pixels. */
  width: number;
  height: number;
  /** Bits per second of the video alone, measured on the segments. */
  bandwidth: number;
  averageBandwidth: number;
  codecs: string;
  frameRate: number;
}
export interface MasterAudio {
  uri: string;
  name: string;
  languageCode: string;
  kind: AudioTrackKind;
  isDefault: boolean;
  channels: number;
  codec: string;
  bandwidth: number;
}
export interface MasterSubtitle {
  uri: string;
  name: string;
  languageCode: string;
  kind: SubtitleKind;
}

const yesNo = (value: boolean) => (value ? 'YES' : 'NO');
/** An attribute of a playlist cannot contain a quote or a line break, and has no escape for them. */
const quoted = (text: string) => `"${text.replace(/["\r\n]+/g, ' ').trim()}"`;

/** Master playlist of one viewer. Every address is relative, so it inherits the token of the request. */
export function masterPlaylist({
  renditions,
  audio,
  subtitles,
}: {
  renditions: readonly MasterRendition[];
  audio: readonly MasterAudio[];
  subtitles: readonly MasterSubtitle[];
}): string {
  const lines = ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-INDEPENDENT-SEGMENTS'];
  for (const track of audio) {
    const attributes = [
      'TYPE=AUDIO',
      'GROUP-ID="aud"',
      `NAME=${quoted(track.name)}`,
      `LANGUAGE=${quoted(track.languageCode)}`,
      `DEFAULT=${yesNo(track.isDefault)}`,
      // A player picks a track by the language of the phone. It must never pick a comment or a description by itself.
      `AUTOSELECT=${yesNo(track.isDefault || track.kind === 'ORIGINAL' || track.kind === 'DUB')}`,
      `CHANNELS="${track.channels}"`,
      ...(track.kind === 'AUDIO_DESCRIPTION'
        ? ['CHARACTERISTICS="public.accessibility.describes-video"']
        : []),
      `URI=${quoted(track.uri)}`,
    ];
    lines.push(`#EXT-X-MEDIA:${attributes.join(',')}`);
  }
  for (const track of subtitles) {
    const describesSound = track.kind === 'CAPTIONS' || track.kind === 'SDH';
    const attributes = [
      'TYPE=SUBTITLES',
      'GROUP-ID="subs"',
      `NAME=${quoted(track.name)}`,
      `LANGUAGE=${quoted(track.languageCode)}`,
      'DEFAULT=NO',
      'AUTOSELECT=YES',
      `FORCED=${yesNo(track.kind === 'FORCED')}`,
      ...(describesSound
        ? [
            'CHARACTERISTICS="public.accessibility.transcribes-spoken-dialog,public.accessibility.describes-music-and-sound"',
          ]
        : []),
      `URI=${quoted(track.uri)}`,
    ];
    lines.push(`#EXT-X-MEDIA:${attributes.join(',')}`);
  }
  const sound = Math.max(0, ...audio.map(({ bandwidth }) => bandwidth));
  const audioCodecs = [...new Set(audio.map(({ codec }) => codec))];
  for (const rendition of renditions) {
    const attributes = [
      `BANDWIDTH=${rendition.bandwidth + sound}`,
      `AVERAGE-BANDWIDTH=${rendition.averageBandwidth + sound}`,
      `CODECS="${[rendition.codecs, ...audioCodecs].join(',')}"`,
      `RESOLUTION=${rendition.width}x${rendition.height}`,
      `FRAME-RATE=${rendition.frameRate.toFixed(3)}`,
      'CLOSED-CAPTIONS=NONE',
      ...(audio.length > 0 ? ['AUDIO="aud"'] : []),
      ...(subtitles.length > 0 ? ['SUBTITLES="subs"'] : []),
    ];
    lines.push(`#EXT-X-STREAM-INF:${attributes.join(',')}`, rendition.uri);
  }
  return `${lines.join('\n')}\n`;
}
