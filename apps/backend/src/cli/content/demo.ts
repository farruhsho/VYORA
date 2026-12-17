/**
 * `node apps/backend/dist/cli/content/demo.js <kit folder> --clips <folder> [--clips <folder> ...] [--work <folder>]`:
 * fills the catalogue of a development database with the demo titles (README.md in this folder). A second run changes
 * nothing. Refused in production.
 */
// In development this process does the encodes itself.
process.env.PROCESS_ROLE ??= process.env.NODE_ENV === 'production' ? 'api' : 'all';

import { tmpdir } from 'node:os';
import path from 'node:path';
import { MediaTools } from '../../modules/media/ffmpeg/media-tools';
import { DemoCatalogBuilder } from './demo-catalog';
import { readManifest } from './manifest';
import { importFolder, parseArguments, refuseProduction, report, withContentApp } from './runner';

const USAGE =
  'Usage: node dist/cli/content/demo.js <kit folder> --clips <folder of generated clips> [--clips <folder>] [--work <folder>]';

async function main(): Promise<void> {
  refuseProduction(process.env.NODE_ENV, 'The demo catalogue');
  const { positional, options } = parseArguments(process.argv.slice(2), []);
  const [kit, ...rest] = positional;
  const clipFolders = options.get('clips') ?? [];
  const [work = path.join(tmpdir(), 'dastovia-demo-catalog'), ...more] = options.get('work') ?? [];
  if (!kit || rest.length > 0 || more.length > 0 || clipFolders.length === 0) throw new Error(USAGE);
  const log = (line: string) => console.log(line);
  await withContentApp(async (app) => {
    const builder = new DemoCatalogBuilder(app.get(MediaTools, { strict: false }), log);
    const clips = await builder.findClips(clipFolders);
    log(`${clips.length} generated clips`);
    for (const { folder } of await builder.build(kit, clips, work)) {
      const manifest = await readManifest(folder);
      const result = await importFolder(app, folder, manifest, { isDemo: true, log });
      log(`${manifest.series.slug}\n${report(result)}`);
    }
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
