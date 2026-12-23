// Draft of the free division of one prompt into shots. No AI, no dependency, browser and Node. See split.md.
import { EN, RU, NEGATIVE, BRANDS, SOUNDS } from './words.mjs';

const B = '(?<![\\p{L}\\p{N}])', E = '(?![\\p{L}\\p{N}])';
const rx = (alts, flags = 'iu') => new RegExp(`${B}(?:${alts})${E}`, flags);
const words = (t) => t.match(/[\p{L}\p{N}][\p{L}\p{N}’'-]*|⟦\d+⟧/gu) ?? [];
const cap = (t) => t.replace(/^(\P{L}*)(\p{Ll})/u, (_, a, b) => a + b.toUpperCase());
const tidy = (t) => t.replace(/\s+/gu, ' ').replace(/[:,;]\s*\.\s*$/u, '').replace(/\s+([,.;!?])/gu, '$1').replace(/([,;])(?:\s*[,;.])+/gu, '$1').replace(/^[\s,.;:—–-]+|[\s,;:—–-]+$/gu, '').trim();
const uniq = (a) => [...new Set(a)];

// ---- 1. language and transliteration --------------------------------------------------------------------
const TR = [['podezzh','подъезж'],['obezzh','объезж'],['otezzh','отъезж'],['shch','щ'],['tsya','тся'],["t'sya",'ться'],["'e",'ъе'],["'ya",'ъя'],['yya','ыя'],['ii','ий'],['zh','ж'],['kh','х'],['ch','ч'],['sh','ш'],['yu','ю'],['ya','я'],['yo','ё'],['ts','ц'],['yi','ый'],['yy','ый'],['yj','ый'],['iy','ий'],['ij','ий'],['ey','ей'],['ay','ай'],['oy','ой'],['uy','уй'],['ju','ю'],['ja','я'],['ei','ей'],['oi','ой'],["'",'ь'],['a','а'],['b','б'],['v','в'],['w','в'],['g','г'],['d','д'],['e','е'],['z','з'],['i','и'],['j','й'],['k','к'],['l','л'],['m','м'],['n','н'],['o','о'],['p','п'],['r','р'],['s','с'],['t','т'],['u','у'],['f','ф'],['h','х'],['c','ц'],['q','к'],['x','кс'],['y','ы']];
const EN_KEEP = rx(['cinematic', 'photorealistic', 'realistic', 'neon', EN.quality, EN.format].join('|'));
const SOFT = { noch: 'ночь', dozhd: 'дождь', den: 'день', dver: 'дверь', krov: 'кровь', lyubov: 'любовь', zhizn: 'жизнь', ochen: 'очень', teper: 'теперь', ogon: 'огонь', ten: 'тень', osen: 'осень', ploshchad: 'площадь', smert: 'смерть', bol: 'боль', opyat: 'опять', pust: 'пусть', vsyo: 'всё' };
export const cyr = (t) => t.replace(/[A-Za-z][A-Za-z']*/gu, (w) => {
  if (EN_KEEP.test(w)) return w;
  const l = w.toLowerCase(); let out = '';
  if (SOFT[l]) return w[0] === l[0] ? SOFT[l] : cap(SOFT[l]);
  for (let i = 0; i < l.length;) { const [a, c] = TR.find(([k]) => l.startsWith(k, i) && !(/^[aeou][yi]$|^iy$/u.test(k) && /[aouey]|t$/u.test(l[i + 2] ?? '') ) && !(/^[aeo]i$/u.test(k) && i + 2 < l.length)) ?? [l[i], l[i]]; out += c; i += a.length; }
  out = out.replace(/([еёи])ш$/u, '$1шь');
  return w[0] === w[0].toLowerCase() ? out : cap(out);
});
const TR_WORDS = rx('i|on|ona|oni|na|v|vo|s|so|iz|k|ko|po|ne|eto|chto|kak|ego|ee|ej|ej|noch|noc|den|dozhd|sneg|devushka|muzhchina|zhenshchina|zhenshina|paren|starik|kino|svet|dom|mashina|plan|krupnyi|krupnyj|krupny|stoit|sidit|idet|idyot|vidit|smotrit|glaza|dver|okno|ulitsa|gorod|kuhnya|kuhnia|realistichno', 'giu');
const EN_WORDS = rx('the|a|an|of|and|in|on|is|with|his|her|at|to|from|he|she|looks|by', 'giu');
export function languageOf(t) {
  const c = (t.match(/[а-яё]/giu) ?? []).length, l = (t.match(/[a-z]/giu) ?? []).length;
  if (c > (c + l) * 0.3) return 'ru';
  const ru = (t.match(TR_WORDS) ?? []).length, en = (t.match(EN_WORDS) ?? []).length;
  return ru >= 3 && ru > en ? 'ru-latn' : 'en';
}

// ---- 2. verbs ---------------------------------------------------------------------------------------------
const ing = (v) => EN.irregularIng[v] ?? (v.endsWith('ee') ? `${v}ing` : v.endsWith('e') && v !== 'be' ? `${v.slice(0, -1)}ing` : `${v}ing`);
const third = (v) => (v === 'be' ? 'is' : /(?:s|sh|ch|x|z|o)$/u.test(v) ? `${v}es` : /[^aeiou]y$/u.test(v) ? `${v.slice(0, -1)}ies` : `${v}s`);
const EN_FORMS = new Map();
for (const [cls, list] of Object.entries(EN.verbs)) for (const v of list.split(' ')) for (const [form, w] of [['s', third(v)], ['ing', ing(v)], ['base', v]]) if (!EN_FORMS.has(w)) EN_FORMS.set(w, { cls, form, base: v });
for (const [cls, list] of Object.entries(EN.verbs)) for (const v of list.split(' ')) { const p = v.endsWith('e') ? `${v}d` : /[^aeiou]y$/u.test(v) ? `${v.slice(0, -1)}ied` : EN.irregularIng[v]?.endsWith(`${v.slice(-1)}${v.slice(-1)}ing`) ? `${EN.irregularIng[v].slice(0, -3)}ed` : `${v}ed`; if (!EN_FORMS.has(p)) EN_FORMS.set(p, { cls, form: 'ed', base: v }); }
for (const [p, v] of Object.entries({ ran: 'run', sat: 'sit', stood: 'stand', took: 'take', saw: 'see', came: 'come', went: 'go', fell: 'fall', gave: 'give', threw: 'throw', held: 'hold', said: 'say', left: 'leave', woke: 'wake', drove: 'drive', heard: 'hear', broke: 'break' })) if (EN_FORMS.has(v)) EN_FORMS.set(p, { ...EN_FORMS.get(v), form: 'ed' });
for (const w of ['are', 'was', 'were']) EN_FORMS.set(w, { cls: 'STATE', form: 's', base: 'be' });
const NOT_SUBJECT = rx('the|a|an|his|her|their|its|my|your|this|that|of|in|on|at|with|by|for|from|to|into|and|or|no|some|old|small|big|dark|cold|warm|soft|neon|strobe|city|street|stone|film|wet|slow|fast|cinematic|natural|modern|empty|golden|premium|two|three');
const NOUN_S = /^(?:lights|waves|hands|steps|drops|shadows|flames|guards|guests)$/iu;
const PLURAL = /^(?:they|men|women|people|crowd|guests|everyone)$|[^s'’]s$/iu;
const RU_NOT = rx(RU.notVerbs);
const RU_CLS = Object.entries({ WEATHER: RU.verbs.WEATHER, MOOD: RU.verbs.MOOD, ...RU.verbs }).map(([cls, list]) => [cls, new RegExp(`^(?:${list})`, 'iu')]);
const RU_END = /(?:[её]т|ит|ут|ют|ат|ят)(?:ся)?$/iu;
const RU_PAST = /(?:л|ла|ло|ли)(?:сь|ся)?$/iu;

/** Verbs of a piece: [{at, word, cls, form}], `at` = index in words(piece). */
export function verbsOf(piece, lang, withBe = false) {
  const w = words(piece), out = [];
  w.forEach((word, i) => {
    const l = word.toLowerCase().replace(/ё/gu, 'ё');
    if (lang === 'en') {
      const f = EN_FORMS.get(l); if (!f) { // unknown verb after a pronoun: «he grabs»
        if ((/^(?:he|she|it)$/iu.test(w[i - 1] ?? '') || R.en?.person.test(w[i - 1] ?? '')) && /[a-z]{2}[^s'’]s$/u.test(l) && !/^(?:is|hands|eyes|clothes|this|has|always|series)$/u.test(l)) out.push({ at: i, word, cls: 'BODY', form: 's' });
        return; }
      let k = i - 1; while (k >= 0 && (/ly$/iu.test(w[k]) || /^(?:then|also|not|suddenly)$/iu.test(w[k]))) k -= 1;
      const p = w[k] ?? '';
      if (f.form === 's' && f.base !== 'be' && (NOT_SUBJECT.test(p) && !/^and$/iu.test(p))) return;
      if (f.form === 's' && f.base !== 'be' && ((i === 0 && w.length < 2) || (NOUN_S.test(l) && EN_FORMS.get((w[i + 1] ?? '').toLowerCase())?.form === 'base'))) return;
      if (f.form === 'ed' && !(/^(?:he|she|it|they|who|and)$/iu.test(p) || R.en?.person.test(p) || (/^\p{Lu}\p{Ll}+$/u.test(p) && k > 0))) return;
      if (f.form === 'base' && w[i - 1] === 'to' && /^(?:begins?|starts?|tries)$/iu.test(w[i - 2] ?? '')) { out.push({ at: i, word, cls: f.cls, form: 's', base: f.base }); return; }
      if (/^(?:begins?|starts?|tries)$/u.test(l) && /^to$|ing$/u.test(w[i + 1] ?? '')) return;
      if (f.form === 'base') { const neg = /^(?:not|n't|don't|doesn't|does|do)$/iu.test(w[i - 1] ?? '') || /n['’]t$/u.test(w[i - 1] ?? ''); if (!neg && !(PLURAL.test(p) && (NOUN_S.test(p) || !EN_FORMS.has(p.toLowerCase())) && !NOT_SUBJECT.test(p))) return; }
      if (f.form === 'ing' && /^(?:the|a|an|of|his|her)$/iu.test(w[i - 1] ?? '')) return;
      out.push({ at: i, word, cls: f.cls, form: f.form, base: f.base });
    } else {
      if (l.length < 3 || RU_NOT.test(l)) return;
      const present = RU_END.test(l), past = RU_PAST.test(l);
      if (!present && !past && !/^(?:был|была|было|нет)$/u.test(l)) return;
      const two = `${l} ${(w[i + 1] ?? '').toLowerCase()}`;
      const cls = RU_CLS.find(([, r]) => r.test(two))?.[0];
      if (!cls && (past || l.length < 5)) return; // an unknown past form is more often a noun
      out.push({ at: i, word, cls: cls ?? 'BODY', form: 's' });
    }
  });
  if (lang === 'en') { // -ing and «be» count only when nothing finite stands there: «is dancing» is one verb
    const finite = out.filter((v) => v.form !== 'ing' && (v.base !== 'be' || withBe));
    if (finite.length) return finite;
    const go = out.filter((v) => v.form === 'ing' && !/^(?:wear|hold|sit|stand|lie|lean|fall|pour|glow|shine|cross|begin|follow)$/u.test(v.base) || /^(?:starts?|begins?)$/iu.test(w[v.at - 1] ?? ''));
    if (go.length) return go.slice(0, 1).map((v) => (/^(?:starts?|begins?)$/iu.test(w[v.at - 1] ?? '') ? { ...v, form: 's' } : v));
    return out.filter((v) => v.base === 'be' || v.form === 'ing').slice(0, 1);
  }
  return out;
}

// ---- 3. what a piece is -------------------------------------------------------------------------------------
const R = {};
for (const [lang, L] of [['en', EN], ['ru', RU]]) {
  R[lang] = { verbsNot: rx(L.not) };
  for (const k of ['time', 'weather', 'light', 'open', 'outsideFact', 'insideWord', 'insideClue', 'person', 'animal', 'female', 'male', 'look', 'clothes', 'style', 'quality', 'format', 'small', 'big', 'screen', 'adverbs', 'seq', 'past', 'eyes', 'strongInside']) R[lang][k] = rx(L[k]);
  R[lang].outsideShot = new RegExp(L.outsideShot, 'iu');
  R[lang].container = Object.entries(L.container).map(([k, v]) => [k, rx(v)]);
  R[lang].size = Object.entries(L.size).map(([k, v]) => [k, rx(v)]);
  R[lang].move = Object.entries(L.move).map(([k, v]) => [k, rx(v)]);
  R[lang].screenEvent = new RegExp(`${B}${L.screenEvent}${E}`, 'iu');
}
const share = (piece, re) => { const g = new RegExp(re.source, 'giu'); return words((piece.match(g) ?? []).join(' ')).length / Math.max(1, words(piece).length); };
const containerOf = (t, r) => r.container.find(([, re]) => re.test(t))?.[0] ?? null;
/** A verbless piece between commas: where it belongs. */
function kindOf(piece, r) {
  if (share(piece, r.format) >= 0.5 || share(piece, r.quality) >= 0.5) return 'DROP';
  if (r.move.some(([, re]) => re.test(piece)) || /camera|камер/iu.test(piece)) return 'STYLE';
  if (share(piece, r.style) >= 0.34 && !r.person.test(piece)) return 'STYLE';
  if (containerOf(piece, r) || r.open.test(piece)) return 'PLACE';
  if (r.light.test(piece)) return 'LIGHT';
  if (r.time.test(piece) || r.weather.test(piece) || r.insideWord.test(piece)) return 'PLACE';
  if (r.look.test(piece)) return 'LOOK';
  if (r.style.test(piece)) return 'STYLE';
  return 'OTHER';
}

// ---- 4. taking things out of the text ---------------------------------------------------------------------------
const SAY = { en: 'says|asks|whispers|shouts|answers|replies|screams|murmurs|tells|yells|mutters', ru: 'говорит|говорят|спрашивает|отвечает|шепчет|кричит|произносит|бормочет|шипит|сказал|сказала|спросил|спросила|ответил|ответила|прошептал|прошептала|крикнул|крикнула' };
const NEG_LABEL = /(?:^|[\s.;,])(?:negative(?: prompt)?|негативн\p{L}*(?: промпт)?|негатив|avoid|exclude|избегать|исключить|не показывать|negativnyi promp?t)\s*:\s*/iu;
const OTHER_LABEL = /\s(?:style|стиль|camera|камера|sound|звук|format|формат)\s*:/iu;

function takeNegative(text) {
  const m = NEG_LABEL.exec(text); if (!m) return { text, list: [] };
  const rest = text.slice(m.index + m[0].length), end = [/\n\s*\n/u.exec(rest)?.index, OTHER_LABEL.exec(rest)?.index].filter((x) => x !== undefined);
  const cut = end.length ? Math.min(...end) : rest.length;
  return { text: `${text.slice(0, m.index + 1)}${rest.slice(cut)}`, list: rest.slice(0, cut).split(/[,;.\n]/u).map((s) => s.trim()).filter(Boolean) };
}
function negativeWords(list) {
  const out = { positive: [], short: [], dropped: [] };
  for (const item of list) {
    const hit = NEGATIVE.find((n) => new RegExp(n.is, 'iu').test(item));
    if (!hit) out.dropped.push(item); else if (hit.positive) out.positive.push(hit.positive); else out.short.push(hit.short);
  }
  return { positive: uniq(out.positive), short: uniq(out.short), dropped: out.dropped };
}
function takeQuotes(text, lang, r) {
  const quotes = [];
  // «— Реплика, — говорит Вера.» becomes a quote too
  let t = text.replace(new RegExp(`(^|[.!?…:]\\s+|\\n\\s*)[—–-]\\s+([^—–\\n]{2,240}?)\\s*[—–]\\s*(?=(?:${SAY[lang]})${E})`, 'giu'), (_, a, line) => `${a}«${line}» — `);
  t = t.replace(/[«“"„]([^»”"“]{1,400})[»”"“]/gu, (all, inner, at) => {
    const before = t.slice(Math.max(0, at - 45), at), after = t.slice(at + all.length, at + all.length + 45);
    const said = new RegExp(`^\\s*[,.]?\\s*[—–-]?\\s*(?:\\p{L}+\\s+){0,2}(?:${SAY[lang]})${E}`, 'iu').test(after) || new RegExp(`(?:${SAY[lang]})[^.!?]{0,25}:?\\s*$`, 'iu').test(before) || /\p{Lu}\p{L}+:\s*$/u.test(before);
    const written = new RegExp(r.screen.source + '[^.!?]{0,20}$', 'iu').test(before);
    const isName = !said && words(inner).length <= 3 && (containerOf(before.slice(-22), r) !== null) && !/[!?]/u.test(inner);
    if (isName) return inner;
    quotes.push({ kind: written ? 'SCREEN' : 'LINE', text: inner.trim() });
    return `⟦${quotes.length}⟧${/[.!?…]$/u.test(inner.trim()) && /^\s*\p{Lu}/u.test(after) ? '.' : ''}`;
  });
  return { text: t, quotes };
}
function replaceBrands(text, lang, note) {
  for (const [is, en, ru] of BRANDS) text = text.replace(rx(is, 'giu'), (w, ...a) => { const at = a[a.length - 2], start = /(?:^|[.!?…]\s+)$/u.test(text.slice(0, at)); const up = (x) => (start ? cap(x) : x); note({ from: w, to: lang === 'en' ? en : ru, why: 'brand' }); return up(lang === 'en' ? en : ru); });
  return text.replace(/(?<!\p{L})(\p{L}{4,}) \1(?!\p{L})/giu, '$1');
}
/** «looks like X», «похож на X»: a real face is asked for. */
const LIKENESS = /\s*,?\s*(?:who )?(?:looks?|looking) (?:just |exactly )?like \p{Lu}\p{L}+(?: \p{Lu}[\p{L}-]+)*|\s*,?\s*(?:очень )?похож\p{L}* на \p{Lu}\p{L}+(?: \p{Lu}[\p{L}-]+)*/u;

// ---- 5. sentences and clauses ---------------------------------------------------------------------------------------
const sentencesOf = (t) => t.replace(/([.!?…])\s*(?=\n)/gu, '$1').split(/(?<=[.!?…]["»”]?)\s+(?=[\p{Lu}\d⟦⟪«"“—–-])|\n+|;\s+/u).map((s) => s.trim()).filter(Boolean);
const SHOT_MARK = /(?:^|[\s.;])(shot|scene|clip|шот|сцена|кадр|план)\s*№?\s*(\d{1,2})\s*(\([^)]{1,20}\))?\s*[:.)—–|-]\s*/giu;
const secondsIn = (t) => { const a = /(\d{1,2})(?:[.:]\d+)?\s*[-–—]\s*(\d{1,2})\s*(?:s|sec|с|сек)/iu.exec(t); if (a) return a[2] - a[1]; const b = /(\d{1,2})\s*(?:s|sec\p{L}*|с|сек\p{L}*)(?!\p{L})/iu.exec(t); return b ? Number(b[1]) : null; };

/** Text without points: a clause begins where a new verb begins, together with its subject. */
function looseClauses(text, lang, r) {
  const w = text.trim().split(/\s+/u), v = verbsOf(text, lang, true), out = []; let from = 0;
  const isAdj = (x) => (lang === 'ru' ? /(?:ый|ий|ой|ая|яя|ое|ее|ые|ие)$/iu.test(x) : NOT_SUBJECT.test(x) || /^(?:little|big|young|black|white|strange|tall|lonely|beautiful|huge|heavy|mysterious|another)$/iu.test(x));
  const prep = rx(lang === 'ru' ? 'в|на|к|ко|с|со|из|по|у|за|под|от|до|о|из-за|через' : 'in|on|at|to|from|of|with|by|behind|through|into|over|under|past');
  v.forEach((verb, n) => {
    if (n === 0) return;
    const prev = v[n - 1].at; let at = verb.at;
    const back = (x) => w[x] ?? '';
    const link = /^(?:и|and|then|потом|затем|вдруг|only|только|suddenly|но|but)$/iu;
    if (at - 1 > prev && /^(?:не|резко|медленно|тихо|slowly|suddenly)$/iu.test(back(at - 1))) at -= 1;
    const p = back(at - 1);
    if (at - 1 > prev && (r.person.test(p) || (lang === 'en' && r.animal.test(p)) || (/^(?:ней|нему|ним|них|ним)$/iu.test(p)))) { at -= 1; const own = /^(?:he|she|they|it|он|она|они)$/iu.test(p); while (!own && at - 1 > prev && ((isAdj(back(at - 1)) && !(lang === 'en' && /^(?:and|in|on|at|of|to|by|with|from|into)$/iu.test(back(at - 1)))) || (lang === 'ru' && prep.test(back(at - 1))))) at -= 1; }
    else if (at - 1 > prev && lang === 'ru' && /(?:а|я|о|е|ь|и|ы|[бвгджзклмнпрстфхцчшщ])$/iu.test(p) && !/(?:ой|ей|ом|ем|ами|ями|ах|ях|зади|перед|назад|вниз|вверх|домой)$/iu.test(p) && !prep.test(back(at - 2))) {
      let k = at - 1; while (k - 1 > prev && isAdj(back(k - 1))) k -= 1; if (!prep.test(back(k - 1)) && k - 1 > prev - 0) at = k; }
    else if (at - 1 > prev && lang === 'en' && (r.big.test(p) || r.small.test(p) || r.light.test(p) || r.animal.test(p) || /^(?:bed|room|music|phone|nobody)$/iu.test(p)) && !prep.test(back(at - 2))) { at -= 1; while (at - 1 > prev && isAdj(back(at - 1)) && !prep.test(back(at - 1))) at -= 1; }
    else if (at - 2 > prev && lang === 'ru' && prep.test(back(at - 2))) { let k = at - 2; if (/^(?:только|вдруг|там)$/iu.test(back(k - 1))) at = k; }
    while (at - 1 > prev && link.test(back(at - 1))) at -= 1;
    if (at > from) { out.push(w.slice(from, at).join(' ')); from = at; }
  });
  out.push(w.slice(from).join(' '));
  const opened = out.flatMap((c) => c.split(/\s+(?=(?:никого|ничего|вдруг|потом|затем|nobody|suddenly|then)(?!\p{L}))/iu)), glued = [];
  for (const c of opened) { const l = glued[glued.length - 1]; if (l !== undefined && !verbsOf(l, lang, true).length) glued[glued.length - 1] = `${l}, ${c}`; else glued.push(c); }
  if (glued.length > 1 && !verbsOf(glued[glued.length - 1], lang, true).length) { const x = glued.pop(); glued[glued.length - 1] += `, ${x}`; }
  out.length = 0; out.push(...glued);
  return out;
}

// ---- 6. people -------------------------------------------------------------------------------------------------------
const AGE = /(?:^|[^\p{N}])(\d{2})(?:-year-old| years? old| лет| год(?:а)?|$|[ ,])/u;
const commonStart = rx('a|an|the|in|on|at|inside|outside|his|her|he|she|it|they|then|suddenly|night|day|one|two|everyone|extreme|close|wide|medium|slow|camera|romantic|vertical|realistic|exterior|interior|warm|soft|only|now|when|while|as|on|он|она|они|в|на|по|к|у|и|вдруг|потом|затем|ночь|день|внутри|снаружи|крупно|его|её|ее|камера|лёгкий|невеста|жених|муж|жена|за|под|из|все|гости|женщина|мужчина|девушка|парень|старик|теперь|когда');
function nameAtEnd(piece) {
  const w = piece.trim().split(/\s+/u); let k = w.length;
  while (k > 0 && /^\p{Lu}\p{Ll}[\p{L}-]*$/u.test(w[k - 1]) && !(k === 1 && commonStart.test(w[0]))) k -= 1;
  return k < w.length ? { name: w.slice(k).join(' '), before: w.slice(0, k).join(' ') } : null;
}
function takePeople(sentence, lang, r, people) {
  const segs = sentence.split(/,\s+/u), kept = [];
  for (let i = 0; i < segs.length; i += 1) {
    const next = segs[i + 1] ?? '';
    const isLook = (s) => s && !(verbsOf(s, lang).some((v) => !(v.cls === 'STATE' && /^wearing|^одет/iu.test(v.word)) && v.form !== 'ing')) && (AGE.test(` ${s} `) || r.look.test(s) || /^wearing|^dressed|^одет/iu.test(s)) && !r.light.test(s.replace(/light (?:stubble|brown|blond\w*|grey|gray|blue)/giu, ''));
    const named = nameAtEnd(segs[i]), noun = !named && words(segs[i]).length <= 3 && (r.person.test(segs[i]) || (lang === 'en' && /^an? .*(?:man|woman|person)/iu.test(next))) && !verbsOf(segs[i], lang).length ? { name: segs[i], before: '' } : null;
    const who = named ?? noun;
    if (who && isLook(next) && (AGE.test(` ${next} `) || r.look.test(next))) {
      let k = i + 1; const look = []; while (k < segs.length && (isLook(segs[k]) || (AGE.test(` ${look.join(', ')} `) && !verbsOf(segs[k], lang).length && ['LOOK', 'OTHER'].includes(kindOf(segs[k], r))))) { look.push(segs[k].replace(/\.$/u, '')); k += 1; }
      const role = who.before && r.person.test(who.before) && words(who.before).length === 1 ? who.before.toLowerCase() : '';
      const p = person(who.name, [role, ...look].filter(Boolean).join(', '), lang, r), old = people.findIndex((x) => x.name === p.name); if (old >= 0) people[old] = p; else people.push(p);
      kept.push({ text: tidy(`${role ? '' : who.before} ${who.name}`), subject: k < segs.length && !verbsOf(segs[i], lang).length });
      i = k - 1; continue;
    }
    kept.push({ text: segs[i], subject: false });
  }
  // «Alex» + «wakes up in bed» are one clause again
  let out = ''; kept.forEach((s, i) => { out += i === 0 ? s.text : `${kept[i - 1].subject ? ' ' : ', '}${s.text}`; });
  return out;
}
function person(name, look, lang, r) {
  const first = name.replace(/^(?:the|a|an|his|her|their|my)\s+/iu, 'the ').split(' '); const isNoun = /^\p{Ll}/u.test(first[first.length - 1]);
  const role = !isNoun && first.length > 1 && r.person.test(first[0]) ? 1 : 0; if (role) look = `${first[0].toLowerCase()}, ${look}`; const short = isNoun ? first.join(' ') : first[role], low = short.toLowerCase();
  const isF = r.female.test(look) || r.female.test(name), isM = r.male.test(look) || r.male.test(name);
  const byName = lang === 'en' ? (EN.femaleNames.split(' ').includes(low) ? 'f' : 'm') : (/[ая]$/u.test(low) && !RU.maleNamesInA.split(' ').includes(low) ? 'f' : 'm');
  return { name: short, full: role ? first.slice(1).join(' ') : name, role: role ? first[0] : null, look, sex: isNoun ? (isF ? 'f' : isM ? 'm' : byName) : isF && !isM ? 'f' : isM && !isF ? 'm' : byName };
}
/** «a man in a black hat steps in»: the clothes belong to the person, the words stay in the action. */
function lookInside(sentence, lang, r, people) {
  const re = lang === 'en' ? /\b((?:an?|the|two|three)\s+)?([a-z]+)\s+(?:in|wearing)\s+((?:an?\s+)?(?:[a-z-]+\s+){0,3}[a-z]+)/giu : /()(\p{Ll}\p{L}+)\s+в\s+((?:\p{L}+\s+){0,2}\p{L}+)/giu;
  for (const m of sentence.matchAll(re)) {
    if (!r.person.test(m[2]) || /^(?:he|she|they|он|она|они|все)$/iu.test(m[2])) continue;
    const c = [...m[3].matchAll(new RegExp(r.clothes.source, 'giu'))].pop(); if (!c) continue;
    const look = m[3].slice(0, c.index + c[0].length).replace(/^an?\s+/iu, '').replace(/^/u, lang === 'ru' ? 'в ' : '');
    const name = lang === 'en' ? (/two|three/iu.test(m[1] ?? '') ? `${m[1].trim()} ${m[2]}` : `the ${m[2]}`) : m[2].toLowerCase();
    const old = people.find((p) => p.name.toLowerCase() === name.toLowerCase()); if (!old) people.push(person(name, look, lang, r)); else if (/^(?:an adult|взросл)/u.test(old.look) && !old.look.includes(look)) old.look += `, ${look}`;
  }
}

// ---- 7. moments ---------------------------------------------------------------------------------------------------------
const RANK = ['SPEECH', 'BODY', 'HAND', 'SEE', 'FACE', 'OBJECT', 'HEAR', 'SOUND', 'AMBIENT', 'STATE'];
const VEHICLE = { en: rx('car|sedan|taxi|cab|bus|train|limousine|truck|motorcycle|ship|boat|plane|electric car|sports car'), ru: rx('машина|такси|автобус|поезд|седан|автомобиль|лимузин|корабль|самолёт|самолет|мотоцикл|электромобиль|спортивная машина') };
const DRIVE = { en: /^(?:drive|ride)/iu, ru: /^(?:ед[её]т|едут|вед[её]т)/iu };
const MOTION = { en: /^(?:drive|brake|cross|speed|skid|drift|stop|approach|arrive|leave|race|turn|roll|pass)/iu, ru: /^(?:ед|тормоз|останавл|подъез|подьез|подез|мч|отъез|уез|приб|сверн|повора|несёт)/iu };
const TURN = { en: /look(?:s|ing)? (?:back|around|over)/iu, ru: /огляд|оборач|обернул/iu };

function momentOf(text, lang, r, src, names = new Set()) {
  const v = verbsOf(text, lang), w = words(text), head = w.slice(0, v[0]?.at ?? w.length).join(' ');
  const main = RANK.find((c) => v.some((x) => x.cls === c)) ?? 'STATE';
  const near = lang === 'en' ? head : w.slice(0, (v[0]?.at ?? 0) + 4).join(' ');
  const isPerson = lang === 'en' ? r.person.test(head) || r.animal.test(head) || words(head).some((x) => names.has(x)) : r.person.test(near) || r.animal.test(near) || w.slice(0, (v[0]?.at ?? 0) + 3).some((x) => names.has(x));
  const isVehicle = !isPerson && VEHICLE[lang].test(near) && !new RegExp(`(?:in|into|out of|from|to|в|из|к|на|от) (?:\\p{L}+ )?(?:${VEHICLE[lang].source})`, 'iu').test(near);
  let cls = main;
  if (isPerson && r.eyes.test(text)) cls = 'FACE';
  if (!isPerson && lang === 'ru' && /(?:стучат|звонят|кричат)(?!\p{L})/iu.test(text)) cls = 'SOUND';
  if (!isPerson && ['BODY', 'HAND', 'FACE'].includes(cls)) cls = 'OBJECT';
  return { text, names, src, verbs: v, cls, isPerson, isVehicle, not: r.verbsNot.test(text) && v.length === 1, line: null, speaker: null, manner: null, size: null, move: null, seconds: null, sounds: [], side: null };
}

const CHILD = new RegExp([
  '\\b(?:child(?:ren|hood)?|kids?|minors?|underage|(?:pre-?)?teen(?:s|ager?s?)?|toddlers?|infants?|bab(?:y|ies)|school-?\\s?(?:girls?|boys?|child\\w*)|boys?|(?:little|small|young|tiny)\\s+(?:\\w+\\s+){0,2}girls?|girls?\\s+(?:of|aged)\\s+(?:\\d|1[0-7]))\\b',
  '(?<!\\d)(?:\\d|1[0-7])[\\s-]*(?:years?|yrs?|y/?o)\\b(?![\\s-]*(?:ago|later|earlier))',
  '(?<!\\p{L})(?:реб[её]н|дет(?:и|ей|ям|ьми|ях|ск)|малыш|младен|школьни[кц]|подрост|девочк|мальчи[кш]|(?:маленьк|юн)\\p{L}*\\s+(?:\\p{L}+\\s+)?девушк)',
  '(?<!\\d)(?:\\d|1[0-7])[\\s-]*(?:лет|год|летн)(?!\\p{L}*\\s+(?:назад|спустя))',
].join('|'), 'iu');
export function splitPrompt(raw, options = {}) {
  const replaced = [], warnings = new Set(), note = (x) => { replaced.push(x); warnings.add(x.why); };
  const language = languageOf(raw), lang = language === 'en' ? 'en' : 'ru', r = R[lang];
  let text = (language === 'ru-latn' ? cyr(raw) : raw).normalize('NFC').replace(/[ \t\u00A0]+/gu, ' ').replace(/\r/gu, '').trim();
  text = text.replace(new RegExp(`^\\s*(?:${(lang === 'en' ? EN : RU).request})\\s+`, 'iu'), '');
  const neg = takeNegative(text); text = neg.text;
  const q = takeQuotes(text, lang, r); text = q.text;
  text = text.replace(LIKENESS, (w) => { note({ from: w.trim(), to: '', why: 'real-name' }); return ''; });
  text = replaceBrands(text, lang, note);
  // a child in the text is never made an adult: it stays as it is, with a warning, and the check of the server refuses it
  const child = CHILD.test(raw) || (language === 'ru-latn' && CHILD.test(text)); if (child) warnings.add('child');
  if (lang === 'en' && !child) text = text.replace(/\b(girl|guy)(s?)\b/giu, (x, a, b) => { const to = a.toLowerCase() === 'girl' ? (b ? 'women' : 'woman') : b ? 'men' : 'man'; note({ from: x, to: `adult ${to}`, why: 'age' }); return to; });
  text = text.replace(r.screenEvent, (w) => { const to = lang === 'en' ? 'the screen lights up with a new message' : 'экран загорается, пришло новое сообщение'; note({ from: w, to, why: 'screen-text' }); return `⟪${w}⟫`; });

  const phone = lang === 'en' ? /phone|screen/iu.test(text) : /телефон|смартфон|экран/iu.test(text);
  text = text.replace(lang === 'en' ? /((?:his|her|their) eyes),? reflected in (?:the )?glass/iu : /(?:его |е[её] )?глаз\p{L}*,? отраж[её]нн\p{L}* в стекле/iu, (x, eyes) => { const to = lang === 'en' ? (phone ? `${eyes}, the light of the phone screen is reflected in them` : `${eyes}, reflected in the window beside, seen from inside`) : phone ? 'глазам, в них отражается свет экрана телефона' : 'глазам, отражённым в окне рядом, снято изнутри'; note({ from: x, to, why: 'glass' }); return to; });
  const shared = { style: [], place: [], light: [], people: [], sound: [] };
  const addShared = (piece) => { const p = tidy(piece.replace(/[.]$/u, '')); if (!p || /^(?:inside|interior|exterior|outside|внутри|снаружи|интерьер|экстерьер)$/iu.test(p)) return; const k = kindOf(p, r); if (k === 'DROP') { neg.dropped = [...(neg.dropped ?? []), p]; return; } (k === 'STYLE' || k === 'OTHER' ? shared.style : k === 'LIGHT' ? shared.light : k === 'PLACE' ? shared.place : shared.style).push(p.replace(r.format, '').trim() || p); };

  // explicit shots
  let marks = [...text.matchAll(SHOT_MARK)];
  if (marks.length < 2) marks = [...text.matchAll(/(?:^|[\s.;])()(\d{1,2})\s*-?\s*(?:й|я|st|nd|rd|th)?\s*(?:кадр|сцена|шот|план|shot|scene)\s*(\([^)]{1,20}\))?\s*[:.)—–|-]\s*/giu)];
  if (marks.length < 2) { const list = [...text.matchAll(/(?:^|\s)()(\d{1,2})[.)]\s+()(?=\p{L})/gu)]; if (list.length >= 2 && list.every((m, i) => Number(m[2]) === i + 1)) marks = list; }
  const explicit = marks.length >= 2;
  let units = []; // {text, seconds?, fixed?}
  if (explicit) {
    units.push({ text: text.slice(0, marks[0].index).trim(), lead: true });
    marks.forEach((m, i) => { let body = text.slice(m.index + m[0].length, marks[i + 1]?.index ?? text.length).trim(); const label = /(?:^|\s)(?:style|стиль|mood|настроение|camera|камера|sound|звук)\s*:\s*/iu.exec(body); let tail = ''; if (i === marks.length - 1 && label) { tail = body.slice(label.index + label[0].length); body = body.slice(0, label.index); } if (i === marks.length - 1 && !tail) { const own = sentencesOf(body); while (own.length > 1 && !verbsOf(own[own.length - 1], lang).length && !r.person.test(own[own.length - 1])) tail = `${own.pop()} ${tail}`.trim(); body = own.join(' '); } units.push({ text: body.trim(), seconds: m[3] ? secondsIn(m[3]) : null, fixed: true }); if (tail) units.push({ text: tail, lead: true }); });
  } else units = sentencesOf(text).map((t) => ({ text: t.replace(/^(?:style|стиль)\s*:\s*/iu, '') }));

  // no points: divide at the verbs
  let loose = false; const lead = new RegExp(`^(?:(?:\\p{L}+(?:ый|ий|ая|ое)\\s+)?(?:${r.time.source}|${r.weather.source})\\s+)+`, 'iu');
  if (!explicit) units = units.flatMap((u) => { const n = verbsOf(u.text, lang).length; if (words(u.text).length < 12 || n < 3 || /[,—]/u.test(u.text)) return [u]; loose = true; let t = u.text; const styleG = new RegExp([r.style, r.quality, r.format].map((x) => x.source).join('|'), 'giu'); t = t.replace(lead, (x) => { x.trim().split(/\s+/u).forEach(addShared); return ''; }).replace(styleG, (x) => { addShared(x); return ' '; }).replace(/\s+/gu, ' '); const tail = new RegExp(`(?:\\s(?:${r.time.source}|warm|cold|soft|golden|gentle|dim|bright|neon|т[её]пл\\p{L}*|холодн\\p{L}*|мягк\\p{L}*|красив\\p{L}*|тускл\\p{L}*))*\\s(?:${r.light.source})\\s*$`, 'iu').exec(t); if (tail && !verbsOf(tail[0], lang).length) { shared.light.push(tail[0].trim()); t = t.slice(0, tail.index); } return looseClauses(t, lang, r).map((c) => ({ text: c.replace(/^(?:и|and)\s+/iu, ''), loose: true, linked: /^(?:и|and)\s/iu.test(c) })); });

  const adult = (name, look) => { if (!shared.people.some((p) => p.name === name)) shared.people.push(person(name, look, lang, r)); };
  if (lang === 'en') for (const x of replaced.filter((y) => y.why === 'age')) adult(`the ${x.to.slice(6)}`, `an ${x.to}`);
  else if (!child) for (const [g, to] of [['девушка', 'взрослая женщина'], ['парень', 'взрослый мужчина']]) if (rx(g).test(text) && !new RegExp(`(?:${g}|${cap(g)})(?:,? \\d\\d| \\p{Lu})`, 'u').test(text)) { adult(g, to); note({ from: g, to, why: 'age' }); }
  const names = new Set(); const learn = () => shared.people.forEach((p) => /^\p{Lu}/u.test(p.name) && names.add(p.name));
  for (const m of text.matchAll(/(?<=[\p{Ll},] )\p{Lu}\p{Ll}[\p{L}-]+/gu)) if (!r.open.test(m[0])) names.add(m[0]);
  const unsure = new Set(); if (loose) unsure.add('no-points');
  const moments = []; let side = null, container = null, containerText = '', facts = false, pending = { size: null, move: null, lead: [] };
  const last = () => moments[moments.length - 1];
  const callOf = (p) => new RegExp(`${B}(?:${[p.name.replace(/^the /u, ''), p.role].filter(Boolean).join('|')})`, 'iu');
  const personOf = (t) => shared.people.find((p) => callOf(p).test(t)) ?? null;
  let him = null, her = null; const remember = (t) => { for (const p of shared.people) if (callOf(p).test(t)) { if (/^(?:two|three)\s/iu.test(p.name)) continue; if (p.sex === 'f') her = p; else him = p; } };
  const pronoun = (t) => (/^(?:he|his|он|его)$/iu.test(t) ? him : /^(?:she|her|она|её|ее)$/iu.test(t) ? her : null);

  for (const u of units) for (const seg of u.text.split(/,\s+/u)) { // before anything else: what place is this
    if (container) break; const c = containerOf(seg, r); if (!c || r.past.test(u.text)) continue; const found = r.container.find(([k]) => k === c)[1].exec(seg), at = found.index;
    const within = (lang === 'en' ? /(?:^|\s)(?:in|inside|on|interior of|down|through|along|across)\s+(?:(?:an?|the|his|her)\s+)?(?:[\w-]+\s+){0,3}$/iu : /(?:^|\s)(?:в|во|внутри)\s+(?:\p{L}+\s+){0,2}$/iu).test(seg.slice(0, at)) && (lang === 'en' || /[еиуо]$/iu.test(found[0]));
    const foreign = (lang === 'en' ? /(?:of|to|from|for|near)\s+(?:\S+\s+){0,2}$/iu : /(?:от|из|к|для|о|об|возле)\s+(?:\S+\s+)?$/iu).test(seg.slice(0, at)) && !within;
    if (within || (!verbsOf(seg, lang).length && !u.loose && !foreign)) { container = c; containerText = seg; }
  }
  for (const u of units) {
    let t = u.text; if (!t) continue; const src = t;
    if ((!moments.length || u.lead) && r.outsideFact.test(t)) facts = true;
    const window = lang === 'en' ? /outside the windows?|behind the window|through the window/iu.test(t) : /за окн|за стеклом/iu.test(t); const only = r.weather.test(t) && !r.person.test(t);
    if (r.outsideFact.test(t) && (window || only) && container) facts = true;
    if (window && !r.person.test(t) && moments.length) { shared.place.push(tidy(t.replace(/[.]$/u, ''))); continue; }
    if (container === 'ship' && !side && !/cabin|submarine|кают|трюм|подводн/iu.test(text)) side = 'outside';
    if (r.outsideShot.test(t) && !r.insideWord.test(t) && !(only && container)) side = 'outside';
    if (r.insideWord.test(t.slice(0, 40)) && !/^\S+ (?:the|коробки|ящика)/iu.test(`${t.slice(0, 7) === 'Внутри ' ? t : ''}`)) side = 'inside';
    if (side === 'inside' && !container) container = moments.map((m) => containerOf(m.text, r)).find(Boolean) ?? null;
    if (r.past.test(t)) { warnings.add('past'); unsure.add('past'); }
    // size and move of the camera
    let size = null, move = null;
    for (const [k, re] of r.size) { const m = re.exec(t); if (m) { size = k; t = t.replace(re, ' ').replace(/^\s*(?:slow motion)?\s*(?:shot)?\s*(?:of|on|на|:|,|\.)\s*/iu, (x) => { if (/slow motion/iu.test(x)) shared.style.push('slow motion'); return ''; }).trim(); break; } }
    if (!size) { const m = /^(?:slow motion)\s+/iu.exec(t); if (m) shared.style.push('slow motion'); }
    const isCamera = /^(?:the )?camera|^камера|^(?:медленный )?наезд|^(?:slow )?(?:push|dolly|zoom|pan|tracking|orbit)/iu.test(t);
    for (const [k, re] of r.move) if (re.test(t)) { move = k; break; }
    if (isCamera) { // a sentence about the camera alone goes to the shot in which its target is seen
      const eyes = /eye|face|глаз|лиц/iu.test(t); if (!moments.length || eyes) pending = { size: size ?? pending.size, move: move ?? 'push', lead: [...pending.lead, t], src }; else { const m = last(); m.move = move ?? m.move; m.src += ` ${src}`; } continue; }
    t = takePeople(t, lang, r, shared.people); lookInside(t, lang, r, shared.people); remember(t); learn();
    let verbs = verbsOf(t, lang); if (!side && !container && !moments.length && r.strongInside.test(t) && !/park|парк/iu.test(t)) side = 'inside'; const base = side ?? (container ? 'inside' : 'outside');
    const quoted = /⟦(\d+)⟧/u.exec(t); const quote = quoted ? q.quotes[quoted[1] - 1] : null;
    // speech
    if (quote?.kind === 'LINE') {
      const rest = tidy(t.replace(quoted[0], ' ').replace(/^\s*[,.]?\s*[—–-]\s*/u, '')); const said = new RegExp(`(?:${SAY[lang]})`, 'iu').exec(rest);
      const who = personOf(rest) ?? words(rest).map(pronoun).find(Boolean) ?? null; const speaker = who?.name ?? null; const manner = r.adverbs.exec(rest)?.[0] ?? (/shout|yell|scream|крич|крикн/iu.test(said?.[0] ?? '') ? (lang === 'en' ? 'shouting' : 'кричит') : /whisper|ш[её]п/iu.test(said?.[0] ?? '') ? (lang === 'en' ? 'whispering' : 'шёпотом') : null);
      const other = verbsOf(rest, lang).filter((v) => v.cls !== 'SPEECH'), m = last();
      if (!other.length && m && !m.line && m.person === speaker && speaker && ['FACE', 'SEE', 'STATE'].includes(m.cls)) { m.line = quote.text; m.speaker = speaker; m.manner = manner; m.src += ` ${src}`; continue; }
      if (!other.length && m && !m.line && m.cls === 'OBJECT' && !m.isPerson && !m.isVehicle && m.side === base) { m.line = quote.text; m.speaker = speaker; m.manner = manner; m.src += ` ${src}`; continue; }
      const n = momentOf(other.length ? rest : '', lang, r, src, names); Object.assign(n, { cls: other.length ? n.cls : 'SPEECH', line: quote.text, speaker, person: speaker, manner, size, move, seconds: u.seconds ?? null, side: base });
      moments.push(n); continue;
    }
    if (quote?.kind === 'SCREEN') { const m = /(?:,\s*)?(?:the |his |her )?(?:\p{L}+\s+){0,2}⟦\d+⟧/u; const to = lang === 'en' ? 'the screen lights up with a new message' : 'экран загорается, пришло новое сообщение'; note({ from: `${/[^,]*⟦/u.exec(t)?.[0].replace('⟦', '').trim() ?? ''} "${quote.text}"`, to, why: 'screen-text', overlay: quote.text }); t = t.replace(/[^,.]*⟦\d+⟧/u, ` ${to}`).replace(/\s+/gu, ' ').trim(); }
    if (/⟪/u.test(t)) t = t.replace(/⟪[^⟫]*⟫/u, lang === 'en' ? 'The screen lights up with a new message' : 'Экран загорается, пришло новое сообщение');
    verbs = verbsOf(t, lang);
    const weatherOnly = verbs.length && verbs.every((v) => v.cls === 'WEATHER' || (/^(?:falls?|falling|pours?|pouring|moves?)$/iu.test(v.word))) && r.weather.test(t) && !r.person.test(t) && !r.big.test(t) && !r.small.test(t);
    const moodOnly = verbs.length && (verbs.every((v) => v.cls === 'MOOD') || /^(?:the )?(?:silence|tension|air|atmosphere|time|тишина|напряжение|атмосфера|время)/iu.test(t));
    if (moodOnly) { shared.style.push(tidy(t)); continue; }
    // verbless pieces at the start and at the end are the shared part
    const segs = t.replace(/[.!…]+$/u, '').split(/,\s+/u);
    const act = segs.map((s) => verbsOf(s, lang).some((v) => v.form !== 'ing') || (verbsOf(s, lang).length > 0 && !/^(?:wearing|dressed)/iu.test(s) && !weatherOnly && (r.person.test(s) || r.animal.test(s) || size !== null || /\p{Lu}\p{Ll}+/u.test(s.slice(1)))));
    if (!act.some(Boolean) || weatherOnly) {
      if (size && !weatherOnly && (r.person.test(t) || r.small.test(t) || r.big.test(t) || u.fixed)) { const m = momentOf(t, lang, r, src, names); Object.assign(m, { fixed: !!u.fixed, cls: 'STATE', size, move, side: base, seconds: u.seconds ?? null, person: null }); moments.push(m); continue; }
      if (u.fixed) { const m = momentOf(t, lang, r, src, names); Object.assign(m, { fixed: true, size, move, side: base, seconds: u.seconds ?? null }); moments.push(m); continue; }
      if (!weatherOnly && moments.length && segs.every((x) => kindOf(x, r) === 'OTHER') && words(t).length >= 3) { const m = momentOf(t, lang, r, src, names); Object.assign(m, { cls: 'STATE', side: base, unsure: true }); join(moments, m, lang, r); unsure.add('verb'); continue; }
      for (const s of segs) { const n = nameAtEnd(s); if (n && shared.people.some((p) => p.full === n.name)) { if (n.before) addShared(n.before); } else addShared(s); }
      if (pending.src && moments.length) { /* kept for the next */ } continue;
    }
    const first = act.indexOf(true), lastAct = act.lastIndexOf(true);
    if (!u.fixed && !u.loose) { for (const s of segs.slice(0, first)) if (kindOf(s, r) !== 'OTHER' || !shared.people.length) { if (!/^(?:he|she|они|он|она)$/iu.test(s)) addShared(s); }
      const tail = segs.slice(lastAct + 1); const own = tail.filter((s) => kindOf(s, r) === 'OTHER' || (/\b(?:her|his|the cold air)\b/iu.test(s) && kindOf(s, r) !== 'STYLE')); tail.filter((s) => !own.includes(s)).forEach(addShared); t = [...segs.slice(first, lastAct + 1), ...own].join(', '); } else { if (!moments.length) segs.slice(0, first).filter((x) => kindOf(x, r) === 'PLACE').forEach(addShared); t = segs.join(', '); }
    if (/^(?:он|она|he|she)$/iu.test(segs[0])) t = segs.join(', ');
    // three and more actions in one sentence
    const pieces = !u.fixed && !u.loose && verbsOf(t, lang).length >= 3 ? cutLong(t, lang) : [t];
    for (const piece of pieces) {
      const m = momentOf(piece, lang, r, pieces.length === 1 ? src : piece, names); m.seconds = u.seconds ?? null; m.size = size; m.move = move; m.fixed = !!u.fixed; m.loose = !!u.loose; m.linked = !!u.linked; m.seq = r.seq.test(piece.slice(0, 16));
      const p0 = personOf(words(piece).slice(0, (m.verbs[0]?.at ?? 0) + 4).join(' ')); m.person = p0?.name ?? pronoun(words(piece)[0] ?? '')?.name ?? (m.isPerson ? null : null);
      // where the camera is
      if (m.isVehicle && m.verbs.some((x) => MOTION[lang].test(x.word)) && !(u.fixed && m.verbs.length > 1)) m.side = 'outside';
      else if (m.verbs.some((x) => DRIVE[lang].test(x.word)) && /through|along|across|down the|по |через/iu.test(piece)) { m.side = 'outside'; if (!container) container = 'car'; side = 'inside'; }
      else if (u.fixed && !side && r.open.test(piece) && !r.insideClue.test(piece) && !moments.length) m.side = 'outside';
      else m.side = side ?? (container ? 'inside' : 'outside');
      if (/заход|вход|enters|steps into/iu.test(piece) && containerOf(piece, r)) { side = 'inside'; m.side = 'inside'; }
      if (u.fixed && size === 'wide' && !r.insideWord.test(piece)) m.side = 'outside';
      if (/stairs|лестниц|в автобус|in the bus|внутри/iu.test(piece) && !m.isVehicle) { m.side = 'inside'; side = 'inside'; }
      if (pending.lead.length) { m.move ??= pending.move; m.size ??= /eye|face|глаз|лиц/iu.test(pending.lead.join(' ')) ? 'close' : pending.size; m.src = `${pending.src} ${m.src}`; m.lead = pending.lead; pending = { size: null, move: null, lead: [] }; }
      join(moments, m, lang, r);
    }
  }
  if (pending.lead.length && last()) last().move ??= pending.move;
  return finish({ raw, story: text.replace(/[⟪⟫]/gu, ''), quotes: q.quotes, unsure, language, lang, r, explicit, loose, moments, shared, container, containerText, facts, negative: { ...negativeWords(neg.list), extra: neg.dropped ?? [] }, replaced, warnings, note, options });
}

