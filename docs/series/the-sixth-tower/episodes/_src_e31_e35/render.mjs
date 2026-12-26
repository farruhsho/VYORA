// Renders episode data files (eNN.mjs) into production scripts (Markdown).
// Blocks, marks sentences, prop texts and the style line are pasted word for word from series.json.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SERIES = 'C:/project/dastovia-series/docs/series/the-sixth-tower/series.json';
const OUT = 'C:/project/dastovia-series/docs/series/the-sixth-tower/episodes';
const s = JSON.parse(fs.readFileSync(SERIES, 'utf8'));
const cast = Object.fromEntries(s.cast.map(c => [c.id, c]));
const locs = Object.fromEntries(s.locations.map(l => [l.id, l]));
const props = Object.fromEntries(s.props.map(p => [p.id, p]));
const STYLE = s.style;
const PLACE = {
  augusta_office: 'in a tall dark study high in a skyscraper, dark burgundy-stained wood panelling, a massive black desk with a single brass lamp, a tall window behind the desk with rain running down the glass and a blurred night city',
  crown_roof: 'on the open concrete rooftop helipad of a glass skyscraper, low steel railings, the whole city spread far below down to the bay',
  orlan_library: 'in a two-storey private library of an old stone mansion, dark walnut shelves of leather-bound books, a stone fireplace with a low fire, deep blue velvet armchairs, tall windows with rain outside',
  visiting_room: 'in a narrow bare visiting room of a detention centre, pale grey walls, a steel counter with a thick frosted glass partition along one side, a caged ceiling light, a heavy steel door in the end wall',
  parking_garage: 'in a deep underground car park of raw concrete, a low ceiling with long rows of fluorescent tubes, a wet floor reflecting the lights, painted concrete pillars, a long black sedan',
  sixth_tower_hq: 'on an upper floor of a burned-out skyscraper shell, blackened concrete columns and soot-streaked walls, half the outer wall open to the wind with the night city and the bay beyond, a long steel work table with neatly stacked folders and a single work lamp',
  night_pier: 'on a long old wooden pier over a dark cold bay, black planks, iron mooring posts and coiled ropes, a single tall lamp post, the glittering glass skyline across the water',
  memorial_gallery: 'in a long cold memorial gallery of pale grey stone with tall narrow windows, rows of white lilies on low stands, a closed black lacquered coffin on a stone plinth at the end',
  velgrad_exteriors: 'a fictional coastal megacity of glass skyscrapers above a cold dark bay, five tall towers and a sixth tower standing as a blackened burned-out skeleton on the shore, no people',
  corvin_conservatory: 'inside a tall glass conservatory on a harbour roof, dark tropical plants and white orchids, a black wrought-iron frame, warm steam, fogged glass with harbour lights beyond',
};
const lightOf = (c, sc) => (c.light || sc.light || (locs[c.loc || sc.loc].light[c.ls || sc.ls]) || (c.ls || sc.ls)).replace(/\s*\([\d, ]+\)/g, '');

const base = id => cast[cast[id].lookOf || id] || cast[id];
const marks = id => base(id).marksSentence || '';
const wardrobe = id => { const b = cast[id].block; const m = b.match(/wearing (.*?), colour palette/); return m ? m[1] : (b.includes('seen from behind') ? 'со спины: ' + b.split('wearing ')[1] : b); };
const sexOf = id => (base(id).sex || (['augusta','sabina','kira','mariam','elina'].includes(base(id).id) ? 'female' : 'male'));

const NAME = { kira: 'КИРА', augusta: 'АВГУСТА', yan: 'ЯН', damir: 'ДАМИР', teo: 'ТЕО', sabina: 'САБИНА', corvin: 'КОРВИН', rem: 'РЕМ', timur: 'ТИМУР', aris: 'АРИС' };
const NAME_EN = { kira: 'KIRA', augusta: 'AUGUSTA', yan: 'YAN', damir: 'DAMIR', teo: 'TEO', sabina: 'SABINA', corvin: 'CORVIN', rem: 'REM', timur: 'TIMUR', aris: 'ARIS' };
const spk = w => NAME[w] || w;
const spkEn = (w, en) => NAME_EN[w] || en || w;

