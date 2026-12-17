import { ImportFolder, MANIFEST } from './folder.fixture-spec';
import { ImportManifestSchema, readManifest, type ManifestInput } from './manifest';

const problems = (manifest: unknown): string[] =>
  ImportManifestSchema.safeParse(manifest).error?.issues.map(
    ({ path, message }) => `${path.join('.')}: ${message}`,
  ) ?? [];
const series = (change: Partial<ManifestInput['series']>) => ({
  ...MANIFEST,
  series: { ...MANIFEST.series, ...change },
});
const firstEpisode = (change: Partial<ManifestInput['episodes'][number]>) => ({
  ...MANIFEST,
  episodes: [{ ...MANIFEST.episodes[0]!, ...change }, MANIFEST.episodes[1]!],
});

describe('the manifest of an import', () => {
  it('accepts a complete folder', () => {
    expect(problems(MANIFEST)).toEqual([]);
  });

  it('wants the rights of every file, without a default', () => {
    const { 'poster.png': _, ...rights } = MANIFEST.rights;
    expect(problems({ ...MANIFEST, rights })).toEqual([
      'rights.poster.png: Write down where this file comes from and who allows its use',
    ]);
    expect(
      problems({ ...MANIFEST, rights: { ...MANIFEST.rights, 'old.mp4': { rightsType: 'ORIGINAL_AI' } } }),
    ).toEqual(['rights.old.mp4: No episode uses this file']);
    const licensed = { ...MANIFEST.rights, 'poster.png': { rightsType: 'LICENSED' } };
    expect(problems({ ...MANIFEST, rights: licensed })[0]).toContain('licensor');
  });

  it.each(['../secret.png', '/etc/cover.png', 'C:/Users/cover.png', 'a\\cover.png', 'a/../../cover.png'])(
    'never reads %s',
    (poster) => {
      expect(problems(series({ poster })).join()).toContain('Write a path inside the folder');
    },
  );

  it('refuses a file of the wrong kind', () => {
    expect(problems(firstEpisode({ video: 'e01/ru.vtt' })).join()).toContain('not a file of the kind VIDEO');
  });

  it('wants every title in the original language and every episode once', () => {
    expect(problems(firstEpisode({ translations: { 'en-US': { title: 'The Knock' } } }))).toEqual([
      'episodes.0.translations: The title in ru is missing',
    ]);
    expect(problems(firstEpisode({ number: 2 }))).toEqual(['episodes.1: Episode 2 is here twice']);
    const [subtitles] = MANIFEST.episodes[0]!.subtitles as [{ language: string; file: string }];
    expect(problems(firstEpisode({ subtitles: [subtitles, subtitles] })).join()).toContain(
      'episodes.0.subtitles: One file per language',
    );
  });

  it('knows that a film is one episode', () => {
    expect(problems(series({ contentType: 'FILM' }))).toEqual([
      'episodes: A film has one episode with the number 1',
      'series.freeEpisodeCount: A film has no free episodes, write 0',
    ]);
  });

  it('names the files that are not there', async () => {
    const folder = await ImportFolder.make();
    try {
      expect((await readManifest(folder.path)).episodes).toHaveLength(2);
      await folder.write('e02/ru.vtt', '');
      await folder.manifest({
        ...MANIFEST,
        series: { ...MANIFEST.series, poster: 'gone.png' },
        rights: { ...MANIFEST.rights, 'gone.png': { rightsType: 'ORIGINAL_AI' }, 'poster.png': undefined },
      });
      await expect(readManifest(folder.path)).rejects.toThrow('missing or empty: gone.png, e02/ru.vtt');
      await folder.write('manifest.json', '{ "series": ');
      await expect(readManifest(folder.path)).rejects.toThrow('is not valid JSON');
    } finally {
      await folder.remove();
    }
  });
});
