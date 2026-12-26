// w16_20 renderer (episodes 16-20 of THE SIXTH TOWER). Usage: node render.mjs e16 [e17 ...]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const SERIES_DIR = 'C:/project/dastovia-series/docs/series/the-sixth-tower';
const series = JSON.parse(fs.readFileSync(path.join(SERIES_DIR, 'series.json'), 'utf8'));
const STYLE = series.style;
const cast = Object.fromEntries(series.cast.map(c => [c.id, c]));
const props = Object.fromEntries(series.props.map(p => [p.id, p]));

const WARD = {
  kira: 'Кира: чёрное структурное пальто, белая шёлковая рубашка под горло, изумрудное кольцо на правой руке',
  kira_bare: 'Кира без кольца: чёрное структурное пальто, белая шёлковая рубашка под горло, руки без колец',
  teo: 'Тео: оливковая кожаная куртка, чёрная водолазка, наушник в правом ухе',
  rem: 'Рем: чёрный костюм, чёрная рубашка без галстука, витой прозрачный провод за правым ухом',
  corvin: 'Корвин: длинное верблюжье пальто, водолазка цвета слоновой кости, трость с серебряным вороном',
  damir: 'Дамир: полночно-синяя тройка, белая рубашка с открытым воротом, стальные часы на левом запястье',
  sabina: 'Сабина: шёлковое слип-платье шампань-золото, кремовый блейзер, золотые серьги-капли',
  sabina_exile: 'Сабина в изгнании: длинный тренч цвета шампань с поясом, кремовый свитер, без серёг',
  augusta: 'Августа: бордовое платье-футляр с высоким воротом, рубиновая брошь-корона слева на груди',
  yan_gala: 'Ян на приёме: чёрный смокинг с графитовыми шёлковыми лацканами, белая рубашка, тонкий чёрный галстук, медные запонки, тонкие чёрные перчатки',
  aris: 'Арис (только со спины): длинное угольное пальто, печать Вейлов в правой руке',
};
const NAME = {
  kira: ['КИРА', 'KIRA'], kira_bare: ['КИРА', 'KIRA'], teo: ['ТЕО', 'TEO'], rem: ['РЕМ', 'REM'],
  corvin: ['КОРВИН', 'CORVIN'], damir: ['ДАМИР', 'DAMIR'], sabina: ['САБИНА', 'SABINA'],
  sabina_exile: ['САБИНА', 'SABINA'], augusta: ['АВГУСТА', 'AUGUSTA'], yan_gala: ['ЯН', 'YAN'],
  auct: ['АУКЦИОНИСТ', 'AUCTIONEER'],
};
const NOUN = { kira: 'woman', kira_bare: 'woman', sabina: 'woman', sabina_exile: 'woman', augusta: 'woman',
  teo: 'man', rem: 'man', corvin: 'man', damir: 'man', yan_gala: 'man', aris: 'man' };

