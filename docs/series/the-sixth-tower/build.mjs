// Assembles the machine-readable bible of "ШЕСТАЯ БАШНЯ / THE SIXTH TOWER": series.json and LOCATIONS.md.
// Character blocks are built here once from a face part and a wardrobe part, so every look of a character carries
// the same face text word for word (lint B01 compares blocks in shots.json with cast[].block of series.json).
// README.md, README.en.md and CHARACTER_BIBLE.md are written by hand; check_bible.mjs verifies that every block
// below appears word for word in CHARACTER_BIBLE.md.
// Run: node docs/series/the-sixth-tower/build.mjs
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = (name) => fileURLToPath(new URL(name, import.meta.url))

export const STYLE = 'photoreal live-action film still, large-format cinema camera, anamorphic 40mm look, shallow depth of field, real skin texture with pores, real fabric weave, subtle 35mm film grain, motivated practical light, cold steel-blue night with warm amber accents, wet reflective surfaces, cinematic colour grade, vertical 9:16 composition, no text, no logos'

// ---------------------------------------------------------------- faces (identity lock, never paraphrased)
const FACE = {
  kira: 'Kira Vale, a 30-year-old woman, tall and slender with straight squared shoulders, striking model-like oval face with high sharp cheekbones and a defined jaw, matte light olive skin with natural texture, large grey-green eyes under straight dark brows, a straight narrow nose, full lips with a sharp cupid\'s bow, a thin pale scar crossing the eyebrow on the left side of the picture',
  damir: 'Damir Orlan, a 33-year-old man, tall and broad-shouldered, striking model-like square face with a strong wide jaw and a firm chin, warm light brown skin with natural texture, deep dark-brown eyes under heavy straight black brows, a straight nose with a small healed break bump on the bridge, full firm lips, short thick black hair combed straight back, clean-shaven',
  yan: 'Yan Severin, a 33-year-old man, tall and lean, striking model-like narrow angular face with hollow cheeks and a sharp jaw, pale skin with a scatter of light freckles across the nose and cheekbones, light amber eyes under straight auburn brows, a long straight nose, thin firm lips, dark copper-red hair pulled back into a low knot at the nape, clean-shaven, a small pale scar on the chin on the right side of the picture',
  augusta: 'Augusta Kron, a 55-year-old woman, tall and erect, striking long elegant face with high cheekbones and a sharp aquiline nose, fair porcelain skin with fine natural age lines and deep lines framing the mouth, dark-brown eyes under thin arched brows, thin lips with deep burgundy lipstick, silver-white hair pulled back into a tight low chignon, a small dark beauty mark below the outer corner of the eye on the right side of the picture',
  sabina: 'Sabina Kron, a 30-year-old woman, slender, striking model-like heart-shaped face with soft high cheekbones and a delicate pointed chin, fair skin with a warm rosy undertone and natural texture, ice-blue eyes under softly arched light brows, a small upturned nose, full rosy lips, long platinum-blonde hair in loose glossy waves past the shoulders, a small beauty mark above the upper lip on the right side of the picture',
  teo: 'Teo Varga, a 36-year-old man, very tall and powerfully built with wide shoulders, striking model-like strong face with a broad square jaw and high cheekbones, deep dark-brown skin with natural texture, deep-set black eyes under heavy brows, a broad straight nose, full lips, a cleanly shaved head, clean-shaven face, a long pale healed scar across the scalp above the ear on the left side of the picture',
  corvin: 'Corvin Dell, a 61-year-old man, tall and gaunt with a straight back, striking severe long narrow face with hollow cheeks and a high forehead, light weathered skin with deep natural lines, pale grey eyes under thin silver brows, a thin hooked nose, thin lips, thick silver hair combed straight back, clean-shaven, a small old white scar at the corner of the mouth on the left side of the picture',
}

// Kira's hair is part of the look: the bob is the returned Kira, long hair is the night of the fall five years ago.
const KIRA_BOB = 'a glossy jet-black blunt bob cut exactly at the jawline'
const KIRA_LONG = 'long straight glossy jet-black hair falling to the shoulder blades'

// ---------------------------------------------------------------- looks (each a full block)
const LOOKS = [
  // id, of, acts/episodes, wardrobe text (hair for Kira first)
  ['kira', 'kira', 'Акты I-II, «Ирис Арден» (1-20)', `${KIRA_BOB}, wearing a long black structured wool coat with wide sharp shoulders over a white silk shirt buttoned to the throat, a square-cut emerald ring on the right hand, colour palette of black, white and deep emerald green`],
  ['kira_bare', 'kira', 'Без кольца: 15-17 (кольцо в уликах)', `${KIRA_BOB}, wearing a long black structured wool coat with wide sharp shoulders over a white silk shirt buttoned to the throat, no rings on the hands, colour palette of black, white and deep emerald green`],
  ['kira_night', 'kira', 'Флешбэк ночи падения (5 лет назад): 3, 5, 24, 34', `${KIRA_LONG}, wearing a floor-length deep emerald silk evening gown with a high neck and bare shoulders, a square-cut emerald ring on the right hand, colour palette of deep emerald green and black`],
  ['kira_wet', 'kira', 'Флешбэк, после воды: 5, 34', `${KIRA_LONG} soaked and clinging to the neck, wearing a soaked floor-length deep emerald silk evening gown with a high neck and bare shoulders, wet skin glistening, a square-cut emerald ring on the right hand, colour palette of deep emerald green and black`],
  ['kira_fall', 'kira', 'Акт III, потеря (26-33; в 21-25 образ `kira` с кольцом, кольца нет с 25 до 39)', `${KIRA_BOB}, wearing a black high-neck fine knit sweater under a long charcoal wool coat with the collar turned up, colour palette of black, charcoal and deep emerald green`],
  ['kira_council', 'kira', 'Акт IV, корона, с кольцом (39-40; в 34-38 образ `kira_council_bare`)', `${KIRA_BOB}, wearing a sharply tailored deep emerald-green wool suit with a long jacket and wide shoulders over a black silk shirt, a square-cut emerald ring on the right hand, colour palette of deep emerald green, black and gold`],
  ['kira_council_bare', 'kira', 'Акт IV без кольца: 34-38 (кольцо у Корвина до 39)', `${KIRA_BOB}, wearing a sharply tailored deep emerald-green wool suit with a long jacket and wide shoulders over a black silk shirt, no rings on the hands, colour palette of deep emerald green, black and gold`],
  ['damir', 'damir', 'Акты I-III до ареста (1-25)', 'wearing a midnight-blue three-piece suit with a white shirt open at the collar, a brushed steel wristwatch on the left wrist, colour palette of midnight blue, white and steel'],
  ['damir_night', 'damir', 'Флешбэк ночи падения: 13, 34', 'wearing a midnight-blue tuxedo with a black satin lapel, a white shirt and a black bow tie, a brushed steel wristwatch on the left wrist, colour palette of midnight blue, black and steel'],
  ['damir_detained', 'damir', 'Под стражей (25-32)', 'with a few strands of hair fallen loose over the forehead, wearing a plain dark-grey detention shirt buttoned to the throat, no watch, colour palette of dark grey and midnight blue'],
  ['yan', 'yan', 'Весь сезон', 'wearing a long graphite-grey double-breasted wool coat over a black shirt buttoned to the collar, copper cufflinks, thin black leather gloves, colour palette of graphite and copper'],
  ['yan_gala', 'yan', 'Приёмы и помолвка: 20, 21, 24, 25, 40', 'wearing a black tuxedo with graphite silk lapels, a white shirt and a thin black tie, copper cufflinks, thin black leather gloves, colour palette of black, graphite and copper'],
  ['augusta', 'augusta', 'Весь сезон', 'wearing a fitted long-sleeved burgundy sheath dress with a high neck, a ruby brooch in the shape of a small crown on the left side of the chest, colour palette of burgundy, ruby red and silver'],
  ['sabina', 'sabina', 'Акты I-II (1-19)', 'wearing a champagne-gold silk slip dress under a cream tailored blazer, gold drop earrings, colour palette of champagne, cream and gold'],
  ['sabina_night', 'sabina', 'Флешбэк ночи падения: 9, 23, 34', 'wearing a long champagne-gold sequinned evening gown with thin straps, gold drop earrings, colour palette of champagne and gold'],
  ['sabina_exile', 'sabina', 'Изгнание (19-36)', 'wearing a long champagne trench coat belted at the waist over a cream knit sweater, no earrings, colour palette of champagne and cream'],
  ['sabina_head', 'sabina', 'Глава Кронов (37-40)', 'wearing a cream tailored trouser suit with a champagne silk blouse, a ruby brooch in the shape of a small crown on the left side of the chest, colour palette of cream, champagne and ruby red'],
  ['teo', 'teo', 'Акты I-III (1-28)', 'wearing an olive-green leather jacket over a black turtleneck, a small black earpiece in the right ear, colour palette of olive khaki and black'],
  ['teo_returned', 'teo', 'Возвращение (33-40)', 'wearing a weathered dark olive waxed canvas jacket with a high collar over a black turtleneck, a small black earpiece in the right ear, colour palette of dark olive and black'],
  ['corvin', 'corvin', 'Весь сезон', 'wearing a long camel wool overcoat over an ivory turtleneck, holding a black walking cane with a silver raven-head handle, colour palette of camel, ivory and silver'],
  ['corvin_storm', 'corvin', 'Шторм на причале: 39', 'with silver hair wet and blown loose by the wind, wearing a long soaked camel wool overcoat over an ivory turtleneck, holding a black walking cane with a silver raven-head handle, colour palette of camel, ivory and silver'],
]

const block = (lookId) => {
  const [id, of, , wardrobe] = LOOKS.find((l) => l[0] === lookId)
  return `${FACE[of]}, ${wardrobe}`
}

