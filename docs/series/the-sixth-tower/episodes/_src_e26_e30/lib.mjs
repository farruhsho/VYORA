// Renderer for THE SIXTH TOWER episode scripts (e26-e30).
// Blocks, marks, plates, light states and the style line are read from series.json, so every still prompt carries them word for word.
import fs from 'node:fs';
const SERIES = 'C:/project/dastovia-series/docs/series/the-sixth-tower/series.json';
export const S = JSON.parse(fs.readFileSync(SERIES, 'utf8'));
const cast = Object.fromEntries(S.cast.map(c => [c.id, c]));
const locs = Object.fromEntries(S.locations.map(l => [l.id, l]));
const STYLE = S.style;

const SPEAKER = {
  kira: { ru: 'КИРА', en: 'KIRA', look: 'kira_fall' },
  damir: { ru: 'ДАМИР', en: 'DAMIR' },
  sabina: { ru: 'САБИНА', en: 'SABINA' },
  teo: { ru: 'ТЕО', en: 'TEO' },
  rem: { ru: 'РЕМ', en: 'REM' },
  yan: { ru: 'ЯН', en: 'YAN' },
  corvin: { ru: 'КОРВИН', en: 'CORVIN' },
  mariam: { ru: 'МАРИАМ', en: 'MARIAM' },
  augusta: { ru: 'АВГУСТА', en: 'AUGUSTA' },
};
const STRESS = [
  [/Кира/g, 'Ки́ра'], [/Киру/g, 'Ки́ру'], [/Вейл/g, 'Ве́йл'], [/Дамир/g, 'Дами́р'], [/Тео/g, 'Те́о'], [/Сабин/g, 'Саби́н'],
  [/Корвин/g, 'Корви́н'], [/Августа/g, 'Авгу́ста'], [/Кронов/g, 'Кро́нов'], [/Рем/g, 'Ре́м'], [/Мариам/g, 'Мариа́м'],
];
function voiceRu(t) { let v = t.replace(/—/g, ',').replace(/\s+,/g, ','); for (const [a, b] of STRESS) v = v.replace(a, b); return v; }
function voiceEn(t) { return t.replace(/—/g, ',').replace(/\s+,/g, ','); }

const FRAMING = {
  ECU: { ru: 'сверхкрупный', lens: '100mm macro look, very shallow focus' },
  INS: { ru: 'вставка, макро', lens: '100mm macro look, very shallow focus' },
  CU: { ru: 'крупный', lens: '85mm look, shallow focus on the eyes' },
  MCU: { ru: 'средне-крупный', lens: '65mm look, shallow depth of field' },
  MS: { ru: 'средний', lens: 'anamorphic 40mm look' },
  MW: { ru: 'средне-общий', lens: 'anamorphic 40mm look, deep shadows' },
  WS: { ru: 'общий', lens: 'anamorphic 32mm look' },
};
const ANG = { eye: ['eye level', 'с уровня глаз'], low: ['low angle', 'снизу'], high: ['high angle', 'сверху'], top: ['top-down', 'строго сверху'] };
const CAM = {
  static: ['статика', 'locked-off static camera'],
  push: ['медленный наезд', 'slow push-in'],
  pull: ['медленный отъезд', 'slow pull-out'],
  hand: ['с рук, лёгкая дрожь', 'handheld, slight sway'],
  pan: ['панорама', 'slow pan'],
  tilt: ['наклон', 'slow tilt'],
};
function framingSentence(fr, ang) {
  const a = ANG[ang][0];
  switch (fr) {
    case 'CU': return `Close-up at ${a}, the top of the head touches the upper edge of the picture and the frame ends at the collarbones.`;
    case 'MCU': return `Medium close-up at ${a}, the frame ends at mid-chest and the face sits large in the upper third of the picture.`;
    case 'MS': return `Medium shot at ${a}, the frame ends at the waist.`;
    case 'MW': return `Medium wide shot at ${a}, figures small in the lower half of the picture.`;
    case 'WS': return `Wide shot at ${a}.`;
    case 'ECU': return `Extreme close-up at ${a}.`;
    case 'INS': return `Macro insert shot at ${a}.`;
  }
}
const MARKS = { kira_fall: cast.kira.marksSentence, damir_detained: cast.damir.marksSentence, sabina_exile: cast.sabina.marksSentence, sabina_staff: cast.sabina.marksSentence };

