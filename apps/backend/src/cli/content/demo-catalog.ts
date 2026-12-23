import type { ContentRating, SeriesCompletion } from '@platform/contracts';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { contentHash } from '../../kernel/util/canonical-json';
import { MINUTE } from '../../kernel/util/time';
import { MediaTools, localInput } from '../../modules/media/ffmpeg/media-tools';
import { probe } from '../../modules/media/ffmpeg/probe';
import { hashOf } from './importer';
import { MANIFEST_FILE, type ManifestInput } from './manifest';

/** Changes whenever the way a folder is made changes, so an older folder is made again. */
const RECIPE_VERSION = 1;
const BUILD_FILE = 'build.json';
const LONGEST_CLIP_MS = 6_000;
const SHORTEST_CLIP_MS = 1_500;
const TOOL_TIMEOUT_MS = 10 * MINUTE;
const TITLE_CARD_SECONDS = 2.5;
const MUSIC_VOLUME = 0.45;
/** Pictures of the kit: `photos/photo_<n>.jpg`. */
const PHOTO = (number: number) => `photos/photo_${number}.jpg`;
const MUSIC = 'audio/music.wav';
/** How the kit names its stills with a camera move. */
const MOVED_STILL = 'still_move';

type Language = 'en-US' | 'ru';
type Texts = Record<Language, { title: string; synopsis: string; tagline: string }>;

/** One title of the demo catalogue. "Demo" is in every title, so nobody takes it for a real one. */
export interface DemoTitle {
  slug: string;
  contentType: 'SERIES' | 'FILM';
  originalLanguage: Language;
  episodes: number;
  freeEpisodeCount: number;
  clipsPerEpisode: number;
  rating: ContentRating;
  completion: SeriesCompletion;
  genres: string[];
  texts: Texts;
  episodeTitles: Record<Language, readonly string[]>;
  poster: number;
  cover: number;
}

/**
 * The catalogue of the plan (W1-4): a series of 12 short episodes with 10 free, one of 5 with 3 free like the launch
 * series, and a film.
 */
export const DEMO_TITLES: readonly DemoTitle[] = [
  {
    slug: 'demo-name-on-the-will',
    contentType: 'SERIES',
    originalLanguage: 'en-US',
    episodes: 12,
    freeEpisodeCount: 10,
    clipsPerEpisode: 3,
    rating: 'AGE_13',
    completion: 'COMPLETED',
    genres: ['romance', 'mystery'],
    texts: {
      'en-US': {
        title: 'Demo: The Name on the Will',
        synopsis:
          'A handwriting expert is hired to prove a will is fake, and finds her own signature on the witness line, dated a night she cannot remember. Demo title made of test footage.',
        tagline: 'Her signature. A night she cannot remember.',
      },
      ru: {
        title: 'Демо: Имя в завещании',
        synopsis:
          'Эксперта по почерку нанимают доказать, что завещание поддельное, и она находит в строке свидетеля свою подпись, датированную ночью, которой она не помнит. Демо из тестовых съёмок.',
        tagline: 'Её подпись. Ночь, которой она не помнит.',
      },
    },
    episodeTitles: {
      'en-US': [
        'The Commission',
        'Ink',
        'The Witness Line',
        'Rain',
        'The Heir',
        'A Night Missing',
        'Copies',
        'The Library',
        'Rooftop',
        'The Notary',
        'What She Signed',
        'The Last Page',
      ],
      ru: [
        'Заказ',
        'Чернила',
        'Строка свидетеля',
        'Дождь',
        'Наследник',
        'Пропавшая ночь',
        'Копии',
        'Библиотека',
        'Крыша',
        'Нотариус',
        'Что она подписала',
        'Последняя страница',
      ],
    },
    poster: 5,
    cover: 2,
  },
  {
    slug: 'demo-hall-of-ranks',
    contentType: 'SERIES',
    originalLanguage: 'ru',
    episodes: 5,
    freeEpisodeCount: 3,
    clipsPerEpisode: 3,
    rating: 'AGE_16',
    completion: 'ONGOING',
    genres: ['fantasy', 'rise-to-power'],
    texts: {
      'en-US': {
        title: 'Demo: Hall of Ranks',
        synopsis:
          'The lowest-ranked servant is made to touch the crystal for a laugh, and every rank in the hall goes dark. Demo title in the shape of the launch series, made of test footage.',
        tagline: 'They laughed. Then the crystal went silent.',
      },
      ru: {
        title: 'Демо: Зал рангов',
        synopsis:
          'Слугу низшего ранга заставляют коснуться кристалла ради смеха, и гаснут ранги всех в зале. Демо в форме сериала запуска, из тестовых съёмок.',
        tagline: 'Они смеялись. Потом кристалл замолчал.',
      },
    },
    episodeTitles: {
      'en-US': ['The Crystal Is Silent', 'Borrowed Light', 'Ten Years', 'On Their Knees', 'The Source'],
      ru: ['Кристалл молчит', 'Чужой свет', 'Десять лет', 'Весь зал на коленях', 'Источник'],
    },
    poster: 3,
    cover: 1,
  },
  {
    slug: 'demo-rooftop-at-dusk',
    contentType: 'FILM',
    originalLanguage: 'en-US',
    episodes: 1,
    freeEpisodeCount: 0,
    clipsPerEpisode: 8,
    rating: 'AGE_13',
    completion: 'COMPLETED',
    genres: ['drama', 'romance'],
    texts: {
      'en-US': {
        title: 'Demo: Rooftop at Dusk',
        synopsis:
          'Two strangers wait out a storm on a rooftop and tell each other the truth, because they will never meet again. Demo film made of test footage.',
        tagline: 'One night. No names.',
      },
      ru: {
        title: 'Демо: Крыша на закате',
        synopsis:
          'Двое незнакомцев пережидают грозу на крыше и говорят друг другу правду, потому что больше никогда не встретятся. Демо-фильм из тестовых съёмок.',
        tagline: 'Одна ночь. Без имён.',
      },
    },
    episodeTitles: { 'en-US': ['Rooftop at Dusk'], ru: ['Крыша на закате'] },
    poster: 4,
    cover: 4,
  },
];

