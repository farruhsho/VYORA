/**
 * Pictures and short HLS episodes for /dev/kit, made from the photoreal test stills of the media lab. Nothing of it is
 * committed or deployed. Without it the kit still opens and says which command is missing.
 *
 *   KIT_MEDIA_SOURCE  folder with photos/photo_1..5.jpg and audio/music.wav
 *   FFMPEG_PATH       default: ffmpeg from the PATH
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const source = process.env.KIT_MEDIA_SOURCE ?? 'C:/project/vyora-lab/kit-cinematic';
const target = fileURLToPath(new URL('../.kit-media/', import.meta.url));
const photo = (n) => path.join(source, 'photos', `photo_${n}.jpg`);
const music = path.join(source, 'audio', 'music.wav');

for (const file of [photo(1), photo(5), music]) {
  if (!existsSync(file)) {
    console.error(`Missing ${file}. Set KIT_MEDIA_SOURCE to the folder of the photoreal test kit.`);
    process.exit(1);
  }
}
const ffmpeg = (...args) =>
  execFileSync(process.env.FFMPEG_PATH ?? 'ffmpeg', ['-y', '-v', 'error', '-threads', '4', ...args], {
    stdio: 'inherit',
  });

rmSync(target, { recursive: true, force: true });
mkdirSync(path.join(target, 'stills'), { recursive: true });
for (let n = 1; n <= 5; n += 1) {
  const out = (name) => path.join(target, 'stills', `${name}-${n}.webp`);
  ffmpeg('-i', photo(n), '-vf', 'scale=720:-2', '-quality', '82', out('poster'));
  // The upper part of the frame: the faces are there.
  ffmpeg('-i', photo(n), '-vf', 'crop=iw:iw*9/16:0:ih*0.14', '-quality', '82', out('cover'));
}

const SECONDS = 24;
const FPS = 24;
const hls = (folder, name) => [
  ...['-f', 'hls', '-hls_time', '4', '-hls_playlist_type', 'vod'],
  ...['-hls_segment_filename', path.join(folder, `${name}_%03d.ts`), path.join(folder, `${name}.m3u8`)],
];
const CUES = {
  en: [
    'She kept the letter for nine years.',
    'He never asked who had signed it.',
    'Tonight, the name is read aloud.',
  ],
  ru: [
    'Она хранила письмо девять лет.',
    'Он ни разу не спросил, кто его подписал.',
    'Сегодня имя прочтут вслух.',
  ],
  ar: ['احتفظت بالرسالة تسع سنوات.', 'لم يسأل قط عمّن وقّعها.', 'الليلة يُقرأ الاسم بصوت عالٍ.'],
};

[2, 5, 4].forEach((still, index) => {
  const folder = path.join(target, `episode-${index + 1}`);
  mkdirSync(folder, { recursive: true });
  const frames = SECONDS * FPS;
  const move = `scale=1620:-2,zoompan=z='1+0.16*on/${frames}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)*0.4':d=${frames}:s=720x1280:fps=${FPS}`;
  const video = path.join(folder, 'video.mp4');
  ffmpeg(
    '-i',
    photo(still),
    '-vf',
    move,
    '-frames:v',
    String(frames),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    video,
  );
  for (const [name, size, rate] of [
    ['high', '720:1280', '1400k'],
    ['low', '360:640', '450k'],
  ]) {
    ffmpeg(
      ...[
        '-i',
        video,
        '-vf',
        `scale=${size}`,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-profile:v',
        'main',
      ],
      ...[
        '-level',
        '3.1',
        '-b:v',
        rate,
        '-maxrate',
        rate,
        '-bufsize',
        rate,
        '-g',
        String(FPS * 2),
        '-keyint_min',
        String(FPS * 2),
      ],
      ...['-sc_threshold', '0', '-an', ...hls(folder, name)],
    );
  }
  // The second "dub" is the same music at another pitch: enough to hear that the track has changed.
  for (const [name, filter] of [
    ['audio-en', 'anull'],
    ['audio-ru', 'asetrate=44100*0.84,aresample=44100'],
  ]) {
    ffmpeg(
      ...[
        '-ss',
        String(index * 8),
        '-i',
        music,
        '-af',
        `aresample=44100,${filter},volume=0.5`,
        '-t',
        String(SECONDS),
      ],
      ...['-c:a', 'aac', '-b:a', '96k', '-ac', '2', ...hls(folder, name)],
    );
  }
  rmSync(video);
  writeFileSync(
    path.join(folder, 'master.m3u8'),
    [
      '#EXTM3U',
      '#EXT-X-VERSION:4',
      '#EXT-X-INDEPENDENT-SEGMENTS',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English",LANGUAGE="en",DEFAULT=YES,AUTOSELECT=YES,URI="audio-en.m3u8"',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="Русский",LANGUAGE="ru",DEFAULT=NO,AUTOSELECT=YES,URI="audio-ru.m3u8"',
      '#EXT-X-STREAM-INF:BANDWIDTH=620000,RESOLUTION=360x640,CODECS="avc1.4d401f,mp4a.40.2",AUDIO="aud"',
      'low.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=1700000,RESOLUTION=720x1280,CODECS="avc1.4d401f,mp4a.40.2",AUDIO="aud"',
      'high.m3u8',
      '',
    ].join('\n'),
  );
  for (const [language, lines] of Object.entries(CUES)) {
    const cues = lines.map((line, n) => {
      const at = (second) => `00:${String(second).padStart(2, '0')}.000`;
      return `${at(1 + n * 7)} --> ${at(6 + n * 7)}\n${line}\n`;
    });
    writeFileSync(path.join(folder, `${language}.vtt`), `WEBVTT\n\n${cues.join('\n')}`);
  }
  console.log(`episode ${index + 1} of 3 is ready`);
});
