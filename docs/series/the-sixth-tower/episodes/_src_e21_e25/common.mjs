// Generator for THE SIXTH TOWER episode scripts. Blocks and style are read from series.json
// and pasted word for word; nothing here paraphrases a block.
import fs from 'fs';
const ROOT = 'C:/project/dastovia-series/docs/series/the-sixth-tower';
export const S = JSON.parse(fs.readFileSync(ROOT + '/series.json', 'utf8'));
export const STYLE = S.style;
const CAST = Object.fromEntries(S.cast.map(c => [c.id, c]));
const LOC = Object.fromEntries(S.locations.map(l => [l.id, l]));

const PLACE = {
  council_chamber: 'in a tall circular chamber of dark stone at the top of an old tower, a round black polished stone table with six high-backed black chairs, a ring of narrow tall windows showing the night city',
  crown_roof: 'on the open rooftop helipad of a glass skyscraper at night, a wide concrete platform, low steel railings, red warning lights blinking at the edge, the glittering city spread far below',
  sixth_tower_hq: 'on an upper floor of a burned-out skyscraper shell, blackened concrete columns and soot-streaked walls, half the outer wall open to the wind with the night city and the dark bay beyond, a long steel work table with neatly stacked folders and a single work lamp, an old leather armchair',
  corvin_conservatory: 'in a tall glass conservatory with a black wrought-iron frame, lush dark tropical plants and white orchids, warm steam hanging in the air, a small round iron table with two chairs, harbour cranes and lights blurred through the fogged glass',
  kira_car: 'in the back seat of a long black luxury car, black leather seats, a dark partition behind the driver, rain beading on the side window with blurred neon city lights streaking past',
  augusta_office: 'in a tall dark study panelled in burgundy-stained wood, a massive black desk with a single brass lamp, a tall window behind the desk with rain running down the glass and a blurred night city',
  night_pier: 'on a long old wooden pier stretching into a dark cold bay at night, iron mooring posts and coiled ropes, the glittering skyline of a glass city across the water',
  crown_hall: 'in a vast banquet hall at the top of a glass skyscraper, a black polished stone floor, long tables with white tablecloths and tall white candles, a wall of floor-to-ceiling windows showing the glittering night city and a dark bay far below, a cascading crystal chandelier high above',
  velgrad_exteriors: 'an aerial view of a glittering fictional coastal megacity at night, clusters of glass skyscrapers above a cold dark bay, five tall towers above the rest and a sixth tower as a blackened burned-out skeleton on the shore',
};
const LOCNAME = Object.fromEntries(S.locations.map(l => [l.id, `${l.nameRu} \`${l.id}\``]));

export const RU = { kira: 'КИРА', kira_bare: 'КИРА', yan: 'ЯН', yan_gala: 'ЯН', damir: 'ДАМИР', augusta: 'АВГУСТА', mariam: 'МАРИАМ', corvin: 'КОРВИН', teo: 'ТЕО', sabina_exile: 'САБИНА', sabina_night: 'САБИНА', timur: 'ТИМУР', rem: 'РЕМ', bank: 'ГОЛОС БАНКА', staff: 'СОТРУДНИК' };
export const EN = { kira: 'KIRA', kira_bare: 'KIRA', yan: 'YAN', yan_gala: 'YAN', damir: 'DAMIR', augusta: 'AUGUSTA', mariam: 'MARIAM', corvin: 'CORVIN', teo: 'TEO', sabina_exile: 'SABINA', sabina_night: 'SABINA', timur: 'TIMUR', rem: 'REM', bank: 'BANK VOICE', staff: 'STAFFER' };