/** A generated clip: the picture moves by itself. Stills with a camera move are never used (founder, 2026-12-16). */
export interface SourceClip {
  file: string;
  sha256: string;
  durationMs: number;
  hasSound: boolean;
}

export interface BuiltTitle {
  slug: string;
  folder: string;
  /** False when the folder of an earlier run was still right. */
  isNew: boolean;
}

/**
 * Makes the folders of the demo catalogue, one per title, in the format of the importer. Episodes are cut from real
 * generated clips with the music of the kit; the photos of the kit are only posters and covers.
 */
export class DemoCatalogBuilder {
  constructor(
    private readonly tools: MediaTools,
    private readonly log: (line: string) => void,
  ) {}

  /** Every MP4 below the folders, in their order: the first folder is used first. */
  async findClips(folders: readonly string[]): Promise<SourceClip[]> {
    const clips: SourceClip[] = [];
    const known = new Set<string>();
    for (const folder of folders) {
      for (const file of await filesBelow(folder)) {
        if (path.extname(file).toLowerCase() !== '.mp4') continue;
        if (path.basename(file).startsWith(MOVED_STILL)) {
          this.log(`Not used, a still with a camera move: ${file}`);
          continue;
        }
        const clip = await this.clipOf(file);
        if (!clip || known.has(clip.sha256)) continue;
        known.add(clip.sha256);
        clips.push(clip);
      }
    }
    return clips;
  }

  async build(
    kit: string,
    clips: readonly SourceClip[],
    workFolder: string,
    titles: readonly DemoTitle[] = DEMO_TITLES,
  ): Promise<BuiltTitle[]> {
    if (clips.length === 0)
      throw new Error(
        'No generated clip was found. The demo catalogue is made of real footage, never of stills with a camera move',
      );
    const kitFiles = await this.kitOf(kit, titles);
    const built: BuiltTitle[] = [];
    let used = 0;
    for (const title of titles) {
      const folder = path.join(workFolder, title.slug);
      const take = (count: number) =>
        Array.from({ length: count }, (_, index) => clips[(used + index) % clips.length]!);
      const plan = Array.from({ length: title.episodes }, () => {
        const picked = take(title.clipsPerEpisode);
        used += title.clipsPerEpisode;
        return picked;
      });
      const recipe = contentHash({
        version: RECIPE_VERSION,
        title,
        clips: plan.map((episode) => episode.map(({ sha256 }) => sha256)),
        kit: kitFiles,
      });
      if (await this.isBuilt(folder, recipe)) {
        built.push({ slug: title.slug, folder, isNew: false });
        continue;
      }
      await rm(folder, { recursive: true, force: true });
      await mkdir(folder, { recursive: true });
      this.log(`Making ${title.texts['en-US'].title}`);
      await this.pictures(kit, title, folder);
      for (const [index, episodeClips] of plan.entries())
        await this.episode(kit, title, index + 1, episodeClips, folder);
      const manifest = manifestOf(title, plan);
      await writeFile(path.join(folder, MANIFEST_FILE), JSON.stringify(manifest, null, 2));
      await writeFile(path.join(folder, BUILD_FILE), JSON.stringify({ recipe }, null, 2));
      built.push({ slug: title.slug, folder, isNew: true });
    }
    return built;
  }

