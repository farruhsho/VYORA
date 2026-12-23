/**
 * `node apps/backend/dist/cli/content/script.js <script.txt> --title <title> [--as <staff e-mail>]`: puts a finished script
 * into the video studio as a frozen version (README.md in this folder). A person approves it there (G1).
 */
process.env.PROCESS_ROLE ??= 'api';

import { readFile } from 'node:fs/promises';
import { DEMO_PRODUCER, demoDesk } from './demo-accounts';
import { Desk } from './desk';
import { parseArguments, refuseProduction, withContentApp } from './runner';
import { loadScript } from './script-loader';

const OPTIONS = ['title', 'logline', 'language', 'episode', 'episode-title', 'as'];
const USAGE = `Usage: node dist/cli/content/script.js <script.txt> --title <title> [--logline <text>] [--language ru]
  [--episode 1] [--episode-title <text>] [--as <staff e-mail>]`;

async function main(): Promise<void> {
  const { positional, options } = parseArguments(process.argv.slice(2), []);
  const [file, ...rest] = positional;
  const one = (name: string) => options.get(name)?.[0];
  const title = one('title');
  const episodeNumber = Number(one('episode') ?? 1);
  if (
    !file ||
    !title ||
    rest.length > 0 ||
    [...options].some(([name, values]) => !OPTIONS.includes(name) || values.length > 1) ||
    !Number.isInteger(episodeNumber) ||
    episodeNumber < 1
  )
    throw new Error(USAGE);
  const email = one('as');
  if (!email) refuseProduction(process.env.NODE_ENV, 'A project of a test account');
  const text = await readFile(file, 'utf8');
  // Word and the Windows shell also write Windows-1251 and UTF-16, which arrive here as broken letters.
  if (/[\uFFFD\0]/.test(text)) throw new Error(`${file} is not UTF-8. Save it again with the encoding UTF-8`);
  const result = await withContentApp(async (app) =>
    loadScript(email ? await Desk.of(app, email) : await demoDesk(app, DEMO_PRODUCER), {
      text,
      title,
      logline: one('logline'),
      languageCode: one('language') ?? 'ru',
      episodeNumber,
      episodeTitle: one('episode-title'),
    }),
  );
  console.log(
    [
      `Script version ${result.version}${result.isNew ? '' : ' (already there, nothing changed)'}`,
      `  ${result.scenes} scenes, ${result.shots} shots, ${result.seconds} s`,
      `  Read and approve it: /studio/p/${result.projectId}`,
      `  Then make the shots: /studio/p/${result.projectId}/episodes/${result.episodeId}`,
    ].join('\n'),
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
