// Builds episodes/e06.md ... e10.md (and eNN.shots.json for lint_shots.py) from episodes/_src_e06_e10/eNN.data.mjs.
// Character blocks are read from ../../series.json and pasted word for word into every still prompt ({id} placeholders).
// Same layout as episodes/_src/build_e36_e40.mjs so all episode files of the season read alike.
// Run: node docs/series/the-sixth-tower/episodes/_src_e06_e10/build.mjs [6 7 8 9 10]   (no GPU, no network)
// Lint: python -I production/skills/tools/lint_shots.py docs/series/the-sixth-tower/episodes/e06.shots.json --series docs/series/the-sixth-tower/series.json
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
const FEMALE = new Set(['kira', 'kira_bare', 'kira_night', 'kira_wet', 'kira_fall', 'kira_council', 'augusta', 'sabina',
  'sabina_night', 'sabina_exile', 'sabina_head', 'mariam', 'elina']);
const base = id => id.split('_')[0];
// Speaking rate, syllables per second, from the voice designs in CHARACTER_BIBLE.md (slow, precise voices are lower).
const RATE = { kira: 3.6, augusta: 3.4, corvin: 3.2, mariam: 3.7, damir: 4.0, yan: 4.0, sabina: 4.8, teo: 3.4, rem: 4.2, crowd: 4.5 };

const STRESS = [
  ['Киры', 'Ки́ры'], ['Кире', 'Ки́ре'], ['Киру', 'Ки́ру'], ['Кира', 'Ки́ра'], ['Ирис', 'И́рис'], ['Арден', 'А́рден'],
  ['Вейлов', 'Ве́йлов'], ['Вейл', 'Ве́йл'], ['Корвин', 'Корви́н'], ['Августа', 'Авгу́ста'], ['Сабина', 'Саби́на'],
  ['Дамир', 'Дами́р'], ['Орлан', 'Орла́н'], ['Мариам', 'Мариа́м'], ['Тео', 'Те́о'], ['Короны', 'Коро́ны'],
  ['Кронов', 'Кро́нов'], ['ничтожна', 'ничто́жна'], ['обеспечения', 'обеспе́чения'], ['обеспечение', 'обеспе́чение'],
  ['заявка', 'зая́вка'], ['показания', 'показа́ния'],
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
    w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
    const m = w.match(/[aeiouy]{1,2}/g);
    return n + Math.max(1, m ? m.length : 1);
  }, 0);
}
const pauses = t => (t.match(/[.,?!…—]\s+\S/g) || []).length;
const speechSec = l => ruSyl(l.ru) / (RATE[base(l.who || 'crowd')] || 4.2) + 0.3 * pauses(l.ru);
const speechSecEn = l => enSyl(l.en) / ((RATE[base(l.who || 'crowd')] || 4.2) * 0.85) + 0.3 * pauses(l.en);
const wardrobe = id => { const b = cast[id].block; const i = b.indexOf('wearing '); return i < 0 ? b : b.slice(i); };
const name = id => `${cast[id].nameRu} / ${cast[id].nameEn}`;
const fmt = x => x.toFixed(1);

function renderFrames(sh) {
  if (sh.rf) return sh.rf;
  if (sh.s <= 2.9) return 73;
  if (sh.s <= 3.25) return 81;
  return 97;
}
function generator(sh) {
  if (sh.gen) return sh.gen;
  if (sh.t2v) return 'Wan 2.2 5B T2V, без лиц (keyframePrompt + motionPrompt одной строкой), первые 18 кадров срезать / Wan 2.2 5B T2V, no faces, trim the first 18 frames';
  const b = sh.flf ? 'Wan 2.2 14B I2V, первый и последний кадр (последний = тот же still, правленный в klein); запасной 5B / Wan 2.2 14B first+last frame, fallback 5B'
    : (sh.big ? 'Wan 2.2 14B I2V; запасной 5B / Wan 2.2 14B I2V, fallback 5B' : 'Wan 2.2 5B I2V');
  return sh.line && sh.line.lip ? b + ' + LatentSync 1.5 (InfiniteTalk кандидат / candidate)' : b;
}