  private async clipOf(file: string): Promise<SourceClip | null> {
    const facts = await probe(this.tools, file, this.options()).catch(() => null);
    const video = facts?.video;
    const durationMs = video?.durationMs ?? facts?.durationMs ?? 0;
    if (!video || video.height <= video.width || durationMs < SHORTEST_CLIP_MS) {
      this.log(`Not used, not a vertical clip of ${SHORTEST_CLIP_MS / 1000} s or more: ${file}`);
      return null;
    }
    return {
      file,
      sha256: await hashOf(file),
      durationMs: Math.min(durationMs, LONGEST_CLIP_MS),
      hasSound: facts.audio !== null,
    };
  }

  private async kitOf(kit: string, titles: readonly DemoTitle[]): Promise<Record<string, string>> {
    const names = [MUSIC, ...new Set(titles.flatMap(({ poster, cover }) => [PHOTO(poster), PHOTO(cover)]))];
    const found: Record<string, string> = {};
    for (const name of names) {
      const file = path.join(kit, name);
      if (!(await stat(file).catch(() => null))?.isFile())
        throw new Error(`The kit has no ${name}. Name the folder of the cinematic kit`);
      found[name] = await hashOf(file);
    }
    return found;
  }

  private async isBuilt(folder: string, recipe: string): Promise<boolean> {
    const content = await readFile(path.join(folder, BUILD_FILE), 'utf8').catch(() => null);
    if (content === null) return false;
    try {
      return (JSON.parse(content) as { recipe?: string }).recipe === recipe;
    } catch {
      return false;
    }
  }

  /** The poster in 2:3 and the cover in 16:9, cut from the middle of a vertical photo. */
  private async pictures(kit: string, title: DemoTitle, folder: string): Promise<void> {
    const cut = async (photo: number, filter: string, name: string) =>
      this.tools.ffmpeg(
        [
          ...['-v', 'error', ...localInput(path.join(kit, PHOTO(photo)))],
          ...['-vf', filter, '-frames:v', '1', '-q:v', '2', '-map_metadata', '-1', '-fflags', '+bitexact'],
          path.join(folder, name),
        ],
        this.options(),
      );
    await cut(title.poster, 'crop=iw:iw*3/2,scale=1000:1500:flags=lanczos,setsar=1', 'poster.jpg');
    await cut(title.cover, 'crop=iw:iw*9/16,scale=1280:720:flags=lanczos,setsar=1', 'cover.jpg');
  }