const PRINCIPALS = [
  {
    id: 'kira', nameRu: 'Кира Вейл', nameEn: 'Kira Vale', alias: { ru: 'Ирис Арден', en: 'Iris Arden' }, age: 30, sex: 'female',
    role: 'Героиня. Пять лет назад её столкнули с причала в ночь помолвки и обвинили в убийстве отца. Возвращается как инвестор «Ирис Арден».',
    roleEn: 'Heroine. Five years ago she was pushed off the pier on her engagement night and framed for her father\'s murder. Returns as the investor "Iris Arden".',
    colour: 'deep emerald', screenSide: 'left of frame, looks to the right edge (until the side swap in e40)',
    marksSentence: 'A thin pale scar crosses her eyebrow on the left side of the picture; the skin is otherwise whole, no fresh wounds, no blood.',
    voice: {
      design: 'Adult woman, 30 years old, low cool contralto with a velvet edge, slow and precise, every word placed, quiet power, almost never raises her voice.',
      instructRu: 'Adult woman, 30 years old, low cool velvet contralto, slow and precise. Native Russian speaker, realistic film dialogue.',
      instructEn: 'Adult woman, 30 years old, low cool velvet contralto, slow and precise. Native English speaker, neutral international accent, realistic film dialogue.',
    },
  },
  {
    id: 'damir', nameRu: 'Дамир Орлан', nameEn: 'Damir Orlan', age: 33, sex: 'male',
    role: 'Бывший жених Киры, глава дома Орлан, второй по силе семьи Вельграда. Пять лет назад дал ложные показания против неё, чтобы прикрыть отца.',
    roleEn: 'Kira\'s former fiance, head of House Orlan, the second family of Velgrad. Five years ago he gave false testimony against her to cover for his father.',
    colour: 'midnight blue', screenSide: 'right of frame in conflict scenes with Kira, looks to the left edge; beside her (left-centre) when allied',
    marksSentence: 'A small healed break bump sits on the bridge of his nose; he is clean-shaven; the skin is otherwise whole, no fresh wounds, no blood.',
    voice: {
      design: 'Man, 33 years old, warm deep baritone, dense and controlled, a slight roughness when he is moved, speaks low and close.',
      instructRu: 'Man, 33 years old, warm deep controlled baritone, low and close. Native Russian speaker, realistic film dialogue.',
      instructEn: 'Man, 33 years old, warm deep controlled baritone, low and close. Native English speaker, neutral international accent, realistic film dialogue.',
    },
  },
  {
    id: 'yan', nameRu: 'Ян Северин', nameEn: 'Yan Severin', age: 33, sex: 'male',
    role: '«Решала» дома Крон и тайный незаконный сын покойного Герарда Крона. Это он вытащил Киру из воды.',
    roleEn: 'The Kron family\'s fixer and the secret illegitimate son of the late Gerard Kron. He is the one who pulled Kira out of the water.',
    colour: 'graphite and copper', screenSide: 'right of frame, looks to the left edge',
    marksSentence: 'A small pale scar sits on his chin on the right side of the picture; light freckles cross his nose and cheekbones; the skin is otherwise whole, no fresh wounds, no blood.',
    voice: {
      design: 'Man, 33 years old, cool light baritone, dry and level, very little melody, a faint smile in the voice he never shows on the face.',
      instructRu: 'Man, 33 years old, cool dry level light baritone, unhurried. Native Russian speaker, realistic film dialogue.',
      instructEn: 'Man, 33 years old, cool dry level light baritone, unhurried. Native English speaker, neutral international accent, realistic film dialogue.',
    },
  },
  {
    id: 'augusta', nameRu: 'Августа Крон', nameEn: 'Augusta Kron', age: 55, sex: 'female',
    role: 'Матриарх дома Крон, хозяйка башни Корона и председательского кресла. Главная антагонистка первых трёх актов.',
    roleEn: 'Matriarch of House Kron, mistress of the Crown tower and of the presiding chair. The main antagonist of the first three acts.',
    colour: 'burgundy', screenSide: 'right of frame, looks to the left edge',
    marksSentence: 'A small dark beauty mark sits below the outer corner of her eye on the right side of the picture; fine natural age lines; no fresh wounds, no blood.',
    voice: {
      design: 'Woman, 55 years old, low dry alto, aristocratic, perfect diction, cold and slow, the quieter she is the more dangerous.',
      instructRu: 'Woman, 55 years old, low dry aristocratic alto, cold and slow, perfect diction. Native Russian speaker, realistic film dialogue.',
      instructEn: 'Woman, 55 years old, low dry aristocratic alto, cold and slow, perfect diction. Native English speaker, neutral international accent, realistic film dialogue.',
    },
  },
  {
    id: 'sabina', nameRu: 'Сабина Крон', nameEn: 'Sabina Kron', age: 30, sex: 'female',
    role: 'Дочь Августы, бывшая лучшая подруга Киры, невеста Дамира. В ту ночь по приказу матери отправила Кире сообщение, которое привело её на причал.',
    roleEn: 'Augusta\'s daughter, Kira\'s former best friend and Damir\'s bride. That night, on her mother\'s order, she sent Kira the message that brought her to the pier.',
    colour: 'champagne gold', screenSide: 'right of frame against Kira until e23; left beside Kira from e23',
    marksSentence: 'A small beauty mark sits above her upper lip on the right side of the picture; the skin is otherwise whole, no fresh wounds, no blood.',
    voice: {
      design: 'Woman, 30 years old, bright clear mezzo-soprano, quick and emotional, breath close to the surface, sharp when hurt.',
      instructRu: 'Woman, 30 years old, bright clear mezzo-soprano, quick and emotional. Native Russian speaker, realistic film dialogue.',
      instructEn: 'Woman, 30 years old, bright clear mezzo-soprano, quick and emotional. Native English speaker, neutral international accent, realistic film dialogue.',
    },
  },
  {
    id: 'teo', nameRu: 'Тео Варга', nameEn: 'Teo Varga', age: 36, sex: 'male',
    role: 'Совладелец Шестой башни (седьмая доля по договору с Арисом Вейлом), бывший чемпион подпольного ринга, глава охраны Киры. Хочет выкупить Портовый ряд, где стоял дом его матери.',
    roleEn: 'Co-owner of the Sixth Tower (a one-seventh share under his contract with Aris Vale), former underground ring champion, head of Kira\'s security. Wants to buy back Harbour Row, where his mother\'s house stood.',
    colour: 'olive khaki', screenSide: 'beside Kira, left-centre or behind her right shoulder',
    marksSentence: 'A long pale healed scar runs across his scalp above the ear on the left side of the picture; he is clean-shaven; no fresh wounds, no blood.',
    voice: {
      design: 'Man, 36 years old, very deep soft bass, slow, relaxed, warm dry humour, never hurries, speaks half-voice.',
      instructRu: 'Man, 36 years old, very deep soft bass, slow and relaxed, dry humour. Native Russian speaker, realistic film dialogue.',
      instructEn: 'Man, 36 years old, very deep soft bass, slow and relaxed, dry humour. Native English speaker, neutral international accent, realistic film dialogue.',
    },
  },
  {
    id: 'corvin', nameRu: 'Корвин Делл', nameEn: 'Corvin Dell', age: 61, sex: 'male',
    role: 'Бывший председатель Совета, смещённый голосом Ариса Вейла, ныне хозяин портового флота Вельграда. «Спаситель» и наставник Киры. На самом деле он столкнул её отца.',
    roleEn: 'Former chairman of the Council, removed by Aris Vale\'s deciding vote, now owner of Velgrad\'s harbour fleet. Kira\'s "saviour" and mentor. In truth he pushed her father.',
    colour: 'camel and ivory', screenSide: 'right of frame, looks to the left edge',
    marksSentence: 'A small old white scar sits at the corner of his mouth on the left side of the picture; deep natural lines; no fresh wounds, no blood.',
    voice: {
      design: 'Man, 61 years old, soft warm low baritone, fatherly and patient, a little hoarse, long pauses, never raises his voice.',
      instructRu: 'Man, 61 years old, soft warm fatherly low baritone, a little hoarse, patient. Native Russian speaker, realistic film dialogue.',
      instructEn: 'Man, 61 years old, soft warm fatherly low baritone, a little hoarse, patient. Native English speaker, neutral international accent, realistic film dialogue.',
    },
  },
]

const GUESTS = [
  {
    id: 'timur', nameRu: 'Тимур Орлан', nameEn: 'Timur Orlan', age: 66, sex: 'male', episodes: '11-13, 25 (лежит на полу, лицо отвёрнуто), 34 (флешбэк, со спины)',
    role: 'Отец Дамира, бывший глава дома Орлан. Был на причале в ту ночь: привёз Арису Вейлу деньги. Ранен в серии 25.',
    roleEn: 'Damir\'s father, former head of House Orlan. Was on the pier that night: he brought Aris Vale money. Shot in episode 25.',
    block: 'Timur Orlan, a 66-year-old man, heavy-set, broad square face with a heavy jaw, warm light brown skin with deep lines, dark-brown eyes under thick white brows, short white hair combed back, a short neat white beard, wearing a dark navy cardigan over a white shirt, a gold signet ring on the left hand, colour palette of navy and white',
    voice: 'Man, 66 years old, heavy slow hoarse bass, tired authority.',
  },
  {
    id: 'mariam', nameRu: 'Мариам Оду', nameEn: 'Mariam Odu', age: 59, sex: 'female', episodes: '6, 7, 21, 29, 38, 40',
    role: 'Председатель заседаний Совета Пяти, глава дома Оду. Нейтральна, считает голоса, оглашает устав.',
    roleEn: 'Speaker of the Council of Five, head of House Odu. Neutral; she counts the votes and reads the charter.',
    block: 'Mariam Odu, a 59-year-old woman, tall, long oval face with high cheekbones, deep brown skin with fine lines, dark calm eyes, close-cropped grey natural hair, small silver stud earrings, wearing a black high-collared Council robe with a heavy silver chain of office across the chest, colour palette of black and silver',
    voice: 'Woman, 59 years old, resonant measured alto, formal, no emotion.',
  },
  {
    id: 'rem', nameRu: 'Рем Касс', nameEn: 'Rem Kass', age: 42, sex: 'male', episodes: '1, 2, 9, 10, 25, 28, 36, 39',
    role: 'Начальник охраны Кронов, тайно работает на Корвина. Стрелок серий 25, 28 и 36: в момент выстрела никогда не в кадре.',
    roleEn: 'Head of Kron security, secretly in Corvin\'s pay. The shooter of episodes 25, 28 and 36; never on screen at the moment of a shot.',
    block: 'Rem Kass, a 42-year-old man, stocky and thick-necked, wide flat face with a flattened nose, ruddy pale skin, small grey eyes, buzz-cut ash-blond hair, clean-shaven, wearing a black suit with a black shirt and no tie, a coiled clear earpiece wire behind the right ear, colour palette of black',
    voice: 'Man, 42 years old, flat clipped low voice, no emotion.',
  },
  {
    id: 'felix', nameRu: 'Феликс Грау', nameEn: 'Felix Grau', age: 58, sex: 'male', episodes: '14 (голос за дверью), 15 (только тело, лицо отвёрнуто)',
    role: 'Нотариус Кронов, хранитель завещания Герарда Крона. Найден мёртвым в серии 15 с изумрудным кольцом Киры рядом.',
    roleEn: 'The Krons\' notary, keeper of Gerard Kron\'s will. Found dead in episode 15 with Kira\'s emerald ring beside him.',
    block: 'Felix Grau, a 58-year-old man, thin and narrow-shouldered, bald head, pale skin, wearing a dark grey three-piece suit and round steel cufflinks, colour palette of grey',
    voice: 'Man, 58 years old, thin nervous tenor (one line off screen in e14).',
  },
  {
    id: 'aris', nameRu: 'Арис Вейл', nameEn: 'Aris Vale', age: 58, sex: 'male', episodes: 'только память: 5, 17, 30, 34 (со спины, руки, силуэт); фото на столе (лицо не читается)',
    role: 'Отец Киры, глава дома Вейл, погиб на причале пять лет назад. Лица в кадре нет: спина, руки, пальто, силуэт против огней.',
    roleEn: 'Kira\'s father, head of House Vale, died on the pier five years ago. His face is never shown: back, hands, coat, silhouette against the lights.',
    block: 'Aris Vale, a 58-year-old man seen from behind, tall with broad straight shoulders, thick silver hair at the collar, wearing a long charcoal wool overcoat, a round black felt-and-silver Vale token in the right hand, colour palette of charcoal and silver',
    voice: 'Нет реплик.',
  },
  {
    id: 'elina', nameRu: 'Элина Вейл', nameEn: 'Elina Vale', age: 52, sex: 'female', episodes: '40 (только рука и почерк)',
    role: 'Мать Киры, двадцать лет считавшаяся погибшей. Дверь во второй сезон: в кадре только рука в чёрной перчатке и почерк на записке.',
    roleEn: 'Kira\'s mother, believed dead for twenty years. The door to season 2: only a hand in a black glove and her handwriting on a note.',
    block: 'the hand of a 52-year-old woman in a fitted black leather glove, holding a heavy black envelope with a dark wax seal, a twin square-cut emerald ring worn over the glove on the ring finger, colour palette of black and deep emerald green',
    voice: 'Нет реплик в сезоне 1.',
  },
]