const STRESS = [[/Кира/g, 'Ки́ра'], [/Киру/g, 'Ки́ру'], [/Корвин/g, 'Корви́н'], [/Августа/g, 'Авгу́ста'], [/Северина/g, 'Севери́на'], [/Вейл/g, 'Ве́йл'], [/Орлан/g, 'Орла́н'], [/Дамир/g, 'Дами́р'], [/Герарда/g, 'Гера́рда'], [/Крона/g, 'Кро́на'], [/Кроны/g, 'Кро́ны']];
function voiceRu(t) { let v = t.replace(/ — /g, ', ').replace(/«|»/g, ''); for (const [a, b] of STRESS) v = v.replace(a, b); return v; }
function voiceEn(t) { return t.replace(/ — /g, ', '); }
function sylRu(t) { return (t.toLowerCase().match(/[аеёиоуыэюя]/g) || []).length; }
function sylEn(t) {
  return t.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean).reduce((n, w) => {
    w = w.replace(/'s$/, '').replace(/'/g, '');
    let m = (w.match(/[aeiouy]+/g) || []).length;
    if (w.length > 2 && /[^aeiouyl]e$/.test(w)) m--;
    if (/[^aeiouy]le$/.test(w)) m++;
    if (w.length > 3 && /[^aeiouytd]ed$/.test(w)) m--;
    return n + Math.max(1, m);
  }, 0);
}
const words = t => t.replace(/[«»—.,!?…:;"]/g, ' ').split(/\s+/).filter(Boolean).length;

function blockFor(id) {
  const c = CAST[id]; if (!c) throw new Error('no cast ' + id);
  return c.block;
}
function marksFor(id) {
  const c = CAST[id]; if (c.marksSentence) return c.marksSentence;
  const base = CAST[id.split('_')[0]]; return base && base.marksSentence ? base.marksSentence : '';
}
function lightFor(loc, lt) { const l = LOC[loc]; return ((l && l.light && l.light[lt]) || lt).replace(/\s*\([\d, ]+\)/g, ""); }

export function keyframe(sh) {
  const parts = [sh.kf.trim()];
  for (const c of sh.ch || []) {
    const [id, , mode] = c;
    if (mode === 'noblock') continue;
    let b = blockFor(id);
    if (sh.add && sh.add[id]) b += ', ' + sh.add[id];
    parts.push(b + '.');
    const m = marksFor(id); if (m) parts.push(m);
  }
  if (sh.lip) parts.push(sh.lip);
  parts.push(`${sh.place || PLACE[sh.loc]}, ${lightFor(sh.loc, sh.lt)}${sh.lx ? ', ' + sh.lx : ''}, ${STYLE}`);
  return parts.join(' ');
}

export function render(ep) {
  const out = [];
  let t = 0, nShots = 0, nTakes = 0, lines = [], lipN = 0, issues = [];
  // timing
  for (const sc of ep.scenes) { sc.t0 = t; for (const sh of sc.shots) { sh.t0 = t; t += sh.s; nShots++; nTakes += sh.tk; } sc.t1 = t; }
  const total = t;
  for (const sc of ep.scenes) for (const sh of sc.shots) {
    const L = sh.ln ? (Array.isArray(sh.ln) ? sh.ln : [sh.ln]) : [];
    for (const l of L) {
      if (!l.cont) lines.push({ ...l, shot: `${ep.n}-s${String(sc.n).padStart(2, '0')}-${sh.k}` });
      else lines[lines.length - 1] = { ...lines[lines.length - 1], ru: lines[lines.length - 1].ru + ' ' + l.ru, en: lines[lines.length - 1].en + ' ' + l.en };
      if (l.lip) lipN++;
      const r = sylEn(l.en) / Math.max(1, sylRu(l.ru));
      if (r < 0.8 || r > 1.2) issues.push(`${sh.k}@s${sc.n}: "${l.ru}" ${sylRu(l.ru)} / "${l.en}" ${sylEn(l.en)} = ${r.toFixed(2)}`);
      if (words(l.ru) > 9) issues.push(`>9 words on screen: ${l.ru}`);
      if (sh.lip && /parted|mouth open|open mouth/i.test(sh.kf)) issues.push('L23 ' + sh.k);
    }
    if (L.some(l => l.lip) && !sh.lip) issues.push(`lip line without closed-lips phrase s${sc.n}${sh.k}`);
    const mw = sh.mo.split(/\s+/).length; if (mw < 30 || mw > 70) issues.push(`motion words ${mw} s${sc.n}${sh.k}`);
    if (sh.s > 4.05) issues.push('clip too long ' + sh.k);
  }
  const ruWords = lines.reduce((n, l) => n + words(l.ru), 0);
  const pad = n => String(n).padStart(2, '0');
  const id = (sc, sh) => `e${ep.n}-s${pad(sc.n)}-${sh.k}`;

  out.push(`# ШЕСТАЯ БАШНЯ / THE SIXTH TOWER. Серия ${ep.n}. «${ep.titleRu}» / "${ep.titleEn}"`);
  out.push('');
  out.push(`| | |\n|---|---|\n| Длина / Length | ${total.toFixed(1)} с (цель ${ep.target}) |\n| Сцен / Scenes | ${ep.scenes.length} |\n| Клипов / Shots | ${nShots} (дублей / takes ${nTakes}) |\n| Реплик / Lines | ${lines.length}, русских слов ${ruWords} |\n| С видимыми губами / Lip-visible lines | ${lipN} |\n| Доступ / Access | ${ep.access} |\n| Арка / Arc | ${ep.arc} |\n| Образы / Looks | ${ep.looks} |\n| Локации / Locations | ${ep.locs.map(l => LOCNAME[l]).join(', ')} |`);
  out.push('');
  out.push(`Написано 2026-12-20 по OUTLINE.md (серия ${ep.n}), CHARACTER_BIBLE.md, LOCATIONS.md и WRITERS_BRIEF.md. Паспорта героев и строка стиля вставлены из \`series.json\` слово в слово. Ничего не сгенерировано: это сценарий и шот-лист для съёмки после утверждения основателем.`);
  out.push('');
  out.push(`**За минуту.** ${ep.sumRu}`);
  out.push('');
  out.push(`**In one minute.** ${ep.sumEn}`);
  out.push('');
  out.push(`**Волна мурашек / Goosebumps wave:** ${ep.wave}`);
  out.push('');
  out.push(`**Яркие моменты (каждые ~13 с) / Bright moments:** ${ep.bright}`);
  out.push('');
  out.push(`**Лестница реакций / Reaction ladder:** ${ep.ladder}`);
  out.push('');
  if (ep.sharpen) { out.push('**Что уточнено относительно OUTLINE.md / Sharpened vs the outline:**'); for (const s of ep.sharpen) out.push(`- ${s}`); out.push(''); }
  out.push(`**Стороны кадра / Screen sides.** ${ep.sides}`);
  out.push('');
  out.push(`**Музыка / Music cues (предлагаемые id, общие для акта III):** \`m_kira\` (низкие струны, тема Киры) · \`m_council\` (низкий дрон и литавры Совета) · \`m_yan\` (соло виолончели Яна) · \`m_raven\` (бас-кларнет и музыкальная шкатулка Корвина) · \`m_sabina\` (фортепиано на войлоке) · \`m_teo\` (контрабас пиццикато) · \`m_pulse\` (пульс напряжения) · \`m_hit\` (суб-удар) · \`m_end\` (стингер конечной карточки). Дыра в музыке (hole) = 0,4-0,6 с, тишина = комнатный тон, никогда не цифровой ноль.`);
  out.push('');
  out.push(`**Строка стиля серии (в конце каждого промпта кадра, слово в слово):**\n\n\`\`\`text\n${STYLE}\n\`\`\``);
  out.push('');
  out.push('**Генераторы:** FLUX.2 klein 4B (`local-oss.flux2@klein-4b-fp8`) для ключевых кадров; Wan 2.2 I2V 5B / 14B для клипов (рендер 73 кадра = 3,04 с, 81 для длинной реплики, 97 только для говорящего крупного плана); Qwen3-TTS VoiceDesign для голосов (один голос героя на оба языка); LatentSync 1.5 для липсинка (InfiniteTalk кандидат). Референсы: 1 = `front.png` героя, 2 = ракурс или эмоция, 3 = мастер-план локации или макро предмета.');
  out.push('');
  out.push('## Сцены и клипы / Scenes and shots');
  out.push('');
  for (const sc of ep.scenes) {
    out.push(`### s${pad(sc.n)}. ${sc.t} / ${sc.tEn} · ${sc.t0.toFixed(1)}-${sc.t1.toFixed(1)} с`);
    out.push(`*${sc.set}*`);
    out.push('');
    for (const sh of sc.shots) {
      out.push(`#### ${id(sc, sh)} · ${sh.s.toFixed(1)} с · render ${sh.rf} · ${sh.fr}${sh.peak ? ' · **' + sh.peak + '**' : ''}`);
      out.push('');
      out.push(`- **Камера / Camera:** ${sh.cam}. **Оптика и свет / Lens & light:** ${sh.lens}.`);
      out.push(`- **Локация / Location:** ${LOCNAME[sh.loc]}, свет \`${LOC[sh.loc] && LOC[sh.loc].light && LOC[sh.loc].light[sh.lt] ? sh.lt : 'особый'}\`${sh.tod ? '; ' + sh.tod : ''}.`);
      const chs = (sh.ch || []).map(([cid, pos, mode]) => `\`${cid}\` (${pos}${mode === 'noblock' ? '; лица в кадре нет, паспорт не вставляется, только одежда/руки' : ''})`);
      out.push(`- **Герои / Characters:** ${chs.length ? chs.join(', ') : 'нет людей в фокусе'}${sh.add ? '. Поверх паспорта: ' + Object.entries(sh.add).map(([k, v]) => `\`${k}\` + «${v}»`).join('; ') : ''}.`);
      out.push(`- **Действие / Action:** ${sh.act}`);
      out.push(`- **Эмоция / Emotion:** ${sh.emo}`);
      if (sh.cont) out.push(`- **Непрерывность / Continuity:** ${sh.cont}`);
      out.push(`- **Still prompt (EN):**`);
      out.push('');
      out.push('  ```text\n  ' + keyframe(sh) + '\n  ```');
      out.push('');
      out.push(`- **Motion prompt (EN):** ${sh.mo}`);
      const L = sh.ln ? (Array.isArray(sh.ln) ? sh.ln : [sh.ln]) : [];
      for (const l of L) {
        out.push(`- **Реплика / Line:** **${RU[l.sp]}${l.lip ? '' : ' (за кадром / off-lip)'}:** «${l.ru}» / **${EN[l.sp]}:** "${l.en}"`);
        out.push(`  - Подача RU: ${l.dr} · Delivery EN: ${l.de}`);
        out.push(`  - Губы видны / lipVisible: **${l.lip ? 'да / yes' : 'нет / no'}** · voiceAt ${l.at >= 0 ? '+' : ''}${l.at.toFixed(1)} с · voiceTextRu: «${l.vr || voiceRu(l.ru)}» · voiceTextEn: "${l.ve || voiceEn(l.en)}" · слоги RU/EN ${sylRu(l.ru)}/${sylEn(l.en)}`);
      }
      for (const x of sh.ex || []) out.push(`- **Доп. голоса / extraVoices:** ${x}`);
      out.push(`- **Звук / SFX:** ${sh.sfx}`);
      out.push(`- **Музыка / Music:** ${sh.mus}`);
      out.push(`- **Графика / Graphics:** ${sh.gfx || 'нет / none'}`);
      out.push(`- **Референсы / Refs:** ${sh.refs || autoRefs(sh)}`);
      out.push(`- **Генератор / Generator:** ${sh.gen}; дублей / takes ${sh.tk}. **Запасной вариант / Fallback:** ${sh.fb}`);
      out.push('');
    }
  }
  out.push('## Клиффхэнгер / Cliffhanger shot');
  out.push('');
  out.push(ep.cliff);
  out.push('');
  out.push('## Только реплики / Lines only');
  out.push('');
  out.push('| Клип | RU | EN | Губы |\n|---|---|---|---|');
  for (const l of lines) out.push(`| ${l.shot} | **${RU[l.sp]}:** ${l.ru} | **${EN[l.sp]}:** ${l.en} | ${l.lip ? 'да' : 'нет'} |`);
  out.push('');
  out.push('## Состояние в конце серии / End-state continuity');
  out.push('');
  for (const c of ep.endState) out.push(`- ${c}`);
  out.push('');
  out.push('## Риски для генератора и обходы / Generator risks and workarounds');
  out.push('');
  out.push('| Риск | Обход в этом сценарии |\n|---|---|');
  for (const [a, b] of ep.risks) out.push(`| ${a} | ${b} |`);
  out.push('');
  out.push('## Приёмка / Acceptance check');
  out.push('');
  out.push(`- Хук в первые 3 с: ${ep.accept.hook}`);
  out.push(`- Тест без звука: ${ep.accept.silent}`);
  out.push(`- Плотность: ${lines.length} реплик, ${ruWords} русских слов на ${total.toFixed(0)} с (норма 55-95 слов, 10-16 реплик на 75 с).`);
  out.push(`- Реплики с губами: ${lipN}; во всех говорящих ключевых кадрах губы сомкнуты в первом кадре.`);
  out.push('- Паспорта вставлены дословно из `series.json`; лица по сторонам КАДРА; ни один кадр не отражается зеркально.');
  out.push('- 16+: насилие только «до» и «после», крови не больше тонкой линии; поцелуев в кадре нет; слёз-дорожек нет; текст только графикой.');
  out.push('');
  return { md: out.join('\n'), total, nShots, lines, lipN, ruWords, issues, nScenes: ep.scenes.length };
}
function autoRefs(sh) {
  const c = (sh.ch || []).filter(x => x[2] !== 'noblock');
  if (!c.length) return `1 = мастер-план \`${sh.loc}\`${sh.prop ? `, 2 = макро \`${sh.prop}\`` : ''}`;
  const base = c[0][0];
  return `1 = \`${base}/front.png\`, 2 = \`${base}/${sh.ref2 || 'three_quarter'}.png\`${c[1] ? ` (второй герой: \`${c[1][0]}/front.png\` вместо 2)` : ''}, 3 = ${sh.prop ? `макро \`${sh.prop}\`` : `мастер-план \`${sh.loc}\``}`;
}
export function write(ep) {
  const r = render(ep);
  fs.mkdirSync(ROOT + '/episodes', { recursive: true });
  fs.writeFileSync(`${ROOT}/episodes/e${ep.n}.md`, r.md, 'utf8');
  return r;
}
