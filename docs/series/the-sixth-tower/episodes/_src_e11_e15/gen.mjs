// Builds ultra-detailed episode scripts for THE SIXTH TOWER from compact episode data.
// Identity blocks, marks sentences, location plates, light states and the style line are
// pasted word for word from series.json, so the prompts can never drift from the bible.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SERIES_DIR = 'C:/project/dastovia-series/docs/series/the-sixth-tower';
const OUT_DIR = path.join(SERIES_DIR, 'episodes');
const S = JSON.parse(fs.readFileSync(path.join(SERIES_DIR, 'series.json'), 'utf8'));
const CAST = Object.fromEntries(S.cast.map(c => [c.id, c]));
const LOC = Object.fromEntries(S.locations.map(l => [l.id, l]));
const PROP = Object.fromEntries(S.props.map(p => [p.id, p]));
const STYLE = S.style;

const WARDROBE = {
  kira: 'длинное чёрное структурное пальто с широкими плечами, белая шёлковая рубашка под горло, изумрудное кольцо на правой руке (с серии 10 это копия; Кира не знает)',
  kira_bare: 'то же чёрное пальто и белая рубашка, колец нет (копия в правом кармане пальто)',
  damir: 'полночно-синяя тройка, белая рубашка с расстёгнутым воротом, стальные часы на левом запястье',
  damir_night: 'флешбэк: полночно-синий смокинг, чёрные атласные лацканы, бабочка, стальные часы',
  yan: 'длинное графитовое двубортное пальто, чёрная рубашка под горло, медные запонки, тонкие чёрные перчатки',
  teo: 'оливковая кожаная куртка, чёрная водолазка, наушник в правом ухе',
  timur: 'тёмно-синий кардиган, белая рубашка, золотой перстень на левой руке',
  felix: 'тёмно-серая тройка, круглые стальные запонки (только тело, лица нет)',
  mariam: 'только голос',
};
const NAME_RU = { kira: 'КИРА', kira_bare: 'КИРА', damir: 'ДАМИР', damir_night: 'ДАМИР', yan: 'ЯН', teo: 'ТЕО', timur: 'ТИМУР', felix: 'ФЕЛИКС', mariam: 'МАРИАМ', police: 'ПОЛИЦЕЙСКИЙ' };
const NAME_EN = { kira: 'KIRA', kira_bare: 'KIRA', damir: 'DAMIR', damir_night: 'DAMIR', yan: 'YAN', teo: 'TEO', timur: 'TIMUR', felix: 'FELIX', mariam: 'MARIAM', police: 'POLICE OFFICER' };
const STRESS = [
  [/Кира/g, 'Ки́ра'], [/Киру/g, 'Ки́ру'], [/Вейл/g, 'Ве́йл'], [/Дамира/g, 'Дами́ра'], [/Дамир/g, 'Дами́р'],
  [/Тимур/g, 'Тиму́р'], [/Орланов/g, 'Орла́нов'], [/Орлан/g, 'Орла́н'], [/Феликс/g, 'Фе́ликс'], [/Грау/g, 'Гра́у'],
  [/Августу/g, 'А́вгусту'], [/Августа/g, 'А́вгуста'], [/Арис/g, 'А́рис'], [/Тео/g, 'Те́о'], [/Кронов/g, 'Кро́нов'],
  [/Короны/g, 'Коро́ны'], [/Совета/g, 'Сове́та'], [/заложить/g, 'заложи́ть'], [/двенадцатого/g, 'двена́дцатого'],
];