// ---------------------------------------------------------------- props (macro reference each, same wording in every prompt)
const PROPS = [
  { id: 'envelope', ru: 'Чёрный конверт', en: 'black envelope', text: 'a heavy matte black envelope sealed with dark green wax pressed with a six-rayed star', eps: '1, 6, 40 (двойник)' },
  { id: 'emerald_ring', ru: 'Изумрудное кольцо матери', en: 'emerald ring', text: 'a square-cut deep green emerald ring on a thin yellow-gold band', eps: 'весь сезон; у тела в 15, на полу в 25, отнято в 30, возвращено в 39' },
  { id: 'vale_token', ru: 'Печать Вейлов', en: 'Vale token', text: 'a round flat token of black pressed felt bound in a silver rim, with a six-rayed silver ornament in the centre', eps: '3, 6, 17, 34, 38, 40' },
  { id: 'raven_cane', ru: 'Трость с вороном', en: 'raven cane', text: 'a black lacquered walking cane with a polished silver raven-head handle', eps: 'весь сезон (ключ-арт сезона)' },
  { id: 'council_seal', ru: 'Печать Совета', en: 'Council seal', text: 'a heavy round black iron seal stamp with a wooden handle, beside a pad of dark red wax', eps: '4, 6, 21, 29, 38, 40' },
  { id: 'lien_seal', ru: 'Пломба залога', en: 'lien seal', text: 'a small lead lien tag on a red cord, wrapped around a dark velvet ring box', eps: '4' },
  { id: 'vault_key', ru: 'Ключ от сейфа Короны', en: 'Crown vault key', text: 'a long heavy brass key with a bow shaped like a small crown', eps: '6 (ключ Корвина: сталь), 14, 19, 20' },
  { id: 'will', ru: 'Завещание Герарда Крона', en: 'Gerard Kron\'s will', text: 'a thick folded cream parchment document tied with a burgundy ribbon and sealed with dark red wax', eps: '20, 29, 37, 40' },
  { id: 'ledger', ru: 'Книга Корвина', en: 'Corvin\'s ledger', text: 'a thick black leather ledger with worn copper corners and a dark green ribbon marker', eps: '28, 33, 38, 39' },
  { id: 'ruby_brooch', ru: 'Рубиновая брошь-корона', en: 'ruby crown brooch', text: 'a ruby brooch in the shape of a small crown set in silver', eps: 'Августа весь сезон; Сабине в 37' },
  { id: 'photograph', ru: 'Старая фотография', en: 'old photograph', text: 'a creased old printed photograph held face down or at an angle so the image cannot be read', eps: '4, 9 (содержание только графикой)' },
  { id: 'poison_glass', ru: 'Бокал', en: 'champagne glass', text: 'a tall crystal champagne flute filled with pale gold sparkling wine', eps: '8 (до и после, без разбитого стекла в кадре)' },
  { id: 'earpiece', ru: 'Наушник Тео', en: 'earpiece', text: 'a small black in-ear earpiece', eps: 'весь сезон (голос Тео за кадром)' },
  { id: 'birth_certificate', ru: 'Свидетельство о рождении Яна', en: 'Yan\'s birth certificate', text: 'a folded cream official certificate paper with a dark red wax stamp in one corner, blank with no readable text', eps: '31, 32 (текст «Отец: Герард Крон» только графикой), 40' },
  { id: 'emerald_bracelet', ru: 'Помолвочный браслет от Яна', en: 'engagement bracelet', text: 'a thin black silk cord bracelet with a small square emerald clasp', eps: '24, 25 (на правом запястье Киры, снят за кадром после приёма)' },
  { id: 'teo_gloves', ru: 'Оливковые перчатки Тео', en: 'Teo\'s olive gloves', text: 'a pair of olive-green leather gloves', eps: '28 (только эта ночь; одна перчатка на воде)' },
  { id: 'orlan_ring', ru: 'Кольцо Орланов', en: 'Orlan ring', text: 'a heavy yellow-gold ring set with a small dark-blue sapphire, in a dark velvet ring box', eps: '40 (предложение Дамира на крыше)' },
  { id: 'raven_figurine', ru: 'Серебряный ворон', en: 'silver raven figurine', text: 'a small polished silver raven figurine with folded wings, the size of a palm', eps: '35 (на крышке гроба), 38' },
]

