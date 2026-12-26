/**
 * `node apps/backend/dist/cli/content/pictures.js [--series <slug>] [--dry-run]`: takes a picture from the video for
 * every episode that has none (README.md in this folder). A second run changes nothing.
 */
// It takes the frames itself, so it must not begin the encodes that wait for a media worker.
process.env.PROCESS_ROLE ??= 'api';

import { fillPictures, picturesReport } from './episode-pictures';
import { parseArguments, withContentApp } from './runner';

const USAGE = 'Usage: node dist/cli/content/pictures.js [--series <slug>] [--dry-run]';

async function main(): Promise<void> {
  const { positional, options, flags } = parseArguments(process.argv.slice(2), ['dry-run']);
  const [series, ...others] = options.get('series') ?? [];
  if (positional.length > 0 || others.length > 0 || [...options.keys()].some((name) => name !== 'series'))
    throw new Error(USAGE);
  const stopped = new AbortController();
  process.once('SIGINT', () => stopped.abort(new Error('Stopped. What was made stays')));
  const result = await withContentApp((app) =>
    fillPictures(app, {
      series,
      isDryRun: flags.has('dry-run'),
      signal: stopped.signal,
      log: (line) => console.log(line),
    }),
  );
  console.log(picturesReport(result));
  if (result.failed.length > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