/** «She opens the door, steps inside, sees the body and screams»: at most two actions in one shot. */
function cutLong(t, lang) {
  const parts = t.split(lang === 'en' ? /,\s+(?:and\s+|then\s+)?|\s+and then\s+|\s+then\s+|\s+and\s+/iu : /,\s+(?:и\s+|а\s+|потом\s+|затем\s+)?|\s+потом\s+|\s+затем\s+|\s+и\s+/iu).filter(Boolean);
  const acts = []; for (const p of parts) if (verbsOf(p, lang).length || !acts.length) acts.push(p); else acts[acts.length - 1] += `, ${p}`;
  const out = []; let n = 0;
  for (const a of acts) { const v0 = verbsOf(a, lang)[0], v = v0 && R[lang].eyes.test(a) ? { ...v0, cls: 'FACE' } : v0; const before = out.length ? verbsOf(out[out.length - 1], lang) : [], reveal = v?.cls === 'SEE' && before.length === 1 && /^(?:open|lift|turn|pull|откры|подним|оборач|повора)/iu.test(before[0].word); const react = v?.cls === 'FACE' && before.some((x) => x.cls === 'SEE'); const own = n >= 1 && /^(?:he|she|they|он|она|они)\s/iu.test(a) && !verbsOf(a, lang).some((x) => x.cls === 'SEE'); const fresh = !out.length || own || (n >= 2 && !react) || (v?.cls === 'SEE' && !reveal); if (fresh) { out.push(a); n = 1; } else { out[out.length - 1] += lang === 'en' ? ` and ${a}` : ` и ${a}`; n += react ? 0 : 1; } }
  return out;
}

