/**
 * `node apps/backend/dist/cli/content/import.js <folder> --as <staff e-mail> [--demo]`: puts a folder of finished
 * episodes on the platform (README.md in this folder). Real titles end in the publishing queue; only `--demo` publishes.
 */
// In development this process does the encodes itself. In production the media workers do them.
process.env.PROCESS_ROLE ??= process.env.NODE_ENV === 'production' ? 'api' : 'all';

import { readManifest } from './manifest';
import { importFolder, parseArguments, refuseProduction, report, withContentApp } from './runner';

const USAGE = 'Usage: node dist/cli/content/import.js <folder> --as <staff e-mail> [--demo]';

async function main(): Promise<void> {
  const { positional, options, flags } = parseArguments(process.argv.slice(2), ['demo']);
  const [folder, ...rest] = positional;
  const [email, ...others] = options.get('as') ?? [];
  const isDemo = flags.has('demo');
  if (!folder || rest.length > 0 || others.length > 0 || [...options.keys()].some((name) => name !== 'as'))
    throw new Error(USAGE);
  if (isDemo) refuseProduction(process.env.NODE_ENV, 'A demo');
  else if (!email) throw new Error(USAGE);
  // Every problem of the folder is found before the application starts.
  const manifest = await readManifest(folder);
  const result = await withContentApp((app) =>
    importFolder(app, folder, manifest, { email, isDemo, log: (line) => console.log(line) }),
  );
  console.log(report(result));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
