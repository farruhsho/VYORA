/**
 * The subtitles of an episode as the API sends and takes them. The rules, which the screen uses too, are in captions.ts.
 * Design: docs/design/VIDEO_STUDIO_SPEC.md, section 9.12.
 */
import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema, LanguageCodeSchema } from './common';
import { CAPTION, type CaptionLine } from './captions';

export const CaptionLineSchema = z.strictObject({
  shotId: IdSchema,
  /** The words of the script. */
  said: z.string().min(1).max(4000),
  /** What viewers read. Empty is the same as removed. */
  text: z.string().max(CAPTION.maxTextChars),
  /** Milliseconds from the start of its shot. The end follows from the next line and the end of the shot. */
  atMs: z.int().min(0).max(3_600_000),
  isRemoved: z.boolean(),
}) satisfies z.ZodType<CaptionLine>;

/**
 * NONE: there is nothing to show, and `reason` says why. SUGGESTED: the lines come from the script and nobody has looked at
 * them. SAVED: a person has looked at them. OUTDATED: he has, in another film; `lines` are for the present one and hold his
 * corrections. A film that was saved before is OUTDATED too when he corrected its words in another film later.
 */
export const CaptionsStateSchema = z.enum(['NONE', 'SUGGESTED', 'SAVED', 'OUTDATED']);
export type CaptionsState = z.infer<typeof CaptionsStateSchema>;

/**
 * When viewers can switch the saved subtitles on. NOT_EPISODE_VIDEO: when this film becomes the video of the episode.
 * WITH_EPISODE: when the episode is published. NOT_RELEASED: the episode is published already, and nothing publishes a later
 * track by itself. ON: now. FAILED: the check of the file found a mistake.
 */
export const CaptionsForViewersSchema = z.enum([
  'NOT_EPISODE_VIDEO',
  'WITH_EPISODE',
  'NOT_RELEASED',
  'ON',
  'FAILED',
]);
export type CaptionsForViewers = z.infer<typeof CaptionsForViewersSchema>;

export const EpisodeCaptionsSchema = z.object({
  episodeId: IdSchema,
  state: CaptionsStateSchema,
  /**
   * NO_FILM: no finished film. NO_SCRIPT: not all of its shots say whether somebody speaks. NOT_WHOLE: nobody speaks in its
   * shots, but the episode has more of them. NO_WORDS: nobody speaks in the whole episode.
   */
  reason: z.enum(['NO_FILM', 'NO_SCRIPT', 'NOT_WHOLE', 'NO_WORDS']).nullable(),
  /** The original language of the series. */
  languageCode: LanguageCodeSchema,
  /** The film these lines belong to, and its file. */
  renderId: IdSchema.nullable(),
  filmAssetId: IdSchema.nullable(),
  /** The shots of the film with a line, in its order. */
  shots: z.array(z.object({ shotId: IdSchema, startMs: z.int().min(0), endMs: z.int().min(0) })),
  lines: z.array(CaptionLineSchema),
  /** Letters per second that people can read in this language. */
  maxReadingCps: z.int().min(1),
  /** When lines were last saved for this film. `saveEpisodeCaptions` takes it back. */
  savedAt: IsoDateTimeSchema.nullable(),
  /** The `.srt` file of the saved lines. */
  fileAssetId: IdSchema.nullable(),
  /** Null: nothing is saved, or viewers never see them, for example because the film is too small for its episode. */
  forViewers: CaptionsForViewersSchema.nullable(),
});
export type EpisodeCaptions = z.infer<typeof EpisodeCaptionsSchema>;

export const SaveCaptionsRequestSchema = z.strictObject({
  /** The film he looked at. Another one has other shots, so its lines are refused. */
  renderId: IdSchema,
  /** As it was when he opened the lines. Refused when somebody has saved other lines since. */
  savedAt: IsoDateTimeSchema.nullable(),
  /** All lines, also the removed ones. Only `text`, `atMs` and `isRemoved` may differ from what was sent. */
  lines: z.array(CaptionLineSchema).min(1).max(CAPTION.maxLines),
});
export type SaveCaptionsRequest = z.infer<typeof SaveCaptionsRequestSchema>;