/** Puts the moment into the last shot when both are one visible event, otherwise it starts a shot of its own. */
function join(list, m, lang, r) {
  const p = list[list.length - 1];
  const glue = (why) => { p.text = tidy(p.text ? `${p.text.replace(/[.]$/u, '')}${why === 'opening' ? '; ' : ', '}${m.text.replace(/^\p{Lu}(?=\p{Ll}*)/u, (x) => (m.names.has(m.text.split(' ')[0]) ? x : x.toLowerCase()))}` : m.text); p.src += ` ${m.src}`; p.verbs = [...p.verbs, ...m.verbs]; p.move ??= m.move; };
  if (!p || m.fixed || p.fixed || p.line) { list.push(m); return; }
  const sameSide = p.side === m.side || p.cls === 'STATE' && p.size === 'detail';
  const n = p.verbs.filter((v) => !['STATE', 'HEAR', 'SOUND', 'AMBIENT'].includes(v.cls)).length;
  if (['STATE', 'AMBIENT'].includes(p.cls) && !p.opened && sameSide && !m.size && m.cls !== 'SPEECH') { const size = p.size; glue('opening'); Object.assign(p, { cls: m.cls, isPerson: m.isPerson, isVehicle: m.isVehicle, person: m.person ?? p.person, opened: true, side: m.side, size, not: m.not }); return; }
  if (['SOUND', 'AMBIENT'].includes(m.cls) && !m.isPerson && sameSide) { glue(); if (m.cls === 'SOUND') p.sounds.push(m.text); return; }
  if (p.cls === 'OBJECT' && m.cls === 'OBJECT' && !p.isPerson && !m.isPerson && !m.size && sameSide && words(p.text).length <= 3 && words(m.text).length <= 3) { glue(); return; }
  if (m.cls === 'HEAR' && sameSide && n <= 1) { glue(); p.sounds.push(m.text); return; }
  if (m.cls === 'STATE' && !m.size && sameSide && n >= 1 && m.isPerson && !m.loose && !['FACE', 'SEE'].includes(p.cls)) { glue(); p.two = true; p.person = null; return; }
  if (m.loose && m.linked && sameSide && n <= 1 && m.cls !== 'SEE') { glue(); if (m.cls === 'HAND') p.cls = 'HAND'; return; }
  if (m.loose && sameSide) {
    if (TURN[lang].test(m.text) && p.verbs.length === 1) { glue(); return; }
    if (m.cls === 'SEE' && p.cls === 'OBJECT' && p.verbs.length === 1) { glue(); p.cls = 'SEE'; return; }
    if (p.cls === 'STATE' && p.opened === undefined) { glue('opening'); p.cls = m.cls; return; }
  }
  list.push(m);
}