function marksOf(id) {
  const c = cast[id];
  if (c.marksSentence) return c.marksSentence;
  if (c.lookOf && cast[c.lookOf] && cast[c.lookOf].marksSentence) return cast[c.lookOf].marksSentence;
  return '';
}
function blockOf(id) { if (!cast[id]) throw new Error('no cast id ' + id); return cast[id].block; }
function subst(s) {
  return (s || '').replace(/\{P:([a-z_]+)\}/g, (_, id) => { if (!props[id]) throw new Error('no prop ' + id); return props[id].text; });
}
const words = s => (s || '').replace(/[«»"—–.,!?:;…()]/g, ' ').split(/\s+/).filter(w => /[\p{L}\d]/u.test(w)).length;
const syl = (s, lang) => {
  const t = (s || '').toLowerCase();
  if (lang === 'ru') return (t.match(/[аеёиоуыэюя]/g) || []).length;
  return t.replace(/[^a-z\s']/g, ' ').split(/\s+/).filter(Boolean).reduce((n, w) => {
    w = w.replace(/'/g, '');
    if (w.length <= 3) return n + 1;
    w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
    const m = w.match(/[aeiouy]{1,2}/g);
    return n + Math.max(1, m ? m.length : 1);
  }, 0);
};
const frames = sec => (sec <= 2.6 ? 73 : sec <= 3.0 ? 81 : 97);

function stillPrompt(sh) {
  if (sh.still) return subst(sh.still) + ' ' + STYLE;
  const ids = (sh.chars || []).map(c => c.replace('*', ''));
  const parts = [subst(sh.frame)];
  if (ids.length === 1) parts.push(`The ${NOUN[ids[0]]} is the same person as in images 1 and 2: exactly the same face, hair and clothes.`);
  else if (ids.length > 1) parts.push('Each person is exactly the same person as in their own reference image: the same face, hair and clothes.');
  for (const id of ids) { const m = marksOf(id); if (m) parts.push(m); }
  if (sh.pose) parts.push(subst(sh.pose));
  if (ids.length === 1) parts.push(blockOf(ids[0]) + '.');
  else ids.forEach((id, i) => {
    const side = (sh.sides && sh.sides[i]) || (i === 0 ? 'left' : 'right');
    parts.push(`On the ${side} of the picture: ${blockOf(id)}.`);
  });
  if (sh.place) parts.push(subst(sh.place));
  if (sh.light) parts.push(subst(sh.light));
  parts.push(STYLE);
  return parts.join(' ');
}
function gen(sh) {
  if (sh.gen) return sh.gen;
  if (sh.line && sh.line.lip) return 'Wan 2.2 5B I2V + LatentSync 1.5';
  if (sh.t2v) return 'Wan 2.2 5B T2V (без лиц) или I2V от плейта';
  return 'Wan 2.2 5B I2V';
}

function render(ep) {
  const out = []; const P = s => out.push(s);
  let t = 0, nShots = 0, nTakes = 0, nLines = 0, wRu = 0, wEn = 0, nLip = 0;
  const allLines = []; const sceneTimes = [];
  for (const sc of ep.scenes) {
    const start = t;
    for (const sh of sc.shots) {
      t += sh.s; nShots++; nTakes += sh.takes || (sh.key ? 3 : 2);
      for (const l of [].concat(sh.line || [], sh.xv || [])) { if (!l.ru || l.dup) continue; nLines++; wRu += words(l.ru); wEn += words(l.en); allLines.push(l); }
      if (sh.line && sh.line.lip) nLip++;
    }
    sceneTimes.push([start, t]);
  }
  const total = Math.round(t * 10) / 10;
  P(`# ШЕСТАЯ БАШНЯ. Серия ${ep.n}. «${ep.titleRu}» / THE SIXTH TOWER. Episode ${ep.n}. "${ep.titleEn}"`);
  P('');
  P(`**Длина / Length:** ${total.toFixed(1)} с до среза в чёрное + 0,5 с хвост + 1,5 с финальная карточка (цель ${ep.target}) · **сцен / scenes** ${ep.scenes.length} · **клипов / shots** ${nShots} (дублей / takes ${nTakes}) · **реплик / lines** ${nLines} · **слов RU** ${wRu} / **words EN** ${wEn} · **клипов с видимыми губами / lip-sync shots** ${nLip}`);
  P('');
  P(`**Доступ / Access:** ${ep.access}`);
  P('');
  P(`**Образы / Looks:** ${ep.looks} · **Локации / Locations:** ${ep.locs}${ep.counter ? ` · **Счётчик / Counter:** ${ep.counter}` : ''}`);
  P('');
  P('Сценарий написан для бесплатного локального стека: стоп-кадры FLUX.2 klein 4B (`local-oss.flux2@klein-4b-fp8`), клипы Wan 2.2 I2V 5B/14B по 2-5 с, голоса Qwen3-TTS VoiceDesign (один голос на героя для обоих языков), липсинк LatentSync 1.5 (InfiniteTalk кандидат). Паспорта героев (`cast[].block` из `series.json`) и предложения меток вставлены в промпты кадров дословно; тексты реквизита (кольцо, ключ, завещание, печать, трость) тоже дословно из `series.json` → `props`. Строка стиля серии стоит в конце каждого промпта кадра. Метки лица — по сторонам КАДРА; кадр никогда не отражается зеркально. Ничего не генерировалось. Все персонажи — вымышленные взрослые (возраст в паспортах), рейтинг 16+, контент помечается на платформе как созданный ИИ.');
  P('');
  P('## За минуту'); P(''); P(ep.sumRu); P('');
  P('## In one minute'); P(''); P(ep.sumEn); P('');
  P(`**Волна мурашек / Goosebumps wave:** ${ep.wave}`); P('');
  P(`**Лестница реакций / Reaction ladder:** ${ep.ladder}`); P('');
  P(`**Яркие моменты (~каждые 13 с) / Bright moments:** ${ep.bright}`); P('');
  P(`**Стороны кадра / Screen direction:** ${ep.sides}`); P('');
  P(`**Музыка серии / Score:** ${ep.music}`); P('');
  if (ep.notes) { P('### Решения автора / Writer notes'); P(''); for (const n of ep.notes) P('- ' + n); P(''); }
  P('## Сцены и клипы / Scenes and shots'); P('');
  ep.scenes.forEach((sc, si) => {
    const sid = String(si + 1).padStart(2, '0');
    const [a, b] = sceneTimes[si];
    P(`### s${sid}. ${sc.ru} / ${sc.en} · ${a.toFixed(1)}-${b.toFixed(1)} с`);
    P(`*${sc.where}*`); P('');
    sc.shots.forEach((sh, ki) => {
      const id = `e${ep.n}-s${sid}-${ki + 1}`;
      const fr = sh.fr || frames(sh.s);
      P(`#### ${id} · ${sh.s.toFixed(1)} с · рендер ${fr} кадров${sh.key ? ' · **ключевой клип**' : ''}`); P('');
      P(`- **План / Framing:** ${sh.framing}`);
      P(`- **Камера / Camera:** ${sh.cam}`);
      P(`- **Оптика и свет / Lens & light:** ${sh.lens}`);
      P(`- **Действие / Action:** ${sh.action}`);
      if (sh.emo) P(`- **Эмоция / Emotion:** ${sh.emo}`);
      const ch = (sh.chars || []).map(c => { const f = c.endsWith('*'); const idc = c.replace('*', ''); return `\`${idc}\` (${WARD[idc] || idc})${f ? ', фронтально' : ''}`; });
      if (sh.hand) ch.push(sh.hand);
      P(`- **В кадре / Characters:** ${ch.length ? ch.join('; ') : 'людей нет'}`);
      P(`- **Локация / Location:** \`${sh.loc || sc.loc}\``);
      P(`- **Непрерывность / Continuity:** ${sh.cont}`);
      P('- **Промпт кадра / Still prompt (EN):**'); P(''); P('```text'); P(stillPrompt(sh)); P('```'); P('');
      P(`- **Промпт движения / Motion prompt (EN, ${words(sh.motion)} words):**`); P(''); P('```text'); P(sh.motion); P('```'); P('');
      const ls = [].concat(sh.line || []);
      if (ls.length) for (const l of ls) {
        const [nr, ne] = NAME[l.sp] || [l.sp, l.sp];
        P(`- **Реплика / Line:** **${nr} / ${ne}**${l.off ? ` (${l.off})` : ''} · губы видны / lips visible: **${l.lip ? 'да / yes' : 'нет / no'}** · начало / voiceAt ${(l.at ?? 0) >= 0 ? '+' : ''}${(l.at ?? 0).toFixed(1)} с · слогов RU ${syl(l.ru, 'ru')} / EN ${syl(l.en, 'en')}`);
        P(`  - RU: «${l.ru}»`);
        P(`  - EN: "${l.en}"`);
        P(`  - Подача RU: ${l.dRu}`);
        P(`  - Delivery EN: ${l.dEn}`);
        P(`  - voiceTextRu: «${l.vRu || l.ru}» · voiceTextEn: "${l.vEn || l.en}"`);
      } else P('- **Реплика / Line:** нет / none');
      if (sh.xv) for (const x of [].concat(sh.xv)) {
        const [nr, ne] = NAME[x.sp] || [x.sp, x.sp];
        P(`- **Голос за кадром / Extra voice:** ${nr} / ${ne}${x.off ? ` (${x.off})` : ''} · начало ${(x.at ?? 0) >= 0 ? '+' : ''}${(x.at ?? 0).toFixed(1)} с: RU «${x.ru}» / EN "${x.en}".${x.dRu ? ' Подача: ' + x.dRu + ' / ' + x.dEn : ''}`);
      }
      P(`- **Звук / SFX:** ${sh.sfx}`);
      P(`- **Музыка / Music:** ${sh.mus}`);
      P(`- **Графика и субтитры / On-screen text:** ${sh.gfx || 'только субтитры реплик, в каждой языковой версии свои'}`);
      P(`- **Референсы / Refs:** ${sh.refs}`);
      P(`- **Генератор / Generator:** ${gen(sh)}; дублей ${sh.takes || (sh.key ? 3 : 2)}. **Запасной вариант / Fallback:** ${sh.fb}`);
      P('');
    });
  });
  P('## Клиффхэнгер / Cliffhanger'); P(''); P(ep.cliff); P('');
  P('## Состояние в конце серии / End-state continuity'); P(''); for (const c of ep.end) P('- ' + c); P('');
  P('## Риски для генератора и обходы / Generator risks and workarounds'); P('');
  P('| Риск / Risk | Обход / Workaround |'); P('|---|---|');
  for (const [r, w] of ep.risks) P(`| ${r} | ${w} |`);
  P('');
  P('## Только реплики, для читки / Lines only, for the table read'); P('');
  P('### Русский (мастер)'); P('');
  for (const l of allLines) { const [nr] = NAME[l.sp] || [l.sp]; P(`- **${nr}**${l.off ? ` (${l.off})` : ''}: ${l.ru}`); }
  P(''); P('### English (adaptation)'); P('');
  for (const l of allLines) { const [, ne] = NAME[l.sp] || [l.sp, l.sp]; P(`- **${ne}**${l.off ? ` (${l.offEn || l.off})` : ''}: ${l.en}`); }
  P('');
  return { md: out.join('\n'), stats: { total, nShots, nTakes, nLines, wRu, wEn, nLip, scenes: ep.scenes.length } };
}

const here = path.dirname(fileURLToPath(import.meta.url));
for (const name of process.argv.slice(2)) {
  const mod = await import(pathToFileURL(path.join(here, name + '.mjs')).href);
  const ep = mod.default;
  const { md, stats } = render(ep);
  const issues = [];
  for (const sc of ep.scenes) for (const sh of sc.shots) {
    const tag = sh.action.slice(0, 50);
    const mw = words(sh.motion); if (mw < 30 || mw > 70) issues.push(`motion words ${mw}: ${tag}`);
    if (sh.s < 1.2 || sh.s > 4.0) issues.push('sec ' + sh.s + ' ' + tag);
    for (const l of [].concat(sh.line || [])) {
      if (l.lip && words(l.ru) > 9) issues.push('lip line >9 words: ' + l.ru);
      const r = syl(l.ru, 'ru'), e = syl(l.en, 'en');
      if (r && Math.abs(e - r) / r > 0.2) issues.push(`syll RU ${r} EN ${e}${l.lip ? ' (LIP)' : ''}: ${l.ru} / ${l.en}`);
    }
    const sp = stillPrompt(sh);
    if (/parted lips|mouth open|lips parting/i.test(sp)) issues.push('L23: ' + tag);
    if (sh.line && sh.line.lip && !/lips closed/i.test(sp)) issues.push('lip shot without closed lips: ' + tag);
    if ((sh.chars || []).length > 3) issues.push('>3 chars: ' + tag);
  }
  fs.writeFileSync(path.join(SERIES_DIR, 'episodes', name + '.md'), md, 'utf8');
  console.log(name, JSON.stringify(stats));
  if (issues.length) console.log(' ISSUES:\n  ' + issues.join('\n  '));
}