// ---------------------------------------------------------------- locations
const LOCATIONS = [
  {
    id: 'crown_hall', ru: 'Зал на вершине Короны', en: 'Crown Hall',
    use: 'Помолвка (1), приёмы (8, 9, 10), помолвка Яна (24, 25), финал (40).',
    plate: 'Inside a vast banquet hall at the top of a glass skyscraper at night, a black polished stone floor, long tables with white tablecloths and tall white candles, a wall of floor-to-ceiling windows showing a glittering night city and a dark bay far below, a cascading crystal chandelier hanging high above, dozens of guests in evening clothes as soft dark out-of-focus shapes',
    light: {
      night: 'warm amber candle and chandelier key light on faces, cold steel-blue city glow from the windows as rim light',
      blackout: 'only the blue city glow through the windows, faces as silhouettes, one torch beam cutting the dark (25)',
      dawn: 'pale grey-pink dawn through the windows, candles burned down, long soft shadows (40)',
    },
    props: ['long tables, white cloths, tall candles', 'crystal chandelier', 'black envelope', 'champagne flutes (full, then empty)', 'dark velvet ring box'],
    rules: 'Окна, а не зеркала: в стекле нет отражений лиц (снимаем под углом, город за стеклом в расфокусе). Гости только тёмными силуэтами.',
  },
  {
    id: 'augusta_office', ru: 'Кабинет Августы и сейфовая комната', en: 'Augusta\'s office and vault room',
    use: '1, 7, 14, 19, 20 (сейф), 23, 31, 37.',
    plate: 'A tall dark study high in a skyscraper, walls panelled in dark burgundy-stained wood, a massive black desk with a single brass lamp, a deep burgundy leather armchair, a tall window behind the desk with rain running down the glass and a blurred night city, a heavy steel vault door set into the panelling at the side',
    light: {
      night: 'single warm brass desk lamp as key, cold blue window light behind as rim, deep shadows in the corners',
      storm: 'flashes of lightning through the rain-streaked window freezing the room for a frame, then darkness with the lamp (20, 37)',
      vault: 'inside the vault room: one bare overhead light, steel shelves, black document boxes, cold white (20)',
      dawn: 'pale grey-pink dawn light through the tall window behind the desk, the brass lamp still burning warm, long soft shadows (4)',
      firstlight: 'first cold blue light before sunrise through the tall window, the brass desk lamp still burning from the night, deep shadows (15)',
    },
    props: ['brass desk lamp', 'black desk', 'steel vault door', 'Crown vault key', 'Gerard Kron\'s will', 'ruby crown brooch'],
    rules: 'Дождь только за стеклом. Экран телефона Августы всегда отвёрнут.',
  },
  {
    id: 'sixth_tower_hq', ru: 'Штаб Киры в Шестой башне', en: 'Kira\'s headquarters in the Sixth Tower',
    use: 'Опорная база Киры: 2, 5, 11, 16, 17, 22, 23, 27, 33, 35 (пожар), 40.',
    plate: 'An upper floor of a burned-out skyscraper shell at night, blackened concrete columns and soot-streaked walls, half the exterior wall open to the wind with the glittering night city and the bay beyond, a long steel work table with neatly stacked folders and a single work lamp, a clean dark rug under the table, an old leather armchair, thin construction sheeting moving in the wind',
    light: {
      night: 'one warm work lamp on the table, cold blue city glow from the open wall, dust motes in the beam',
      dawn: 'cold pale dawn through the open wall, the city waking in haze (16, 40)',
      fire: 'orange firelight from outside the frame flickering on soot walls, sparks and smoke drifting across (35, before and after only)',
      ash: 'cold grey dawn through the open burned wall, thin smoke drifting, grey ash everywhere, a few dying embers (35, after the fire)',
    },
    props: ['steel work table', 'folders (text composited)', 'work lamp', 'Vale token', 'coffee in a paper cup (full, then empty)'],
    rules: 'Огонь только светом и искрами, без распространения пламени в кадре.',
  },
  {
    id: 'night_pier', ru: 'Ночной причал у залива', en: 'The night pier',
    use: 'Место падения: 3, 5, 24, 28, 34, 39.',
    plate: 'A long old wooden pier stretching into a dark cold bay at night, wet black planks, iron mooring posts and coiled ropes, a single tall lamp post with a cone of light, the glittering skyline of a glass city across the water, low cloud, fine rain falling',
    light: {
      rain: 'one sodium-amber lamp cone, rain streaks backlit, cold blue skyline across the water',
      storm: 'flashes of lightning over the bay, wind driving rain sideways, coats and hair whipping (28, 39)',
      flashback: 'same pier five years ago: dry planks, festive amber string lights along the rail, light mist (3, 5, 34)',
      flashback_cold: 'the same pier five years ago after the fall: wet planks, the festive amber string lights on the rail dimmed and swaying, cold mist, blue night (5)',
      clear: 'one sodium-amber lamp cone, dry air with no rain, cold blue skyline across the water, a light wind off the bay (34)',
    },
    props: ['iron mooring posts', 'lamp post', 'coiled rope', 'Teo\'s car at the edge (28, before only)'],
    rules: 'Вода только как поверхность и круги. Падение в воду: «до» (на краю) и «после» (круги, всплывший предмет), T2V без лиц. Никакой схватки в контакте.',
  },
  {
    id: 'parking_garage', ru: 'Подземная парковка', en: 'Underground car park',
    use: '2, 12, 22, 33 (возвращение Тео).',
    plate: 'A deep underground car park of raw concrete, low ceilings with long rows of cold fluorescent tubes, wet floor reflecting the lights, painted pillars, a long black sedan parked in the foreground, darkness at the far end',
    light: {
      night: 'cold green-white fluorescent overhead light, one tube flickering, pools of darkness between pillars',
      headlights: 'a car\'s headlights from the far end blasting into the lens, silhouettes walking out of the glare (33)',
    },
    props: ['black sedan', 'concrete pillars', 'Corvin\'s ledger (33)'],
    rules: 'Номера машин и надписи на колоннах размыты или пусты; текст только графикой.',
  },
  {
    id: 'orlan_library', ru: 'Библиотека особняка Орланов', en: 'The Orlan library',
    use: '8, 12, 13, 18 (до крыши), 32.',
    plate: 'A two-storey private library in an old stone mansion, dark walnut shelves full of leather-bound books, a rolling ladder, a stone fireplace with a low fire, two deep blue velvet armchairs, a heavy wooden door, tall windows with rain outside',
    light: {
      night: 'warm firelight from the fireplace as key, deep blue shadows, one green-shaded reading lamp',
      day: 'grey rainy daylight through the tall windows, fire low',
    },
    props: ['fireplace', 'blue velvet armchairs', 'heavy wooden door', 'crystal tumbler (held full, set down empty)'],
    rules: 'Огонь в камине спокойный; без зеркал над камином (там картина без лиц).',
  },
  {
    id: 'crown_roof', ru: 'Крыша-вертолётная площадка Короны', en: 'The Crown rooftop helipad',
    use: '18, 21, 32 (рассвет), 40.',
    plate: 'The open rooftop helipad of a glass skyscraper at night, a wide concrete platform with faded markings, low steel railings, warning lights blinking red at the edge, the whole glittering city spread below to the dark bay, strong wind',
    light: {
      night: 'cold blue city glow from below, red blinking warning lights as accents, wind in hair and coats',
      rain: 'heavy rain backlit by the city, everything glistening (18)',
      dawn: 'warm gold sunrise breaking over the bay, long shadows, mist below (32, 40)',
      snow: 'cold white overcast daylight, the first light snow of the season drifting down slowly, the grey city far below (35)',
    },
    props: ['steel railing', 'red warning lights'],
    rules: 'Разметка площадки без читаемых букв. Ветер, дождь, рассвет: главный козырь локации.',
  },
  {
    id: 'council_chamber', ru: 'Зал Совета Пяти', en: 'The Council chamber',
    use: '6, 7, 21, 29, 36, 38, 40.',
    plate: 'A tall circular chamber of dark stone at the top of an old tower, a round black polished stone table with six high-backed black chairs, one chair empty and covered in dust, a ring of narrow tall windows showing the night city, a single round skylight above the table',
    light: {
      session: 'cold white top light from the round skylight falling on the table, faces lit from above, members at the edges as dark silhouettes',
      night: 'only the city glow through the narrow windows and low amber sconces',
      dawn: 'the skylight turning gold at sunrise (40)',
    },
    props: ['round black table', 'six chairs (one empty)', 'Council seal', 'vote tablets (text composited)'],
    rules: 'Члены Совета без лиц в фокусе, кроме Мариам Оду и героев. Счётчик голосов только графикой.',
  },
  {
    id: 'corvin_conservatory', ru: 'Оранжерея Корвина над портом', en: 'Corvin\'s conservatory above the harbour',
    use: '5, 6, 16, 17, 22, 30, 36.',
    plate: 'A tall Victorian-style glass conservatory on the roof of an old harbour office, lush dark tropical plants and white orchids, wrought-iron frame painted black, warm steam hanging in the air, a small round iron table with two chairs, through the fogged glass the cranes and lights of a night harbour',
    light: {
      night: 'warm low lamps among the plants, steam glowing amber, cold blue harbour lights through the fogged glass',
      day: 'soft white diffused daylight through the steam',
      red: 'the harbour beacon sweeping red through the glass every few seconds (30)',
    },
    props: ['white orchids', 'iron table', 'raven cane', 'teacups (held full, set down empty)', 'pruning shears (closed, on the table)'],
    rules: 'Стекло запотевшее: отражений нет. Пар, а не дым.',
  },
  {
    id: 'visiting_room', ru: 'Комната свиданий за матовым стеклом', en: 'The visiting room',
    use: '26, 27, 31, 32 (освобождение Дамира, дверь в рассвет).',
    plate: 'A narrow bare visiting room in a detention centre, pale grey walls, a steel counter with a thick frosted glass partition down the middle, a round speaking grille in the glass, two plain steel stools, one caged ceiling light',
    light: {
      day: 'flat cold overhead light, the frosted glass glowing softly, the person on the other side a soft blurred shape until they lean close',
      dawn: 'the heavy steel door at the end of the room standing open onto a flood of pale gold dawn light, dust in the beam, cold flat overhead light inside (32, release)',
    },
    props: ['frosted glass partition', 'speaking grille', 'steel stools'],
    rules: 'Стекло только матовое (по ту сторону размытый силуэт; лицо в фокусе, только когда герой наклоняется к решётке). Никаких отражений.',
  },
  {
    id: 'kira_car', ru: 'Салон чёрного автомобиля', en: 'Inside the black car',
    use: '2, 3, 9, 15, 22, 35; канал наушника Тео.',
    plate: 'The back seat of a long black luxury car at night, black leather seats, a dark partition behind the driver, rain beading on the side window with blurred neon city lights streaking past outside',
    light: {
      night: 'moving coloured city light sliding across faces through the wet window, otherwise dark',
      garage: 'cold green-white fluorescent light from the car park falling through the wet side window, the cabin otherwise dark (2, 3)',
    },
    props: ['black leather seats', 'black envelope', 'earpiece'],
    rules: 'Только крупные и средние планы; водитель со спины или за перегородкой.',
  },
  {
    id: 'memorial_gallery', ru: 'Галерея памяти Пяти Башен', en: 'The Gallery of Remembrance',
    use: '35 (похороны «Ирис»), 37 (прощание с Августой).',
    plate: 'A long cold memorial gallery of pale grey stone with tall narrow windows, rows of white lilies on low stands, a closed black lacquered coffin on a stone plinth at the end, mourners in black as soft out-of-focus shapes',
    light: {
      day: 'cold white overcast light through the tall windows, soft and even',
      evening: 'low candles along the walls, warm points in the grey',
    },
    props: ['closed black coffin', 'white lilies', 'candles'],
    rules: 'Толпа без лиц в фокусе. Гроб всегда закрыт.',
  },
  {
    id: 'velgrad_exteriors', ru: 'Вельград: экстерьеры и перебивки', en: 'Velgrad exteriors and establishing plates',
    use: 'Перебивки между сценами, все серии. Только T2V без лиц.',
    plate: 'An aerial view of a glittering fictional coastal megacity at night, clusters of glass skyscrapers above a cold dark bay, wet streets glowing with amber and neon, five tall towers rising above the rest and a sixth tower as a blackened burned-out skeleton on the shore, steppe wind driving low cloud across the towers',
    light: {
      night: 'steel-blue night, amber windows, neon reflected in wet asphalt',
      storm: 'lightning over the bay, rain curtains across the towers',
      dawn: 'gold dawn haze over the water, towers in silhouette',
      snow: 'light snow drifting over the city in the last week of the year (35-40)',
    },
    props: ['the Sixth Tower skeleton', 'the Crown (tallest tower, lit crown-shaped top)'],
    rules: 'Без людей в фокусе; без вывесок с читаемым текстом.',
  },
]