// ---- 8. size, length, camera, joins ------------------------------------------------------------------------------------------
export const CAMERA = {
  'car.outside': ['the camera is outside, low above the road, a few metres from the {car}', 'камера снаружи, низко над дорогой, в нескольких метрах'],
  'car.front_passenger': ['the camera is inside the car, on the front passenger seat, turned back to {who} on the back seat', 'камера в салоне, на переднем пассажирском сиденье, смотрит назад, герой на заднем сиденье'],
  'car.driver': ['the camera is inside the car, on the front passenger seat, turned to the driver', 'камера в салоне, на переднем пассажирском сиденье, смотрит на водителя'],
  'car.seat': ['the camera is inside the car, close above the seat', 'камера в салоне, вплотную над сиденьем'],
  'ride.outside': ['the camera is outside, far enough to show the whole {car}', 'камера снаружи, виден весь {car}'],
  'ride.inside': ['the camera is inside the {car}, in the aisle, turned to {who}', 'камера внутри, в проходе, смотрит на {who}'],
  'building.outside': ['the camera is outside, across from the building, all of it in the frame', 'камера снаружи, напротив, здание целиком'],
  'house.outside': ['the camera is outside, at a distance, the whole house in the frame', 'камера снаружи, в стороне, дом целиком'],
  'room.wide': ['the camera is inside, at the far wall, the whole room in the frame', 'камера внутри, у дальней стены, видно всё помещение'],
  'room.eye': ['the camera is inside, two steps from {who}, at eye level', 'камера внутри, в двух шагах от героя, на уровне глаз'],
  'room.two': ['the camera is inside, at the side, both of them in the frame', 'камера внутри, сбоку, оба в кадре'],
  'room.face': ['the camera is inside, in front of {who}, at eye level, an arm’s length away', 'камера внутри, перед лицом, на расстоянии руки'],
  'room.table': ['the camera is inside, close above the {thing}', 'камера внутри, вплотную к предмету'],
  'open.wide': ['the camera is outside, at a distance, the whole place in the frame', 'камера снаружи, в стороне, видно всё место'],
  'open.eye': ['the camera is outside, a few steps from {who}, at eye level', 'камера снаружи, в нескольких шагах, на уровне глаз'],
  'open.follow': ['the camera is outside, in front of {who}, and moves back at the same pace', 'камера снаружи, перед героем, отходит с его скоростью'],
  'open.face': ['the camera is outside, in front of {who}, at eye level, an arm’s length away', 'камера снаружи, перед лицом, на расстоянии руки'],
  'open.detail': ['the camera is outside, close to the {thing}', 'камера снаружи, вплотную к предмету'],
};
const WIDE_WHO = { en: rx('crowd|everyone|people|guests'), ru: rx('гости|толпа|люди|все|пассажиры') };
const LEAVES = { en: /walks? (?:away|out|to the door)|runs? out|leaves/iu, ru: /уход|выбега|убега|уезжа/iu };
const CHANGE = { en: /change|turns? pale|from .+ to |tears/iu, ru: /меня|бледне|от .+ к |сл[её]з/iu };

