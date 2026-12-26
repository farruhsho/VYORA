// Builds OUTLINE.md (Russian) and OUTLINE.en.md from outline_data.mjs and checks them against series.json.
// Run: node build_outline.mjs   (no network, no GPU)
import fs from 'node:fs';
import { episodes, setups, suspects, ring } from './outline_data.mjs';

const series = JSON.parse(fs.readFileSync(new URL('./series.json', import.meta.url), 'utf8'));
const castIds = new Map(series.cast.map(c => [c.id, c]));
const locIds = new Map(series.locations.map(l => [l.id, l]));
const errors = [];

if (episodes.length !== 40) errors.push(`expected 40 episodes, got ${episodes.length}`);
episodes.forEach((e, i) => {
  const s = series.season[i];
  if (e.n !== i + 1) errors.push(`episode order broken at ${i + 1}`);
  if (s.titleRu !== e.ru.title) errors.push(`e${e.n}: RU title differs from series.json (${s.titleRu})`);
  if (s.titleEn !== e.en.title) errors.push(`e${e.n}: EN title differs from series.json (${s.titleEn})`);
  if ((s.access === 'free') !== e.free) errors.push(`e${e.n}: free flag differs from series.json`);
  if (!!s.paywallPeak !== !!e.peak) errors.push(`e${e.n}: paywallPeak differs from series.json`);
  if (!!s.extraHook !== !!e.extra) errors.push(`e${e.n}: extraHook differs from series.json`);
  for (const lang of ['ru', 'en']) {
    const n = e[lang].beats.length;
    if (n < 6 || n > 10) errors.push(`e${e.n} ${lang}: ${n} beats (need 6-10)`);
    for (const k of ['title', 'hook', 'cliff', 'cont']) if (!e[lang][k]) errors.push(`e${e.n} ${lang}: missing ${k}`);
  }
  if (e.ru.beats.length !== e.en.beats.length) errors.push(`e${e.n}: RU and EN beat counts differ`);
  for (const c of e.cast) if (!castIds.has(c)) errors.push(`e${e.n}: unknown cast id ${c}`);
  for (const l of e.loc) if (!locIds.has(l)) errors.push(`e${e.n}: unknown location id ${l}`);
});
const usedCast = new Set(episodes.flatMap(e => e.cast));
for (const id of castIds.keys()) if (!usedCast.has(id)) errors.push(`cast id never used: ${id}`);
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }

const acts = {
  ru: { 1: 'Акт I. Возвращение (1-10, бесплатно)', 11: 'Акт II. Сделки (11-20)', 21: 'Акт III. Падение (21-30)', 31: 'Акт IV. Корона (31-40)' },
  en: { 1: 'Act I. The Return (1-10, free)', 11: 'Act II. The Deals (11-20)', 21: 'Act III. The Fall (21-30)', 31: 'Act IV. The Crown (31-40)' },
};
const L = {
  ru: { free: 'бесплатно', locked: 'закрыто (реклама / монеты / подписка)', peak: 'пик и paywall', extra: 'дополнительный хук', rev: 'разворот', back: 'конец дневного бинджа', sec: 'с',
    hook: 'Хук (0-3 с)', beats: 'Биты', cliff: 'Клиффхэнгер', cast: 'Герои (id образов)', loc: 'Локации', cont: 'Состояние в конце серии', counter: 'Графика счётчика' },
  en: { free: 'free', locked: 'locked (ad / coins / plan)', peak: 'peak and paywall', extra: 'extra hook', rev: 'reversal', back: 'end of the day-one binge', sec: 's',
    hook: 'Hook (0-3 s)', beats: 'Beats', cliff: 'Cliffhanger', cast: 'Characters (look ids)', loc: 'Locations', cont: 'State at the end of the episode', counter: 'Counter graphic' },
};
const name = (id, lang) => { const c = castIds.get(id); return `${lang === 'ru' ? c.nameRu : c.nameEn} \`${id}\``; };
const lname = (id, lang) => { const l = locIds.get(id); return `${lang === 'ru' ? l.nameRu : l.nameEn} \`${id}\``; };

