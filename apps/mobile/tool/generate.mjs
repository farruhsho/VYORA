// Generates everything the app takes from the shared packages. No npm packages of its own: it borrows `typescript` and
// `zod` from the workspace.
//
//   node tool/generate.mjs           writes the files
//   node tool/generate.mjs --check   changes nothing, exits with 1 when a file is missing or out of date (CI)
//
// Sources: packages/design-tokens/dist/app_tokens.dart, packages/contracts/src, brand/fonts.
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brandFiles } from './lib/brand.mjs';
import { contractFiles } from './lib/contract.mjs';
import { loadContract } from './lib/load-contract.mjs';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(app, '..', '..');
const check = process.argv.includes('--check');

const contract = loadContract(root, join(app, '.dart_tool', 'contract'));
const tokens = readFileSync(join(root, 'packages/design-tokens/dist/app_tokens.dart'), 'utf8');
const FONTS = [
  ['inter/Inter.ttf', 'Inter.ttf'],
  ['inter/OFL.txt', 'Inter-OFL.txt'],
  ['jetbrainsmono/JetBrainsMono.ttf', 'JetBrainsMono.ttf'],
  ['jetbrainsmono/OFL.txt', 'JetBrainsMono-OFL.txt'],
];

/** @type {Array<[string, string | Buffer]>} path inside apps/mobile -> content */
const files = [
  // The formatter must leave the copy alone, so that it stays comparable with its source.
  ['lib/generated/app_tokens.g.dart', `// dart format off\n// Copied by tool/generate.mjs.\n${lf(tokens)}`],
  ...FONTS.map(([from, to]) => [`assets/fonts/${to}`, readFileSync(join(root, 'brand/fonts', from))]),
  ...brandFiles(contract),
  ...contractFiles(contract),
];

const stale = [];
for (const [path, content] of files) {
  const target = join(app, path);
  const current = existsSync(target) ? readFileSync(target) : undefined;
  const wanted = typeof content === 'string' ? Buffer.from(lf(content)) : content;
  // Git may check text out with CRLF on Windows.
  const same = current && (current.equals(wanted) || (typeof content === 'string' && lf(current.toString('utf8')) === lf(content)));
  if (same) continue;
  stale.push(path);
  if (!check) {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, wanted);
  }
}

if (check && stale.length) {
  console.error(`Out of date:\n  ${stale.join('\n  ')}\nRun: node ${relative(process.cwd(), join(app, 'tool/generate.mjs')) || 'tool/generate.mjs'}`);
  process.exit(1);
}
console.log(check ? `${files.length} generated files are current.` : `Wrote ${stale.length} of ${files.length} files.`);

function lf(text) {
  return text.replaceAll('\r\n', '\n');
}