function sizeOf(m, i, ctx) {
  const { lang, r } = ctx, t = m.text;
  if (m.size === 'close' && !m.isPerson && (r.small.test(t) || r.big.test(t))) return 'detail';
  if (m.size === 'close' && /\b(?:hands?|fingers?)\b|(?<!\p{L})(?:рук[иа]|пальцы)/iu.test(t) && !/lead/u.test(t) && !m.lead) return 'detail';
  if (m.size) return m.size;
  if (m.cls === 'SPEECH') return 'close';
  if (WIDE_WHO[lang].test(t) && m.cls !== 'HAND') return 'wide';
  if (ctx.moments.length === 1 && r.person.test(t)) return 'medium';
  if (TURN[lang].test(t) && m.verbs.length <= 1) return 'close';
  if (m.isVehicle || (m.side === 'outside' && (DRIVE[lang].test(m.verbs[0]?.word ?? '')))) return 'wide';
  if (m.two) return 'medium';
  if (['FACE', 'SEE'].includes(m.cls) || (m.not && m.cls === 'HAND')) return m.verbs.some((v) => v.cls === 'STATE') ? 'medium' : 'close';
  if (m.cls === 'HAND') return r.small.test(t) && i > 0 && !m.verbs.some((v) => v.cls === 'BODY') && !LEAVES[lang].test(t) ? (m.verbs.length > 1 && !m.verbs.slice(1).some((v) => ['FACE', 'SEE'].includes(v.cls)) ? 'medium' : 'detail') : 'medium';
  if (m.cls === 'BODY') return LEAVES[lang].test(t) || (i === 0 && m.side === 'outside') ? 'wide' : 'medium';
  if (m.cls === 'OBJECT' || m.cls === 'STATE') return r.small.test(t) && !r.big.test(t) ? 'detail' : m.isPerson || (m.cls === 'OBJECT' && (r.person.test(t) || /(?<!\p{L})(?:her|him|ней|ним|неё|него)(?!\p{L})/iu.test(t))) ? 'medium' : 'wide';
  return 'medium';
}
const seconds = (m, size, one, lang, first) => {
  if (m.seconds) return Math.min(5, Math.max(2, m.seconds));
  if (one) return 5;
  const acts = m.verbs.filter((v) => !['STATE', 'SOUND', 'AMBIENT'].includes(v.cls)).length;
  let s = acts >= 2 || (m.opened && size !== 'detail') || m.two ? 4 : 3;
  if (acts <= 1 && words(m.text).length <= 3 && !m.line) s = WIDE_WHO[lang].test(m.text) ? 2 : 3;
  if (first && size !== 'detail') s = 4;
  if (m.move && CHANGE[lang].test(m.text)) s = 5;
  if (m.line) s = Math.min(5, Math.max(acts >= 2 ? 5 : s, Math.ceil(words(m.line).length / 2.3 + 1)));
  return s;
};
function cameraOf(m, size, ctx) {
  const c = ctx.container, car = c === 'car', ride = ['bus', 'train', 'plane', 'ship'].includes(c);
  if (m.side === 'outside') {
    if (m.isVehicle || DRIVE[ctx.lang].test(m.verbs[0]?.word ?? '')) return car || !ride ? 'car.outside' : 'ride.outside';
    return size === 'wide' ? 'open.wide' : size === 'detail' ? 'open.detail' : size === 'close' ? 'open.face' : m.cls === 'BODY' ? 'open.follow' : 'open.eye';
  }
  if (car) return size === 'detail' && /seat|сидень/iu.test(m.text) ? 'car.seat' : ctx.drives ? 'car.driver' : 'car.front_passenger';
  if (ride) return size === 'detail' ? 'room.table' : 'ride.inside';
  return size === 'wide' ? 'room.wide' : size === 'detail' ? 'room.table' : size === 'close' ? 'room.face' : m.two ? 'room.two' : 'room.eye';
}
const COLOUR = [['ч[её]рн', 'Чёрная'], ['бел', 'Белая'], ['красн', 'Красная'], ['сер(?!д)', 'Серая'], ['син', 'Синяя'], ['ж[её]лт', 'Жёлтая'], ['серебрист', 'Серебристая']];
/** The outside as the author has named it, with his weather and time of day. */
function outsideShot(kind, ctx) {
  const { lang, r, shared, container, containerText } = ctx, all = [...shared.place, ...shared.light].join(', ');
  const isDark = lang === 'en' ? /night|midnight|dark|evening|dusk|2 am/iu.test(all) : /ноч|полноч|вечер|т[её]мн|сумерк|гроза/iu.test(all);
  const isWet = lang === 'en' ? /rain|storm|wet/iu.test(all) : /дожд|ливень|гроз|мокр/iu.test(all);
  const weather = shared.place.filter((p) => r.weather.test(p) && p !== tidy(containerText.replace(/[.]$/u, ''))).map((p) => p.replace(/^[^,]*/u, (x) => x.toLowerCase() === x || /^\p{Lu}\p{Lu}/u.test(x) ? x : x[0].toLowerCase() + x.slice(1)));
  let what;
  if (lang === 'en') { const re = r.container.find(([k]) => k === container)[1], m = new RegExp(`(?<![\\w-])((?:(?!(?:in|on|of|inside|the|an?)\\s)[\\w-]+\\s+){0,3}(?:${re.source}).*)$`, 'iu').exec(containerText.replace(/[.]$/u, '')); what = `The ${(m?.[1] ?? container).trim()}`; }
  else { const own = tidy(containerText.replace(/[.]$/u, '')); const isRoom = /^(?:\p{L}+\s+)?(?:кухн|кабинет|спальн|комнат|коридор|лифт|зал|квартир|офис|подъезд)/iu.test(own); const colour = COLOUR.find(([c]) => new RegExp(c, 'iu').test(own))?.[1];
    what = kind === 'car' ? `${colour ? `${colour} машина` : 'Машина'}` : /^(?:в|во|внутри)\s/iu.test(own) || isRoom ? { ride: { bus: 'Автобус', train: 'Поезд', plane: 'Самолёт', ship: 'Корабль' }[container], house: 'Дом', building: 'Здание' }[kind] : cap(own); }
  const does = lang === 'en' ? { car: ` rolls slowly along the ${isWet ? 'wet ' : ''}street${isDark ? ', street lights slide over its roof' : ''}; its windows are dark`, ride: `, seen whole from outside${isDark ? ', its windows glow' : ''}`, house: `, seen from outside${isDark ? ', one window glows' : ''}`, building: `, seen from outside${isDark ? ', one window glows' : ''}` }[kind]
    : { car: ` медленно едет по ${isWet ? 'мокрой ' : ''}улице${isDark ? ', свет фонарей скользит по крыше' : ''}; стёкла тёмные`, ride: `, целиком, снаружи${isDark ? ', окна светятся' : ''}`, house: `, снаружи${isDark ? ', светится одно окно' : ''}`, building: `, снаружи${isDark ? ', светится одно окно' : ''}` }[kind];
  return [what + does, ...weather].join('; ');
}
function finish(ctx) {
  const { moments, shared, lang, r, explicit, container } = ctx;
  ctx.drives = moments.some((m) => m.isPerson && (lang === 'en' ? /(?<!\p{L})driv(?:es|ing)(?!\p{L})/iu : /вед[её]т (?:\p{L}+ )?(?:машин|авто)|за рул[её]м/iu).test(m.text));
  // a place nobody has named: the camera gets no «outside» and no «inside»
  ctx.known = !!container || moments.some((m) => m.side === 'inside') || [ctx.story, ...shared.place].some((x) => r.open.test(x) || r.weather.test(x.replace(/steam|smoke|dust|(?<!\p{L})(?:дым|пар|пыль)(?!\p{L})/giu, '')));
  if (!moments.length) { const m = momentOf(ctx.raw, lang, r, ctx.raw); m.side = 'outside'; m.none = true; moments.push(m); ctx.warnings.add('no-action'); }
  if (moments.length > 1 && moments[moments.length - 1].cls === 'STATE' && moments[moments.length - 1].verbs.length === 0 && !explicit) { const x = moments.pop(); shared.style.push(x.text); }
  const one = moments.length === 1;
  const shots = moments.map((m, i) => { const size = sizeOf(m, i, ctx); return { m, seconds: seconds(m, size, one, lang, i === 0), size, side: m.side, at: cameraOf(m, size, ctx), move: m.move, moveWords: m.lead?.join(' ') ?? null, action: cap(tidy(m.text)), line: m.line, speaker: m.speaker, manner: m.manner, sounds: m.sounds, addedBy: 'author', src: m.src, person: m.person }; });
  const first = shots[0]; let offer = null;
  if (container && first.side === 'inside' && !shots.some((s) => s.side === 'outside' && shots.indexOf(s) === 0)) {
    const kind = container === 'car' ? 'car' : ['bus', 'train', 'plane', 'ship'].includes(container) ? 'ride' : container === 'house' ? 'house' : 'building';
    if (ctx.facts && !one && !explicit) {
            shots.unshift({ m: null, seconds: 3, size: 'wide', side: 'outside', at: kind === 'car' ? 'car.outside' : kind === 'ride' ? 'ride.outside' : kind === 'house' ? 'house.outside' : 'building.outside', move: null, action: outsideShot(kind, ctx), line: null, speaker: null, manner: null, sounds: [], addedBy: 'studio', src: null, person: null });
    } else offer = 'outside';
  }
  // joins
  const who = (x) => (x.m ? x.person ?? (x.m.isPerson ? (/^(?:he|she|они|он|она|they)/iu.exec(x.action)?.[0].toLowerCase() ?? 'someone') : null) : null);
  shots.forEach((s, i) => { const p = shots[i - 1]; if (!p) { s.join = null; return; }
    const a = who(p), b = who(s), event = s.m.cls === 'OBJECT' && !s.m.isPerson && r.big.test(s.action);
    s.join = p.side !== s.side || (event && s.m.seq) ? 'sound' : a !== null && a === b && !(p.line && s.line) ? 'movement' : p.m.cls === 'OBJECT' && s.m.cls === 'OBJECT' ? 'movement' : a === null && s.m.verbs.some((v) => v.cls === 'HAND') ? 'movement' : 'look'; });
  // total 5..45
  for (const s of shots) if (s.m && s.person && s.action) s.action = lang === 'en' ? s.action.replace(/^(?:He|She)(?= )/u, cap(s.person)).replace(/^(?:His|Her)(?= (\p{L}+))/u, (x, next) => (r.person.test(next) ? x : `${cap(s.person)}’s`)) : s.action.replace(/^(?:Он|Она)(?= )/u, cap(s.person));
  shots.forEach((s, i) => { if (!s.m || !s.action || r.person.test(words(s.action).slice(1, 4).join(' ')) || s.m.verbs[0]?.at !== 0 || !['s'].includes(s.m.verbs[0].form) || !i) return; const p = shots[i - 1]; if (!p.m) return; const inIt = [...p.action.matchAll(new RegExp(`${r.person.source}|${r.animal.source}`, 'giu'))].map((x) => x[0]).pop(); const sub = p.person ?? inIt; if (sub) { s.action = `${cap(sub)} ${s.action[0].toLowerCase()}${s.action.slice(1)}`; s.person ??= p.person; } });
  for (const s of shots) if (s.m?.not) s.action = lang === 'en' ? s.action.replace(/(?:does not|doesn['’]t|do not|don['’]t) move/iu, 'stays completely still') : /не (?:двига|шевел)/iu.test(s.action) ? s.action.replace(/не (?:двига\p{L}*|шевел\p{L}*)/iu, 'замирает') : s.action.replace(/(не \p{L}+(?:\s\p{L}+)?)/iu, '$1, замерев');
  const total = () => shots.reduce((a, s) => a + s.seconds, 0);
  while (total() < 5) shots.reduce((a, s) => (s.seconds < a.seconds ? s : a)).seconds += 1;
  for (const min of [4, 3, 2]) while (total() > 45 && shots.some((s) => s.seconds > min)) shots.filter((s) => s.seconds > min).sort((a, b) => b.seconds - a.seconds)[0].seconds -= 1;
  if (total() > 45) ctx.warnings.add('too-long');
  // names
  for (const p of shared.people) if (/^\p{Lu}\p{Ll}+ \p{Lu}/u.test(p.full)) ctx.note({ from: p.full, to: p.name, why: 'real-name' });
  const kept = words([...shared.style, ...shared.place, ...shared.light, ...shared.people.flatMap((p) => [p.full, p.look, p.role ?? '']), ...shots.flatMap((x) => [x.src ?? '', x.line ?? '', x.moveWords ?? '']), ...ctx.replaced.map((x) => x.from), ...ctx.negative.extra].join(' ').toLowerCase()), bag = new Set(kept);
  const lost = uniq(words(ctx.story.toLowerCase())).filter((x) => x.length > 3 && !/^⟦/u.test(x) && !bag.has(x));
  if (lost.length > 2) ctx.unsure.add('lost-words');
  // an event that landed among the words of style, or a camera that became a shot
  const told = shots.map((x) => x.src ?? '').join(' ').replace(/[⟪⟫]/gu, ''), abstract = lang === 'en' ? /^(?:the )?(?:silence|tension|air|atmosphere|time|mood)/iu : /^(?:тишина|напряжение|атмосфера|время)/iu;
  if (!explicit && !ctx.loose) for (const x of sentencesOf(ctx.story)) { const v = verbsOf(x, lang).filter((y) => y.form !== 'ing' && y.base !== 'be' && y.cls !== 'WEATHER'); if (v.length && !told.includes(x) && !abstract.test(x) && !/^(?:the )?camera|^камера/iu.test(x) && !(r.weather.test(x) && !r.person.test(x)) && !/⟦/u.test(x)) ctx.unsure.add('event-in-style'); }
  if (shots.some((x) => /^(?:the )?camera|^камера/iu.test(x.action))) ctx.unsure.add('camera-shot');
  if (shots.some((x) => x.line && !x.speaker)) ctx.warnings.add('who-speaks');
  if (shots.some((x) => x.m && !x.line && !x.m.verbs.length && !x.m.fixed)) ctx.unsure.add('verb');
  if (ctx.warnings.has('no-action')) ctx.unsure.add('no-action');
  return { story: tidy(ctx.story.replace(/⟦(\d+)⟧/gu, (_, n) => `«${ctx.quotes[n - 1].text}»`)), placeKnown: ctx.known, sure: ctx.unsure.size === 0, unsure: [...ctx.unsure], lost, container, language: ctx.language, explicit, loose: ctx.loose, shared: { style: uniq(shared.style), place: uniq(shared.place), light: uniq(shared.light), people: shared.people }, shots: shots.map(({ m, ...s }, i) => ({ n: i + 1, ...s })), totalSeconds: total(), addedByStudio: shots.flatMap((s, i) => (s.addedBy === 'studio' ? [i + 1] : [])), offer, negative: ctx.negative, replaced: ctx.replaced, warnings: [...ctx.warnings] };
}

