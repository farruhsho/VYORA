/**
 * A script file or pasted text as what the studio stores: a pure step between the dialog and the parser of the contracts
 * (`script-text.ts`). Every shot of the result has a prompt, written by the author or put together by rule.
 */
import {
  MAX_BLOCK_CHARS,
  scenesOfScript,
  screenplayFromText,
  scriptOfDocument,
  scriptRemarks,
  shotsTooLong,
  withShotsByRule,
  type ScriptRemark,
  type ScriptScenePlan,
  type TextScene,
} from '@platform/contracts/dist/script-text';
import { ScreenplaySchema } from '@platform/contracts/dist/studio';
import type { ScreensKey } from '@/features/studio-board/messages';
import type { MessageValues } from '@/i18n/icu';
import { MAX_TEXT_CHARS, type ScriptFileProblem } from './docx';

export interface ImportProblem {
  key: ScreensKey;
  values?: MessageValues;
}

export interface ImportedScript {
  content: { scenes: TextScene[] };
  scenes: ScriptScenePlan[];
  /** Length of the episode by its shots. */
  seconds: number;
  remarks: ScriptRemark[];
  title: string | null;
  logline: string | null;
  leftOut: string[];
  /** Why this text cannot be stored. */
  problem: ImportProblem | null;
}

/**
 * The words of a person as the studio stores them, with the shots and prompts that the rule adds. They are made anew with
 * every saving, so what is shot always follows the words.
 */
export function contentOfText(
  text: string,
  untitled: (n: number) => string,
): Pick<ImportedScript, 'content' | 'problem'> {
  const content = withShotsByRule(screenplayFromText(text, untitled));
  const [long] = shotsTooLong(content);
  let problem: ImportProblem | null = null;
  if (long !== undefined) problem = { key: 'script.shotTooLong', values: { n: long, max: MAX_BLOCK_CHARS } };
  else if (!ScreenplaySchema.safeParse(content).success) problem = { key: 'import.problem.TOO_LARGE' };
  return { content, problem };
}

/** Null for a text without a word. */
export function importScript(raw: string, untitled: (n: number) => string): ImportedScript | null {
  if (raw.trim() === '') return null;
  const isTooLong = raw.length > MAX_TEXT_CHARS;
  const { text, title, logline, leftOut } = scriptOfDocument(isTooLong ? '' : raw);
  const { content, problem: refused } = contentOfText(text, untitled);
  const scenes = scenesOfScript(content);
  const shots = scenes.flatMap((scene) => scene.shots);
  let problem = refused;
  if (isTooLong) problem = { key: 'import.problem.TOO_LONG' };
  else if (shots.length === 0) problem = { key: 'import.problem.NO_SHOTS' };
  return {
    content,
    scenes,
    seconds: Math.round(shots.reduce((sum, { durationMs }) => sum + durationMs, 0) / 1000),
    remarks: scriptRemarks(content),
    title,
    logline,
    leftOut,
    problem,
  };
}

/** «zavtra_episode 1.docx» as a title, when the text has none of its own. */
export const titleOfFile = (name: string): string =>
  name
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/[_\s]+/g, ' ')
    .trim()
    .slice(0, 200);

export const fileProblemKey = (problem: ScriptFileProblem): ScreensKey => `import.problem.${problem}`;

/** What the file picker shows. Windows without Word knows no type for a .docx, so the extensions stand here too. */
export const SCRIPT_FILES = [
  '.docx',
  '.txt',
  '.md',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
] as const;