  /** 1080x1920 at 24 frames: the clips one after another, their own sound under the music of the kit. */
  private async episode(
    kit: string,
    title: DemoTitle,
    number: number,
    clips: readonly SourceClip[],
    folder: string,
  ): Promise<void> {
    const name = episodeFolder(number);
    await mkdir(path.join(folder, name), { recursive: true });
    const seconds = clips.reduce((sum, { durationMs }) => sum + durationMs, 0) / 1000;
    const music = clips.length;
    const parts = clips.flatMap(({ durationMs, hasSound }, index) => {
      const length = (durationMs / 1000).toFixed(3);
      return [
        `[${index}:v]trim=duration=${length},setpts=PTS-STARTPTS,` +
          'scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,setsar=1,fps=24,format=yuv420p' +
          `[v${index}]`,
        hasSound
          ? `[${index}:a]atrim=duration=${length},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${index}]`
          : `anullsrc=r=48000:cl=stereo:d=${length},aformat=sample_fmts=fltp[a${index}]`,
      ];
    });
    const joined = clips.map((_, index) => `[v${index}][a${index}]`).join('');
    // Every episode starts at another place of the score, so they do not all sound alike.
    const offset = ((number - 1) * 7) % 30;
    const end = Math.max(0, seconds - 0.8).toFixed(3);
    const graph = [
      ...parts,
      `${joined}concat=n=${clips.length}:v=1:a=1[joined][speech]`,
      `[joined]fade=t=in:d=0.3,fade=t=out:st=${Math.max(0, seconds - 0.4).toFixed(3)}:d=0.4[v]`,
      `[${music}:a]atrim=start=${offset}:duration=${seconds.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,` +
        `aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${MUSIC_VOLUME},afade=t=in:d=0.5,afade=t=out:st=${end}:d=0.8[music]`,
      '[speech][music]amix=inputs=2:duration=first:normalize=0[a]',
    ].join(';');
    await this.tools.ffmpeg(
      [
        '-v',
        'error',
        ...clips.flatMap(({ file }) => localInput(file)),
        ...localInput(path.join(kit, MUSIC)),
        ...['-filter_complex', graph, '-map', '[v]', '-map', '[a]'],
        ...['-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-profile:v', 'high', '-g', '48'],
        ...['-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-movflags', '+faststart'],
        ...['-map_metadata', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact'],
        path.join(folder, name, 'video.mp4'),
      ],
      this.options(),
    );
    for (const language of LANGUAGES)
      await writeFile(
        path.join(folder, name, `${language}.vtt`),
        subtitlesOf(title, language, number, seconds),
      );
  }

  private options() {
    return { signal: AbortSignal.timeout(TOOL_TIMEOUT_MS), timeoutMs: TOOL_TIMEOUT_MS };
  }
}

const LANGUAGES: readonly Language[] = ['en-US', 'ru'];
const episodeFolder = (number: number) => `e${String(number).padStart(2, '0')}`;

/** A title card, then the tagline: the demo has no dialogue of its own to translate. */
function subtitlesOf(title: DemoTitle, language: Language, number: number, seconds: number): string {
  const time = (at: number) => new Date(Math.round(at * 1000)).toISOString().slice(11, 23);
  const { title: name, tagline } = title.texts[language];
  const heading =
    title.contentType === 'FILM'
      ? name
      : `${name} · ${language === 'ru' ? 'Серия' : 'Episode'} ${number}: ${title.episodeTitles[language][number - 1]}`;
  const card = Math.min(TITLE_CARD_SECONDS, seconds / 2);
  return [
    'WEBVTT',
    `${time(0)} --> ${time(card)}\n${heading}`,
    `${time(card)} --> ${time(Math.max(card + 0.5, seconds - 0.2))}\n${tagline}`,
  ].join('\n\n');
}

/** What the files are and who made them. Every entry names the generator and its licence. */
const RIGHTS = {
  picture: {
    rightsType: 'ORIGINAL_AI',
    notes:
      'Demo. Photo of the cinematic kit, generated with FLUX.2 klein 4B (Apache-2.0); original fictional adults',
  },
  subtitles: { rightsType: 'ORIGINAL_AI', notes: 'Demo. Text written for the demo catalogue' },
} as const;

const episodeRights = (clips: readonly SourceClip[]) =>
  ({
    rightsType: 'ORIGINAL_AI',
    notes: [
      `Demo. Cut from clips generated in the DASTOVIA lab: ${clips.map(({ file }) => path.basename(file)).join(', ')}.`,
      'Generators of the lab: Wan 2.2 TI2V-5B and I2V A14B (Apache-2.0), LatentSync 1.5 lip sync (code Apache-2.0, weights OpenRAIL++),',
      'Qwen3-TTS voices (Apache-2.0); the sidecar file of each clip names its model.',
      'Score: original synthetic music of the cinematic kit, made without samples.',
    ].join(' '),
  }) as const;

export function manifestOf(title: DemoTitle, plan: readonly (readonly SourceClip[])[]): ManifestInput {
  const { originalLanguage } = title;
  const numbers = Array.from({ length: title.episodes }, (_, index) => index + 1);
  const files = numbers.map((number) => episodeFolder(number));
  return {
    series: {
      slug: title.slug,
      contentType: title.contentType,
      originalLanguage,
      freeEpisodeCount: title.freeEpisodeCount,
      rating: title.rating,
      completion: title.completion,
      isAiGenerated: true,
      translations: title.texts,
      genres: title.genres,
      poster: 'poster.jpg',
      cover: 'cover.jpg',
    },
    episodes: numbers.map((number) => ({
      number,
      video: `${episodeFolder(number)}/video.mp4`,
      translations: Object.fromEntries(
        LANGUAGES.map((language) => [language, { title: title.episodeTitles[language][number - 1]! }]),
      ),
      audio: [],
      subtitles: LANGUAGES.map((language) => ({
        language,
        file: `${episodeFolder(number)}/${language}.vtt`,
        isMachineTranslated: false,
      })),
    })),
    rights: {
      'poster.jpg': RIGHTS.picture,
      'cover.jpg': RIGHTS.picture,
      ...Object.fromEntries(
        files.flatMap((folder, index) => [
          [`${folder}/video.mp4`, episodeRights(plan[index]!)],
          ...LANGUAGES.map((language) => [`${folder}/${language}.vtt`, RIGHTS.subtitles]),
        ]),
      ),
    },
  };
}

async function filesBelow(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true, recursive: true }).catch(() => {
    throw new Error(`The folder ${folder} cannot be read`);
  });
  return entries
    .filter((entry) => entry.isFile() && !entry.parentPath.includes('.tmp'))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}