// ---- 9. one prompt out of the shots ---------------------------------------------------------------------------------------------
const low = (t) => (/^\p{Lu}\p{Ll}/u.test(t) ? t[0].toLowerCase() + t.slice(1) : t);
const clock = (n) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
/** Where strangers belong in the picture: no «No other people» there. */
const BUSY = /crowd|people|guests|everyone|passengers|market|station|airport|party|wedding|club|restaurant|caf[eé]|(?<!\p{L})bar(?!\p{L})|street|толп|люд|гост|(?<!\p{L})все(?!\p{L})|пассажир|рын|вокзал|аэропорт|свадьб|клуб|ресторан|кафе|(?<!\p{L})баре?(?!\p{L})|улиц/iu;
const MOVE = { push: 'slow push-in', pull: 'slow pull-back', pan: 'slow pan', tilt: 'slow tilt', follow: 'the camera follows', orbit: 'slow orbit', still: 'locked camera' };
const SIZE = { wide: 'wide shot', medium: 'medium shot', close: 'close-up', detail: 'extreme close-up' };
const ROOF = { rain: /(?<!\p{L})(?:heavy )?(?:rain|rainy|storm|дожд|ливень|гроз)/iu, snow: /(?<!\p{L})(?:snow|снег)/iu, wind: /(?<!\p{L})(?:wind(?!ow)|fog|ветер|туман)/iu };
export function soundOf(shot, plan, i) {
  const inside = shot.side === 'inside', music = /music|музык/iu, stops = /stops? the music|music stops|музыка (?:обрыва|стиха|смолка)/iu;
  const bed = Object.keys(ROOF).find((k) => ROOF[k].test([...plan.shared.place, ...plan.shared.style, plan.shots[0].action].join(' ')));
  const quiet = plan.shots.slice(0, i).some((x) => stops.test(x.action)), played = plan.shots.some((x) => music.test(x.action));
  const base = played && stops.test(shot.action) ? 'the music stops at once' : played && quiet ? 'silence after the music' : played ? `music of the place${inside ? '' : ', muffled behind the door'}`
    : bed === 'rain' || bed === 'wind' ? `${bed}${inside ? (plan.container === 'car' ? ', muffled by the roof of the car' : ', muffled by the walls') : ''}` : inside ? (plan.container === 'car' ? 'the engine heard from inside the car' : 'quiet sound of the room') : 'natural sound of the place';
  const own = SOUNDS.filter(([is]) => new RegExp(`(?<!\\p{L})(?:${is})(?![a-z])`, 'iu').test(shot.action)).slice(0, 2).map(([, x]) => x);
  return [base, ...(shot.line ? ['the voice close and clear'] : own)].join(', ');
}
export function composePrompt(plan, { pictures = [], force = false } = {}) {
  const { shared, shots } = plan, end = (t) => (/[.!?…]$/u.test(t) ? t : `${t}.`), ru = plan.language !== 'en', multi = shots.length > 1;
  const who = shared.people.map((p) => { const n = pictures.findIndex((x) => x === p.name); return n >= 0 ? `${cap(p.name)} is the person in Image ${n + 1}, identical face, hair and clothes.` : `${cap(p.name)}: ${end(p.look)}`; });
  const both = shots.some((s) => s.side === 'inside') && shots.some((s) => s.side === 'outside'), everything = [plan.story, ...shared.place].join(' ');
  const out = [`A live-action film scene, ${multi ? `${shots.length} shots with hard cuts` : 'one continuous shot, no cuts'}.`, '', 'OVERALL SETUP'];
  if (shared.place.length) out.push(`Place and time: ${end(shared.place.map((x) => (both ? low(x).replace(/^inside (?=an? |the )/u, '') : low(x))).join(', '))}`);
  if (who.length) out.push(`People: ${who.join(' ')}`);
  if (shared.light.length) out.push(`Light: ${end(shared.light.map(low).join(', '))}`);
  if (shared.style.length) out.push(`Look: ${end(shared.style.map((x) => low(x.replace(/[.]$/u, ''))).join(', '))}`);
  if (plan.negative.positive.length) out.push(`Always: ${end(plan.negative.positive.join(', '))}`);
  if (multi) out.push('Same people, same clothes, same light and same weather in every shot. Cuts only at the times given below.');
  const short = uniq(['No on-screen text, no subtitles', ...plan.negative.short, ...(/music|музык/iu.test(plan.shots.map((s) => s.action).join(' ')) ? [] : ['No music']), ...((shared.people.length || shots.some((s) => s.person)) && plan.sure && !BUSY.test(everything) ? ['No other people'] : [])]);
  out.push(end(short.join('. ')), '');
  if (!plan.sure && !plan.explicit && !force) {
    const own = shots.filter((s) => s.addedBy === 'author'), opening = shots[0].addedBy === 'studio' ? shots[0] : null;
    if (opening) out.push(`Shot 1 (0:00–${clock(opening.seconds)}): Wide shot, ${CAMERA[opening.at][0].replace('{car}', plan.container)}. ${end(opening.action)} No people in this shot.`);
    out.push(`${opening ? 'After it' : 'From 0:00'} until ${clock(plan.totalSeconds)} film this story in its own order, every event in a shot of its own, 2 to 5 seconds each, with hard cuts${own[0].side === 'inside' ? ', the camera always inside' : ''}:`, plan.story);
    return out.join('\n');
  }
  let at = 0;
  shots.forEach((s, i) => {
    const from = clock(at), to = clock(at += s.seconds), p = shots[i - 1]; const name = s.person ?? (ru ? 'the person' : 'the person'); const kind = { bus: 'bus', train: 'train', plane: 'plane', ship: 'ship' }[plan.container] ?? 'car';
    const place = (plan.placeKnown ? CAMERA[s.at][0] : CAMERA[s.at][0].replace(/is (?:outside|inside), /u, 'is ')).replace('{who}', /^\p{Ll}/u.test(name) ? name : name).replace('{car}', kind).replace('{thing}', 'detail');
    const cut = !p ? '' : s.join === 'sound' ? `Hard cut, the same sound goes on without a gap${p.side !== s.side ? ` and becomes ${s.side === 'inside' ? 'muffled' : 'open'}` : ''}. ` : s.join === 'movement' ? 'Cut on action, the movement goes on. ' : 'Hard cut, eyeline match. ';
    const speech = s.line ? ` ${cap(s.speaker ?? 'The person in the frame')} speaks in ${ru ? 'Russian' : 'English'}${s.manner ? ` (${s.manner})` : ''}: "${s.line.replace(/,$/u, '.')}" Only ${s.speaker ? `${s.speaker}’s` : 'these'} lips move.` : '';
    out.push(tidy(`Shot ${s.n} (${from}–${to}): ${cut}${cap(SIZE[s.size])}, ${place}${s.move ? `, ${MOVE[s.move]}` : ''}. ${s.moveWords ? `${end(s.moveWords)} ` : ''}${s.action ? end(s.action) : ''}${s.addedBy === 'studio' ? ' No people in this shot.' : ''}${p && p.side === 'outside' && s.side === 'inside' && shots.slice(i).every((x) => x.side === 'inside') ? ` The camera stays inside${plan.container === 'car' ? ' the car' : ''} until the end.` : ''}${speech} Sound: ${soundOf(s, plan, i)}`) + '.');
  });
  if (!shots.some((s) => s.line)) out.push('', 'Nobody speaks, all lips stay closed.');
  return out.join('\n');
}
