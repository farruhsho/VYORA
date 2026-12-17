// Renames the product (docs/DECISIONS.md D-016, D-019). Code identifiers are name-neutral
// (`@platform/*`, `app_*`, `App*`), so only the display name changes.
// Usage: node scripts/rename-brand.mjs --from OLDNAME --to NEWNAME [--write] [path prefix ...]
// Kept verbatim: founder briefs, the log, decisions, naming research, old brand
// directions, and every reference to things that still carry the old name
// (GitHub repo, folders on disk, vyora.tv and the other domains).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const write = process.argv.includes('--write');
const argv = process.argv.slice(2);
const option = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const [from, to] = [option('--from'), option('--to')];
if (!/^[A-Z]{3,}$/.test(from ?? '') || !/^[A-Z]{3,}$/.test(to ?? ''))
  throw new Error('--from and --to take upper-case names');
const scopes = argv.filter((a) => !a.startsWith('--') && a !== from && a !== to);
const capital = (s) => s[0] + s.slice(1).toLowerCase();

const SKIP = [
  /^docs\/FOUNDER_BRIEF/,
  /^docs\/DEVELOPMENT_LOG\.md$/,
  /^docs\/DECISIONS\.md$/,
  /^docs\/RISKS\.md$/,
  /^docs\/design\/NAMING\.md$/,
  /^docs\/design\/logo\//,
  /^docs\/research\//,
  /^docs\/RESEARCH_REPORT\.md$/,
  /^brand\//,
  /^\.claude\//,
  /^CLAUDE\.md$/,
  /^HANDOFF\.md$/,
  /^package-lock\.json$/,
  /^scripts\/rename-brand\.mjs$/,
];
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|mp4|webm|mov|wav|mp3|ttf|otf|woff2?|jar|keystore)$/i;
const KEEP = [
  /farruhsho\/vyora(?:\.git)?/gi,
  /project[\\/]+vyora(?:-lab)?/gi,
  /\bvyora-lab\b/gi,
  /(?<![\w/])(?:get|watch)?vyora(?:studio|play|stories)?\.(?:tv|com)\b/gi,
  /\.claude\/workflows\/vyora-[\w-]+/gi,
  /logo\/vyora-[\w-]+\.svg/gi,
  // The id of the app in both stores never changes after the first upload, whatever the product is called.
  /\bcom\.dastovia\.app\b/g,
];

const swap = (s) =>
  s
    .replaceAll(from, to)
    .replaceAll(capital(from), capital(to))
    .replaceAll(from.toLowerCase(), to.toLowerCase());
// The first name, VYORA, was also baked into code identifiers: those become neutral.
const neutral = (s) =>
  from !== 'VYORA'
    ? s
    : s
        .replaceAll('com.example.vyora', 'com.dastovia.app')
        .replaceAll('@vyora/', '@platform/')
        .replaceAll('VYORA_DEV_', 'APP_DEV_')
        .replaceAll('vyora_app', 'app_runtime')
        .replaceAll('vyora_tokens', 'app_tokens')
        .replace(/\bvyora(?=[_.][a-z])/g, 'app')
        .replace(/Vyora(?=[A-Z])/g, 'App')
        .replace(/(name"?: "?)vyora\b/g, '$1platform');
function convert(text) {
  const kept = [];
  let out = text;
  for (const re of KEEP) out = out.replace(re, (m) => `\u0000${kept.push(m) - 1}\u0000`);
  return swap(neutral(out)).replace(/\u0000(\d+)\u0000/g, (_, i) => kept[Number(i)]);
}
const convertPath = (p) => (/(^|\/)com\/dastovia\/app\//.test(p) ? p : swap(neutral(p)));

const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
  encoding: 'utf8',
  maxBuffer: 1 << 28,
})
  .split('\0')
  .filter(Boolean)
  .filter((f) => !SKIP.some((re) => re.test(f)))
  .filter((f) => existsSync(f)) // tracked, but deleted and not committed yet
  .filter((f) => !scopes.length || scopes.some((s) => f.startsWith(s)));

let changed = 0;
let moved = 0;
for (const file of files) {
  if (!BINARY.test(file)) {
    const before = readFileSync(file, 'utf8');
    const after = convert(before);
    if (after !== before) {
      changed += 1;
      if (write) writeFileSync(file, after);
      else console.log(`edit  ${file}`);
    }
  }
  const target = convertPath(file);
  if (target !== file) {
    moved += 1;
    if (write) {
      mkdirSync(dirname(target), { recursive: true });
      renameSync(file, target);
    } else console.log(`move  ${file} -> ${target}`);
  }
}
console.log(
  `${write ? 'Changed' : 'Would change'} ${changed} files, ${write ? 'moved' : 'would move'} ${moved}.`,
);