const syllRu = s => (s.toLowerCase().match(/[аеёиоуыэюя]/g) || []).length;
function syllEn(s) {
  return s.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean).reduce((n, w) => {
    const SPECIAL = { eleven: 3, forty: 2, eleventhirty: 5, the: 1, every: 3, evening: 3, business: 2, "it'll": 2, "didn't": 2, "wasn't": 2, "isn't": 2, "you're": 1, "that's": 1, "won't": 1, "don't": 1, "i'm": 1, "you'll": 1, "it's": 1, "he's": 1, "mine's": 1, "vale's": 1, "council's": 2, "krons'": 1, "damir's": 2, augusta: 3, aris: 2, damir: 2, orlan: 2, felix: 2, grau: 1, teo: 2, vale: 1, notary: 3, warehouses: 3, warehouse: 2, testimony: 4, otherwise: 3, someone: 2, nobody: 3, hereby: 2, murderer: 3, suspended: 3, advance: 2, congratulations: 5, promised: 2, lending: 2, choosing: 2, leaving: 2, without: 2, lovely: 2, papers: 2, money: 2, father: 2, only: 2, alone: 2, again: 2, tomorrow: 3, over: 2, never: 2, always: 2, because: 2, debt: 1, phone: 1, whose: 1, there: 1, where: 1, here: 1, are: 1, were: 1, more: 1, before: 2, stormed: 1, switched: 1, telling: 2, office: 2, little: 2, going: 2, early: 2 };
    if (SPECIAL[w] != null) return n + SPECIAL[w];
    let x = w.replace(/'/g, '');
    if (x.length <= 3) return n + 1;
    x = x.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
    const m = x.match(/[aeiouy]{1,2}/g);
    return n + Math.max(1, m ? m.length : 1);
  }, 0);
}
const words = s => s.replace(/[«»"“”.,!?:;—…-]/g, ' ').split(/\s+/).filter(Boolean).length;
const stressRu = s => STRESS.reduce((t, [re, r]) => t.replace(re, r), s).replace(/[«»]/g, '');
const fmt = n => n.toFixed(1);

function baseId(tok) { return tok.replace('*', ''); }
function expandStill(shot) {
  let used = [];
  let p = shot.still.replace(/\{([a-z_]+)\}/g, (_, id) => {
    if (id === 'STYLE') return STYLE;
    if (PROP[id]) return PROP[id].text;
    if (!CAST[id]) throw new Error('unknown token ' + id);
    used.push(id);
    return "(" + CAST[id].block + ")";
  });
  const marks = [...new Set(used)].map(id => CAST[id].marksSentence || (CAST[CAST[id].lookOf] || {}).marksSentence).filter(Boolean);
  if (shot.ln && shot.ln.lip) {
    const sp = CAST[shot.ln.sp];
    const pron = sp && sp.sex === 'female' ? 'she' : 'he';
    const nm = sp ? sp.nameEn.split(' ')[0] : 'The speaker';
    if (!/lips closed and softly pressed together/.test(p)) p += ` ${nm}'s lips are closed and softly pressed together, the moment before ${pron} speaks.`;
  }
  if (marks.length) p += ' ' + [...new Set(marks)].join(' ');
  if (!shot.noPlace) {
    const loc = LOC[shot.loc];
    const place = shot.place || loc.plate.split(', photoreal live-action')[0];
    const light = (loc.light && loc.light[shot.lt]) || shot.lt;
    p += ` Setting: ${place}. Light: ${light}.`;
  }
  return (p + ' ' + STYLE).replace(/\s+/g, ' ').trim();
}
const TOD = { night: 'ночь', headlights: 'ночь', day: 'день, серый дождливый свет', dawn: 'рассвет', storm: 'ночь, ливень и гроза', rain: 'ночь, дождь', flashback: 'ночь пять лет назад (флешбэк)', vault: 'ночь', session: 'день', evening: 'вечер', red: 'ночь', blackout: 'ночь, темнота', snow: 'ночь, снег' };
function todOf(ep, sc, sh) { return sh.tod || sc.tod || TOD[sh.lt] || ep.tod || 'см. свет'; }
function contOf(ep, sc, sh, prev) {
  const ids = [...new Set((sh.ch || []).map(baseId))];
  const st = ids.map(id => `\`${id}\`${ep.state && ep.state[id] ? ': ' + ep.state[id] : ''}`);
  const parts = [];
  if (st.length) parts.push(st.join('; '));
  if (sh.cont || sc.cont) parts.push(sh.cont || sc.cont);
  parts.push(prev ? `СТАРТ продолжает КОНЕЦ ${prev}` : (ep.firstCont || 'первый кадр серии'));
  return parts.join(' · ');
}
function frames(s, f) { return f || (s <= 2.9 ? 73 : s <= 3.2 ? 81 : 97); }
function gen(shot) {
  if (shot.gen) return shot.gen;
  if (shot.ln && shot.ln.lip) return 'Wan 2.2 5B I2V + LatentSync 1.5';
  if (!shot.ch || !shot.ch.length) return 'FLUX.2 klein 4B кадр + Wan 2.2 5B I2V (без лиц)';
  return 'Wan 2.2 5B I2V';
}
function refs(shot) {
  if (shot.refs) return shot.refs;
  const r = [];
  const chars = (shot.ch || []).map(baseId);
  const front = chars.find(c => (shot.ch || []).includes(c + '*')) || chars[0];
  if (front) {
    const lk = CAST[front].lookOf || front;
    r.push(`cast/${front}/front.png`);
    r.push(shot.ref2 || `cast/${front}/three_quarter.png`);
  }
  r.push(shot.ref3 || `locations/${shot.loc}/plate.png`);
  return r;
}

export function build(ep) {
  let t = 0, lines = [], lipCount = 0, shotCount = 0, takes = 0, warn = [];
  for (const sc of ep.scenes) {
    sc.t0 = t;
    for (const sh of sc.shots) {
      sh.t0 = t; t += sh.s; shotCount++;
      sh.tk = sh.tk || 2; takes += sh.tk;
      if (sh.s < 1 || sh.s > 5) warn.push(`${sh.k}: length ${sh.s}`);
      for (const ln of [sh.ln, ...(sh.ex || [])].filter(Boolean)) {
        if (!ln.ru) continue;
        ln.syRu = syllRu(ln.ru); ln.syEn = syllEn(ln.en);
        ln.diff = Math.round((ln.syEn - ln.syRu) / ln.syRu * 100);
        if (Math.abs(ln.diff) > 20) warn.push(`${sc.id}${sh.k} ${ln.ru} / ${ln.en}: ${ln.syRu}/${ln.syEn} (${ln.diff}%)`);
        if (ln.lip) lipCount++;
        lines.push({ ...ln, id: `e${ep.n}-${sc.id}-${sh.k}` });
      }
    }
    sc.t1 = t;
  }
  const wordsRu = lines.reduce((n, l) => n + words(l.ru), 0);
  const wordsEn = lines.reduce((n, l) => n + words(l.en), 0);
  const o = [];
  const P = s => o.push(s);
  P(`# ШЕСТАЯ БАШНЯ / THE SIXTH TOWER. Серия ${ep.n}. «${ep.titleRu}» / "${ep.titleEn}"`);
  P('');
  P(`| | |\n|---|---|\n| Доступ | **закрыто** (одна проверенная реклама, монеты или подписка)${ep.flags ? ' · ' + ep.flags : ''} |\n| Длина | **${fmt(t)} с** (цель 70-75 с; коридор 60-90 с) + 0,5 с хвост + 1,5 с концевая карточка |\n| Сцен / клипов / дублей | ${ep.scenes.length} / ${shotCount} / ${takes} |\n| Реплик / слов RU / слов EN | ${lines.length} / ${wordsRu} / ${wordsEn} |\n| Реплик с видимыми губами | ${lipCount} |\n| Средняя длина клипа | ${fmt(t / shotCount)} с |\n| Герои (образы) | ${ep.castLine} |\n| Локации | ${ep.locLine} |\n| Рейтинг | 16+; всё сгенерировано ИИ, на платформе стоит метка ИИ |`);
  P('');
  P('Файл собран скриптом из данных серии: паспорта героев, предложения меток, мастер-планы локаций, состояния света и строка стиля вставлены в промпты из `series.json` дословно. Время сцен посчитано от длины клипов. Слоги посчитаны автоматически (RU по гласным, EN приблизительно), допуск ±20 %.');
  P('');
  P(`## За минуту\n\n${ep.summaryRu}\n\n## In one minute\n\n${ep.summaryEn}`);
  P('');
  P(`## Волна мурашек\n\n${ep.wave}`);
  P('');
  P(`## Лестница реакций\n\n${ep.reactions}`);
  P('');
  P(`## Структура по брифу\n\n${ep.structure}`);
  P('');
  if (ep.notes) { P(`## Режиссёрские заметки\n\n${ep.notes}`); P(''); }
  P(`## Стороны кадра\n\n${ep.sides}`);
  P('');
  P('## Сцены и клипы');
  P('');
  let prevId = null;
  for (const sc of ep.scenes) {
    P(`### ${sc.id.toUpperCase()}. ${sc.title} · ${fmt(sc.t0)}-${fmt(sc.t1)} с`);
    P(`*${sc.where}*`);
    if (sc.beat) P(`\nБит: ${sc.beat}`);
    P('');
    for (const sh of sc.shots) {
      const id = `e${ep.n}-${sc.id}-${sh.k}`;
      const chars = (sh.ch || []).map(c => {
        const b = baseId(c); const cc = CAST[b];
        return `${cc.nameRu} \`${b}\`${c.endsWith('*') ? ' (фронтально)' : ''}, ${cc.age}: ${WARDROBE[b] || ''}`;
      });
      P(`#### ${id} · ${fmt(sh.s)} с · ${fmt(sh.t0)}-${fmt(sh.t0 + sh.s)} с`);
      P('');
      P(`| Поле | Значение |\n|---|---|`);
      P(`| План и ракурс | ${sh.fr} |`);
      P(`| Камера (одно движение) | ${sh.cam} |`);
      P(`| Оптика и свет | ${sh.lens} |`);
      P(`| Локация | \`${sh.loc}\` (${LOC[sh.loc].nameRu}) · свет \`${LOC[sh.loc].light && LOC[sh.loc].light[sh.lt] ? sh.lt : 'особый'}\` |`);
      P(`| Время суток, континуити | ${todOf(ep, sc, sh)} · ${contOf(ep, sc, sh, prevId)} |`);
      P(`| В кадре | ${chars.length ? chars.join('; ') : 'людей в фокусе нет'} |`);
      P(`| Действие (СТАРТ → КОНЕЦ) | ${sh.act} |`);
      P(`| Эмоция (два видимых знака) | ${sh.emo || '—'} |`);
      if (sh.ln) {
        const l = sh.ln;
        P(`| Реплика | **${NAME_RU[l.sp]} / ${NAME_EN[l.sp]}**${l.vo ? ' (' + l.vo + ')' : ''} · губы видны: **${l.lip ? 'да' : 'нет'}** |`);
        P(`| RU | «${l.ru}» |`);
        P(`| EN | "${l.en}" |`);
        P(`| Подача | ${l.d} |`);
        P(`| voiceTextRu / voiceTextEn | ${stressRu(l.vr || l.ru)} / ${l.ve || l.en} |`);
        P(`| Начало голоса, слоги | voiceAt ${l.at >= 0 ? '+' : ''}${fmt(l.at || 0)} с · слоги RU ${l.syRu} / EN ${l.syEn} (${l.diff > 0 ? '+' : ''}${l.diff} %) |`);
      } else P(`| Реплика | нет |`);
      if (sh.ex && sh.ex.length) P(`| Доп. голоса | ${sh.ex.map(x => x.ru ? `**${NAME_RU[x.sp]}** (${x.vo || 'за кадром'}, губ нет): «${x.ru}» / "${x.en}" · ${x.d} · voiceAt ${x.at >= 0 ? '+' : ''}${fmt(x.at || 0)} с · слоги ${x.syRu}/${x.syEn}` : x.txt).join('<br>')} |`);
      P(`| SFX | ${sh.sfx} |`);
      P(`| Музыка | ${sh.mu} |`);
      P(`| Графика и субтитры | ${sh.gx || 'субтитры реплики по языку версии, внизу кадра, над безопасной зоной интерфейса'} |`);
      P(`| Референсы | ${refs(sh).map((r, i) => `${i + 1} = \`${r}\``).join(' · ')} |`);
      P(`| Генератор, рендер, дубли | ${gen(sh)} · ${frames(sh.s, sh.f)} кадров · дублей ${sh.tk}${sh.tk >= 3 ? ' (хук / разворот / клиффхэнгер)' : ''} |`);
      P(`| Запасной вариант | ${sh.fb} |`);
      P('');
      P('Still prompt (EN):');
      P('```text\n' + expandStill(sh) + '\n```');
      P('Motion prompt (EN):');
      P('```text\n' + sh.mo + '\n```');
      P('');
      prevId = id;
    }
  }
  P(`## Клиффхэнгер\n\n${ep.cliff}`);
  P('');
  P(`## Состояние в конце серии (континуити)\n\n${ep.endState}`);
  P('');
  P('## Риски для генератора и обход\n');
  P('| Риск | Что сделано |\n|---|---|');
  for (const [r, f] of ep.risks) P(`| ${r} | ${f} |`);
  P('');
  if (ep.deviations) { P(`## Отступления от плана серии\n\n${ep.deviations}`); P(''); }
  P('## Только реплики / Lines only\n');
  P('| Клип | Кто | Губы | RU | EN |\n|---|---|---|---|---|');
  for (const l of lines) P(`| ${l.id} | ${NAME_RU[l.sp]} / ${NAME_EN[l.sp]}${l.vo ? ' (' + l.vo + ')' : ''} | ${l.lip ? 'да' : 'нет'} | ${l.ru} | ${l.en} |`);
  P('');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, `e${ep.n}.md`);
  fs.writeFileSync(file, o.join('\n'));
  return { file, seconds: t, shots: shotCount, lines: lines.length, lipCount, wordsRu, wordsEn, warn };
}

// Usage: node gen.mjs e11.mjs e12.mjs ... (run from this folder)
if (process.argv[2]) {
  for (const f of process.argv.slice(2)) {
    const ep = (await import(pathToFileURL(path.resolve(f)).href)).default;
    const r = build(ep);
    console.log(JSON.stringify(r));
  }
}