// ---------------------------------------------------------------- season
// e, arc, titleRu, titleEn, plotRu, plotEn, hookRu, hookEn, flags {peak, extraHook, reversal}, counter {ru, en}
const S = [
  [1, 1, 'Мёртвые не танцуют', 'The Dead Don\'t Dance',
    'Помолвка Дамира Орлана и Сабины Крон на вершине Короны. Первая секунда: чёрный конверт хлопает о белую скатерть перед Сабиной, голос из темноты: «Праздник окончен». Инвестор «Ирис Арден» выкупила долг, под который Кроны заложили верхний этаж: зал теперь её. Дамир поднимает глаза и узнаёт взгляд. Ирис наклоняется к нему: «Ты обещал мне этот танец. Пять лет назад».',
    'Damir Orlan and Sabina Kron\'s engagement at the top of the Crown. First second: a black envelope slaps onto the white tablecloth in front of Sabina, a voice from the dark: "The party\'s over." The investor "Iris Arden" has bought the debt the Krons pledged the top floor against: the hall is hers. Damir looks up and knows those eyes. Iris leans in: "You promised me this dance. Five years ago."',
    'Августа, не повышая голоса, начальнику охраны: «Она мертва. Значит, убейте её ещё раз».',
    'Augusta, without raising her voice, to her head of security: "She\'s dead. So kill her again."',
    { peak: false }, { ru: 'КРОНЫ · ДОЛГ ВЫКУПЛЕН 12%', en: 'KRON · DEBT BOUGHT 12%' }],
  [2, 1, 'Долг Орланов', 'The Orlan Debt',
    'Подземная парковка, люди Рема Касса смыкаются вокруг Ирис. Тео Варга выходит из тени, и охрана отступает от одного его взгляда (голос в наушнике: «Трое слева. Скучные»). Ирис показывает Дамиру папку: все долги Орланов теперь у неё. Условие одно: отменить свадьбу. Дамир: «Женюсь завтра».',
    'Underground car park; Rem Kass\'s men close in around Iris. Teo Varga steps out of the shadow and the guards back off at one look (his voice in her earpiece: "Three on the left. Boring."). Iris shows Damir a folder: she now holds every Orlan debt. One condition: call off the wedding. Damir: "I marry tomorrow."',
    'Ирис садится в машину, но рядом уже сидит незнакомец в графитовом пальто: «Здравствуй, Кира Вейл».',
    'Iris gets into her car, but a stranger in a graphite coat is already in the back seat: "Hello, Kira Vale."',
    {}, { ru: 'ОРЛАНЫ · ДОЛГ ВЫКУПЛЕН 100%', en: 'ORLAN · DEBT BOUGHT 100%' }],
  [3, 1, 'Человек в графитовом', 'The Man in Graphite',
    'Ночной причал, дождь, то самое место. Ян Северин, «решала» Кронов, знает её настоящее имя: живых, кто его знает, трое. Он предлагает сделку: правду за этаж Короны. Кира держит печать Вейлов, вспышка памяти: огни на перилах, зелёный шёлк, чужая рука.',
    'The night pier in the rain, the very spot. Yan Severin, the Krons\' fixer, knows her real name; only three living people do. He offers a deal: the truth for a floor of the Crown. Kira grips the Vale token; a flash of memory: lights on the railing, green silk, someone\'s hand.',
    'Ян уходит под дождь и бросает через плечо: «И я знаю, кто тебя толкнул».',
    'Yan walks off into the rain and says over his shoulder: "And I know who pushed you."',
    {}, null],
  [4, 1, 'Свадьба на час раньше', 'The Wedding Moved Up',
    'Августа тайно переносит регистрацию на рассвет. Кира входит, когда нотариус открывает коробку с кольцами: на коробке пломба залога, кольца Кронов тоже её. Сабина срывается на крик (со спины). Гость насмехается над «вдовой с причала», и Дамир одним взглядом заставляет его замолчать. Регистрация сорвана.',
    'Augusta secretly moves the ceremony to dawn. Kira walks in as the notary opens the ring box: a lien seal is wrapped around it; the Kron rings are hers too. Sabina screams (from behind). A guest mocks "the widow from the pier" and Damir silences him with one look. The ceremony collapses.',
    'Сабина в пустом зале находит в сумке матери старую фотографию: она и Кира в двадцать пять, на руке Киры то самое кольцо.',
    'Alone in the empty hall, Sabina finds an old photograph in her mother\'s bag: she and Kira at twenty-five, the same ring on Kira\'s hand.',
    {}, { ru: 'КРОНЫ · ДОЛГ ВЫКУПЛЕН 27%', en: 'KRON · DEBT BOUGHT 27%' }],
  [5, 1, 'Кто тебя вытащил', 'Who Pulled You Out',
    'Оранжерея Корвина Делла. Наставник напоминает: «Я тебя спас». Он называет срок: по уставу пустое кресло можно выкупить только до Зимнего голосования, через двадцать дней. Флешбэк: мокрая Кира на досках, над ней чья-то рука в чёрной перчатке. Ночью в штабе её ждёт Ян, мокрый рукав, медная запонка.',
    'Corvin Dell\'s conservatory. Her mentor reminds her: "I saved you." He names the deadline: by the charter the empty chair can be bought only before the Winter Vote, twenty days away. Flashback: a soaked Kira on the planks, a hand in a black glove above her. That night Yan is waiting in her headquarters: a wet sleeve, a copper cufflink.',
    'Ян: «Тебя вытащил я. Корвин тебя купил».',
    'Yan: "I pulled you out. Corvin bought you."',
    { extraHook: true, reversal: true }, { ru: 'ДО ЗИМНЕГО ГОЛОСОВАНИЯ · 20 ДНЕЙ', en: 'WINTER VOTE · 20 DAYS' }],
  [6, 1, 'Шестое кресло', 'The Sixth Chair',
    'Зал Совета Пяти. Ирис кладёт на чёрный стол печать Вейлов и заявляет «долг крови» за пустое кресло. Совет смеётся. Мариам Оду оглашает сумму: «Состояние Короны. Целиком». Августа: «У мёртвых нет денег».',
    'The Council chamber. Iris lays the Vale token on the black table and claims the blood debt for the empty chair. The Council laughs. Mariam Odu reads the sum: "The Crown\'s fortune. All of it." Augusta: "The dead have no money."',
    'Корвин входит, кладёт на стол стальной ключ от своего хранилища: «Деньги есть». Смех обрывается.',
    'Corvin walks in and lays a steel key to his vault on the table: "The money exists." The laughter stops.',
    {}, { ru: 'СОВЕТ · ЗА ИРИС 0/5', en: 'COUNCIL · FOR IRIS 0/5' }],
  [7, 1, 'Голосование', 'The Vote',
    'Совет голосует, принимать ли заявку. Дамир, жених Сабины, поднимает руку за Ирис. Советник из тени шутит про «жениха, который выбрал другую невесту»; Ян смотрит на него, и тот опускает глаза. Заявка принята. Сабина бледнеет.',
    'The Council votes on whether to accept the claim. Damir, Sabina\'s fiance, raises his hand for Iris. A councillor jokes about "the groom who picks another bride"; Yan looks at him and he lowers his eyes. The claim is accepted. Sabina goes white.',
    'Августа Яну, в кабинете: «Узнай, что она забыла в ту ночь. И забери это первым».',
    'Augusta to Yan, in her office: "Find out what she forgot that night. And take it first."',
    {}, { ru: 'СОВЕТ · ЗА ИРИС 2/5', en: 'COUNCIL · FOR IRIS 2/5' }],
  [8, 1, 'Бокал без дна', 'The Bottomless Glass',
    'Библиотека Орланов, ночь, камин. Дамир и Кира впервые наедине: лоб почти касается лба, его ладонь у её челюсти, дыхание, срез. Позже приём в Короне: Сабина передаёт Ирис бокал. Тео выбивает его из рук (до и после: рука замахивается, пустая ладонь, звон за кадром).',
    'The Orlan library at night, fire in the hearth. Damir and Kira alone for the first time: foreheads almost touching, his palm at her jaw, breath, cut. Later, a reception at the Crown: Sabina hands Iris a glass. Teo knocks it from her hand (before and after: the hand swinging, an empty palm, the ring of glass off screen).',
    'Сабина смотрит на свою руку: «Это я его несла. Мне его дала мама».',
    'Sabina stares at her own hand: "I carried it. Mother gave it to me."',
    {}, null],
  [9, 1, 'Фотография', 'The Photograph',
    'Благотворительный вечер Кронов. Сабина выходит к микрофону со старой фотографией и при всех называет Ирис Арден Кирой Вейл, обвинённой в убийстве отца. Гости отступают от Киры, вспышки камер. Дамир не двигается.',
    'The Kron charity gala. Sabina steps up to the microphone with the old photograph and, in front of everyone, names Iris Arden as Kira Vale, accused of killing her father. The guests step away from Kira; camera flashes. Damir doesn\'t move.',
    'В коридоре шаги и голос Рема Касса: «Полиция. Госпожа Вейл, вы задержаны».',
    'Footsteps in the corridor and Rem Kass\'s voice: "Police. Ms Vale, you are under arrest."',
    {}, null],
  [10, 1, 'Я Кира Вейл', 'I Am Kira Vale',
    'Кира не ждёт, пока её выведут: снимает чужое имя сама. «Я Кира Вейл. И я вернулась за своим креслом». Августа предъявляет ордер. И тут Дамир при всех: «В ту ночь она была со мной». Свадьба Орланов и Кронов рушится, ордер отозван. Кира уходит под руку с Дамиром мимо Августы.',
    'Kira doesn\'t wait to be led out; she sheds the false name herself. "I am Kira Vale. And I\'ve come back for my chair." Augusta produces the warrant. Then Damir, in front of everyone: "That night she was with me." The Orlan-Kron wedding collapses and the warrant is withdrawn. Kira leaves on Damir\'s arm, past Augusta.',
    'В машине Кира шёпотом: «Тебя там не было. Где ты был?»',
    'In the car, Kira whispers: "You weren\'t there. Where were you?"',
    { peak: true, reversal: true }, { ru: 'КИРА ВЕЙЛ · ЖИВА', en: 'KIRA VALE · ALIVE' }],
  [11, 2, 'Алиби', 'The Alibi',
    'Кира свободна благодаря лжи Дамира, и это ложь, которая её держит. Ян на подземной парковке: «Спроси, где был его отец». Кира выкупает складскую линию Орланов в порту и видит, кто держит соседний Портовый ряд: Корвин. Тео впервые молчит дольше обычного.',
    'Kira is free thanks to Damir\'s lie, and it is a lie that holds her. Yan in the car park: "Ask where his father was." Kira buys the Orlan warehouse line in the harbour and sees who holds Harbour Row next to it: Corvin. For the first time Teo is silent longer than usual.',
    'На столе график охраны пятилетней давности: машина Тимура Орлана у причала в 23:40.',
    'A five-year-old security log on the table: Timur Orlan\'s car at the pier at 23:40.',
    {}, { ru: 'ДО ЗИМНЕГО ГОЛОСОВАНИЯ · 14 ДНЕЙ', en: 'WINTER VOTE · 14 DAYS' }],
  [12, 2, 'Отец Орлана', 'Orlan\'s Father',
    'Библиотека особняка. Кира задаёт старому Тимуру Орлану три вопроса, у каждого вопроса свой предмет: долговая расписка, график охраны, перстень. Старик отвечает молчанием и полным бокалом. На третьем вопросе бокал стоит пустой.',
    'The mansion library. Kira asks old Timur Orlan three questions, each with its own object: an IOU, the security log, his signet ring. The old man answers with silence and a full glass. At the third question the glass stands empty.',
    'За спиной Киры Дамир закрывает тяжёлую дверь на ключ.',
    'Behind Kira, Damir locks the heavy door.',
    {}, null],
  [13, 2, 'Ложь ради отца', 'A Lie for a Father',
    'Дамир признаётся: пять лет назад он дал показания против неё, потому что отец был на причале и просил молчать. «Я выбрал его. Теперь выбираю тебя». Лоб к лбу у огня, почти поцелуй, срез на темноту.',
    'Damir confesses: five years ago he testified against her because his father was on the pier and asked him to keep quiet. "I chose him. Now I choose you." Foreheads together by the fire, an almost-kiss, cut to black.',
    'Тимур в дверях: «Арис Вейл просил у меня денег в ту ночь. Не у меня одного».',
    'Timur in the doorway: "Aris Vale asked me for money that night. I wasn\'t the only one."',
    { reversal: true }, null],
  [14, 2, 'Медная перчатка', 'The Copper Glove',
    'Кира и Ян заключают союз против Августы в салоне машины под дождём. Ян знает, что нотариус Кронов Феликс Грау хранит в сейфе Короны документ, который Августа боится больше Совета. Голос нотариуса за дверью: «Завтра. Не по телефону».',
    'Kira and Yan seal an alliance against Augusta in the back of the car in the rain. Yan knows the Kron notary, Felix Grau, keeps a document in the Crown vault that Augusta fears more than the Council. The notary\'s voice behind a door: "Tomorrow. Not on the phone."',
    'Ян снимает перчатку: на ладони тяжёлый латунный ключ с бородкой-короной.',
    'Yan takes off a glove: on his palm lies a heavy brass key with a crown-shaped bow.',
    {}, { ru: 'ДО ЗИМНЕГО ГОЛОСОВАНИЯ · 9 ДНЕЙ', en: 'WINTER VOTE · 9 DAYS' }],
  [15, 2, 'Кольцо', 'The Ring',
    'Утром Феликса Грау находят мёртвым в его конторе. Рядом с телом лежит изумрудное кольцо Киры, которое она не снимала пять лет, а сегодня её рука пуста. Полиция снова у дверей, Совет приостанавливает её заявку.',
    'In the morning Felix Grau is found dead in his office. Beside the body lies Kira\'s emerald ring, which she has not taken off in five years, and today her hand is bare. The police are at the door again; the Council suspends her claim.',
    'Тео тихо: «Я видел, кто его снял».',
    'Teo, quietly: "I saw who took it off you."',
    { extraHook: true, reversal: true }, { ru: 'СОВЕТ · ЗАЯВКА ПРИОСТАНОВЛЕНА', en: 'COUNCIL · CLAIM SUSPENDED' }],
  [16, 2, 'Аукцион пепла', 'The Ash Auction',
    'Тео называет вора: Рем Касс снял кольцо, когда её «досматривали» на вечере (флешбэк в два кадра). Тем временем руины Шестой башни выставлены на торги. Тео ставит все свои сбережения на портовый участок под башней и проигрывает. Тайная ставка забирает всё.',
    'Teo names the thief: Rem Kass slipped the ring off when she was "searched" at the gala (a two-shot flashback). Meanwhile the ruins of the Sixth Tower go to auction. Teo bids all his savings on the harbour plot below the tower and loses. A sealed bid takes everything.',
    'Корвин протягивает Кире дарственную: «Подарок. Пока».',
    'Corvin hands Kira the deed: "A gift. For now."',
    {}, null],
  [17, 2, 'Наставник', 'The Mentor',
    'В оранжерее Кира впервые видит в глазах Корвина холод. Тео кладёт перед ней свой старый отчёт: пять лет Корвин платил ему за слежку за ней, и пять лет Тео писал ложь. Он говорит, чего хочет сам: выкупить Портовый ряд, где стоял дом его матери. Он не слуга, он совладелец: Арис Вейл дал ему седьмую долю башни.',
    'In the conservatory Kira sees cold in Corvin\'s eyes for the first time. Teo lays his old report in front of her: for five years Corvin paid him to watch her, and for five years Teo wrote lies. He says what he wants for himself: to buy back Harbour Row, where his mother\'s house stood. He is not a servant but a partner: Aris Vale gave him a seventh share of the tower.',
    'Кира: «Почему ты остался?» Тео: «Твой отец дал мне долю. Не жалованье».',
    'Kira: "Why did you stay?" Teo: "Your father gave me a share. Not a wage."',
    {}, null],
  [18, 2, 'Дождь над Короной', 'Rain over the Crown',
    'Крыша Короны, ливень, город внизу. Дамир возвращает Кире изумрудное кольцо, выкупленное у полиции. Лоб к лбу, ладонь на челюсти, поцелуй за срезом: склейка на рассвет. Снизу, с террасы, на них смотрит Сабина.',
    'The Crown rooftop in pouring rain, the city below. Damir gives Kira back the emerald ring, bought out of police evidence. Foreheads together, a palm on her jaw, the kiss behind the cut: dissolve to dawn. From the terrace below, Sabina is watching them.',
    'Августа Сабине, не поднимая глаз от бумаг: «С этой минуты ты мне не дочь».',
    'Augusta to Sabina, without looking up from her papers: "From this moment you are not my daughter."',
    {}, { ru: 'ДО ЗИМНЕГО ГОЛОСОВАНИЯ · 3 ДНЯ', en: 'WINTER VOTE · 3 DAYS' }],
  [19, 2, 'Сабина без матери', 'Sabina Without a Mother',
    'Августа лишает Сабину имени в делах дома и забирает золотые серьги, подарок отца. Сабина приходит в штаб Шестой башни в чужом плаще. Ей нечего предложить, кроме одного: кода от сейфа Короны, который мать меняла при ней.',
    'Augusta strips Sabina of her name in the house\'s affairs and takes the gold earrings her father gave her. Sabina comes to the Sixth Tower headquarters in a borrowed coat. She has nothing to offer but one thing: the code to the Crown vault, which her mother changed in front of her.',
    'Сабина кладёт на стол карточку с кодом: «Завтра Зимнее голосование. Сейф откроется один раз».',
    'Sabina lays a card with the code on the table: "The Winter Vote is tomorrow. The vault opens once."',
    {}, { ru: 'ДО ЗИМНЕГО ГОЛОСОВАНИЯ · 1 ДЕНЬ', en: 'WINTER VOTE · 1 DAY' }],
  [20, 2, 'Завещание', 'The Will',
    'Ночь перед голосованием, гроза. Кира и Ян в сейфе Короны: ключ Яна, код Сабины. Завещание Герарда Крона, спрятанное Августой: наследник Короны не Августа, а незаконный сын Герарда Ян. Условие: наследник вступает в права, только если до последней ночи года будет женат. Ян опускается на колено: «Выйди за меня — возьмём город».',
    'The night before the vote, a thunderstorm. Kira and Yan in the Crown vault: Yan\'s key, Sabina\'s code. Gerard Kron\'s will, hidden by Augusta: the heir to the Crown is not Augusta but Gerard\'s illegitimate son, Yan. One condition: the heir takes his inheritance only if he is married by the last night of the year. Yan goes down on one knee: "Marry me, and we take the city."',
    'В дверях сейфа стоит Дамир. Он слышал каждое слово.',
    'In the vault doorway stands Damir. He heard every word.',
    { peak: true, reversal: true }, { ru: 'ДО ПОСЛЕДНЕЙ НОЧИ ГОДА · 20 ДНЕЙ', en: 'LAST NIGHT OF THE YEAR · 20 DAYS' }],
  [21, 3, 'Да', 'Yes',
    'Зимнее голосование. Кира отвечает Яну «да» при всём Совете: его голос основателя Короны даёт ей перевес. Кресло Вейлов возвращается Кире. Дамир воздерживается, встаёт и уходит, не оглянувшись.',
    'The Winter Vote. Kira says "yes" to Yan in front of the whole Council: his founder\'s vote of the Crown tips the balance. The Vale chair returns to Kira. Damir abstains, stands and walks out without looking back.',
    'Мариам Оду: «Кресло ваше. Пока долг крови не уплачен до конца».',
    'Mariam Odu: "The chair is yours. Until the blood debt is paid in full."',
    {}, { ru: 'СОВЕТ · ЗА КИРУ 4/6', en: 'COUNCIL · FOR KIRA 4/6' }],
  [22, 3, 'Заморозка', 'The Freeze',
    'Наутро Совет замораживает все счета Вейлов «до проверки». Деньги Корвина исчезают с них за ночь. Штаб пустеет, люди Киры уходят. Тео ставит перед ней бумажный стакан: «Кофе пока оплачен».',
    'Next morning the Council freezes every Vale account "pending review". Corvin\'s money vanishes from them overnight. The headquarters empties; Kira\'s people leave. Teo puts a paper cup in front of her: "The coffee\'s still paid for."',
    'Корвин в оранжерее: «Я ничего не замораживал. Значит, кто-то сильнее нас обоих».',
    'Corvin in the conservatory: "I froze nothing. So someone is stronger than both of us."',
    {}, { ru: 'ДОЛГ КРОВИ · УПЛАЧЕНО 0%', en: 'BLOOD DEBT · PAID 0%' }],
  [23, 3, 'Сабина выбирает', 'Sabina Chooses',
    'Изгнанная Сабина остаётся в штабе. Тео и она впервые спорят, и он впервые улыбается. Ночью Сабина признаётся Кире: сообщение, которое пять лет назад привело Киру на причал, отправила она. По приказу матери.',
    'The exiled Sabina stays at the headquarters. She and Teo argue for the first time, and for the first time he smiles. That night Sabina confesses to Kira: the message that brought Kira to the pier five years ago was sent by her. On her mother\'s order.',
    'Августа одна в кабинете набирает номер: «Корвин. Она начинает вспоминать».',
    'Augusta alone in her office dials a number: "Corvin. She\'s starting to remember."',
    { }, null],
  [24, 3, 'Помолвка Северина', 'The Severin Engagement',
    'Вечер помолвки Яна и Киры в Короне. За час до гостей Ян признаётся: пять лет назад Августа приказала ему утопить Киру. Он вытащил её из воды и отдал Корвину, потому что тот заплатил за молчание. Пощёчина: рука Киры замахивается, срез, голова Яна уже повёрнута, тонкая линия у губы.',
    'The evening of Yan and Kira\'s engagement at the Crown. An hour before the guests arrive Yan confesses: five years ago Augusta ordered him to drown Kira. He pulled her out and handed her to Corvin, because Corvin paid for his silence. The slap: Kira\'s hand swings back, cut, Yan\'s head already turned, a thin line at the lip.',
    'Кира, глядя на линию у его губы: «Помолвка в силе. Любви нет».',
    'Kira, eyes on the line at his lip: "The engagement stands. Love doesn\'t."',
    {}, null],
  [25, 3, 'Её кольцо', 'Her Ring',
    'Помолвка, сотня гостей, тост. Гаснет свет. В темноте чья-то рука в перчатке срывает кольцо с пальца Киры, звучит выстрел. Свет загорается: на полу Тимур Орлан, рядом с ним изумрудное кольцо Киры, на манжете Дамира тонкая линия крови. Рем Касс надевает Дамиру наручники. Дамира уводят мимо Киры.',
    'The engagement, a hundred guests, a toast. The lights go out. In the dark a gloved hand tears the ring off Kira\'s finger; a gunshot. The lights come back: Timur Orlan is on the floor, Kira\'s emerald ring beside him, a thin line of blood on Damir\'s cuff. Rem Kass cuffs Damir. Damir is led away past Kira.',
    'Дамир на ходу, глядя ей в глаза: «Это была не ты. Правда?»',
    'Damir, as he passes, looking into her eyes: "It wasn\'t you. Was it?"',
    { peak: true, comeBackTomorrow: true, reversal: true }, { ru: 'ДАМИР ОРЛАН · ЗАДЕРЖАН', en: 'DAMIR ORLAN · DETAINED' }],
  [26, 3, 'Камера', 'The Cell',
    'Комната свиданий, матовое стекло. Тимур жив, но без сознания. Дамир наклоняется к решётке, лицо выходит из тумана стекла. Они складывают время по минутам и понимают: кольцо подбросили, свет выключили изнутри, подставили обоих.',
    'The visiting room, frosted glass. Timur is alive but unconscious. Damir leans to the grille and his face comes out of the fog of the glass. They piece together the timeline minute by minute and understand: the ring was planted, the lights were cut from inside, they were both set up.',
    'Дамир: «Ищи того, кому выгодны оба наших падения».',
    'Damir: "Find whoever profits from both of us falling."',
    {}, null],
  [27, 3, 'Пешка встаёт', 'The Pawn Stands',
    'Сабина возвращается в Корону, где она больше никто, и ночью уносит запись охраны с вечера помолвки. Экран отвёрнут, мы видим только лицо Сабины в синем свете и её руку, сжимающую край стола.',
    'Sabina goes back into the Crown, where she is no one now, and at night walks out with the security recording from the engagement. The screen faces away; we see only Sabina\'s face in blue light and her hand gripping the edge of the desk.',
    'Сабина Кире: «На записи силуэт. У него трость. С вороном».',
    'Sabina to Kira: "There\'s a silhouette on the tape. He has a cane. With a raven."',
    {}, null],
  [28, 3, 'Причал', 'The Pier',
    'Тео идёт на встречу с информатором, который обещал бухгалтерскую книгу Корвина. Причал, гроза, молнии. Голос Тео в наушнике Киры: «Он пришёл. Не один». Выстрел за кадром. Связь обрывается.',
    'Teo goes to meet an informant who promised Corvin\'s ledger. The pier, a thunderstorm, lightning. Teo\'s voice in Kira\'s earpiece: "He\'s here. Not alone." A shot off screen. The line goes dead.',
    'Кира на причале: машина Тео ушла под воду, на чёрной воде расходятся круги и плавает оливковая перчатка. Тела нет.',
    'Kira on the pier: Teo\'s car has gone under, rings spread on the black water and an olive glove floats. No body.',
    {}, null],
  [29, 3, 'Пустое кресло', 'The Empty Chair',
    'Чрезвычайное заседание Совета. Корвин скупил голоса через портовые долги. Предложение: лишить Киру кресла за «семью, потерявшую лицо». Яну обещают подтвердить права наследника, если он проголосует против неё. Ян поднимает руку против Киры.',
    'An emergency session of the Council. Corvin has bought votes through harbour debts. The motion: strip Kira of her chair as "a family that has lost face". Yan is promised confirmation as heir if he votes against her. Yan raises his hand against Kira.',
    'Ян, не глядя на неё: «Прости. Корона не ждёт».',
    'Yan, not looking at her: "Forgive me. The Crown doesn\'t wait."',
    {}, { ru: 'СОВЕТ · ЗА КИРУ 1/6', en: 'COUNCIL · FOR KIRA 1/6' }],
  [30, 3, 'Я тебя купил', 'I Bought You',
    'Оранжерея, красный луч портового маяка ходит по стеклу. Корвин забирает башню, долги и имя Вейлов. Он достаёт из кармана изумрудное кольцо, выкупленное из улик, и признаётся: пять лет назад Ариса Вейла с причала столкнул он, а Киру растил как оружие против Кронов.',
    'The conservatory, the harbour beacon sweeping red across the glass. Corvin takes the tower, the debts and the Vale name. He takes the emerald ring, bought out of evidence, from his pocket and confesses: five years ago he pushed Aris Vale off the pier, and he raised Kira as a weapon against the Krons.',
    'Корвин: «Я не спас тебя, Кира. Я тебя купил».',
    'Corvin: "I didn\'t save you, Kira. I bought you."',
    { peak: true, reversal: true }, { ru: 'ДОМ ВЕЙЛ · ВЛАДЕЛЕЦ: КОРВИН ДЕЛЛ', en: 'HOUSE VALE · OWNER: CORVIN DELL' }],
  [31, 4, 'Союз врагов', 'Enemies\' Pact',
    'Кира без кольца, без башни, без имени приходит к единственному человеку, который ненавидит Корвина так же: к Августе. Кабинет, гроза за стеклом. Августа: «Я хотела тебя утопить. Его я хочу похоронить». Две королевы пожимают руки ладонями вниз на чёрном столе.',
    'Without her ring, her tower or her name, Kira goes to the only person who hates Corvin as much as she does: Augusta. The office, a storm behind the glass. Augusta: "I wanted to drown you. Him I want to bury." Two queens seal it, palms flat on the black desk.',
    'Августа кладёт на стол свидетельство о рождении Яна: «Мальчику пора выбрать отца».',
    'Augusta lays Yan\'s birth record on the desk: "Time the boy chose his father."',
    {}, null],
  [32, 4, 'Признание', 'The Confession',
    'Ян даёт показания: где был Рем Касс, когда погас свет, и кто ему платит. Дамира отпускают. Рассвет у ворот изолятора: Кира ждёт его, ветер в пальто. Они не обнимаются, только лбы на секунду, срез.',
    'Yan gives testimony: where Rem Kass was when the lights went out, and who pays him. Damir is released. Dawn at the detention centre gates: Kira is waiting for him, wind in her coat. No embrace, just foreheads for a second, cut.',
    'В наушнике Киры, который молчал с ночи на причале, тихий бас: «Не оборачивайся».',
    'In Kira\'s earpiece, silent since the night on the pier, a quiet bass: "Don\'t turn around."',
    {}, null],
  [33, 4, 'Тео жив', 'Teo Lives',
    'Подземная парковка, фары в лицо. Из света выходит Тео в обветренной куртке, в руке чёрная книга с медными уголками: бухгалтерия Корвина за двадцать лет. Он выплыл, отлежался в порту и забрал книгу у человека, который в него стрелял.',
    'The underground car park, headlights in the lens. Out of the glare walks Teo in a weathered jacket, a black book with copper corners in his hand: twenty years of Corvin\'s accounts. He swam out, lay low in the harbour and took the book from the man who shot him.',
    'Тео: «Утонуть — не мой стиль».',
    'Teo: "Drowning isn\'t my style."',
    { reversal: true }, { ru: 'КНИГА КОРВИНА · У НАС', en: 'CORVIN\'S LEDGER · OURS' }],
  [34, 4, 'Тень вспоминает', 'The Shadow Remembers',
    'В книге Корвина запись той ночи. Кира стоит на том же причале и наконец вспоминает пропавшие десять минут: она не толкала отца, она пыталась его удержать. Позади отца серебряная голова ворона. Внизу, в воде, рыжий отблеск: Ян видел всё.',
    'Corvin\'s ledger holds an entry for that night. Kira stands on the same pier and at last remembers the missing ten minutes: she didn\'t push her father, she tried to hold on to him. Behind her father, a silver raven\'s head. Below, in the water, a glint of red hair: Yan saw everything.',
    'Кира: «Я его держала. Он держал трость».',
    'Kira: "I was holding him. He was holding the cane."',
    {}, null],
  [35, 4, 'Вторая смерть', 'The Second Death',
    'Кира инсценирует свою гибель: ночью в Шестой башне пожар (до: огонь в окнах; после: дым и пепел). Закрытый гроб в Галерее памяти, белые лилии. Корвин кладёт на гроб ворона из серебра и улыбается.',
    'Kira stages her own death: a fire in the Sixth Tower at night (before: flames in the windows; after: smoke and ash). A closed coffin in the Gallery of Remembrance, white lilies. Corvin lays a silver raven on the coffin and smiles.',
    'С соседней крыши, под снегом, на похороны смотрит Кира.',
    'From a neighbouring rooftop, in the snow, Kira watches the funeral.',
    { extraHook: true, reversal: true }, null],
  [36, 4, 'Совет ворона', 'The Raven\'s Council',
    'Корвин требует кресло Вейлов и Корону: голоса куплены. Августа отказывается подчиниться и при всех встаёт рядом с изгнанной дочерью. На ступенях Совета Рем Касс поднимает пистолет на Сабину (до), Августа шагает вперёд (после: она уже оседает, Сабина держит её).',
    'Corvin demands the Vale chair and the Crown: the votes are bought. Augusta refuses to obey and, in front of everyone, stands beside her exiled daughter. On the Council steps Rem Kass raises a gun at Sabina (before); Augusta steps forward (after: she is already sinking, Sabina holding her).',
    'Августа на руках у Сабины: «Не кричи. Кроны не кричат».',
    'Augusta in Sabina\'s arms: "Don\'t scream. Krons don\'t scream."',
    {}, null],
  [37, 4, 'Королева платит', 'The Queen Pays',
    'Кабинет Августы, последние минуты. Перед камерой Совета Августа признаётся, что спрятала завещание, и сама слагает кресло. Она прикалывает рубиновую брошь-корону Сабине. Срез на руку Сабины, сжимающую пустую ладонь матери.',
    'Augusta\'s office, the last minutes. In front of the Council\'s camera Augusta confesses she hid the will and gives up her chair herself. She pins the ruby crown brooch on Sabina. Cut to Sabina\'s hand closing on her mother\'s still palm.',
    'Сабина, глава дома Крон, Совету: «Кроны голосуют против ворона».',
    'Sabina, head of House Kron, to the Council: "The Krons vote against the raven."',
    {}, { ru: 'ДОМ КРОН · ГЛАВА: САБИНА КРОН', en: 'HOUSE KRON · HEAD: SABINA KRON' }],
  [38, 4, 'Голосование мёртвых', 'The Vote of the Dead',
    'Последнее заседание года. Корвин садится в кресло Вейлов. Двери открываются: входит Кира в изумрудном костюме. «Никто не умирает дважды. Кроме меня». Тео кладёт на стол книгу Корвина, Дамир кладёт показания отца, Сабина поднимает руку.',
    'The last session of the year. Corvin sits down in the Vale chair. The doors open: Kira walks in, in an emerald suit. "No one dies twice. Except me." Teo lays Corvin\'s ledger on the table, Damir lays down his father\'s statement, Sabina raises her hand.',
    'Корвин встаёт, опираясь на трость: «Тогда встретимся у воды».',
    'Corvin rises, leaning on his cane: "Then we\'ll meet by the water."',
    { reversal: true }, { ru: 'СОВЕТ · ЗА КИРУ 4/6', en: 'COUNCIL · FOR KIRA 4/6' }],
  [39, 4, 'Ворон на причале', 'The Raven at the Pier',
    'Шторм, причал, молнии. Корвин поднимает трость (до), срез, Корвин уже на коленях на мокрых досках (после), трость лежит у ног Киры. Кира не мстит так, как мстили ей: она забирает у него имя, долги и кресло. «Ты будешь жить. Никем». Рем Касс и Корвин уходят под конвоем. Кира надевает возвращённое кольцо.',
    'Storm, the pier, lightning. Corvin raises the cane (before), cut, Corvin already on his knees on the wet planks (after), the cane at Kira\'s feet. Kira does not take revenge the way it was taken on her: she strips him of his name, his debts and his chair. "You\'ll live. As no one." Rem Kass and Corvin are led away. Kira puts her ring back on.',
    'Ян на краю причала: «Последняя ночь года завтра. Мой голос — твой».',
    'Yan at the end of the pier: "The last night of the year is tomorrow. My vote is yours."',
    {}, { ru: 'КИРА ВЕЙЛ · ИМЯ ВОЗВРАЩЕНО', en: 'KIRA VALE · NAME RESTORED' }],
  [40, 4, 'Шестая башня', 'The Sixth Tower',
    'Последняя ночь года. Ян освобождает Киру от помолвки (и теряет условие завещания) и отдаёт ей голос основателя: Кира избрана в кресло Короны. Её первый указ: Шестая башня возвращается городу, Портовый ряд переходит Тео. Впервые за сезон Кира стоит справа в кадре. На крыше на рассвете Дамир опускается перед ней на колено. Она: «Встань. Рядом, не ниже».',
    'The last night of the year. Yan releases Kira from the engagement (and loses the will\'s condition) and gives her the founder\'s vote: Kira is elected to the Crown chair. Her first decree: the Sixth Tower goes back to the city, Harbour Row goes to Teo. For the first time this season Kira stands on the right of the frame. On the roof at dawn Damir kneels before her. She: "Stand. Beside me, not below."',
    'В штабе её ждёт чёрный конверт: двойник изумрудного кольца и записка почерком матери, которую двадцать лет считали погибшей: «Ты взяла их город. Теперь верни мой».',
    'At headquarters a black envelope is waiting: a twin of the emerald ring and a note in the handwriting of her mother, believed dead for twenty years: "You took their city. Now take back mine."',
    { peak: true, reversal: true, finale: true }, { ru: 'КОРОНА ВЕЛЬГРАДА · КИРА ВЕЙЛ', en: 'CROWN OF VELGRAD · KIRA VALE' }],
]

