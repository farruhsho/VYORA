// One-off: renames the product from VYORA to DASTOVIA (docs/DECISIONS.md D-016).
// Usage: node scripts/rename-brand.mjs [--write] [path prefix ...]
// Kept verbatim: founder briefs, the log, decisions, naming research, old brand
// directions, and every reference to things that still carry the old name
// (GitHub repo, folders on disk, vyora.tv and the other domains).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const write = process.argv.includes('--write');
const scopes = process.argv.slice(2).filter((a) => !a.startsWith('--'));

const SKIP = [
  /^docs\/FOUNDER_BRIEF/, /^docs\/DEVELOPMENT_LOG\.md$/, /^docs\/DECISIONS\.md$/, /^docs\/RISKS\.md$/,
  /^docs\/design\/NAMING\.md$/, /^docs\/design\/logo\//, /^docs\/research\//, /^docs\/RESEARCH_REPORT\.md$/,
  /^brand\//, /^\.claude\//, /^CLAUDE\.md$/, /^HANDOFF\.md$/, /^package-lock\.json$/, /^scripts\/rename-brand\.mjs$/,
];
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|mp4|webm|mov|wav|mp3|ttf|otf|woff2?|jar|keystore)$/i;
const KEEP = [
  /farruhsho\/vyora(?:\.git)?/gi,
  /project[\\/]+vyora(?:-lab)?/gi,
  /\bvyora-lab\b/gi,
  /(?<![\w/])(?:get|watch)?vyora(?:studio|play|stories)?\.(?:tv|com)\b/gi,
  /\.claude\/workflows\/vyora-[\w-]+/gi,
  /logo\/vyora-[\w-]+\.svg/gi,
];

function convert(text) {
  const kept = [];
  let out = text;
  for (const re of KEEP) out = out.replace(re, (m) => `\u0000${kept.push(m) - 1}\u0000`);
  out = out
    .replaceAll('com.example.vyora', 'com.dastovia.app')
    .replaceAll('VYORA', 'DASTOVIA').replaceAll('Vyora', 'Dastovia').replaceAll('vyora', 'dastovia');
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[Number(i)]);
}
const convertPath = (p) => p
  .replace('kotlin/com/example/vyora/', 'kotlin/com/dastovia/app/')
  .replaceAll('Vyora', 'Dastovia').replaceAll('vyora', 'dastovia');

const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1 << 28 })
  .split('\0').filter(Boolean)
  .filter((f) => !SKIP.some((re) => re.test(f)))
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
console.log(`${write ? 'Changed' : 'Would change'} ${changed} files, ${write ? 'moved' : 'would move'} ${moved}.`);