function render(lang) {
  const ru = lang === 'ru';
  const out = [];
  out.push(ru ? '# ШЕСТАЯ БАШНЯ / THE SIXTH TOWER: поэпизодный план 40 серий' : '# THE SIXTH TOWER / ШЕСТАЯ БАШНЯ: 40-episode outline');
  out.push('');
  out.push(ru
    ? 'Мастер-текст на русском, английские названия рядом; полная английская версия в `OUTLINE.en.md`. Собрано `node build_outline.mjs` из `outline_data.mjs`; скрипт сверяет названия, флаги доступа, пики paywall и дополнительные хуки с `series.json`, а id героев и локаций с библией. Править только `outline_data.mjs`.'
    : 'The Russian master is `OUTLINE.md`; this is the full English version. Built by `node build_outline.mjs` from `outline_data.mjs`; the script checks titles, access flags, paywall peaks and extra hooks against `series.json`, and character and location ids against the bible. Edit only `outline_data.mjs`.');
  out.push('');
  out.push(ru
    ? 'Все герои — вымышленные взрослые 30-66 лет (возраст в `CHARACTER_BIBLE.md`). 16+: насилие только «до» и «после», поцелуи за срезом, крови нет, кроме тонкой линии. Весь текст на экране (счётчики, документы, сообщения) — графика монтажа, генератор текст не рисует. Стороны кадра: Кира слева, противник справа, одна смена в серии 40.'
    : 'Every character is a fictional adult aged 30-66 (ages in `CHARACTER_BIBLE.md`). 16+: violence only as before and after, kisses behind the cut, no blood beyond a thin line. All on-screen text (counters, documents, messages) is edit graphics; the generator never draws text. Screen sides: Kira left, opponent right, one change in episode 40.');
  out.push('');
  out.push(ru ? '## Карта сезона' : '## Season map');
  out.push('');
  out.push(ru ? '| Серия | Название | Доступ | Метки | Длина |' : '| Ep | Title | Access | Marks | Length |');
  out.push('|---|---|---|---|---|');
  episodes.forEach((e, i) => {
    const s = series.season[i];
    const marks = [e.peak && L[lang].peak, e.extra && L[lang].extra, e.rev && L[lang].rev, e.back && L[lang].back].filter(Boolean).join(', ');
    out.push(`| ${e.n} | ${ru ? `${e.ru.title} / ${e.en.title}` : `${e.en.title} / ${e.ru.title}`} | ${e.free ? L[lang].free : L[lang].locked} | ${marks || '—'} | ${s.targetSeconds} ${L[lang].sec} |`);
  });
  out.push('');
  out.push(ru ? '## Лестница подозреваемых: кто убил Ариса Вейла' : '## Suspect ladder: who killed Aris Vale');
  out.push('');
  out.push(ru ? '| Серии | Подозреваемый в глазах зрителя |' : '| Episodes | Suspect in the viewer\'s eyes |');
  out.push('|---|---|');
  for (const [ep, r, en] of suspects) out.push(`| ${ep} | ${ru ? r : en} |`);
  out.push('');
  out.push(ru ? '## Сетапы и выплаты' : '## Setups and payoffs');
  out.push('');
  out.push(ru ? 'Каждый посаженный предмет, реплика или тайна выплачивается в сезоне. Единственная намеренно открытая нить — Элина Вейл (дверь во второй сезон), и она тоже посажена (серия 1).' : 'Every planted object, line or secret pays off within the season. The only thread left open on purpose is Elina Vale (the door to season 2), and it is planted too (episode 1).');
  out.push('');
  out.push(ru ? '| Сетап (серия) | Что посажено | Выплата (серии) |' : '| Setup (ep) | What is planted | Payoff (eps) |');
  out.push('|---|---|---|');
  for (const [ep, r, en, pay] of setups) out.push(`| ${ru ? ep : translatePay(ep)} | ${ru ? r : en} | ${ru ? pay : translatePay(pay)} |`);
  out.push('');
  out.push(ru ? '## Путь изумрудного кольца' : '## The emerald ring\'s path');
  out.push('');
  out.push(ring[lang]);
  out.push('');
  let lastAct = null;
  episodes.forEach((e, i) => {
    if (acts[lang][e.n]) { out.push(`## ${acts[lang][e.n]}`); out.push(''); lastAct = e.n; }
    const s = series.season[i];
    const t = e[lang];
    const other = e[ru ? 'en' : 'ru'].title;
    const marks = [e.free ? L[lang].free : L[lang].locked, e.peak && L[lang].peak, e.extra && L[lang].extra, e.rev && L[lang].rev, e.back && L[lang].back].filter(Boolean).join(' · ');
    out.push(`### ${e.n}. ${t.title} / ${other}`);
    out.push('');
    out.push(`*${marks} · ${s.targetSeconds} ${L[lang].sec}*`);
    out.push('');
    out.push(`**${L[lang].hook}.** ${t.hook}`);
    out.push('');
    out.push(`**${L[lang].beats}:**`);
    out.push('');
    t.beats.forEach((b, k) => out.push(`${k + 1}. ${b}`));
    out.push('');
    out.push(`**${L[lang].cliff}.** ${t.cliff}`);
    out.push('');
    out.push(`**${L[lang].cast}:** ${e.cast.map(c => name(c, lang)).join(', ')}.`);
    out.push('');
    out.push(`**${L[lang].loc}:** ${e.loc.map(l => lname(l, lang)).join(', ')}.`);
    if (s.counterGraphic) { out.push(''); out.push(`**${L[lang].counter}:** ${ru ? s.counterGraphic.textRu : s.counterGraphic.textEn}`); }
    out.push('');
    out.push(`**${L[lang].cont}:** ${t.cont}`);
    out.push('');
  });
  return out.join('\n');
}