const ARCS = [
  { arc: 1, ru: 'Акт I. Возвращение', en: 'Act I. The Return', episodes: '1-10', promiseRu: 'Мёртвая невеста возвращается и забирает у врагов зал, долги и голоса. Цена: её снова хотят убить.', promiseEn: 'The dead bride returns and takes the hall, the debts and the votes from her enemies. The price: they want her dead again.' },
  { arc: 2, ru: 'Акт II. Сделки', en: 'Act II. The Deals', episodes: '11-20', promiseRu: 'Каждый союз — сделка, каждая правда — оружие. Любовь вспыхивает, а с ней война за Корону.', promiseEn: 'Every alliance is a deal, every truth a weapon. Love catches fire, and with it the war for the Crown.' },
  { arc: 3, ru: 'Акт III. Падение', en: 'Act III. The Fall', episodes: '21-30', promiseRu: 'Она теряет деньги, друга, жениха, кресло, кольцо и имя. Наставник оказывается убийцей.', promiseEn: 'She loses the money, her friend, her fiance, her chair, her ring and her name. The mentor turns out to be the killer.' },
  { arc: 4, ru: 'Акт IV. Корона', en: 'Act IV. The Crown', episodes: '31-40', promiseRu: 'Враги становятся союзниками, мёртвые возвращаются, и Кира забирает город без того, чтобы стать чудовищем.', promiseEn: 'Enemies become allies, the dead come back, and Kira takes the city without becoming a monster.' },
]