function buildPrompt(sh) {
  const speaker = sh.line && sh.line.lip ? sh.line.who : null;
  const p = sh.kf.replace(/\{([a-z_]+)\}/g, (m, id) => {
    if (!cast[id]) throw new Error('unknown cast id ' + id + ' in ' + sh.id);
    let b = cast[id].block;
    if (id === speaker) b += `, lips closed and softly pressed together, the moment before ${FEMALE.has(id) ? 'she' : 'he'} speaks`;
    return b;
  });
  return p.replace(/[ ,.]+$/, '') + ', ' + STYLE;
}

const problems = [];
function check(sh) {
  const mw = enWords(sh.mo || '');
  if (mw < 30 || mw > 70) problems.push(`${sh.id}: motion prompt ${mw} words`);
  if (/\b(no|not|never|without|don't|doesn't|nobody|nothing|frozen|motionless|perfectly still|stands still|standing still)\b/i.test(sh.mo || '')) problems.push(`${sh.id}: negative or frozen wording in motion`);
  if (sh.s < 1.5 || sh.s > 4.04) problems.push(`${sh.id}: ${sh.s}s outside 1.5-4.04`);
  if (sh.s > renderFrames(sh) / 24 + 0.01) problems.push(`${sh.id}: ${sh.s}s longer than render ${renderFrames(sh)}`);
  if (/parted lips|lips parting|mouth open|open mouth|tear streak|tears running|crying hard|reddened/i.test(sh.kf || '')) problems.push(`${sh.id}: banned wording in still`);
  for (const m of (sh.kf || '').matchAll(/\{([a-z_]+)\}/g)) if (!cast[m[1]]) problems.push(`${sh.id}: bad id ${m[1]}`);
  const ids = [...(sh.kf || '').matchAll(/\{([a-z_]+)\}/g)].map(m => m[1]);
  for (const [id] of sh.chars || []) if (!ids.includes(id)) problems.push(`${sh.id}: ${id} in chars but not in still`);
  if ((sh.chars || []).length > 3) problems.push(`${sh.id}: more than 3 characters`);
  if (sh.line) {
    const l = sh.line;
    const w = ruWords(l.ru);
    if (w > 9) problems.push(`${sh.id}: line ${w} words`);
    const a = ruSyl(l.ru), b = enSyl(l.en);
    if (Math.abs(b - a) / a > 0.2 && Math.abs(b - a) > 1) problems.push(`${sh.id}: syllables RU ${a} / EN ${b}`);
    if (l.lip && l.at + speechSec(l) > sh.s + 0.15) problems.push(`${sh.id}: RU line ~${fmt(speechSec(l))}s from +${l.at} overruns ${sh.s}s clip`);
    if (l.lip && !ids.includes(l.who)) problems.push(`${sh.id}: lip speaker ${l.who} not in still`);
  }
}