const FR = {
  ECU: ['Extreme close-up', 'очень крупный', '85mm lens, focus on the eyes'],
  CU: ['Close-up', 'крупный', '85mm lens, focus on the eyes, background a bokeh of lights'],
  MCU: ['Medium close-up', 'средне-крупный', '85mm lens, face 280-320 px wide in the 704 frame'],
  MS: ['Medium shot', 'средний', '40mm anamorphic'],
  MW: ['Medium wide shot', 'средне-общий', '28mm'],
  WS: ['Wide shot', 'общий', '24mm, geography only'],
  INS: ['Macro insert', 'вставка, макро', '100mm macro'],
};
const ANG = { eye: ['at eye level', 'на уровне глаз'], low: ['from a low angle', 'снизу'], high: ['from a high angle', 'сверху'], top: ['from directly above', 'строго сверху'], side: ['from the side', 'сбоку'], back: ['from behind', 'из-за спины'] };
const CAM = { static: ['static locked camera', 'статика'], push: ['slow push-in', 'медленный наезд'], pull: ['slow pull-out', 'медленный отъезд'], hand: ['subtle handheld', 'ручная камера, едва'], pan: ['slow pan', 'медленная панорама'], tilt: ['slow tilt', 'медленный наклон'] };
const GEN = {
  lip: 'Wan 2.2 5B I2V + LatentSync 1.5 (InfiniteTalk как запасной)',
  i2v5: 'Wan 2.2 5B I2V',
  i2v14: 'Wan 2.2 14B I2V, запасной 5B',
  flf: 'Wan 2.2 14B, первый и последний кадр (оба из FLUX.2 klein), запасной 5B',
  t2v: 'Wan 2.2 5B T2V (без лиц; keyframePrompt + motionPrompt одной строкой), первые 18 кадров срезать',
  still: 'FLUX.2 klein 4B кадр + лёгкий наезд в монтаже (без генерации движения)',
};

