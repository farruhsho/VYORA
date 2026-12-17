import { masterPlaylist } from './master-playlist';

const rendition = {
  uri: 'v/1/720/index.m3u8',
  width: 720,
  height: 1280,
  bandwidth: 2_800_000,
  averageBandwidth: 2_500_000,
  codecs: 'avc1.64001f',
  frameRate: 30000 / 1001,
};
const audio = {
  uri: 'a/1/index.m3u8',
  name: 'English',
  languageCode: 'en-US',
  kind: 'ORIGINAL' as const,
  isDefault: true,
  channels: 2,
  codec: 'mp4a.40.2',
  bandwidth: 128_000,
};

describe('master playlist', () => {
  it('names every language once and counts the sound into the bandwidth', () => {
    const text = masterPlaylist({
      renditions: [rendition],
      audio: [
        audio,
        {
          ...audio,
          uri: 'a/2/index.m3u8',
          name: 'Русский "дубляж"',
          languageCode: 'ru-RU',
          isDefault: false,
          kind: 'DUB',
        },
      ],
      subtitles: [{ uri: 's/1/index.m3u8', name: 'English', languageCode: 'en-US', kind: 'CAPTIONS' }],
    });
    expect(text.split('\n')).toEqual([
      '#EXTM3U',
      '#EXT-X-VERSION:7',
      '#EXT-X-INDEPENDENT-SEGMENTS',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English",LANGUAGE="en-US",DEFAULT=YES,AUTOSELECT=YES,CHANNELS="2",URI="a/1/index.m3u8"',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="Русский  дубляж",LANGUAGE="ru-RU",DEFAULT=NO,AUTOSELECT=YES,CHANNELS="2",URI="a/2/index.m3u8"',
      '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="English",LANGUAGE="en-US",DEFAULT=NO,AUTOSELECT=YES,FORCED=NO,CHARACTERISTICS="public.accessibility.transcribes-spoken-dialog,public.accessibility.describes-music-and-sound",URI="s/1/index.m3u8"',
      '#EXT-X-STREAM-INF:BANDWIDTH=2928000,AVERAGE-BANDWIDTH=2628000,CODECS="avc1.64001f,mp4a.40.2",RESOLUTION=720x1280,FRAME-RATE=29.970,CLOSED-CAPTIONS=NONE,AUDIO="aud",SUBTITLES="subs"',
      'v/1/720/index.m3u8',
      '',
    ]);
  });

  it('works without sound and subtitles', () => {
    const text = masterPlaylist({ renditions: [rendition], audio: [], subtitles: [] });
    expect(text).not.toContain('AUDIO=');
    expect(text).toContain('CODECS="avc1.64001f",');
  });
});