const FREE_UNTIL = 10 // BR-101 / D-026: min(10, floor(0.6 * 40))
const LONG = new Set([1, 10, 20, 30, 40])

const season = S.map(([episode, arc, titleRu, titleEn, plotRu, plotEn, hookRu, hookEn, f, counter]) => ({
  episode,
  arc,
  title: titleRu,
  titleRu,
  titleEn,
  plot: plotRu,
  plotEn,
  hook: hookRu,
  hookEn,
  access: episode <= FREE_UNTIL ? 'free' : 'locked',
  unlock: episode <= FREE_UNTIL ? 'free' : 'one verified rewarded ad, coins or a plan',
  paywallPeak: Boolean(f.peak),
  extraHook: Boolean(f.extraHook),
  comeBackTomorrow: Boolean(f.comeBackTomorrow),
  reversal: Boolean(f.reversal),
  targetSeconds: LONG.has(episode) ? 90 : 75,
  counterGraphic: counter ? { textRu: counter.ru, textEn: counter.en } : null,
  status: 'outline',
}))

const castEntry = (p) => {
  const looks = LOOKS.filter((l) => l[1] === p.id)
  return looks.map(([lookId, , when]) => ({
    id: lookId,
    tier: lookId === p.id ? 'principal' : 'look',
    lookOf: p.id,
    when,
    nameRu: p.nameRu,
    nameEn: p.nameEn,
    ...(lookId === p.id && p.alias ? { alias: p.alias } : {}),
    age: p.age,
    sex: p.sex,
    ...(lookId === p.id ? { role: p.role, roleEn: p.roleEn, colour: p.colour, screenSide: p.screenSide } : {}),
    block: block(lookId),
    portraitPrompt: portrait(block(lookId)),
    ...(lookId === p.id ? {
      threeQuarterPrompt: threeQuarter(block(lookId)),
      fullBodyPrompt: fullBody(block(lookId)),
      marksSentence: p.marksSentence,
      voice: p.voice,
    } : {}),
  }))
}

