import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Clips, captions } from '../../modules/media/clips.fixture-spec';
import { MANIFEST_FILE, type ManifestInput } from './manifest';

const OWN = { rightsType: 'ORIGINAL_AI' as const };

/** A folder as a producer delivers it: two short episodes with sound, subtitles, a poster and a cover. */
export class ImportFolder {
  private constructor(
    readonly path: string,
    private readonly clips: Clips,
  ) {}

  static async make(): Promise<ImportFolder> {
    const folder = new ImportFolder(await mkdtemp(path.join(tmpdir(), 'import-')), await Clips.open());
    const { clips } = folder;
    await folder.write('e01/video.mp4', await clips.video({ seconds: 3 }));
    await folder.write('e02/video.mp4', await clips.video({ seconds: 4 }));
    for (const episode of ['e01', 'e02']) {
      await folder.write(`${episode}/ru.vtt`, captions([[0, 2, `Кто здесь? (${episode})`]]));
      await folder.write(`${episode}/en.vtt`, captions([[0, 2, `Who is there? (${episode})`]]));
    }
    await folder.write('poster.png', await clips.picture());
    await folder.write('cover.png', await clips.picture({ width: 1920, height: 1080 }));
    await folder.manifest(MANIFEST);
    return folder;
  }

  async write(name: string, content: Buffer | string): Promise<void> {
    const file = path.join(this.path, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }

  /** Another cut of an episode, as a producer delivers it after a correction. */
  async video(name: string, seconds: number): Promise<void> {
    await this.write(name, await this.clips.video({ seconds }));
  }

  manifest(manifest: unknown): Promise<void> {
    return this.write(MANIFEST_FILE, JSON.stringify(manifest, null, 2));
  }

  async remove(): Promise<void> {
    await this.clips.close();
    await rm(this.path, { recursive: true, force: true });
  }
}

const episode = (number: number, ru: string, en: string): ManifestInput['episodes'][number] => ({
  number,
  video: `e0${number}/video.mp4`,
  translations: { ru: { title: ru }, 'en-US': { title: en } },
  audio: [],
  subtitles: [
    { language: 'ru', file: `e0${number}/ru.vtt` },
    { language: 'en-US', file: `e0${number}/en.vtt`, isMachineTranslated: true },
  ],
});

export const MANIFEST: ManifestInput = {
  series: {
    slug: 'the-last-door',
    contentType: 'SERIES',
    originalLanguage: 'ru',
    freeEpisodeCount: 2,
    rating: 'AGE_13',
    isAiGenerated: true,
    translations: {
      ru: { title: 'Последняя дверь', synopsis: 'За дверью стоит тот, кого он похоронил.' },
      'en-US': { title: 'The Last Door', synopsis: 'Behind the door stands the man he buried.' },
    },
    genres: ['drama', 'thriller'],
    poster: 'poster.png',
    cover: 'cover.png',
  },
  episodes: [episode(1, 'Стук', 'The Knock'), episode(2, 'Ключ', 'The Key')],
  rights: {
    'poster.png': OWN,
    'cover.png': OWN,
    ...Object.fromEntries(
      ['e01', 'e02'].flatMap((name) => [
        [`${name}/video.mp4`, OWN],
        [`${name}/ru.vtt`, OWN],
        [`${name}/en.vtt`, OWN],
      ]),
    ),
  },
};