function build(ep) {
  const out = [];
  const nn = String(ep.n).padStart(2, '0');
  let t = 0, clips = 0, takes = 0, lip = 0, inserts = 0;
  const lines = [];
  const json = [];
  for (const sc of ep.scenes) for (const sh of sc.shots) {
    sh.id = `e${nn}-${sc.id}-${sh.k}`;
    sh.lid = `${sc.id}${sh.k}`;
    check(sh);
    clips++; takes += sh.takes || 2;
    if (sh.insert) inserts++;
    if (sh.line) { lines.push({ sh, ...sh.line }); if (sh.line.lip) lip++; }
  }
  for (const sc of ep.scenes) {
    const d = sc.shots.reduce((a, s) => a + s.s, 0);
    if (d < 4.5 || d > 5.5) problems.push(`e${nn} ${sc.id}: scene lasts ${fmt(d)}s`);
  }
  const allSec = ep.scenes.flatMap(s => s.shots).reduce((a, s) => a + s.s, 0);
  const wRu = lines.reduce((a, l) => a + ruWords(l.ru), 0);
  const wEn = lines.reduce((a, l) => a + enWords(l.en), 0);
  const access = ep.free ? 'бесплатно / free' : 'закрыто / locked';
  const peak = ep.paywall ? ' · **пик и paywall / paywall peak**' : '';

  out.push(`# ШЕСТАЯ БАШНЯ. Серия ${ep.n}. «${ep.titleRu}»`);
  out.push(`# THE SIXTH TOWER. Episode ${ep.n}. "${ep.titleEn}"`, '');
  out.push(`Длина ${fmt(allSec)} с (цель ${ep.target}) · сцен ${ep.scenes.length} · клипов ${clips} · дублей ${takes} · реплик ${lines.length}, слов RU ${wRu} / EN ${wEn} · клипов с видимыми губами ${lip} · вставок ${inserts} · ${access.split(' / ')[0]}${peak}.`);
  out.push(`Length ${fmt(allSec)} s (target ${ep.target}) · ${ep.scenes.length} scenes · ${clips} clips · ${takes} takes · ${lines.length} lines, ${wRu} Russian / ${wEn} English words · ${lip} lip-sync clips · ${inserts} inserts · ${access.split(' / ')[1]}.`, '');
  out.push(`Файл собран \`episodes/_src_e06_e10/build.mjs\` из \`episodes/_src_e06_e10/e${nn}.data.mjs\`; паспорта героев вставлены из \`series.json\` слово в слово. Править данные, не этот файл. Рядом лежит \`e${nn}.shots.json\` для \`lint_shots.py\`. Мастер-текст русский; английский — адаптация той же длины (±20 % слогов, сверено скриптом). Ничего не сгенерировано: GPU-работа начинается только после утверждения основателем.`, '');
  out.push(`Built by \`episodes/_src_e06_e10/build.mjs\` from \`e${nn}.data.mjs\`; every still prompt carries the series.json blocks word for word. Russian is the master text; English is a natural adaptation within ±20 % syllables, checked by the script. Nothing has been generated.`, '');
  out.push(`**Счётчик / Counter:** ${ep.counter}`, '');
  out.push(`**За минуту.** ${ep.summaryRu}`, '');
  out.push(`**In one minute.** ${ep.summaryEn}`, '');
  out.push(`**Волна мурашек / Goosebumps wave:** ${ep.wave}`, '');
  out.push(`**Лестница реакций / Reaction ladder:** ${ep.ladder}`, '');
  out.push(`**Яркие моменты (~каждые 13 с) / Bright moments:** ${ep.bright}`, '');
  out.push(`**Сухая шутка / The dry joke:** ${ep.joke}`, '');
  out.push(`**Тест без звука / Silent test:** ${ep.silent}`, '');
  out.push(`**Стороны кадра / Screen direction:** ${ep.sides}`, '');
  out.push('### Что заострено относительно плана / Sharpened against the outline');
  for (const d of ep.sharpened) out.push(`- ${d}`);
  out.push('');
  out.push('### Образы в серии (паспорта дословно из `series.json`) / Looks in this episode');
  for (const id of ep.looks) out.push(`- **${name(id)}** \`${id}\`, ${cast[id].age}: ${cast[id].block}`);
  out.push('');
  out.push(`**Строка стиля / Style line** (добавлена в конец каждого промпта кадра): \`${STYLE}\``, '');
  out.push(`**Субтитры / Subtitles:** у каждого языка своя дорожка (RU и EN), не больше двух строк, в безопасной зоне над интерфейсом плеера, не перекрывают губы говорящего; реплики за кадром и в наушнике — курсивом. Вся графика (счётчики, документы, подписи) — композитинг в монтаже, генератор текст не рисует. Каждый текст графики дан на обоих языках.`, '');
  out.push(`**Порядок съёмки / Shooting order:** ${ep.order}`, '');
  out.push('## Сцены / Scenes', '');

  for (const sc of ep.scenes) {
    const start = t;
    const dur = sc.shots.reduce((a, s) => a + s.s, 0);
    out.push(`### ${sc.id}. ${sc.ru} / ${sc.en} · ${fmt(start)}-${fmt(start + dur)} с`);
    out.push(`*${sc.where}*`, '');
    if (sc.beat) out.push(`Бит / Beat: ${sc.beat}`, '');
    for (const sh of sc.shots) {
      out.push(`#### ${sh.id} · ${fmt(sh.s)} с · рендер ${renderFrames(sh)} кадров (${fmt(renderFrames(sh) / 24)} с)${sh.tag ? ' · ' + sh.tag : ''}`);
      out.push(`- **Кадр / Framing:** ${sh.fr} · **Камера / Camera:** ${sh.cam} · **Оптика и свет / Lens & light:** ${sh.lens}`);
      out.push(`- **Локация / Location:** \`${sh.loc}\` (${LOC[sh.loc].nameRu} / ${LOC[sh.loc].nameEn}), ${sh.tod}`);
      if (sh.chars && sh.chars.length) {
        out.push(`- **В кадре / Characters:** ` + sh.chars.map(([id, how]) => `${name(id)} \`${id}\`, ${cast[id].age} (${how}); одежда / wardrobe: ${wardrobe(id)}`).join(' · '));
      } else out.push(`- **В кадре / Characters:** лиц в фокусе нет / no face in focus${sh.hands ? ` · только руки / hands only: ${sh.hands}` : ''}`);
      out.push(`- **Непрерывность / Continuity:** ${sh.cont}`);
      out.push(`- **Действие / Action:** ${sh.act}`);
      if (sh.emo) out.push(`- **Эмоция / Emotion:** ${sh.emo}`);
      out.push(`- **Still prompt (EN, FLUX.2 klein 4B):**`, '', '```text', buildPrompt(sh), '```', '');
      out.push(`- **Motion prompt (EN, ${enWords(sh.mo)} words):** ${sh.mo}`);
      if (sh.line) {
        const l = sh.line;
        out.push(`- **Реплика / Line:** ${l.sp} · губы видны / lips visible: ${l.lip ? 'да / yes' : 'нет / no'} · voiceAt ${l.at >= 0 ? '+' : ''}${fmt(l.at)} с · речь ~${fmt(speechSec(l))} с RU / ~${fmt(speechSecEn(l))} с EN · слоги RU ${ruSyl(l.ru)} / EN ${enSyl(l.en)}`);
        out.push(`  - RU: «${l.ru}» — *${l.dRu}*`);
        out.push(`  - EN: "${l.en}" — *${l.dEn}*`);
        out.push(`  - voiceText RU: \`${l.vRu || stress(l.ru)}\` · voiceText EN: \`${l.vEn || l.en}\``);
      }
      if (sh.extra) for (const x of sh.extra) out.push(`- **Голос за кадром / Extra voice:** ${x}`);
      out.push(`- **Звук / SFX:** ${sh.sfx}`);
      out.push(`- **Музыка / Music:** ${sh.mus || '—'}`);
      out.push(`- **Графика и субтитры / On-screen text:** ${sh.gfx || (sh.line ? 'только субтитры реплики / line subtitles only' : 'нет / none')}`);
      const first = sh.chars && sh.chars[0] ? sh.chars[0][0] : null;
      const refs = sh.refs || (first
        ? `1 \`cast/${first}/front.png\` · 2 \`cast/${first}/${sh.ref2 || 'three_quarter.png'}\` · 3 \`${sh.prop ? `props/${sh.prop}.png` : `plates/${sh.loc}.png`}\``
        : `1 \`plates/${sh.loc}.png\`${sh.prop ? ` · 2 \`props/${sh.prop}.png\`` : ''}`);
      out.push(`- **Референсы / Refs:** ${refs}`);
      out.push(`- **Генератор / Generator:** ${generator(sh)} · дублей / takes ${sh.takes || 2}`);
      out.push(`- **Запасной вариант / Fallback:** ${sh.fb}`, '');
      json.push({
        id: sh.lid, displayId: sh.id, seconds: sh.s, renderFrames: renderFrames(sh), location: sh.loc, timeOfDay: sh.tod,
        continuity: sh.cont, characters: (sh.chars || []).map(c => c[0]), frontal: first, framing: sh.fr, camera: sh.cam,
        lens: sh.lens, action: sh.act, emotion: sh.emo || '', keyframePrompt: buildPrompt(sh), motionPrompt: sh.mo,
        speaker: sh.line ? sh.line.who : '', lipVisible: !!(sh.line && sh.line.lip), lineRu: sh.line ? sh.line.ru : '',
        lineEn: sh.line ? sh.line.en : '', delivery: sh.line ? sh.line.dRu : '', deliveryRu: sh.line ? sh.line.dRu : '',
        deliveryEn: sh.line ? sh.line.dEn : '', voiceTextRu: sh.line ? (sh.line.vRu || stress(sh.line.ru)) : '',
        voiceTextEn: sh.line ? (sh.line.vEn || sh.line.en) : '', voiceAt: sh.line ? sh.line.at : 0,
        extraVoices: sh.extra || [], sfx: sh.sfx, sound: sh.sfx, music: sh.mus || '', graphics: sh.gfx || 'нет',
        refs, generator: generator(sh), takes: sh.takes || 2, fallback: sh.fb,
      });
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
  out.push('**Русский (мастер):**', '');
  for (const l of lines) out.push(`- **${l.sp.split(' / ')[0]}${l.lip ? '' : ' (за кадром)'}:** ${l.ru}`);
  out.push('', '**English:**', '');
  for (const l of lines) out.push(`- **${(l.sp.split(' / ')[1] || l.sp)}${l.lip ? '' : ' (off)'}:** ${l.en}`);
  out.push('', '| Клип | Кто | RU | EN | Губы | Слоги RU/EN |', '|---|---|---|---|---|---|');
  for (const l of lines) out.push(`| ${l.sh.id} | ${l.sp} | ${l.ru} | ${l.en} | ${l.lip ? 'да' : 'нет'} | ${ruSyl(l.ru)}/${enSyl(l.en)} |`);
  out.push('');
  const extras = ep.scenes.flatMap(s => s.shots).filter(s => s.extra).flatMap(s => s.extra.map(x => `- ${s.id}: ${x}`));
  if (extras.length) out.push('**Голоса за кадром и толпа / Extra voices:**', '', ...extras, '');
  if (ep.deviations && ep.deviations.length) {
    out.push('## Отличия от плана / Deviations from the outline', '');
    for (const d of ep.deviations) out.push(`- ${d}`);
    out.push('');
  }
  const shotsJson = {
    slug: `the-sixth-tower-e${nn}`, titleRu: ep.titleRu, titleEn: ep.titleEn, premise: ep.summaryEn,
    totalSeconds: Math.round(allSec * 10) / 10,
    cast: [...new Set(ep.looks)].map(id => ({ id, age: cast[id].age, block: cast[id].block })),
    shots: json,
  };
  return { md: out.join('\n'), shotsJson, stats: { n: ep.n, sec: +allSec.toFixed(1), scenes: ep.scenes.length, clips, takes, lines: lines.length, wRu, wEn, lip, inserts } };
}

const eps = process.argv.slice(2).length ? process.argv.slice(2).map(Number) : [6, 7, 8, 9, 10];
for (const n of eps) {
  const nn = String(n).padStart(2, '0');
  const f = path.join(here, `e${nn}.data.mjs`);
  if (!fs.existsSync(f)) { console.log('skip', n); continue; }
  const ep = (await import(pathToFileURL(f).href + '?t=' + Date.now())).default;
  const { md, shotsJson, stats } = build(ep);
  fs.writeFileSync(path.join(outDir, `e${nn}.md`), md, 'utf8');
  fs.writeFileSync(path.join(outDir, `e${nn}.shots.json`), JSON.stringify(shotsJson, null, 1), 'utf8');
  console.log(JSON.stringify(stats));
}
if (problems.length) console.log('PROBLEMS:\n' + problems.join('\n')); else console.log('no problems');
