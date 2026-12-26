/**
 * Texts that the story subset returns in `generationBlockers`, `staleReasons` and gate `missing` are stable codes, not
 * English sentences: the studio is used in Russian (and other languages), so the web translates them.
 *
 * A message is `CODE` or `CODE:argument` (one argument; everything after the first colon). The web renders it with the
 * i18n key `studioScreens.storyMessages.<CODE>` and passes the argument as `{value}` (see README.md for the key list).
 */
export const STORY_MESSAGE = {
  /** G1: no frozen script version yet. Argument (optional): the episode number. */
  scriptNotFrozen: 'SCRIPT_NOT_FROZEN',
  /** Blocker: the script version of this scene has no valid G1 approval. */
  scriptNotApproved: 'SCRIPT_NOT_APPROVED',
  /** Blocker: a character of the scene has no locked identity (G2). Argument: the character name. */
  identityNotLocked: 'IDENTITY_NOT_LOCKED',
  /** Blocker, stale reason and G4 missing: the scene changed after its takes were made. */
  sceneStale: 'SCENE_STALE',
  /** Stale reason: the scene was made from an older script version. Argument: that version number. */
  scriptVersionSuperseded: 'SCRIPT_VERSION_SUPERSEDED',
  /** G4 missing: the scene has no shots. */
  noShots: 'NO_SHOTS',
  /** G4 missing: a shot has no selected take. Argument: the shot number. */
  noSelectedTake: 'NO_SELECTED_TAKE',
  /** G4 missing: the selected take of a shot is a test (dev-mock) take, which never passes a gate. Argument: shot number. */
  testTake: 'TEST_TAKE',
} as const;

export type StoryMessageCode = (typeof STORY_MESSAGE)[keyof typeof STORY_MESSAGE];

/** `CODE` or `CODE:argument`. */
export const storyMessage = (code: StoryMessageCode, argument?: string | number): string =>
  argument === undefined ? code : `${code}:${argument}`;

/** "Episode n" in the language of the project, for an episode created without a title. */
const EPISODE_TITLE: Record<string, (n: number) => string> = {
  en: (n) => `Episode ${n}`,
  ru: (n) => `Эпизод ${n}`,
  uz: (n) => `${n}-qism`,
  hi: (n) => `एपिसोड ${n}`,
  zh: (n) => `第${n}集`,
  it: (n) => `Episodio ${n}`,
  de: (n) => `Folge ${n}`,
  es: (n) => `Episodio ${n}`,
  fr: (n) => `Épisode ${n}`,
  ar: (n) => `الحلقة ${n}`,
  tr: (n) => `Bölüm ${n}`,
  kk: (n) => `${n}-бөлім`,
  ky: (n) => `${n}-бөлүм`,
  ja: (n) => `第${n}話`,
  ko: (n) => `${n}화`,
};

/** The default title of episode `n` in a language (BCP 47 code such as `ru`, `uz-Latn` or `en-US`). */
export function defaultEpisodeTitle(languageCode: string, n: number): string {
  const primary = languageCode.split('-')[0]!.toLowerCase();
  return (EPISODE_TITLE[primary] ?? EPISODE_TITLE.en!)(n);
}
