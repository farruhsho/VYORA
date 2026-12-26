/**
 * The one request of the clip form (docs/design/ONE_PROMPT.md 1, «One thing is priced, shown and sent»). What is priced, saved
 * with a shot, shown as «Что получит модель» and started comes out of `clipRequest`, and nothing else builds a request. Pure:
 * the same form gives the same request.
 */
import type { AiJobItem } from '@platform/contracts';
import {
  rejectNoteToInstruction,
  rejectTagToInstruction,
  stripPresetMarkers,
} from '@platform/contracts/dist/video-studio';
import {
  clipOf,
  filmHowOf,
  onePromptOf,
  type Clip,
  type ClipMessage,
  type ClipTools,
  type OnePromptModule,
} from './clipPlan';
import { actorPartOf, withActorLines } from './cloud';
import { recipePromptOf, referencesOf, settingsOf, type ComposerValues } from './logic';

type JobInput = AiJobItem['input'];
export type Casting = ReturnType<OnePromptModule['castOf']>;

export interface ClipRequest {
  input: Required<Pick<JobInput, 'prompt' | 'references' | 'settings'>> &
    Pick<JobInput, 'negativePrompt' | 'instruction'>;
  /** The cards that it was made of. Null: the rules did not read this text. */
  clip: Clip | null;
  /** Length of a HappyWan take: the sum of the cards, or the one that he chose. */
  seconds: number;
  /** The text without the lines about the actors and without the words of a reshoot. */
  words: string;
  /** The words of a reshoot, and everything that the model reads, wherever they are added. */
  instruction: string;
  sent: string;
  /** Who of the chosen actors plays whom. Null: the text goes out as one take. */
  cast: Casting | null;
  message: ClipMessage | null;
  /** The message is one that nothing may be paid with. */
  isStopped: boolean;
  /** «16-летний»: the word that the message «Студия снимает только взрослых» is about. */
  minor: string | null;
}

/**
 * `tools`: the rules that divide a text, or null while they are not needed or not there. Then his words go out as they are,
 * with the length that he chose. `cloud`: HappyWan makes the take. `isShot`: the form stands on a shot of the board.
 */
export function clipRequest(
  values: ComposerValues,
  tools: ClipTools | null,
  { cloud, isShot }: { cloud: boolean; isShot: boolean },
): ClipRequest {
  const text = values.prompt.trim();
  const clip = cloud && tools ? clipOf(values, tools, isShot) : null;
  const film = clip && tools && asFilm(clip, tools, values);
  const words =
    film?.words ??
    (!cloud
      ? recipePromptOf(values)
      : tools && (clip?.division.kind === 'film' || clip?.division.kind === 'one')
        ? // Nothing but a tail for another generator: then he sees his own words again, with the hint about them.
          tools.singleText(text, { noCuts: clip.division.kind === 'film' }) || text
        : text);
  const seconds = film?.seconds ?? values.seconds;

  const instruction = [
    rejectTagToInstruction(values.rejects, { hasCuts: film?.hasCuts ?? false }),
    rejectNoteToInstruction(values.rejectNote),
  ]
    .filter(Boolean)
    .join(' ');
  // The video of a shot starts from the stored shot, which must not keep them: the server adds them to its text.
  const isAddedByServer = isShot && values.mode === 'VIDEO';
  const full = [words, instruction].filter(Boolean).join(' ');
  const body = isAddedByServer ? words : full;
  const onePrompt = cloud ? onePromptOf(text, body, clip) : undefined;
  const negativePrompt = cloud ? '' : values.negativePrompt.trim();
  const withLines = (own: string) => (cloud ? withActorLines(own, values) : own);

  // What he typed, what is sent (a changed card is only there) and his wish for the new take.
  const minor =
    clip && tools
      ? [text, words, values.rejectNote].reduce<string | null>(
          (found, own) => found ?? tools.minorIn(own),
          null,
        )
      : null;
  let message: ClipMessage | null = null;
  if (minor !== null) message = 'child';
  else if (clip) message = stopOf(clip, film, isShot) ?? noteOf(clip, film);
  return {
    input: {
      prompt: withLines(body),
      ...(negativePrompt ? { negativePrompt } : {}),
      ...(isAddedByServer && instruction ? { instruction } : {}),
      references: referencesOf(values, cloud),
      settings: { ...settingsOf({ ...values, seconds }, cloud), ...(onePrompt ? { onePrompt } : {}) },
    },
    clip,
    seconds,
    words,
    instruction,
    sent: stripPresetMarkers(withLines(full)),
    cast: film?.cast ?? null,
    message,
    isStopped: message !== null && STOPS.has(message),
    minor,
  };
}

export const cap = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
/** «Тимур · Олег»: the actors, with whom of the text they play when it is somebody with another name. */
export const withRoles = (actors: readonly string[], roles: Casting['roles'] = []): string[] =>
  actors.map((actor) => {
    const name = roles.find((role) => role.actor === actor)?.name;
    return name ? `${actor} · ${cap(name)}` : actor;
  });

/** Nothing is paid while one of these stands on the form. */
export const STOPS: ReadonlySet<ClipMessage> = new Set<ClipMessage>([
  'child',
  'script',
  'too-long',
  'who-plays',
]);

interface Film {
  words: string;
  seconds: number;
  hasCuts: boolean;
  cast: Casting;
}

/** The cards as one text for one clip. Null: one take, without cuts of ours. */
function asFilm(clip: Clip, tools: ClipTools, values: ComposerValues): Film | null {
  const how = filmHowOf(clip);
  if (how === null || clip.plan === null) return null;
  const { shown } = actorPartOf(values);
  const cast = tools.castOf(clip.plan, shown);
  const { plan, known } = cast;
  return {
    words: tools.composeClip(plan, { how, known, sound: values.sound }),
    seconds: tools.totalSeconds(plan, how),
    hasCuts: how === 'story' || plan.shots.length > 1,
    cast,
  };
}

function stopOf(
  { division, how, isHowChosen }: Clip,
  film: Film | null,
  isShot: boolean,
): ClipMessage | null {
  // On the board there is a script already. Elsewhere he may say that he wants a clip of it all the same.
  if (division.kind === 'script' && !isShot && !isHowChosen) return 'script';
  if (!film) return null;
  if (how === 'shots' && film.cast.plan.notes.includes('too-long')) return 'too-long';
  return film.cast.asked ? 'who-plays' : null;
}

function noteOf({ plan, how, startsWithPhoto }: Clip, film: Film | null): ClipMessage | null {
  if (!film || !plan) return null;
  if (how === 'shots' && plan.notes.includes('who-speaks')) return 'who-speaks';
  if (how === 'story' && plan.notes.includes('too-long')) return 'squeezed';
  if (how === 'shots' && !plan.sure) return 'unsure-shots';
  if (startsWithPhoto) return 'first-frame';
  if (film.cast.idle.length > 0) return 'idle-actor';
  return film.cast.withoutPhoto.length > 0 ? 'no-photo' : null;
}
