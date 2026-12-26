/**
 * The paragraph at the start of a prompt that says who is on which picture («Image 1 is Inga, face. …»). HappyWan knows a
 * picture only by its number, so these lines and the pictures belong together: without the pictures they name nobody. Written
 * by the form of the web, and taken away again wherever a take starts without the pictures.
 */

export const SAME_PEOPLE =
  'Same people as in the images: identical faces, hairstyles and costumes from the first moment to the last.';

const SENTENCE = /^Image (\d+) is (.+?), (face|full body and costume)\. /;

export interface CastLines {
  sentences: { number: number; name: string; isFace: boolean }[];
  /** What the person wrote. */
  text: string;
}

export const castLine = (number: number, name: string, isFace: boolean): string =>
  `Image ${number} is ${name}, ${isFace ? 'face' : 'full body and costume'}.`;

/** Null when somebody wrote other words there. */
export function readCastLines(prompt: string): CastLines | null {
  const sentences: CastLines['sentences'] = [];
  let rest = prompt.trimStart();
  for (let found = SENTENCE.exec(rest); found; found = SENTENCE.exec(rest)) {
    sentences.push({ number: Number(found[1]), name: found[2]!, isFace: found[3] === 'face' });
    rest = rest.slice(found[0].length);
  }
  return sentences.length > 0 && rest.startsWith(SAME_PEOPLE)
    ? { sentences, text: rest.slice(SAME_PEOPLE.length).trimStart() }
    : null;
}

/** The words of the person without the lines about the actors. */
export const withoutCastLines = (prompt: string): string => readCastLines(prompt)?.text ?? prompt;