// Episode-local looks (proposed for the bible, see the file's notes).
export const EXTRA_LOOKS = {};
function blockOf(id) { return (EXTRA_LOOKS[id] && EXTRA_LOOKS[id].block) || cast[id].block; }
function marksOf(id) { return MARKS[id] || cast[id]?.marksSentence || ''; }
function lookName(id) { const c = EXTRA_LOOKS[id] || cast[id]; return c.nameRu + (c.age ? `, ${c.age}` : ''); }

function sylRu(t) { return (t.toLowerCase().match(/[аеёиоуыэюя]/g) || []).length; }
function sylEn(t) {
  return t.toLowerCase().replace(/[^a-z\s']/g, ' ').split(/\s+/).filter(Boolean).reduce((n, w) => {
    let x = w.replace(/'s$/, '').replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
    const m = x.match(/[aeiouy]{1,2}/g); return n + Math.max(1, m ? m.length : 1);
  }, 0);
}
function words(t) { return (t.match(/[\p{L}\d'-]+/gu) || []).length; }
function renderFrames(s, lip) { if (s <= 2.7) return 73; if (s <= 3.0) return 81; return 97; }
const fmt = n => (Math.round(n * 10) / 10).toFixed(1);

function generator(sh) {
  if (sh.gen) return sh.gen;
  if (sh.reuse) return `повтор клипа ${sh.reuse} (без новой генерации)`;
  if (sh.t2v) return 'Wan 2.2 5B T2V без лиц (keyframePrompt + motionPrompt одной строкой), первые 18 кадров срезать';
  if (sh.flf) return 'Wan 2.2 14B I2V, первый и последний кадр (последний кадр: FLUX.2 klein 4B правит этот же кадр); запасной 5B';
  if (sh.line && sh.line.lip) return 'FLUX.2 klein 4B кадр → Wan 2.2 5B I2V → LatentSync 1.5 (запасной InfiniteTalk)';
  if (sh.big) return 'FLUX.2 klein 4B кадр → Wan 2.2 14B I2V; запасной 5B';
  return 'FLUX.2 klein 4B кадр → Wan 2.2 5B I2V';
}

export function render(ep) {
  const out = [];
  let t = 0, nShots = 0, nTakes = 0, nLines = 0, nLip = 0, wRu = 0, wEn = 0;
  const linesRu = [], linesEn = [], sylRows = [];
  const scenesOut = [];
  let sIdx = 0;
  for (const sc of ep.scenes) {
    sIdx++;
    const sid = `s${String(sIdx).padStart(2, '0')}`;
    const t0 = t;
    const shotOut = [];
    let k = 0;
    for (const sh of sc.shots) {
      const letter = 'abcd'[k++];
      const id = `e${ep.n}-${sid}-${letter}`;
      sh._id = id;
      const st = t; t += sh.s;
      nShots++;
      const takes = sh.reuse ? 0 : (sh.takes ?? (['hook', 'reversal', 'cliff'].includes(sh.role) ? 3 : 2));
      nTakes += takes;
      const loc = locs[sh.loc];
      const lightTxt = loc.light[sh.light];
      const fr = FRAMING[sh.fr];
      const lines = [];
      const allLines = [];
      if (sh.line) allLines.push({ ...sh.line, main: true });
      for (const x of sh.extra || []) allLines.push({ ...x, main: false });
      // keyframe prompt
      let prompt = '';
      if (!sh.reuse) {
        const fsent = sh.fs || framingSentence(sh.fr, sh.ang || 'eye');
        const blocks = (sh.chars || []).filter(c => !c.hand && !c.sil && !c.back).map(c => {
          const m = marksOf(c.id); return blockOf(c.id) + '.' + (m ? ' ' + m : '');
        });
        const backs = (sh.chars || []).filter(c => c.back || c.sil).map(c => c.desc || (blockOf(c.id) + '.'));
        let pose = sh.pose.trim();
        if (sh.line && sh.line.lip) {
          const who = ['kira','sabina','mariam','augusta'].includes(sh.line.sp) ? 'she' : 'he';
          if (!/lips closed/.test(pose)) pose += ` Lips closed and softly pressed together, the moment before ${who} speaks.`;
        }
        const place = sh.place || loc.plate.replace(', ' + STYLE, '');
        prompt = [fsent, pose, ...blocks, ...backs, place.endsWith('.') ? place : place + '.', `Light: ${lightTxt}.`, STYLE + '.'].join(' ');
        if (sh.line && sh.line.lip && /parted lips|mouth open|lips part/i.test(prompt)) throw new Error('L23 ' + id);
      }
      const mw = sh.motion ? words(sh.motion) : 0;
      if (sh.motion && !sh.reuse && (mw < 25 || mw > 75)) console.warn(`motion words ${mw} in ${id}`);
      if (sh.s > 3.7) console.warn('too long', id);
      for (const L of allLines) {
        nLines++; if (L.lip) nLip++;
        wRu += words(L.ru); wEn += words(L.en);
        const spk = SPEAKER[L.sp] ? SPEAKER[L.sp] : { ru: L.sp, en: L.spEn || L.sp };
        const sr = sylRu(L.ru), se = sylEn(L.en);
        const ratio = se / sr;
        sylRows.push(`${id} ${spk.en} ru${sr}/en${se} ${ratio.toFixed(2)} ${(ratio < 0.8 || ratio > 1.2) ? '<<<' : ''}`);
        if (words(L.ru) > 9) console.warn('>9 words', id, L.ru);
        const est = sr / 4.2 + 0.2;
        linesRu.push(`- **${spk.ru}${L.lip ? '' : ' (за кадром / off-lip)'}** · ${id}: ${L.ru}`);
        linesEn.push(`- **${spk.en}${L.lip ? '' : ' (off-lip)'}** · ${id}: ${L.en}`);
        lines.push(
          `> **${spk.ru} / ${spk.en}** · губы видны / lips visible: **${L.lip ? 'да / yes' : 'нет / no'}**${L.main ? ` · voiceAt ${L.at >= 0 ? '+' : ''}${fmt(L.at ?? 0)} с` : ''} · слоги RU ${sr} / EN ${se} · речь ≈ ${fmt(est)} с  \n` +
          `> RU: «${L.ru}»  \n> EN: "${L.en}"  \n` +
          `> *Подача / delivery (TTS instruct, обе версии): ${L.del}*  \n` +
          `> voiceTextRu: \`${L.vRu || voiceRu(L.ru)}\` · voiceTextEn: \`${L.vEn || voiceEn(L.en)}\``);
      }
      const charsTxt = (sh.chars || []).length ? sh.chars.map(c => {
        const nm = lookName(c.id);
        const how = c.hand ? 'только рука' : c.back ? 'со спины' : c.sil ? 'силуэт, лицо не читается' : (c.front ? 'фронтально' : 'в кадре');
        return `\`${c.id}\` (${nm}; ${how}${c.note ? '; ' + c.note : ''})`;
      }).join(' · ') : 'никого (предмет или место)';
      const refs = sh.refs || defaultRefs(sh);
      shotOut.push([
        `#### ${id} · ${fmt(sh.s)} с · render ${sh.reuse ? '—' : renderFrames(sh.s)} кадров · ${fmt(st)}-${fmt(t)} с${sh.role ? ' · **' + ROLE[sh.role] + '**' : ''}`,
        '',
        `- **Кадр / framing:** ${sh.fr} (${fr.ru}), ${ANG[sh.ang || 'eye'][1]} / ${ANG[sh.ang || 'eye'][0]}. **Камера / camera:** ${CAM[sh.cam][0]} / ${CAM[sh.cam][1]}. **Оптика и свет / lens, light:** ${fr.lens}; ${sh.light} — ${lightTxt}.`,
        `- **Действие / action:** ${sh.act}`,
        sh.emo ? `- **Эмоция / emotion:** ${sh.emo}` : null,
        `- **В кадре / characters:** ${charsTxt}.`,
        `- **Локация / location:** \`${sh.loc}\` (${loc.nameRu} / ${loc.nameEn}), свет \`${sh.light}\`.${sh.cont ? ' **Непрерывность / continuity:** ' + sh.cont : ''}`,
        sh.reuse ? `- **Кадр берётся из / reused from:** ${sh.reuse}. ${sh.reuseNote || ''}` : '- **Still prompt (EN):**\n\n```text\n' + prompt + '\n```',
        sh.motion ? `- **Motion prompt (EN, ${mw} слов):**\n\n\`\`\`text\n${sh.motion}\n\`\`\`` : null,
        lines.length ? '\n' + lines.join('\n\n') + '\n' : '- **Реплика / line:** нет / none.',
        `- **Звук / SFX:** ${sh.sfx || '—'}`,
        `- **Музыка / music:** ${sh.mus || '—'}`,
        `- **Графика и субтитры / on-screen text:** ${sh.gfx || 'нет; субтитры только по репликам, каждая версия своим языком'}`,
        sh.reuse ? null : `- **Референсы / refs:** ${refs.join(' · ')}`,
        `- **Генератор / generator:** ${generator(sh)} · дублей / takes: ${takes}`,
        `- **Если не вышло / fallback:** ${sh.fb}`,
      ].filter(x => x !== null).join('\n'));
    }
    scenesOut.push(`### ${sid}. ${sc.t} · ${fmt(t0)}-${fmt(t)} с · ${sc.beat}\n*${sc.where}*\n\n` + shotOut.join('\n\n'));
  }
  const total = t;
  const header = [
    `# ШЕСТАЯ БАШНЯ. Серия ${ep.n}. «${ep.titleRu}»`,
    `# THE SIXTH TOWER. Episode ${ep.n}. "${ep.titleEn}"`,
    '',
    `**Длина / length:** ${fmt(total)} с картинки + 0,5 с хвоста на чёрном + 1,5 с финальной карточки · **сцен / scenes:** ${ep.scenes.length} · **клипов / shots:** ${nShots} · **дублей / takes:** ${nTakes} · **реплик / lines:** ${nLines} · **слов RU / EN:** ${wRu} / ${wEn} · **с видимыми губами / lip-visible:** ${nLip}`,
    `**Доступ / access:** ${ep.access}`,
    '',
    ep.meta,
    '',
    `**За минуту.** ${ep.summaryRu}`,
    '',
    `**In one minute.** ${ep.summaryEn}`,
    '',
    `**Волна мурашек / goosebumps wave:** ${ep.wave}`,
    '',
    ep.extraHeader || '',
    '',
    '## Паспорта в этой серии (дословно из `series.json`) / identity blocks used',
    '',
    ep.looks.map(id => `**\`${id}\`** · ${lookName(id)}${EXTRA_LOOKS[id] ? ' · **новый образ, предложен для библии (см. заметки)**' : ''}\n\n\`\`\`text\n${blockOf(id)}${marksOf(id) ? '\n' + marksOf(id) : ''}\n\`\`\``).join('\n\n'),
    '',
    `**Стиль серии (добавлен в конец каждого кадра):** \`${STYLE}\``,
    '',
    '## Сцены и клипы / scenes and shots',
    '',
  ].join('\n');
  const tail = [
    '',
    '## Клиффхэнгер / cliffhanger shot',
    '',
    ep.cliff,
    '',
    '## Состояние в конце серии / end-state continuity',
    '',
    ep.endState,
    '',
    '## Только реплики, по-русски (для читки) / lines only, Russian',
    '',
    ...linesRu,
    '',
    '## Lines only, English',
    '',
    ...linesEn,
    '',
    '## Риски для генератора и обходы / generator risks and workarounds',
    '',
    ep.risks,
    '',
    '## Порядок съёмки / shooting order',
    '',
    ep.order,
    '',
  ].join('\n');
  return { md: header + scenesOut.join('\n\n') + tail, total, nShots, nLines, nLip, wRu, wEn, sylRows };
}
const ROLE = { hook: 'ХУК / hook', reversal: 'ПОВОРОТ / reversal', cliff: 'КЛИФФХЭНГЕР / cliffhanger', bright: 'яркий момент / bright moment', silence: 'тишина / silence' };
function defaultRefs(sh) {
  const r = [];
  const main = (sh.chars || []).find(c => !c.hand && !c.sil && !c.back) || (sh.chars || [])[0];
  if (main && !(EXTRA_LOOKS[main.id] && !EXTRA_LOOKS[main.id].ref)) {
    const base = (EXTRA_LOOKS[main.id] ? EXTRA_LOOKS[main.id].ref : main.id);
    r.push(`1 = cast/${base}/front.png`);
    r.push(`2 = cast/${base}/${main.ref2 || (sh.fr === 'WS' || sh.fr === 'MW' ? 'full_body' : 'three_quarter')}.png`);
  }
  r.push(`${r.length + 1} = ${sh.ref3 || 'locations/' + sh.loc + '/plate_' + sh.light + '.png'}`);
  return r;
}