const ruSyl = t => (t.match(/[аеёиоуыэюяАЕЁИОУЫЭЮЯ]/g) || []).length;
const enSyl = t => t.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean).reduce((n, w) => {
  const map = { "i've": 1, "it's": 1, "don't": 1, "didn't": 2, "fifty-two": 3, "you're": 1, "he's": 1, "must've": 2, "drowning's": 3, "mother's": 2, "father's": 2, "corvin's": 2, "every": 2, "everything": 3, "evening": 2 };
  if (map[w]) return n + map[w];
  let v = (w.replace(/e$/, '').match(/[aeiouy]+/g) || []).length; if (/le$/.test(w) && w.length > 2) v++; return n + Math.max(1, v);
}, 0);
const words = t => t.replace(/[«»"—–.,!?…:;]/g, ' ').split(/\s+/).filter(Boolean).length;

function framingSentence(c) {
  const [en] = FR[c.fr]; const a = ANG[c.ang || 'eye'][0];
  return `${en} ${a}, vertical 9:16 frame`;
}

function stillPrompt(c, sc) {
  const light = lightOf(c, sc);
  const parts = [framingSentence(c)];
  let act = c.kp;
  if (c.line && c.line.lip) {
    const w = c.line.who; const her = sexOf(c.front || (c.ch && c.ch[0])) === 'female' ? 'she' : 'he';
    act += `, lips closed and softly pressed together, the moment before ${her} speaks`;
  }
  parts.push(act);
  for (const id of (c.ch || [])) { parts.push(cast[id].block + (marks(id) ? '. ' + marks(id) : '')); }
  if (c.prop) for (const p of [].concat(c.prop)) parts.push(props[p].text);
  parts.push(c.place || (c.loc && c.loc !== sc.loc ? PLACE[c.loc] : (sc.place || PLACE[sc.loc])));
  parts.push(light);
  parts.push(STYLE);
  return parts.map(x => x.replace(/\.$/, '')).join('. ') + '.';
}

function renderFrames(c) {
  if (c.s <= 2.7) return 73; if (c.s <= 3.05) return 81; return 97;
}

const warn = [];
export async function render(file) {
  const ep = (await import(pathToFileURL(file).href + '?t=' + Date.now())).default;
  const N = String(ep.n).padStart(2, '0');
  let t = 0, clips = 0, takes = 0, lipClips = 0;
  const lines = []; const looks = new Set(); const locsUsed = new Set();
  const body = [];
  ep.scenes.forEach((sc, i) => {
    const sid = 's' + String(i + 1).padStart(2, '0');
    const t0 = t;
    const sb = [];
    sc.clips.forEach((c, k) => {
      const id = `e${N}-${sid}-${'abcd'[k]}`;
      const loc = c.loc || sc.loc; const ls = c.ls || sc.ls; locsUsed.add(loc);
      (c.ch || []).forEach(x => looks.add(x));
      clips++; takes += c.takes || 2; if (c.line && c.line.lip) lipClips++;
      const rf = renderFrames(c);
      const fr = FR[c.fr]; const an = ANG[c.ang || 'eye'];
      const L = [];
      L.push(`#### ${id} · ${c.s.toFixed(1)} с · ${(t).toFixed(1)}-${(t + c.s).toFixed(1)} с · рендер ${rf} кадров`);
      L.push('');
      L.push(`- **Кадр:** ${fr[1]} (${c.fr}), ${an[1]} · **Камера:** ${CAM[c.cam][1]} (${CAM[c.cam][0]}) · **Оптика и свет:** ${fr[2]}; ${'свет `' + ls + '`: ' + lightOf(c, sc)}`);
      L.push(`- **Действие (начало → конец):** ${c.act}`);
      L.push(`- **Эмоция:** ${c.emo || (c.ch && c.ch.length ? '—' : '— (кадр без лица: предмет, место или рука)')}`);
      if (c.ch && c.ch.length) L.push(`- **В кадре:** ${c.ch.map(x => `${cast[x].nameRu} \`${x}\`${c.front === x || (c.ch.length === 1 && !c.noFront) ? ' (фронтально)' : ''}, ${c.side && c.side[x] ? c.side[x] + ', ' : ''}${wardrobe(x)}`).join('; ')}`);
      else L.push(`- **В кадре:** людей нет${c.who ? ' (' + c.who + ')' : ''}`);
      L.push(`- **Локация:** \`${loc}\` (${locs[loc].nameRu}), состояние \`${ls}\`${' · **Непрерывность:** ' + [c.cont, sc.cont, ep.cont].filter(Boolean).join('; ')}`);
      if (c.line) {
        const l = c.line;
        const rs = ruSyl(l.ru), es = enSyl(l.en), wr = words(l.ru), we = words(l.en);
        const ratio = es / rs;
        if (ratio < 0.8 || ratio > 1.2) warn.push(`${id} syllables RU ${rs} EN ${es} (${ratio.toFixed(2)}): ${l.ru} | ${l.en}`);
        if (wr > 9 || we > 9) warn.push(`${id} too many words ${wr}/${we}`);
        lines.push({ id, who: l.who, en: l.en, ru: l.ru, lip: l.lip, off: l.off });
        L.push(`- **Реплика:**`);
        L.push(`  > **${spk(l.who)}${l.off ? ' (' + l.off + ')' : ''}:** «${l.ru}»  `);
        L.push(`  > **${spkEn(l.who)}${l.offEn ? ' (' + l.offEn + ')' : ''}:** "${l.en}"`);
        L.push(`  - Подача RU: ${l.dru}`);
        L.push(`  - Delivery EN: ${l.den}`);
        L.push(`  - Губы видны: **${l.lip ? 'да' : 'нет'}** · начало ${l.at >= 0 ? '+' : ''}${(l.at ?? 0).toFixed(1)} с от начала клипа · слогов RU ${rs} / EN ${es} · voiceText RU: «${l.vru || l.ru}» · voiceText EN: "${l.ven || l.en}"`);
      }
      for (const x of (c.xv || [])) {
        lines.push({ id, who: x.who, en: x.en, ru: x.ru, extra: true });
        L.push(`- **Голос за кадром:** ${x.who}: «${x.ru}» / "${x.en}"${x.note ? ' · ' + x.note : ''}`);
      }
      L.push(`- **Звук:** ${c.sfx || '—'}`);
      L.push(`- **Музыка:** ${c.mus || '—'}`);
      L.push(`- **Графика и субтитры:** ${c.gfx ? `RU «${c.gfx.ru}» / EN "${c.gfx.en}"${c.gfx.note ? ' · ' + c.gfx.note : ''}` : (c.line || (c.xv && c.xv.length) ? 'только субтитры реплики, в каждой версии на своём языке' : '—')}`);
      const sp = stillPrompt(c, sc);
      if (c.line && c.line.lip && /parted|mouth open|open mouth/i.test(sp)) warn.push(`${id} L23 parted lips`);
      const mw = words(c.mp); if (mw < 30 || mw > 70) warn.push(`${id} motion words ${mw}`);
      L.push(`- **Still prompt (EN, FLUX.2 klein 4B):**`);
      L.push('');
      L.push('  ```text');
      L.push('  ' + sp);
      L.push('  ```');
      L.push(`- **Motion prompt (EN, ${mw} слов):**`);
      L.push('');
      L.push('  ```text');
      L.push('  ' + c.mp);
      L.push('  ```');
      const r1 = (c.ch && c.ch.length) ? `1 = \`${(c.front || c.ch[0])}/front.png\`` : `1 = ${c.r1 || (c.prop ? '`props/' + [].concat(c.prop)[0] + '.png`' : '`plates/' + loc + '.png`')}`;
      L.push(`- **Референсы:** ${r1} · 2 = ${c.r2 || '—'} · 3 = ${c.r3 || (c.prop && c.ch && c.ch.length ? '`props/' + [].concat(c.prop)[0] + '.png`' : '`plates/' + loc + '_' + ls + '.png`')}`);
      L.push(`- **Генератор:** ${GEN[c.gen]}; дублей ${c.takes || 2} · **Если два дубля не вышли:** ${c.fb}`);
      L.push('');
      sb.push(L.join('\n'));
      t += c.s;
    });
    body.push(`### ${sid}. ${sc.t} · ${t0.toFixed(1)}-${t.toFixed(1)} с${sc.beat ? ' · бит ' + sc.beat : ''}\n*${locs[sc.loc].nameRu} (\`${sc.loc}\`), свет \`${sc.ls}\`. ${sc.d}*\n\n` + sb.join('\n'));
  });
  const total = t + 0.5;
  const ruWords = lines.reduce((n, l) => n + words(l.ru), 0);
  const enWords = lines.reduce((n, l) => n + words(l.en), 0);
  if (ruWords < 55 || ruWords > 95) warn.push(`e${N} RU words ${ruWords}`);
  if (total < 60 || total > 90) warn.push(`e${N} total ${total}`);
  const H = [];
  H.push(`# ШЕСТАЯ БАШНЯ. Серия ${ep.n}. «${ep.titleRu}»`);
  H.push(`# THE SIXTH TOWER. Episode ${ep.n}. "${ep.titleEn}"`);
  H.push('');
  H.push(`Длина ${t.toFixed(1)} с картинки + 0,5 с хвоста на чёрном = **${total.toFixed(1)} с** (цель 70-75 с) · сцен ${ep.scenes.length} · клипов ${clips}, дублей ${takes} · реплик ${lines.length} (из них голосов за кадром ${lines.filter(l => l.extra).length}), слов RU ${ruWords} / EN ${enWords} · клипов с видимыми губами ${lipClips}.`);
  H.push(`**Доступ: закрыто** (locked): одна проверенная досмотренная реклама открывает серию, либо монеты, либо подписка. Не бесплатная серия.${ep.flags ? ' **Метки:** ' + ep.flags + '.' : ''}`);
  H.push(`Рейтинг 16+. Весь контент сгенерирован ИИ и помечен на платформе. Генерация только на бесплатных локальных моделях: FLUX.2 klein 4B (\`local-oss.flux2@klein-4b-fp8\`), Wan 2.2 I2V 14B/5B, Qwen3-TTS VoiceDesign, LatentSync 1.5. Ничего не генерировалось при написании.`);
  H.push('');
  H.push(`**За минуту.** ${ep.sumRu}`);
  H.push('');
  H.push(`**In one minute.** ${ep.sumEn}`);
  H.push('');
  H.push(`**Волна мурашек / goosebumps wave:** ${ep.wave}`);
  H.push('');
  H.push(`**Яркие моменты (каждые ~13 с):** ${ep.bright}`);
  H.push('');
  H.push(`**Реакции:** ${ep.reactions}`);
  H.push('');
  H.push(`**Стороны кадра.** ${ep.sides}`);
  H.push('');
  if (ep.notes) { H.push(`### Решения автора серии`); ep.notes.forEach(n => H.push(`- ${n}`)); H.push(''); }
  H.push(`### Образы серии: паспорта дословно из \`series.json\``);
  H.push('');
  H.push('Каждый паспорт ниже уже вставлен слово в слово в каждый still prompt, где герой в кадре, вместе с предложением меток основного образа. Сюда не править: паспорта правятся только в `build.mjs`.');
  H.push('');
  for (const id of looks) {
    H.push(`- **\`${id}\`** (${cast[id].nameRu} / ${cast[id].nameEn}, ${cast[id].age}):`);
    H.push('');
    H.push('  ```text');
    H.push('  ' + cast[id].block);
    H.push('  ```');
    if (marks(id)) H.push(`  Метки: ${marks(id)}`);
    H.push('');
  }
  H.push(`**Строка стиля серии** (в конце каждого still prompt): \`${STYLE}\``);
  H.push('');
  H.push(`**Локации серии:** ${[...locsUsed].map(l => `\`${l}\` (${locs[l].nameRu})`).join(', ')}.`);
  H.push('');
  H.push('## Сцены');
  H.push('');
  const F = [];
  F.push(`## Клиффхэнгер`);
  F.push('');
  F.push(ep.cliff);
  F.push('');
  F.push(`Чёрный экран на последнем слоге, 0,5 с комнатного тона (не цифровой ноль), затем финальная карточка 1,5 с: RU «Продолжение в серии ${ep.n + 1}» / EN "Continued in episode ${ep.n + 1}" и метка «Создано ИИ» / "AI-generated".`);
  F.push('');
  F.push(`## Состояние в конце серии / end-state continuity`);
  F.push('');
  ep.end.forEach(x => F.push(`- ${x}`));
  F.push('');
  F.push(`## Риски генератора и обходы`);
  F.push('');
  F.push('| Риск | Где | Обход в этой серии |');
  F.push('|---|---|---|');
  ep.risks.forEach(r => F.push(`| ${r[0]} | ${r[1]} | ${r[2]} |`));
  F.push('');
  if (ep.dev && ep.dev.length) {
    F.push(`## Отклонения от плана серии`);
    F.push('');
    ep.dev.forEach(x => F.push(`- ${x}`));
    F.push('');
  }
  F.push(`## Порядок съёмки`);
  F.push('');
  F.push(ep.order);
  F.push('');
  F.push(`## Только реплики, RU (для читки вслух)`);
  F.push('');
  lines.forEach(l => F.push(l.extra ? `- *${l.who}: ${l.ru}*` : `- **${spk(l.who)}${l.off ? ' (' + l.off + ')' : ''}:** ${l.ru}`));
  F.push('');
  F.push(`## Lines only, EN (table read)`);
  F.push('');
  lines.forEach(l => F.push(l.extra ? `- *${l.who}: ${l.en}*` : `- **${spkEn(l.who)}:** ${l.en}`));
  F.push('');
  const md = H.join('\n') + '\n' + body.join('\n') + '\n' + F.join('\n');
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `e${N}.md`), md);
  console.log(`e${N}: ${t.toFixed(1)}s + 0.5, scenes ${ep.scenes.length}, clips ${clips}, lines ${lines.length}, RU words ${ruWords}, EN words ${enWords}, lip ${lipClips}, bytes ${md.length}`);
}

for (const f of process.argv.slice(2)) { warn.length = 0; await render(path.resolve(f)); warn.forEach(w => console.log('  WARN', w)); }