function portrait(b) {
  return `Studio character reference portrait of ${b}. Front view, head and shoulders, looking straight into the camera, calm level gaze, neutral expression, lips closed, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.`
}
function threeQuarter(b) {
  return `Studio character reference portrait of ${b}. Three-quarter view, head and shoulders, the face turned towards the right edge of the picture, eyes on the camera, calm level gaze, lips closed, plain pure white seamless background, soft key light from the right of the picture, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.`
}
function fullBody(b) {
  return `Full-length character reference photograph of ${b}. Standing straight facing the camera, weight on both feet, arms relaxed at the sides with the hands closed loosely, whole body from head to shoes visible, plain pure white seamless background, soft even diffused light, photorealistic, 50mm lens, no text.`
}

// Finished scripts: episodes/index.json is written by build_episode_index.mjs from e01.md ... e40.md.
const INDEX = existsSync(here('episodes/index.json')) ? JSON.parse(readFileSync(here('episodes/index.json'), 'utf8')) : []
const byEp = new Map(INDEX.map((e) => [e.episode, e]))
for (const e of season) if (byEp.has(e.episode)) e.status = byEp.get(e.episode).status
const episodes = season.map((e) => {
  const x = byEp.get(e.episode) || {}
  if (x.titleRu && (x.titleRu !== e.titleRu || x.titleEn !== e.titleEn)) console.warn('title differs from outline in e' + e.episode + ':', x.titleRu, '/', x.titleEn)
  return {
    episode: e.episode, arc: e.arc,
    titleRu: x.titleRu || e.titleRu, titleEn: x.titleEn || e.titleEn,
    free: e.access === 'free', access: e.access, unlock: e.unlock,
    paywallPeak: e.paywallPeak, extraHook: e.extraHook, comeBackTomorrow: e.comeBackTomorrow, reversal: e.reversal,
    targetSeconds: e.targetSeconds,
    lengthSeconds: x.pictureSeconds ?? null,
    runtimeSeconds: x.runtimeSeconds ?? null,
    lines: x.lines ?? null, lipShots: x.lipShots ?? null, wordsRu: x.wordsRu ?? null, wordsEn: x.wordsEn ?? null,
    file: x.file ?? null, shotsFile: x.shotsFile ?? null,
    status: x.status || e.status,
  }
})

const series = {
  slug: 'the-sixth-tower',
  titleRu: 'ШЕСТАЯ БАШНЯ',
  titleEn: 'THE SIXTH TOWER',
  titleStatus: 'working title; availability of the title and of the names Velgrad, Kira Vale, Augusta Kron not yet checked',
  languages: ['ru', 'en'],
  masterLanguage: 'ru',
  rating: '16+',
  aiLabel: 'AI-generated content, labelled on the platform',
  format: { aspect: '9:16', episodes: 40, seasons: 1, targetSeconds: 75, longEpisodes: [...LONG], minSeconds: 55 },
  logline: 'Пять лет назад Киру Вейл столкнули с причала в ночь её помолвки, обвинили в убийстве отца, предали жених и лучшая подруга, а её дом вычеркнули из Совета Пяти Башен. Теперь она возвращается в сверкающий Вельград под чужим именем и на чужие деньги, чтобы по частям выкупить всех, кто её похоронил, и узнаёт, что о той ночи лгут оба: мужчина, который её спас, и мужчина, который её предал.',
  loglineEn: 'Five years ago Kira Vale was pushed off a pier on the night of her engagement, framed for her father\'s murder, betrayed by her fiance and her best friend, and her house was erased from the Council of Five Towers. Now she returns to glittering Velgrad under a false name with borrowed money, to buy up everyone who buried her, piece by piece, and learns that both men are lying about that night: the one who saved her and the one who betrayed her.',
  worldRules: [
    { ru: 'Власть — это долги: кто держит твой долг, тот держит тебя.', en: 'Power is debt: whoever holds your debt holds you.' },
    { ru: 'Совет голосует открыто, при всех, поднятой рукой.', en: 'The Council votes openly, in front of everyone, by a raised hand.' },
    { ru: 'Заверенное завещание главы дома сильнее крови.', en: 'A certified will of a head of house is stronger than blood.' },
    { ru: 'Дом, потерявший лицо, Совет вправе лишить кресла.', en: 'The Council may strip a house that has lost face of its chair.' },
    { ru: 'Пустое кресло выкупается «долгом крови» до Зимнего голосования.', en: 'An empty chair is bought back with a "blood debt" before the Winter Vote.' },
    { ru: 'Никто в Вельграде не умирает дважды.', en: 'No one in Velgrad dies twice.' },
  ],
  style: STYLE,
  screenDirection: 'Kira is always on the LEFT of the frame looking to the right edge; Augusta, Corvin, and Damir and Yan in conflict scenes are on the RIGHT looking to the left edge. Allies stand beside Kira. One swap only: in e40, when Kira takes the Crown, she stands on the RIGHT. Never mirror a frame.',
  arcs: ARCS,
  monetization: {
    freeEpisodes: `1-${FREE_UNTIL}`,
    rule: 'BR-101 / D-026: min(10, floor(60% of 40)) = 10 free episodes; from e11 one verified rewarded ad unlocks one episode, or coins, or a plan; default 15 rewarded unlocks per user per day (owner-configurable).',
    paywallPeaks: season.filter((e) => e.paywallPeak).map((e) => e.episode),
    extraHooks: season.filter((e) => e.extraHook).map((e) => e.episode),
    dayOneBingeEnd: 25,
    reversals: season.filter((e) => e.reversal).map((e) => e.episode),
  },
  locations: LOCATIONS.map((l) => ({ id: l.id, nameRu: l.ru, nameEn: l.en, episodes: l.use, plate: `${l.plate}, ${STYLE}`, light: l.light, props: l.props, rules: l.rules })),
  props: PROPS.map((p) => ({ id: p.id, nameRu: p.ru, nameEn: p.en, text: p.text, episodes: p.eps, macroPrompt: `Macro product photograph of ${p.text}, resting on dark polished stone, single soft warm key light from the left of the picture, shallow depth of field, real material texture, photorealistic, 100mm macro lens, no text.` })),
  cast: [
    ...PRINCIPALS.flatMap(castEntry),
    ...GUESTS.map((g) => ({ id: g.id, tier: 'guest', nameRu: g.nameRu, nameEn: g.nameEn, age: g.age, sex: g.sex, role: g.role, roleEn: g.roleEn, episodes: g.episodes, block: g.block, portraitPrompt: ['aris', 'elina'].includes(g.id) ? null : portrait(g.block), voice: g.voice })),
  ],
  season,
  // lengthSeconds = picture up to the cut to black; runtimeSeconds adds the 0.5 s tail and the 1.5 s end card.
  episodes,
}

writeFileSync(here('series.json'), JSON.stringify(series, null, 2) + '\n', 'utf8')

// ---------------------------------------------------------------- LOCATIONS.md
const lightRu = { garage: 'Парковка за стеклом', flashback_cold: 'Флешбэк после падения', firstlight: 'Первый свет до восхода', clear: 'Без дождя', ash: 'Пепел после пожара', night: 'Ночь', blackout: 'Затемнение', dawn: 'Рассвет', storm: 'Гроза', vault: 'Сейф', fire: 'Пожар', rain: 'Дождь', flashback: 'Флешбэк (5 лет назад)', headlights: 'Фары', day: 'День', session: 'Заседание', red: 'Маяк', evening: 'Вечер', snow: 'Снег' }
let md = `# ШЕСТАЯ БАШНЯ / THE SIXTH TOWER: локации

Собрано скриптом \`build.mjs\` из тех же данных, что и \`series.json\`; правьте скрипт, а не этот файл.

Тринадцать мастер-локаций на 40 серий. Новых мест не добавляем: меняем свет (ночь, гроза, рассвет, огонь, снег). Для каждой локации делается один мастер-план (plate) без людей по промпту ниже, это референс 3 в каждом кадре этого места. **Зеркал в сезоне нет**, стекло либо с городом в расфокусе, либо матовое, либо запотевшее. Весь текст (вывески, документы, экраны, счётчики) добавляется графикой в монтаже.

Строка стиля серии, добавляется к каждому промпту:

\`\`\`text
${STYLE}
\`\`\`

| id | Локация | Серии |
|---|---|---|
${LOCATIONS.map((l) => `| \`${l.id}\` | ${l.ru} / ${l.en} | ${l.use} |`).join('\n')}

`
for (const l of LOCATIONS) {
  md += `## \`${l.id}\`: ${l.ru} / ${l.en}

**Где в сезоне:** ${l.use}

**Мастер-план (английский промпт, FLUX.2 klein 4B, без людей в фокусе):**

\`\`\`text
${l.plate}, ${STYLE}
\`\`\`

**Свет по состояниям:**

${Object.entries(l.light).map(([k, v]) => `- **${lightRu[k] || k}** (\`${k}\`): ${v}`).join('\n')}

**Реквизит:** ${l.props.join('; ')}.

**Правила кадра:** ${l.rules}

`
}
md += `## Реквизит сезона (макро-референсы)

Каждый сюжетный предмет описывается в каждом промпте одними и теми же словами (колонка «Текст в промпте»). Макро-референс делается по шаблону: \`Macro product photograph of <текст>, resting on dark polished stone, single soft warm key light from the left of the picture, shallow depth of field, real material texture, photorealistic, 100mm macro lens, no text.\`

| id | Предмет | Текст в промпте | Серии |
|---|---|---|---|
${PROPS.map((p) => `| \`${p.id}\` | ${p.ru} / ${p.en} | ${p.text} | ${p.eps} |`).join('\n')}
`
writeFileSync(here('LOCATIONS.md'), md, 'utf8')
console.log('series.json and LOCATIONS.md written:', series.cast.length, 'cast entries,', season.length, 'episodes,', LOCATIONS.length, 'locations')
