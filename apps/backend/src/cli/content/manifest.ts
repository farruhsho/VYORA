import {
  ContentRatingSchema,
  ContentTypeSchema,
  LanguageCodeSchema,
  MediaRightsInputSchema,
  SeriesCompletionSchema,
  SlugSchema,
  text,
  type MediaRightsInput,
  type UploadKind,
} from '@platform/contracts';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

/** README.md in this folder explains every field. */
export const MANIFEST_FILE = 'manifest.json';

const TYPES: Readonly<Record<string, { kind: UploadKind; mimeType: string }>> = {
  '.mp4': { kind: 'VIDEO', mimeType: 'video/mp4' },
  '.mov': { kind: 'VIDEO', mimeType: 'video/quicktime' },
  '.wav': { kind: 'AUDIO', mimeType: 'audio/wav' },
  '.mp3': { kind: 'AUDIO', mimeType: 'audio/mpeg' },
  '.m4a': { kind: 'AUDIO', mimeType: 'audio/mp4' },
  '.aac': { kind: 'AUDIO', mimeType: 'audio/aac' },
  '.flac': { kind: 'AUDIO', mimeType: 'audio/flac' },
  '.png': { kind: 'IMAGE', mimeType: 'image/png' },
  '.jpg': { kind: 'IMAGE', mimeType: 'image/jpeg' },
  '.jpeg': { kind: 'IMAGE', mimeType: 'image/jpeg' },
  '.webp': { kind: 'IMAGE', mimeType: 'image/webp' },
  '.avif': { kind: 'IMAGE', mimeType: 'image/avif' },
  '.vtt': { kind: 'SUBTITLE', mimeType: 'text/vtt' },
  '.srt': { kind: 'SUBTITLE', mimeType: 'application/x-subrip' },
};
export const typeOfFile = (file: string) => TYPES[path.posix.extname(file).toLowerCase()];

/** Relative to the folder, with `/`. Nothing outside the folder can be uploaded by accident. */
const isInside = (file: string) =>
  !file.includes('\\') &&
  !path.posix.isAbsolute(file) &&
  !/^[a-z]:/i.test(file) &&
  !file.split('/').includes('..');
const fileOf = (kind: UploadKind) =>
  z
    .string()
    .min(1)
    .max(500)
    .refine(isInside, 'Write a path inside the folder, with "/"')
    .refine((file) => typeOfFile(file)?.kind === kind, `This is not a file of the kind ${kind}`);

const EpisodeSchema = z.strictObject({
  number: z.int().min(1).max(10_000),
  video: fileOf('VIDEO'),
  translations: z.record(
    LanguageCodeSchema,
    z.strictObject({ title: text(1, 200), synopsis: text(1, 5000).optional() }),
  ),
  audio: z.array(
    z.strictObject({ language: LanguageCodeSchema, file: fileOf('AUDIO'), isAiVoice: z.boolean() }),
  ),
  subtitles: z.array(
    z.strictObject({
      language: LanguageCodeSchema,
      file: fileOf('SUBTITLE'),
      isMachineTranslated: z.boolean().default(false),
    }),
  ),
});

export const ImportManifestSchema = z
  .strictObject({
    series: z.strictObject({
      slug: SlugSchema.max(120),
      contentType: ContentTypeSchema,
      originalLanguage: LanguageCodeSchema,
      freeEpisodeCount: z.int().min(0).max(10_000),
      rating: ContentRatingSchema,
      completion: SeriesCompletionSchema.default('ONGOING'),
      isAiGenerated: z.boolean(),
      translations: z.record(
        LanguageCodeSchema,
        z.strictObject({ title: text(1, 200), synopsis: text(1, 5000), tagline: text(1, 300).optional() }),
      ),
      genres: z.array(SlugSchema).min(1).max(5),
      poster: fileOf('IMAGE'),
      cover: fileOf('IMAGE'),
    }),
    episodes: z.array(EpisodeSchema).min(1).max(1000),
    rights: z.record(z.string(), MediaRightsInputSchema),
  })
  .superRefine(({ series, episodes, rights }, ctx) => {
    const refuse = (message: string, ...at: (string | number)[]) =>
      ctx.addIssue({ code: 'custom', path: at, message });
    const { originalLanguage } = series;
    if (!series.translations[originalLanguage])
      refuse(`The title in ${originalLanguage} is missing`, 'series', 'translations');
    if (series.contentType === 'FILM') {
      if (episodes.length !== 1 || episodes[0]!.number !== 1)
        refuse('A film has one episode with the number 1', 'episodes');
      if (series.freeEpisodeCount !== 0)
        refuse('A film has no free episodes, write 0', 'series', 'freeEpisodeCount');
    }
    const numbers = episodes.map(({ number }) => number);
    episodes.forEach(({ number, translations, audio, subtitles }, index) => {
      if (numbers.indexOf(number) !== index) refuse(`Episode ${number} is here twice`, 'episodes', index);
      if (!translations[originalLanguage])
        refuse(`The title in ${originalLanguage} is missing`, 'episodes', index, 'translations');
      for (const [name, tracks] of Object.entries({ audio, subtitles })) {
        const languages = tracks.map(({ language }) => language);
        if (new Set(languages).size !== languages.length)
          refuse('One file per language', 'episodes', index, name);
      }
    });
    const used = new Set(filesOf({ series, episodes }));
    for (const file of used)
      if (!rights[file])
        refuse('Write down where this file comes from and who allows its use', 'rights', file);
    for (const file of Object.keys(rights))
      if (!used.has(file)) refuse('No episode uses this file', 'rights', file);
  });

/** The finished files of one title, as the importer reads them. */
export type ImportManifest = z.output<typeof ImportManifestSchema>;
export type ManifestInput = z.input<typeof ImportManifestSchema>;
export type ManifestEpisode = ImportManifest['episodes'][number];

function filesOf({ series, episodes }: Pick<ImportManifest, 'series' | 'episodes'>): string[] {
  return [
    series.poster,
    series.cover,
    ...episodes.flatMap(({ video, audio, subtitles }) => [
      video,
      ...audio.map(({ file }) => file),
      ...subtitles.map(({ file }) => file),
    ]),
  ];
}

export const rightsOf = ({ rights }: ImportManifest, file: string): MediaRightsInput => rights[file]!;

/** Everything that can be wrong with the folder is found here, before anything is created. */
export async function readManifest(folder: string): Promise<ImportManifest> {
  const file = path.join(folder, MANIFEST_FILE);
  const content = await readFile(file, 'utf8').catch(() => {
    throw new Error(`There is no ${MANIFEST_FILE} in ${folder}`);
  });
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${(error as Error).message}`, { cause: error });
  }
  const { success, data, error } = ImportManifestSchema.safeParse(json);
  if (!success) throw new Error(`${file} is not complete:\n${z.prettifyError(error)}`);
  const missing: string[] = [];
  for (const name of new Set(filesOf(data))) {
    const found = await stat(path.join(folder, name)).catch(() => null);
    if (!found?.isFile() || found.size === 0) missing.push(name);
  }
  if (missing.length > 0) throw new Error(`These files are missing or empty: ${missing.join(', ')}`);
  return data;
}
