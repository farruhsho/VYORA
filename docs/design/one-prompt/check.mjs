// node check.mjs            compares the rules with both sets of prompts
// node check.mjs p01        prints the division and the assembled prompt of one
import { readFileSync } from 'node:fs';
import { splitPrompt, composePrompt, cyr } from './split.mjs';
const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url))).prompts;
const clean = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** exact | extra-cuts (nothing lost, one cut more than by hand) | lost-or-merged */
export function judge(p, o) {
  const plain = (x) => clean(p.language === 'ru-latn' ? cyr(x) : x);
  const swap = (x) => o.replaced.reduce((t, y) => (y.to && y.why !== 'screen-text' ? t.replace(y.from, y.to.replace('adult ', '')) : t), x);
  const at = p.ideal.shots.map((s) => (s.anchor === null ? o.shots.findIndex((x) => x.addedBy === 'studio')
    : o.shots.findIndex((x) => (x.src && plain(x.src.replace(/[⟪⟫]/gu, '')).includes(plain(swap(s.anchor)))) || (x.line && clean(x.line).includes(clean(s.anchor))))));
  if (!at.every((x, i) => x >= 0 && (i === 0 || x > at[i - 1]))) return 'lost-or-merged';
  return at.length === o.shots.length ? 'exact' : 'extra-cuts';
}
const corpus = read('./corpus.json'), unseen = read('./unseen.json'), only = process.argv[2];
if (only) {
  const p = [...corpus, ...unseen].find((x) => x.id === only), o = splitPrompt(p.prompt);
  console.log(p.prompt, '\n'); for (const s of o.shots) console.log(s.n, `${s.seconds}s`, s.size, s.at, s.join ?? '-', s.addedBy, '|', s.action, s.line ? `«${s.line}» ${s.speaker}` : '');
  console.log('\n', { judged: judge(p, o), sure: o.sure, unsure: o.unsure, offer: o.offer, warnings: o.warnings, replaced: o.replaced }, '\n\n' + composePrompt(o));
} else for (const [name, list] of [['corpus', corpus], ['unseen', unseen]]) {
  const by = {}; let added = 0, lengths = 0;
  for (const p of list) { const o = splitPrompt(p.prompt); (by[judge(p, o)] ??= []).push(p.id + (o.sure ? '' : '?')); added += JSON.stringify(o.addedByStudio) === JSON.stringify(p.ideal.addedByStudio); lengths += o.totalSeconds >= 5 && o.totalSeconds <= 45 && o.shots.every((s) => s.seconds >= 2 && s.seconds <= 5); }
  console.log(name, list.length, '| added shot right', added, '| lengths right', lengths, '|', Object.entries(by).map(([k, v]) => `${k} ${v.length}: ${v.join(' ')}`).join(' | '));
}