// Payoff cells are written in Russian in outline_data; translate the short glosses for the English file.
const payGloss = [
  ['её реплика', 'her line'], ['двойник кольца у Элины', 'Elina has the twin ring'], ['парковка', 'car park'], ['бокал', 'the glass'], ['выстрел', 'the shot'],
  ['Рем стреляет', 'Rem fires'], ['второй закрытый гроб', 'the second closed coffin'], ['Сабина признаётся', 'Sabina confesses'], ['полуправда', 'half-truth'],
  ['Ян видел Корвина', 'Yan saw Corvin'], ['показания', 'testimony'], ['Ян говорит правду без этажа', 'Yan tells the truth without the floor'],
  ['флешбэк в воде', 'flashback in the water'], ['Ян отдаёт перчатку', 'Yan gives up his glove'], ['отчёты Тео', "Teo's reports"], ['«Я тебя купил»', '"I bought you"'],
  ['голосование', 'the vote'], ['деньги исчезают', 'the money vanishes'], ['Корвин — кредитор и владелец', 'Corvin is creditor and owner'], ['договор Тео', "Teo's contract"],
  ['Корвин забирает', 'Corvin takes it'], ['дубликат', 'a duplicate'], ['возвращена', 'returned'], ['Кира сомневается в себе', 'Kira doubts herself'], ['память вернулась', 'the memory returns'],
  ['Сабина обвиняет', 'Sabina accuses'], ['признание в лжесвидетельстве', 'perjury confessed'], ['кольцо-копия', 'the copy ring'], ['флешбэк подмены', 'flashback of the swap'],
  ['ставка', 'the bid'], ['дом матери', "his mother's house"], ['Портовый ряд — Тео', 'Harbour Row goes to Teo'], ['Тимур был там', 'Timur was there'], ['флешбэк', 'flashback'],
  ['показания Тимура', "Timur's statement"], ['книга: 23:52', 'ledger: 23:52'], ['завещание', 'the will'], ['подделка', 'a fake'], ['«опознание» тела', 'the body "identified"'],
  ['она держала отца', 'she held her father'], ['руины возвращаются к нему', 'the ruins go back to him'], ['Шестая башня городу, Тео — Портовый ряд', 'the Sixth Tower to the city, Harbour Row to Teo'],
  ['сейф', 'the vault'], ['«да»', '"yes"'], ['помолвка', 'the engagement'], ['предательство Яна', "Yan's betrayal"], ['Ян отказывается', 'Yan lets go'],
  ['воздерживается и уходит', 'abstains and leaves'], ['заморозка', 'the freeze'], ['кресло отнято', 'the chair taken'], ['книга: заморозку оплатил Корвин', 'ledger: Corvin paid for the freeze'],
  ['их пятилетний пакт молчания', 'their five-year pact of silence'], ['поцелуй в лоб', 'a kiss on the forehead'], ['возвращение', 'the return'], ['рядом', 'side by side'],
  ['пришёл в сознание', 'he wakes'], ['письменные показания', 'written statement'], ['показания Яна о Реме', "Yan's statement about Rem"], ['признание Корвина', "Corvin's confession"],
  ['«Не оборачивайся»', '"Don\'t turn around"'], ['Тео жив', 'Teo lives'], ['у Тео', 'Teo has it'], ['запись 23:52', 'the 23:52 entry'], ['на столе Совета', 'on the Council table'],
  ['он в кресле с кольцом', 'he sits in the chair wearing it'], ['кольцо возвращено', 'the ring returned'], ['Ян выбирает', 'Yan chooses'], ['«Я выбрал отца. Себя»', '"I chose a father. Myself"'],
  ['Корвин шепчет', 'Corvin whispers'], ['«Кроме меня»', '"Except me"'], ['Кира впервые справа', 'Kira on the right for the first time'], ['признание', 'the confession'], ['Корвин', 'Corvin'], ['Ян', 'Yan'], ['Кира слева', 'Kira on the left'], [' и ', ' and '],
];
function translatePay(p) { let r = p; for (const [a, b] of payGloss.sort((x, y) => y[0].length - x[0].length)) r = r.split(a).join(b); return r; }

fs.writeFileSync(new URL('./OUTLINE.md', import.meta.url), render('ru'));
fs.writeFileSync(new URL('./OUTLINE.en.md', import.meta.url), render('en'));
const en = render('en');
const cyr = en.split('\n').filter(l => /[А-Яа-яЁё]/.test(l) && !/\/ [А-ЯЁ]|[А-ЯЁ].*\//.test(l));
if (cyr.length) console.warn('Cyrillic left in English lines:\n' + cyr.join('\n'));
fs.writeFileSync(new URL('./outline.episodes.json', import.meta.url), JSON.stringify(episodes, null, 1));
console.log(`OK: 40 episodes, ${setups.length} setups, OUTLINE.md and OUTLINE.en.md written`);
