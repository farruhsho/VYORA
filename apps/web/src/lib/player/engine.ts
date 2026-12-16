import type { PlaybackAudioTrack, PlaybackGrant } from '@platform/contracts';

/** Why the video cannot go on. The player turns it into words. */
export type PlayerErrorCode = 'NETWORK' | 'TOKEN' | 'DECODE' | 'NOT_FOUND' | 'UNSUPPORTED';

export interface Engine {
  /** Buffers as far ahead as a playing video needs. Before that only the first seconds are loaded. */
  setActive(active: boolean): void;
  setAudio(track: Pick<PlaybackAudioTrack, 'languageCode' | 'label'> | undefined): void;
  /** Goes on after the media server refused an old token. */
  resume(): void;
  destroy(): void;
}

export interface EngineOptions {
  video: HTMLVideoElement;
  manifestUrl: PlaybackGrant['manifestUrl'];
  startPositionMs: number;
  /** The newest token. A renewal does not restart the video: the next request simply uses the new one. */
  token: () => string;
  active: boolean;
  onError: (code: PlayerErrorCode) => void;
}

/** Seconds of video kept ahead. The neighbour of the current episode gets just enough to start at once. */
const BUFFER = { active: 30, preload: 6 } as const;

/** Puts the current token into a media URL of the form `/media/v1/{token}/…`. Other URLs stay as they are. */
export const withToken = (url: string, token: string): string =>
  url.replace(/(\/media\/v1\/)[^/]+(\/)/, (_, before: string, after: string) => before + token + after);

function codeForStatus(status: number | undefined): PlayerErrorCode {
  if (status === 401 || status === 403 || status === 410) return 'TOKEN';
  if (status === 404) return 'NOT_FOUND';
  return 'NETWORK';
}

/**
 * Plays HLS with hls.js where Media Source Extensions exist, and with the player of the system on older iPhones. hls.js
 * is loaded on first use, so pages without a video do not pay for it.
 */
export async function createEngine(options: EngineOptions): Promise<Engine> {
  const { video, manifestUrl, startPositionMs, token, onError } = options;
  // The full build: the light one has no separate audio tracks, and every dub is one.
  const { default: Hls } = await import('hls.js');
  if (!Hls.isSupported()) return createNativeEngine(options);

  const limits = (active: boolean) => (active ? BUFFER.active : BUFFER.preload);
  const hls = new Hls({
    startPosition: startPositionMs / 1000,
    maxBufferLength: limits(options.active),
    maxMaxBufferLength: limits(options.active),
    backBufferLength: 10,
    // No rendition larger than the frame on screen: a phone in a 9:16 column never needs 1080p.
    capLevelToPlayerSize: true,
    // Repackaging segments off the main thread keeps the swipe smooth. The ES module needs the file by its address.
    workerPath: new URL('hls.js/dist/hls.worker.js', import.meta.url).href,
    // Subtitles come as a <track>, see VerticalVideoPlayer.
    enableWebVTT: false,
    enableIMSC1: false,
    enableCEA708Captions: false,
    xhrSetup: (xhr, url) => {
      const current = withToken(url, token());
      if (current !== url) xhr.open('GET', current, true);
    },
  });
  let recovered = 0;
  let wantedAudio: Pick<PlaybackAudioTrack, 'languageCode' | 'label'> | undefined;

  const applyAudio = () => {
    if (!wantedAudio) return;
    const { languageCode, label } = wantedAudio;
    const index = hls.audioTracks.findIndex(
      (track) => track.name === label && (!track.lang || sameLanguage(track.lang, languageCode)),
    );
    if (index >= 0 && index !== hls.audioTrack) hls.audioTrack = index;
  };
  hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, applyAudio);
  hls.on(Hls.Events.ERROR, (_, data) => {
    if (!data.fatal) return;
    // One broken segment or a decoder reset is repaired without telling anybody. A second one is a real problem.
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR && recovered < 2) {
      recovered += 1;
      const playing = !video.paused;
      hls.recoverMediaError();
      // The new source has paused the element.
      if (playing) void video.play().catch(() => {});
      return;
    }
    hls.stopLoad();
    onError(data.type === Hls.ErrorTypes.NETWORK_ERROR ? codeForStatus(data.response?.code) : 'DECODE');
  });
  hls.loadSource(withToken(manifestUrl, token()));
  hls.attachMedia(video);

  return {
    setActive(active) {
      hls.config.maxBufferLength = limits(active);
      hls.config.maxMaxBufferLength = limits(active);
    },
    setAudio(track) {
      wantedAudio = track;
      applyAudio();
    },
    resume() {
      if (hls.levels.length > 0) hls.startLoad();
      else hls.loadSource(withToken(manifestUrl, token()));
    },
    destroy: () => hls.destroy(),
  };
}

const sameLanguage = (a: string, b: string): boolean =>
  a.toLowerCase().split('-')[0] === b.toLowerCase().split('-')[0];

interface AudioTrackLike {
  language: string;
  label: string;
  enabled: boolean;
}

function createNativeEngine({
  video,
  manifestUrl,
  startPositionMs,
  token,
  active,
  onError,
}: EngineOptions): Engine {
  if (!video.canPlayType('application/vnd.apple.mpegurl')) {
    onError('UNSUPPORTED');
    return { setActive() {}, setAudio() {}, resume() {}, destroy() {} };
  }
  const failed = () => {
    const code = video.error?.code;
    onError(code === MediaError.MEDIA_ERR_NETWORK ? 'NETWORK' : code ? 'DECODE' : 'NETWORK');
  };
  let startAt = startPositionMs / 1000;
  const seek = () => {
    if (startAt > 0) video.currentTime = startAt;
  };
  video.preload = active ? 'auto' : 'metadata';
  video.src = withToken(manifestUrl, token());
  video.addEventListener('loadedmetadata', seek);
  video.addEventListener('error', failed);
  return {
    setActive(on) {
      video.preload = on ? 'auto' : 'metadata';
    },
    setAudio(track) {
      const tracks = (video as { audioTracks?: ArrayLike<AudioTrackLike> }).audioTracks;
      if (!track || !tracks) return;
      for (const candidate of Array.from(tracks)) {
        candidate.enabled =
          candidate.label === track.label && sameLanguage(candidate.language, track.languageCode);
      }
    },
    resume() {
      startAt = video.currentTime || startAt;
      video.src = withToken(manifestUrl, token());
      void video.play().catch(() => {});
    },
    destroy() {
      video.removeEventListener('loadedmetadata', seek);
      video.removeEventListener('error', failed);
      video.removeAttribute('src');
      video.load();
    },
  };
}
