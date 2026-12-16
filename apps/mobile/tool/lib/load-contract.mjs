import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/**
 * Loads packages/contracts from its sources, not from `dist`, so the result is never older than the contract.
 * Types are only stripped here; `npm run typecheck -w @platform/contracts` is what checks them.
 */
export function loadContract(root, cacheDir) {
  const src = join(root, 'packages/contracts/src');
  const ts = createRequire(join(root, 'packages/contracts/package.json'))('typescript');
  rmSync(cacheDir, { recursive: true, force: true });
  for (const entry of readdirSync(src, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.ts')) continue;
    const from = join(entry.parentPath, entry.name);
    const to = join(cacheDir, from.slice(src.length + 1).replace(/\.ts$/, '.js'));
    const { outputText } = ts.transpileModule(readFileSync(from, 'utf8'), {
      fileName: from,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, outputText);
  }
  writeFileSync(join(cacheDir, 'package.json'), '{"type":"commonjs"}');
  const require = createRequire(join(cacheDir, 'index.js'));
  return { ...require('./index.js'), z: require('zod').z };
}
