// Builds episodes/e36.md ... e40.md from episodes/_src_e36_e40/eNN.data.mjs.
// Character blocks are read from ../../series.json and pasted word for word into every still prompt.
// Run: node docs/series/the-sixth-tower/episodes/_src_e36_e40/build_e36_e40.mjs   (no GPU, no network)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const seriesDir = path.resolve(here, '..', '..');
const outDir = path.resolve(here, '..');
const series = JSON.parse(fs.readFileSync(path.join(seriesDir, 'series.json'), 'utf8'));
const cast = Object.fromEntries(series.cast.map(c => [c.id, c]));
const STYLE = series.style;
const LOC = Object.fromEntries(series.locations.map(l => [l.id, l]));

const STRESS = [
  ['Киры', 'Ки́ры'], ['Кире', 'Ки́ре'], ['Киру', 'Ки́ру'], ['Кира', 'Ки́ра'],
  ['Корвина', 'Корви́на'], ['Корвин', 'Корви́н'], ['Августа', 'Авгу́ста'], ['Сабина', 'Саби́на'],
  ['Дамир', 'Дами́р'], ['Мариам', 'Мариа́м'], ['Тео', 'Те́о'], ['Варге', 'Ва́рге'],
  ['Вельграда', 'Вельгра́да'], ['Вельград', 'Вельгра́д'], ['Герарда', 'Гера́рда'], ['Орланов', 'Орла́нов'],
  ['Кронов', 'Кро́нов'], ['Вейлов', 'Ве́йлов'],
];
const L = '(?<![А-Яа-яЁё])', R = '(?![А-Яа-яЁё́])';
function stress(t) {
  let s = t.replace(/[«»"]/g, '');
  for (const [a, b] of STRESS) s = s.replace(new RegExp(L + a + R, 'g'), b);
  return s.replace(/—/g, ',').replace(/\s+,/g, ',');
}
const ruWords = t => (t.match(/[А-Яа-яЁё]+(-[А-Яа-яЁё]+)?/g) || []).length;
const enWords = t => (t.match(/[A-Za-z']+/g) || []).length;
const ruSyl = t => (t.toLowerCase().match(/[аеёиоуыэюя]/g) || []).length;
function enSyl(t) {
  return (t.toLowerCase().match(/[a-z']+/g) || []).reduce((n, w) => {
    w = w.replace(/'/g, '');
    if (w.length <= 3) return n + 1;
    if (!/[^aeiouy]le$/.test(w)) w = w.replace(/e$/, '');
    w = w.replace(/([^aeiouy])es$/, '$1').replace(/([^aeiouytd])ed$/, '$1').replace(/^y/, '');
    const m = w.match(/[aeiouy]+/g);
    return n + Math.max(1, m ? m.length : 1);
  }, 0);
}
const wardrobe = id => { const b = cast[id].block; const i = b.indexOf('wearing '); return i < 0 ? b : b.slice(i); };
const name = id => `${cast[id].nameRu} / ${cast[id].nameEn}`;
const fmt = x => x.toFixed(1);

function renderFrames(sh) {
  if (sh.rf) return sh.rf;
  if (sh.s <= 2.6) return 73;
  if (sh.s <= 3.0) return 81;
  return 97;
}
function generator(sh) {
  if (sh.gen) return sh.gen;
  if (sh.black) return 'нет генерации: монтажный чёрный / no generation: edit black';
  if (sh.t2v) return 'Wan 2.2 5B T2V, без лиц (keyframePrompt + motionPrompt одной строкой), первые 18 кадров срезать / Wan 2.2 5B T2V, no faces, trim the first 18 frames';
  const base = sh.flf ? 'Wan 2.2 14B I2V, первый и последний кадр (последний кадр = тот же still, правленный в klein); запасной 5B' : (sh.big ? 'Wan 2.2 14B I2V; запасной 5B' : 'Wan 2.2 5B I2V');
  return sh.line && sh.line.lip ? base + ' + LatentSync 1.5 (InfiniteTalk как кандидат)' : base;
}

function buildPrompt(sh) {
  let p = sh.kf;
  const speaker = sh.line && sh.line.lip ? sh.line.who : null;
  p = p.replace(/\{([a-z_]+)\}/g, (m, id) => {
    if (!cast[id]) throw new Error('unknown cast id ' + id + ' in ' + sh.id);
    let b = cast[id].block;
    if (id === speaker) b += `, lips closed and softly pressed together, the moment before ${cast[id].sex === 'female' ? 'she' : 'he'} speaks`;
    return b;
  });
  return p.replace(/[ ,.]+$/, '') + ', ' + STYLE;
}

const problems = [];
function check(ep, sh) {
  const mw = enWords(sh.mo || '');
  if (!sh.black && (mw < 30 || mw > 70)) problems.push(`${sh.id}: motion prompt ${mw} words`);
  if (!sh.black && (sh.s < 2.0 || sh.s > 5)) problems.push(`${sh.id}: ${sh.s}s outside 2-5`);
  if (/parted lips|mouth open|open mouth|tear streak|tears running|crying hard|reddened/i.test(sh.kf || '')) problems.push(`${sh.id}: banned wording in still`);
  if (sh.line) {
    const w = ruWords(sh.line.ru);
    if (sh.line.lip && w > 9) problems.push(`${sh.id}: lip line ${w} words`);
    const a = ruSyl(sh.line.ru), b = enSyl(sh.line.en);
    if (Math.abs(b - a) / a > 0.2 && Math.abs(b - a) > 1) problems.push(`${sh.id}: syllables RU ${a} / EN ${b}`);
  }
  for (const m of (sh.kf || '').matchAll(/\{([a-z_]+)\}/g)) if (!cast[m[1]]) problems.push(`${sh.id}: bad id ${m[1]}`);
}

function build(ep) {
  const out = [];
  const nn = String(ep.n).padStart(2, '0');
  let t = 0, clips = 0, takes = 0, lines = [], lip = 0, inserts = 0;
  for (const sc of ep.scenes) for (const sh of sc.shots) {
    sh.id = `e${nn}-${sc.id}-${sh.k}`;
    check(ep, sh);
    if (!sh.black) { clips++; takes += sh.takes || 2; }
    if (sh.insert) inserts++;
    if (sh.line) { lines.push({ sh, ...sh.line }); if (sh.line.lip) lip++; }
  }
  const allSec = ep.scenes.flatMap(s => s.shots).reduce((a, s) => a + s.s, 0);
  const wRu = lines.reduce((a, l) => a + ruWords(l.ru), 0);
  const wEn = lines.reduce((a, l) => a + enWords(l.en), 0);
  const access = (ep.free ? 'бесплатно / free' : 'закрыто: одна проверенная реклама, монеты или подписка / locked: one verified rewarded ad, coins or a plan');
  const flagRu = ep.flagRu ? ` · **${ep.flagRu}**` : '';
  const flagEn = ep.flagEn ? ` · **${ep.flagEn}**` : '';

  out.push(`# ШЕСТАЯ БАШНЯ. Серия ${ep.n}. «${ep.titleRu}»`);
  out.push(`# THE SIXTH TOWER. Episode ${ep.n}. "${ep.titleEn}"`, '');
  out.push(`Длина ${fmt(allSec)} с (цель ${ep.target} с) · сцен ${ep.scenes.length} · клипов ${clips}${ep.scenes.some(s => s.shots.some(x => x.black)) ? ' + монтажный чёрный' : ''} · дублей ${takes} · реплик ${lines.length}, слов RU ${wRu} / EN ${wEn} · клипов с видимыми губами ${lip} · вставок ${inserts} · ${access.split(' / ')[0]}${flagRu}.`);
  out.push(`Length ${fmt(allSec)} s (target ${ep.target} s) · ${ep.scenes.length} scenes · ${clips} clips · ${takes} takes · ${lines.length} lines, ${wRu} Russian / ${wEn} English words · ${lip} lip-sync clips · ${inserts} inserts · ${access.split(' / ')[1]}${flagEn}.`, '');
  out.push(`Файл собран \`episodes/_src_e36_e40/build_e36_e40.mjs\` из \`episodes/_src_e36_e40/e${nn}.data.mjs\`; паспорта героев вставлены из \`series.json\` слово в слово. Править данные, не этот файл. Мастер-текст русский; английский — адаптация той же длины (±20 % слогов, сверено скриптом). Ничего не сгенерировано: GPU-работа начинается только после утверждения основателем.`, '');
  out.push(`**За минуту.** ${ep.summaryRu}`, '');
  out.push(`**In one minute.** ${ep.summaryEn}`, '');
  out.push(`**Волна мурашек / Goosebumps wave:** ${ep.wave}`, '');
  out.push(`**Лестница реакций / Reaction ladder:** ${ep.ladder}`, '');
  out.push(`**Яркие моменты (~каждые 13 с) / Bright moments:** ${ep.bright}`, '');
  out.push(`**Сухая шутка / The dry joke:** ${ep.joke}`, '');
  out.push(`**Стороны кадра / Screen direction:** ${ep.sides}`, '');
  out.push('### Что заострено относительно плана / Sharpened against the outline');
  for (const d of ep.sharpened) out.push(`- ${d}`);
  out.push('');
  out.push('### Образы в серии (паспорта дословно из `series.json`) / Looks in this episode');
  for (const id of ep.looks) out.push(`- **${name(id)}** \`${id}\`, ${cast[id].age}: ${cast[id].block}`);
  out.push('');
  out.push(`**Строка стиля / Style line** (добавлена в конец каждого промпта кадра): \`${STYLE}\``, '');
  out.push(`**Субтитры / Subtitles:** дорожка каждого языка своя (RU и EN), не больше двух строк, в безопасной зоне над интерфейсом плеера, не перекрывают губы говорящего; реплики за кадром — курсивом. Вся графика (счётчики, документы, подписи) — композитинг в монтаже, генератор текст не рисует.`, '');
  out.push(`**Порядок съёмки / Shooting order:** ${ep.order}`, '');
  out.push('## Сцены / Scenes', '');

  for (const sc of ep.scenes) {
    const start = t;
    const dur = sc.shots.reduce((a, s) => a + s.s, 0);
    out.push(`### ${sc.id}. ${sc.ru} / ${sc.en} · ${fmt(start)}-${fmt(start + dur)} с`);
    out.push(`*${sc.where}*`, '');
    if (sc.beat) out.push(`Бит / Beat: ${sc.beat}`, '');
    for (const sh of sc.shots) {
      out.push(`#### ${sh.id} · ${fmt(sh.s)} с${sh.black ? '' : ` · render ${renderFrames(sh)} fr`}${sh.tag ? ' · ' + sh.tag : ''}`);
      if (sh.black) {
        out.push(`- **Что / What:** ${sh.act}`);
        out.push(`- **Звук / SFX:** ${sh.sfx}`);
        if (sh.mus) out.push(`- **Музыка / Music:** ${sh.mus}`);
        if (sh.gfx) out.push(`- **Графика / Graphics:** ${sh.gfx}`);
        out.push('');
        t += sh.s;
        continue;
      }
      out.push(`- **Кадр / Framing:** ${sh.fr} · **Камера / Camera:** ${sh.cam} · **Оптика и свет / Lens & light:** ${sh.lens}`);
      out.push(`- **Локация / Location:** \`${sh.loc}\` (${LOC[sh.loc] ? LOC[sh.loc].nameRu || LOC[sh.loc].name || sh.loc : sh.loc}), ${sh.tod}`);
      if (sh.chars && sh.chars.length) {
        out.push(`- **В кадре / Characters:** ` + sh.chars.map(([id, how]) => `${name(id)} \`${id}\`, ${cast[id].age} (${how}); одежда / wardrobe: ${wardrobe(id)}`).join(' · '));
      } else out.push(`- **В кадре / Characters:** никого в фокусе / nobody in focus`);
      out.push(`- **Непрерывность / Continuity:** ${sh.cont}`);
      out.push(`- **Действие / Action:** ${sh.act}`);
      if (sh.emo) out.push(`- **Эмоция / Emotion:** ${sh.emo}`);
      out.push(`- **Still prompt (EN, FLUX.2 klein 4B):**`, '', '```text', buildPrompt(sh), '```', '');
      out.push(`- **Motion prompt (EN):** ${sh.mo}`);
      if (sh.line) {
        const l = sh.line;
        out.push(`- **Реплика / Line:** ${l.sp} · губы видны / lips visible: ${l.lip ? 'да / yes' : 'нет / no'} · voiceAt ${l.at >= 0 ? '+' : ''}${fmt(l.at)} с · слоги RU ${ruSyl(l.ru)} / EN ${enSyl(l.en)}`);
        out.push(`  - RU: «${l.ru}» — *${l.dRu}*`);
        out.push(`  - EN: "${l.en}" — *${l.dEn}*`);
        out.push(`  - voiceText RU: \`${l.vRu || stress(l.ru)}\` · voiceText EN: \`${l.vEn || l.en}\``);
      }
      if (sh.extra) for (const x of sh.extra) out.push(`- **Голос за кадром / Extra voice:** ${x}`);
      out.push(`- **Звук / SFX:** ${sh.sfx}`);
      out.push(`- **Музыка / Music:** ${sh.mus || '—'}`);
      out.push(`- **Графика и субтитры / On-screen text:** ${sh.gfx || (sh.line ? 'только субтитры реплики / line subtitles only' : 'нет / none')}`);
      const first = sh.chars && sh.chars[0] ? cast[sh.chars[0][0]].lookOf || sh.chars[0][0] : null;
      const guest = sh.chars && sh.chars[0] && cast[sh.chars[0][0]].tier === 'guest';
      if (!sh.refs && guest) sh.refs = `1 \`${first}/front.png\` (гость: только анфас) · 2 ${sh.prop ? `\`props/${sh.prop}.png\`` : '—'} · 3 \`plates/${sh.loc}.png\``;
      out.push(`- **Референсы / Refs:** ${sh.refs || (first ? `1 \`${first}/front.png\` · 2 \`${first}/${sh.ref2 || 'three_quarter.png'}\` · 3 \`plates/${sh.loc}.png\`` : `1 \`plates/${sh.loc}.png\`${sh.prop ? ` · 2 \`props/${sh.prop}.png\`` : ''}`)}`);
      out.push(`- **Генератор / Generator:** ${generator(sh)} · дублей / takes ${sh.takes || 2}`);
      out.push(`- **Запасной вариант / Fallback:** ${sh.fb}`, '');
      t += sh.s;
    }
  }

  out.push('## Клиффхэнгер / Cliffhanger shot', '', ep.cliff, '');
  out.push('## Состояние в конце серии / End-state continuity', '', ep.endState, '');
  out.push('## Риски для генератора и обходы / Generator risks and workarounds', '');
  out.push('| Риск / Risk | Обход / Workaround |', '|---|---|');
  for (const [a, b] of ep.risks) out.push(`| ${a} | ${b} |`);
  out.push('');
  out.push('## Только реплики, для чтения вслух / Lines only, for the table read', '');
  out.push('| Клип | Кто | RU | EN | Губы | Слоги RU/EN |', '|---|---|---|---|---|---|');
  for (const l of lines) out.push(`| ${l.sh.id} | ${l.sp} | ${l.ru} | ${l.en} | ${l.lip ? 'да' : 'нет'} | ${ruSyl(l.ru)}/${enSyl(l.en)} |`);
  out.push('');
  const extras = ep.scenes.flatMap(s => s.shots).filter(s => s.extra).flatMap(s => s.extra.map(x => `- ${s.id}: ${x}`));
  if (extras.length) { out.push('**Голоса за кадром и толпа / Extra voices:**', '', ...extras, ''); }
  return { md: out.join('\n'), stats: { n: ep.n, sec: allSec, scenes: ep.scenes.length, clips, takes, lines: lines.length, wRu, wEn, lip, inserts } };
}

const eps = process.argv.slice(2).length ? process.argv.slice(2).map(Number) : [36, 37, 38, 39, 40];
for (const n of eps) {
  const f = path.join(here, `e${n}.data.mjs`);
  if (!fs.existsSync(f)) { console.log('skip', n); continue; }
  const ep = (await import(pathToFileURL(f).href + '?t=' + Date.now())).default;
  const { md, stats } = build(ep);
  fs.writeFileSync(path.join(outDir, `e${n}.md`), md, 'utf8');
  console.log(JSON.stringify(stats));
}
if (problems.length) { console.log('PROBLEMS:\n' + problems.join('\n')); } else console.log('no problems');
