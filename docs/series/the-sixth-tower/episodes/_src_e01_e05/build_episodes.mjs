// Builds episodes/eNN.md (production scripts, episodes 1-5) from episodes/_src_e01_e05/eNN.data.mjs.
// Character blocks, marks sentences, location plates and the style line are read from ../../series.json,
// so every keyframe prompt quotes the bible word for word. Run: node episodes/_src_e01_e05/build_episodes.mjs [1 2 3]
// Nothing here calls a model, the GPU or the network.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const series = JSON.parse(readFileSync(join(root, 'series.json'), 'utf8'));
const STYLE = series.style;
const cast = Object.fromEntries(series.cast.map(c => [c.id, c]));
const locs = Object.fromEntries(series.locations.map(l => [l.id, l]));
const props = Object.fromEntries(series.props.map(p => [p.id, p]));

// Light states that the bible does not list yet, used by these episodes (proposed for build.mjs).
const extraLight = {
  augusta_office: { dawn: 'pale grey-pink dawn light through the tall window behind the desk, the brass lamp still burning warm, long soft shadows' },
  kira_car: { garage: 'cold green-white fluorescent light from the car park falling through the wet side window, the cabin otherwise dark' },
  night_pier: { flashback_cold: 'the same pier five years ago after the fall: wet planks, the festive amber string lights on the rail dimmed and swaying, cold mist, blue night' },
};
// Soft background phrase for close shots (still-prompt.md: leave the plate out of close-ups, describe blur).
const bg = {
  crown_hall: 'behind, out of focus: warm candle flames, a crystal chandelier and the glittering night city through tall windows as oval bokeh',
  augusta_office: 'behind, out of focus: dark burgundy wood panelling, a brass desk lamp glow and a tall window onto the blurred city',
  sixth_tower_hq: 'behind, out of focus: blackened concrete columns, a warm work lamp and the night city through the open wall as bokeh',
  night_pier: 'behind, out of focus: the old wooden pier rail, a sodium-amber lamp cone and the city skyline across the dark bay as bokeh',
  parking_garage: 'behind, out of focus: raw concrete pillars and long rows of cold fluorescent tubes reflected in a wet floor',
  corvin_conservatory: 'behind, out of focus: dark tropical leaves, white orchids, glowing steam and harbour lights through fogged glass',
  kira_car: 'behind, out of focus: black leather seats and a rain-beaded side window with smeared lights',
  velgrad_exteriors: 'behind, out of focus: the lights of glass towers over a dark bay',
};
// Background phrases for close shots in light states whose bible plate is a night plate.
const bgLt = {
  'crown_hall.dawn': 'behind, out of focus: burned-down candles, a crystal chandelier and tall windows full of pale pink dawn haze as soft bokeh',
  'augusta_office.dawn': 'behind, out of focus: dark burgundy wood panelling, a brass desk lamp glow and a tall window full of pale dawn haze',
  'night_pier.flashback': 'behind, out of focus: the old pier rail strung with glowing warm festive bulbs and mist over the dark bay as bokeh',
  'night_pier.flashback_cold': 'behind, out of focus: the old pier rail with dimmed swaying festive bulbs and cold mist over the dark bay as bokeh',
  'kira_car.garage': 'behind, out of focus: black leather seats and a rain-beaded side window with cold car park lights',
};
// The bible plates describe the night state. A different light state must not inherit night-only details
// (rain on the glass, a night city, a full hall, rain over a dry flashback pier).
function plateFor(s, plate) {
  let p = plate;
  if (s.lt === 'dawn') p = p.replace(/ at night\b/g, ' at dawn').replace(/with rain running down the glass and a blurred night city/g, 'onto a blurred city in pale dawn haze').replace(/glittering night city/g, 'city in pale dawn haze');
  if (s.loc === 'crown_hall' && s.lt === 'dawn') p = p.replace(/dozens of guests in evening clothes as soft dark out-of-focus shapes/, 'the hall empty, chairs pushed back, the candles burned down');
  if (s.loc === 'night_pier' && /^flashback/.test(s.lt)) p = p.replace(/, fine rain falling/, ', no rain');
  if (s.loc === 'night_pier' && s.lt === 'flashback') p = p.replace(/wet black planks/, 'dry dark planks');
  return p;
}
const lensOf = f => {
  const t = f.toUpperCase();
  if (t.includes('МАКРО') || t.includes('MACRO')) return '100 мм макро';
  if (t.startsWith('ECU') || t.startsWith('CU') || t.startsWith('MCU')) return '85 мм, фокус на глазах, фон в овальном боке';
  if (t.startsWith('MS') || t.startsWith('MW')) return '40 мм анаморфот';
  return '24-28 мм (только география и действие)';
};
const close = f => /^(ECU|CU|MCU)/i.test(f);
const ruV = s => (s.toLowerCase().match(/[аеёиоуыэюя]/g) || []).length;
const enV = s => s.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean).reduce((n, w) => {
  let k = (w.replace(/'/g, '').match(/[aeiouy]+/g) || []).length;
  if (/[^aeiou]e$/.test(w) && !/le$/.test(w) && k > 1) k--;
  if (/[^aeiouytd]ed$/.test(w) && k > 1) k--;
  return n + Math.max(1, k);
}, 0);
const words = s => (s.match(/[A-Za-zА-Яа-яЁё0-9-]+/g) || []).filter(w => w !== '-').length;
const nameRu = id => (cast[id]?.nameRu || id).split(' ')[0].toUpperCase();
const nameEn = id => (cast[id]?.nameEn || id).split(' ')[0].toUpperCase();
const wardrobe = id => { const b = cast[id].block; const i = b.indexOf('wearing'); return i < 0 ? b : b.slice(i); };
const fmt = n => n.toFixed(1);

function keyframe(s) {
  const ids = s.ch || [];
  const lock = ids.length
    ? 'Identity lock: ' + ids.map(id => `${cast[id].nameEn} is exactly the same person as in ${id === ids[0] ? 'images 1 and 2' : 'her or his own reference images'}: the same face, bone structure, hair, marks and clothes, unchanged.`).join(' ') + ' ' + ids.map(id => cast[id].marksSentence || '').filter(Boolean).join(' ')
    : '';
  let body = s.kf.replace(/\{(\w+)\}/g, (_, id) => { if (!cast[id]) throw new Error(`unknown cast id ${id} in ${s.id}`); return cast[id].block; });
  for (const id of ids) if (!body.includes(cast[id].block)) throw new Error(`${s.id}: block of ${id} missing in keyframe`);
  if (s.ln && s.ln.lip) {
    const sp = s.ln.w; const sex = cast[sp]?.sex || (/^(kira|augusta|sabina|elina|mariam)/.test(sp) ? 'female' : 'male'); const pr = sex === 'female' ? 'she' : 'he';
    if (!/lips closed and softly pressed together/.test(body)) body += ` The speaker's lips are closed and softly pressed together, the moment before ${pr} speaks.`;
  }
  if (/parted lips|lips parting|mouth open/i.test(body)) throw new Error(`${s.id}: L23 open mouth in keyframe`);
  // A shot with nobody in frame (insert, plate) has no face: light words must not ask for one.
  if (!ids.length) body = body.replace(/ on one side of the face, the warm brass lamp glow on the other/g, ' from one side, the warm brass lamp glow from the other').replace(/ from the side on the face\b/g, ' from the side').replace(/ (across|on) the face\b/g, '');
  const L = locs[s.loc]; const light = (extraLight[s.loc] || {})[s.lt] || L.light[s.lt];
  if (!light) throw new Error(`${s.id}: no light state ${s.lt} for ${s.loc}`);
  const place = close(s.fr) ? (bgLt[s.loc + '.' + s.lt] || bg[s.loc]) : 'Place: ' + plateFor(s, L.plate.replace(', ' + STYLE, '').replace(STYLE, ''));
  const pl = place.charAt(0).toUpperCase() + place.slice(1);
  return [lock, body, pl.endsWith('.') ? pl : pl + '.', 'Light: ' + light + '.', STYLE].filter(Boolean).join(' ');
}

function refs(s) {
  if (s.refs) return s.refs;
  const r = []; const id = (s.ch || [])[0];
  if (id) {
    r.push(`1 = cast/${id}/front.png`);
    r.push(`2 = cast/${id}/${s.em || (/^(WS|MW|MS)/i.test(s.fr) ? 'full_body' : 'three_quarter')}.png`);
  }
  if (s.prop) r.push(`${r.length + 1} = props/${s.prop}.png`);
  else r.push(`${r.length + 1} = plates/${s.loc}${s.lt && s.lt !== 'night' ? '_' + s.lt : ''}.png`);
  if ((s.ch || []).length > 1) r.push(`доп.: ${(s.ch).slice(1).map(i => `cast/${i}/front.png`).join(', ')} (второй персонаж, в расфокусе или в профиль)`);
  return r.join('; ');
}

export async function build(n) {
  const nn = String(n).padStart(2, '0');
  const ep = (await import(pathToFileURL(join(here, `e${nn}.data.mjs`)).href)).default;
  const shots = ep.scenes.flatMap(sc => sc.shots.map(s => ({ ...s, scene: sc })));
  let t = 0; const warn = []; let prev = null;
  for (const s of shots) {
    s.t0 = t; t += s.sec;
    if (!s.ct) {
      const who = (s.ch || []).map(id => `${cast[id].nameRu} в образе \`${id}\``).join(', ');
      s.ct = `Без изменений от ${prev ? prev.id : 'начала серии'}${who ? ': ' + who + ' (костюм и метки по паспорту)' : ''}; свет \`${s.loc}.${s.lt}\`${ep.carry ? '. Держать: ' + ep.carry : ''}.`;
    }
    prev = s;
    s.frames = s.frames || (s.sec <= 2.6 ? 73 : s.sec <= 3.0 ? 81 : 97);
    if (s.sec < 1.5 && !s.short) warn.push(`${s.id}: ${s.sec}s < 1.5`);
    if (s.sec > 3.6) warn.push(`${s.id}: ${s.sec}s > 3.6`);
    s.key = keyframe(s);
    const mw = words(s.mo); if (mw < 30 || mw > 70) warn.push(`${s.id}: motion prompt ${mw} words`);
    if (s.ln) {
      const r = ruV(s.ln.ru), e = enV(s.ln.en); s.ln.syl = [r, e];
      if (e / r < 0.8 || e / r > 1.2) warn.push(`${s.id}: syllables RU ${r} / EN ${e} = ${(e / r).toFixed(2)}`);
      if (words(s.ln.ru) > 9) warn.push(`${s.id}: line over 9 words`);
      if (s.ln.lip && (s.ch || [])[0] !== s.ln.w) warn.push(`${s.id}: lip speaker ${s.ln.w} is not the first character`);
    }
  }
  const total = t; const tail = 0.5, card = 1.5;
  const allLines = shots.filter(s => s.ln).map(s => s.ln);
  const lip = shots.filter(s => s.ln && s.ln.lip).length;
  const wordsRu = allLines.reduce((a, l) => a + words(l.ru), 0);
  const wordsEn = allLines.reduce((a, l) => a + words(l.en), 0);
  const takes = shots.reduce((a, s) => a + (s.tk || (s.k ? 3 : 2)), 0);
  const insertCount = shots.filter(s => /МАКРО|MACRO|ВСТАВКА/i.test(s.fr)).length;

  const o = [];
  o.push(`# ШЕСТАЯ БАШНЯ. Серия ${n}. «${ep.titleRu}» / THE SIXTH TOWER. Episode ${n}. "${ep.titleEn}"`, '');
  o.push(`**${ep.free ? 'Бесплатно / Free' : 'Закрыто / Locked'}**${ep.flags ? ' · ' + ep.flags : ''} · длина ${fmt(total)} с картинки + ${tail} с хвост + ${card} с конечная карточка = ${fmt(total + tail + card)} с (цель ${ep.target} с) · сцен ${ep.scenes.length} · клипов ${shots.length}, дублей ${takes} · вставок ${insertCount} · реплик ${allLines.length} (слов RU ${wordsRu}, EN ${wordsEn}) · клипов с видимыми губами ${lip}`, '');
  o.push(`Файл собран \`node episodes/_src_e01_e05/build_episodes.mjs ${n}\` из \`episodes/_src_e01_e05/e${nn}.data.mjs\`; паспорта героев, метки, планы локаций и строка стиля подставлены из \`series.json\` слово в слово. Правьте данные, не этот файл. 16+: насилие только «до» и «после», крови нет; всё содержимое сгенерировано ИИ и помечено на платформе. Весь текст на экране (счётчики, имена, сообщения) делается графикой монтажа, генератор текст не рисует.`, '');
  o.push(`**За минуту.** ${ep.summaryRu}`, '');
  o.push(`**In one minute.** ${ep.summaryEn}`, '');
  o.push(`**Волна мурашек / Goosebumps wave:** ${ep.wave}`, '');
  o.push(`**Лестница реакций / Reaction ladder:** ${ep.ladder}`, '');
  o.push(`**Яркие моменты (каждые ~13 с) / Bright moments:** ${ep.bright}`, '');
  o.push(`**Сухая шутка / Dry joke:** ${ep.joke}`, '');
  o.push(`**Стороны кадра / Screen direction:** ${ep.sides}`, '');
  o.push(`**Музыка, ключи / Music cues:** ${ep.music}`, '');
  if (ep.notes) o.push(`**Что уточнено относительно плана / Sharpened from the outline:**`, '', ...ep.notes.map(x => `- ${x}`), '');
  o.push(`**Порядок съёмки / Shooting order:** ${ep.order}`, '');
  o.push('## Сцены и клипы / Scenes and shots', '');
  for (const sc of ep.scenes) {
    const ss = shots.filter(s => s.scene === sc);
    o.push(`### ${sc.id}. ${sc.ru} / ${sc.en} · ${fmt(ss[0].t0)}-${fmt(ss[ss.length - 1].t0 + ss[ss.length - 1].sec)} с`, `*${sc.where}*`, '');
    for (const s of ss) {
      const sid = `e${nn}-${s.id}`;
      o.push(`#### ${sid}${s.k ? ' · ' + ({ hook: 'ХУК', rev: 'РАЗВОРОТ', cliff: 'КЛИФФХЭНГЕР', peak: 'ПИК' }[s.k] || s.k) : ''}`);
      o.push(`- **Длительность:** ${fmt(s.sec)} с на экране (${fmt(s.t0)}-${fmt(s.t0 + s.sec)}), рендер ${s.frames} кадров`);
      o.push(`- **План:** ${s.fr} · **камера:** ${s.cam} · **оптика:** ${lensOf(s.fr)} · **свет:** \`${s.loc}.${s.lt}\``);
      o.push(`- **Локация:** \`${s.loc}\` (${locs[s.loc].nameRu}) · **время:** ${s.tod || ({ night: 'ночь', dawn: 'рассвет', garage: 'ночь', rain: 'ночь, дождь', flashback: 'флешбэк, 5 лет назад', flashback_cold: 'флешбэк, 5 лет назад', storm: 'ночь, гроза' }[s.lt] || s.lt)}`);
      o.push(`- **Действие:** ${s.act}`);
      o.push(`- **Эмоция:** ${s.emo}`);
      const chs = (s.ch || []).map(id => `${cast[id].nameRu} \`${id}\`, ${cast[id].age} (${wardrobe(id)})`);
      o.push(`- **В кадре:** ${chs.length ? chs.join('; ') : '—'}${s.hands ? `; руки: ${s.hands}` : ''}${s.front ? `; фронтально: ${s.front}` : ''}`);
      if (s.ct) o.push(`- **Непрерывность:** ${s.ct}`);
      if (s.ln) {
        const l = s.ln; const off = l.off ? ` (${l.off})` : '';
        o.push(`- **Реплика:** **${nameRu(l.w)}${off}** · губы видны: ${l.lip ? 'да' : 'нет'} · начало ${l.at >= 0 ? '+' : ''}${fmt(l.at)} с от начала клипа · слоги RU ${l.syl[0]} / EN ${l.syl[1]}`);
        o.push(`  - RU: «${l.ru}» — *${l.dRu}*`);
        o.push(`  - EN: **${nameEn(l.w)}${l.off ? ` (${l.offEn || 'off'})` : ''}:** "${l.en}" — *${l.dEn}*`);
        o.push(`  - Для синтеза / voiceText: RU «${l.vRu || l.ru}» · EN "${l.vEn || l.en}"`);
      }
      if (s.ex) for (const x of s.ex) o.push(`- **Доп. голос:** ${x.who}: RU «${x.ru}» / EN "${x.en}"${x.note ? ` — *${x.note}*` : ''}`);
      o.push(`- **Звук:** ${s.sfx}`);
      o.push(`- **Музыка:** ${s.mus}`);
      if (s.gfx) o.push(`- **Графика / субтитры:** ${s.gfx}`);
      o.push(`- **Референсы:** ${refs(s)}`);
      o.push(`- **Генератор:** ${s.gen || (s.ln && s.ln.lip ? 'Wan 2.2 5B I2V + LatentSync 1.5 (InfiniteTalk кандидат)' : 'Wan 2.2 5B I2V')} · **дублей:** ${s.tk || (s.k ? 3 : 2)}`);
      o.push(`- **Если не вышло:** ${s.fb}`);
      o.push('', 'Still prompt (EN):', '```text', s.key, '```', '', 'Motion prompt (EN):', '```text', s.mo, '```', '');
    }
  }
  o.push('## Клиффхэнгер / Cliffhanger', '', ep.cliff, '');
  o.push('## Состояние в конце серии / End-state continuity', '', ep.endRu, '', ep.endEn, '');
  o.push('## Риски для генератора и обходы / Generator risks and workarounds', '', '| Риск | Где | Обход |', '|---|---|---|', ...ep.risks.map(r => `| ${r[0]} | ${r[1]} | ${r[2]} |`), '');
  o.push('## Только реплики / Lines only', '', '| Клип | Кто | RU | EN | Губы |', '|---|---|---|---|---|');
  for (const s of shots) {
    if (s.ln) o.push(`| ${s.id} | ${nameRu(s.ln.w)} / ${nameEn(s.ln.w)}${s.ln.off ? ' (' + s.ln.off + ')' : ''} | ${s.ln.ru} | ${s.ln.en} | ${s.ln.lip ? 'да' : 'нет'} |`);
    if (s.ex) for (const x of s.ex) o.push(`| ${s.id} | ${x.who} | ${x.ru} | ${x.en} | нет |`);
  }
  o.push('', `Сборка: ${new Date().toISOString().slice(0, 10)}. Предупреждения сборщика: ${warn.length ? warn.join('; ') : 'нет'}.`, '');
  writeFileSync(join(root, 'episodes', `e${nn}.md`), o.join('\n'));
  // shots.json in the shape of the writers' brief (section 5), for lint_shots.py and the production runner.
  const usedIds = [...new Set(shots.flatMap(s => s.ch || []))];
  const doc = {
    slug: `${series.slug}-e${nn}`, titleRu: ep.titleRu, titleEn: ep.titleEn, premise: ep.summaryRu, premiseEn: ep.summaryEn,
    totalSeconds: Math.round(total * 10) / 10, endTailSeconds: tail, endCardSeconds: card,
    cast: usedIds.map(id => ({ id, age: cast[id].age, block: cast[id].block })),
    shots: shots.map(s => ({
      id: s.id, displayId: `e${nn}-${s.id}`, beat: s.k || '', seconds: s.sec, renderFrames: s.frames,
      location: s.loc, light: `${s.loc}.${s.lt}`, timeOfDay: s.tod || s.lt, continuity: s.ct,
      characters: s.ch || [], frontal: s.front || (s.ln && s.ln.lip ? s.ln.w : ''), hands: s.hands || '',
      framing: s.fr, camera: s.cam, lens: lensOf(s.fr), action: s.act, emotion: s.emo,
      keyframePrompt: s.key, motionPrompt: s.mo,
      speaker: s.ln ? s.ln.w : '', lipVisible: !!(s.ln && s.ln.lip),
      lineRu: s.ln ? s.ln.ru : '', lineEn: s.ln ? s.ln.en : '',
      delivery: s.ln ? s.ln.dRu : '', deliveryRu: s.ln ? s.ln.dRu : '', deliveryEn: s.ln ? s.ln.dEn : '',
      voiceTextRu: s.ln ? (s.ln.vRu || s.ln.ru) : '', voiceTextEn: s.ln ? (s.ln.vEn || s.ln.en) : '',
      voiceAt: s.ln ? s.ln.at : 0,
      extraVoices: (s.ex || []).map(x => ({ who: x.who, ru: x.ru, en: x.en, note: x.note || '' })),
      sfx: s.sfx, sound: s.sfx, music: s.mus, graphics: s.gfx || '',
      refs: refs(s), generator: s.gen || (s.ln && s.ln.lip ? 'Wan 2.2 5B I2V + LatentSync 1.5' : 'Wan 2.2 5B I2V'),
      takes: s.tk || (s.k ? 3 : 2), fallback: s.fb,
    })),
  };
  writeFileSync(join(root, 'episodes', `e${nn}.shots.json`), JSON.stringify(doc, null, 1) + '\n');
  return { n, total, shots: shots.length, lines: allLines.length, wordsRu, wordsEn, lip, takes, warn };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const ns = process.argv.slice(2).map(Number); const list = ns.length ? ns : [1, 2, 3, 4, 5];
  for (const n of list) { const r = await build(n); console.log(JSON.stringify(r)); }
}
