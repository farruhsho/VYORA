// Assembles the series bible and the ready prompts of "РАНГ: ПЕПЕЛ".
// Character blocks live here once, so every prompt carries them word for word.
// Run: node docs/series/rang-pepel/build.mjs
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = (name) => fileURLToPath(new URL(name, import.meta.url))

const STYLE = 'Photorealistic live-action dark fantasy film still, large-format cinema camera, 40mm lens, shallow depth of field, volumetric haze, cold blue shadows against a warm ember key light, natural skin texture with visible pores, real fabric, fine film grain, vertical 9:16 composition, no text, no lettering, no watermark.'
const HALL = 'Inside the Hall of Ranks, a vast round stone hall with a white marble floor, tall pale columns and rows of mages in long robes out of focus in the background.'
const CRYSTAL = 'In the centre of the hall a man-high raw crystal stands on a low stone pedestal, glowing cold blue from inside.'

const CAST = [
  {
    id: 'aren', nameRu: 'Арен Тал', age: 29, rank: 'Пепел (низший). На самом деле Источник',
    role: 'Чистит печи под Залом Рангов. Молчит, терпит, бережёт других от себя. Говорит тихо и мало.',
    block: 'Aren Tal, a 29-year-old man, lean and tall, angular face with high cheekbones and a slightly crooked nose, light olive skin, storm-grey eyes, straight dark eyebrows, messy chin-length black hair with one narrow silver streak at the left temple, light stubble, a pale crescent-shaped burn scar along the left side of the jaw, wearing a worn charcoal wool tunic with a torn collar, a cracked iron ring on a brown leather cord around the neck, a dull ash-grey circular mark on the back of the right hand, colour palette of charcoal, ash grey and ember orange',
  },
  {
    id: 'mira', nameRu: 'Мира Ланн', age: 28, rank: 'Серебро, целительница',
    role: 'Единственная, кто видит в Арене человека. Говорит быстро и прямо, не умеет молчать.',
    block: 'Mira Lann, a 28-year-old woman, oval face with soft full cheeks and a strong chin, deep brown skin, large amber eyes, a small mole under the right eye, thick natural black curls pinned up with two loose strands, wearing a fitted emerald green velvet coat with a high collar and a silver leaf brooch on the left side of the chest, a softly glowing silver leaf-shaped mark on the back of the right hand, colour palette of emerald, silver and warm brown',
  },
  {
    id: 'gast', nameRu: 'Северин Гаст', age: 52, rank: 'Звезда, высший из живущих',
    role: 'Верховный маг города. Вежлив, никогда не повышает голос, и от этого страшнее.',
    block: 'Severin Gast, a 52-year-old man, long narrow face with hollow cheeks and a sharp straight nose, very pale skin, ice-blue eyes, slicked-back silver-white hair, a neat short silver beard, a thin vertical scar cutting through the right eyebrow, wearing an immaculate floor-length white coat with gold embroidery and a stiff high collar, a heavy gold chain across the chest, a glowing golden eight-pointed star mark on the back of the right hand, colour palette of ivory, gold and ice blue',
  },
]
// Supporting cast (CHARACTER_BIBLE.md sections 2, 5 and 6). Their passports are as binding as the heroes' blocks and are the
// same text, word for word, as C:/project/vyora-lab/episodes/rang-pepel/props.json, scripts/common.py and every shots.json
// not yet shot (production/jobs/rang-pepel/build_character_refs.py compares them). 2026-12-18, D-034: Jorn's passport follows
// his locked front.png; Jorn and Ida wear the Gold rank insignia on the sleeve, picture right in both portraits = their own
// left, so "left sleeve" in the block: garments follow the person's own side, as Mira's "brooch on the left side of the chest"
// sits on the picture right of her locked front.png. Face marks keep the picture-side rule (cast.json left_right_rule).
const SUPPORTING = [
  {
    id: 'jorn', nameRu: 'Йорн Хельд', age: 38, rank: 'Золото, лучший боец города',
    role: 'Хвастается в серии 1. В серии 2 его посылают убить Арена, и Арен его щадит. В серии 3 просит прощения. Густой хриплый бас, простая уличная речь.',
    block: 'Jorn Held, a 38-year-old man, huge and broad-shouldered, square heavy face on a thick neck, ruddy freckled skin, small pale grey-green eyes, a shaved head, a thick copper-red beard with two long thin braids hanging at the sides of the beard, wearing a dark crimson leather coat with bronze shoulder plates and a wide brown belt, a glowing golden shield-shaped Gold rank insignia on the left sleeve, a glowing golden shield-shaped mark on the back of the right hand, colour palette of crimson, bronze and copper',
  },
  {
    id: 'ida', nameRu: 'Ида Вельм', age: 61, rank: 'Золото, глава знатного дома',
    role: 'Смеётся за веером в серии 1, кричит «Вор!» в серии 2 и первой встаёт, когда Арен щадит Йорна. Сухой старческий голос с трещиной.',
    block: 'Ida Velm, a 61-year-old East Asian woman, small round face with fine wrinkles, light golden skin, narrow dark brown eyes under thin arched eyebrows, smooth snow-white hair in a high bun held by two black lacquer pins, wearing a plum purple silk robe with wide sleeves and a black sash, a glowing golden shield-shaped Gold rank insignia on the left sleeve, a glowing golden shield-shaped mark on the back of the right hand, colour palette of plum purple, black and gold',
  },
  {
    id: 'shepherd', nameRu: 'Старый пастух', age: 78, rank: 'Без ранга',
    role: 'Эпизод в памяти серии 3: одно слово шёпотом, «Источник…».',
    block: 'The old shepherd, a 78-year-old man, broad weathered brown face with deep wrinkles, heavy grey eyebrows, dark wet eyes, a long white beard full of snow, wearing a rough sheepskin hood pushed back on his shoulders, colour palette of cream, brown and snow white',
  },
]
const block = Object.fromEntries(CAST.map((c) => [c.id, c.block]))
const portrait = (c) => `Studio character reference portrait of ${c.block}. Front view, head and shoulders, looking straight into the camera, neutral expression, mouth closed, whole face visible, plain pure white seamless background, soft even diffused light, no harsh shadows, sharp focus on the eyes, natural skin texture with visible pores, photorealistic, 85mm lens, no text.`
// The portrait prompt of props.json "<id>/front", word for word.
const guestPortrait = (c) => `Studio character reference portrait of ${c.block}. Front view, head and shoulders, neutral expression, mouth closed, plain seamless background, soft even light, photorealistic, 85mm lens, no text.`

const SCENES = [
  {
    id: 's01', title: 'Падение', hero: 'aren', crystal: true, lipVisible: false,
    whatRu: 'Арена толкают в спину. Он падает на колени, ведро опрокидывается, пепел взлетает над белым мрамором. Зал смеётся. Он поднимает голову: злость есть, но он её держит.',
    lineRu: 'ГАСТ (за кадром, спокойно): «Пепел моет полы. Пепел не касается Кристалла».',
    soundRu: 'Удар ведра о камень на первой же секунде, смех зала, низкий гул струн.',
    frame: 'Low-angle medium close shot from floor level. The man has just been shoved from behind and is crashing onto his hands and knees, an iron bucket tipping over beside him, a cloud of grey ash bursting into the air, his face turned to the camera with pain and held-back anger, an outstretched arm in a white sleeve at the edge of the frame.',
    motion: 'He lands hard on his hands and knees, the iron bucket rolls away, a thick cloud of ash billows across the floor and drifts past the lens. He breathes heavily, slowly lifts his head and glares up with a clenched jaw, mouth closed. The people behind him shake with laughter. Handheld camera, sharp jolt on the impact, then a slow push in. Realistic weight, natural cloth movement.',
  },
  {
    id: 's02', title: 'Защита', hero: 'mira', crystal: false, lipVisible: true,
    whatRu: 'Мира выходит из рядов и встаёт между Ареном и залом, рука в сторону, как барьер. Смех сбивается.',
    lineRu: 'МИРА (резко): «Он имеет право на испытание. Как любой из вас!»',
    soundRu: 'Быстрые шаги по камню, смех обрывается на полуслове.',
    frame: 'Eye-level medium close-up. The woman has just stepped forward out of the crowd and stopped, one arm thrown out to the side as a barrier, chin raised, lips parted as she begins to speak, eyes blazing at someone beyond the camera.',
    motion: 'She steps forward and stops abruptly, throws her arm out to the side, and speaks firmly with clear natural lip movement, her eyes flashing. Her loose curls and the hem of the coat swing from the sudden stop. People behind her turn their heads towards her. Slow dolly in, slight handheld sway.',
  },
  {
    id: 's03', title: 'Разрешение', hero: 'gast', crystal: true, lipVisible: true,
    whatRu: 'Гаст смотрит сверху вниз, уголок рта ползёт вверх. Ленивый жест рукой: прошу.',
    lineRu: 'ГАСТ (мягко): «Пусть коснётся. Городу полезно посмеяться».',
    soundRu: 'Тишина, шелест ткани, после реплики снова волна смеха.',
    frame: 'Low-angle close-up looking up at the man. He looks down with cold amusement, head slightly tilted, his right hand with the mark half raised near the chest, the blue light of the crystal on one side of his face.',
    motion: 'He tilts his head slowly, one corner of his mouth rises into a cold smile, he speaks calmly with clear natural lip movement, then lazily sweeps his hand to the side in an inviting gesture. The mages behind him begin to laugh, shoulders shaking. Low angle, slow dolly in, steady camera.',
  },
  {
    id: 's04', title: 'Кристалл гаснет', hero: 'aren', crystal: true, lipVisible: true,
    whatRu: 'Арен кладёт ладонь на Кристалл. Свет внутри гаснет. Зал хохочет: ноль. Но Арен поворачивается к ним, и в глазах не стыд, а страх за них.',
    lineRu: 'АРЕН (тихо): «Отойдите. Все. Пожалуйста».',
    soundRu: 'Гул Кристалла обрывается, хохот, под ним появляется сердцебиение.',
    frame: 'Side medium close-up. The man presses his right palm flat against the glowing crystal, his face very close to it, half lit by the cold blue light, jaw tight, eyes turned towards the surface under his hand.',
    motion: 'The blue light inside the crystal fades and dies under his palm and his face sinks into shadow. The crowd in the background laughs and points. His fingers begin to tremble, he turns his head towards the camera and speaks quietly with clear natural lip movement and fear in his eyes. Very slow push in, almost locked camera, dust floating in the air.',
  },
  {
    id: 's05', title: 'Взрыв', hero: 'aren', crystal: true, lipVisible: false,
    whatRu: 'Из-под ладони бегут белые трещины. Кристалл разрывает изнутри. Магов отбрасывает, а Арен стоит на месте, и осколки зависают в воздухе вокруг него.',
    lineRu: 'Без слов. Перед взрывом полсекунды полной тишины.',
    soundRu: 'Тонкий хруст, тишина, удар, хор входит на зависших осколках.',
    frame: 'Low-angle wide shot. The man stands in the centre with his right palm on the crystal, the crystal covered with branching cracks of blinding white light, his hair and tunic blown back by the first gust, sparks and dust in the air, the mages behind him raising their arms to shield their faces.',
    motion: 'White cracks race across the crystal and it bursts outward into hundreds of glittering shards. A shock wave of wind throws back his hair and clothes, the mages in the background stagger and cover their faces. He stays still in the centre while the shards slow down and hang in the air around him, and the mark on his hand ignites with white light. Fast pull back, then the camera settles, slow motion at the end.',
  },
  {
    id: 's06', title: 'Чужая звезда', hero: 'gast', crystal: false, lipVisible: true,
    whatRu: 'Гаст на колене. Звезда на его руке мигает и гаснет, и так у каждого мага в зале. Он поднимает глаза на свет, который идёт от Арена. Он его узнал.',
    lineRu: 'ГАСТ (шёпотом): «Ты должен был умереть… десять лет назад».',
    soundRu: 'Звон падающих осколков, метки гаснут одна за другой, музыка обрывается на его последнем слове.',
    frame: 'Close-up. The man has fallen to one knee and holds his right hand up in front of his chest, the glowing star mark clearly visible, hard white light from in front of him floods his terrified face, small crystal shards hang in the air, the hall behind him sinks into darkness.',
    motion: 'The golden glow on the back of his hand flickers twice and dies. He stares at it, his hand shaking, then slowly raises his eyes towards the bright light and whispers with trembling lips and clear natural lip movement. Small shards drift past, the lights behind him go out one by one. Slow dolly in to an extreme close-up.',
  },
].map((s) => ({
  ...s,
  seconds: 5,
  flux: `${s.frame} ${block[s.hero]}. ${HALL}${s.crystal ? ` ${CRYSTAL}` : ''} ${STYLE}`,
  wan: s.motion,
}))

const SEASON = [
  ['Кристалл молчит', 'Истопника низшего ранга заставляют коснуться Кристалла ради смеха. Кристалл гаснет, потом взрывается, и вместе с ним гаснут ранги всех магов в зале.', 'Гаст узнаёт его: «Ты должен был умереть десять лет назад».'],
  ['Чужой свет', 'Метки возвращаются, но слабее. Гаст объявляет Арена вором и выставляет против него лучшего бойца города. Арен останавливает удар одной ладонью, и трибуны встают.', 'Мира лечит раненого, и Арен падает от боли: каждое её заклинание берётся из него.'],
  ['Десять лет', 'Арен вспоминает: он был Источником, сильнейшим из рождённых, и сам отдал свет, чтобы спасти умирающую девушку. Гаст разделил этот свет между «избранными» и придумал ранги.', 'Той девушкой была Мира. Если он вернёт силу, она умрёт.'],
  ['Весь зал на коленях', 'Гаст берёт Миру в заложники на Празднике Рангов. Арен забирает свет обратно: город гаснет, тысячи магов опускаются на колени, и те, кто смеялся, впервые смотрят на него снизу вверх.', 'Мира перестаёт дышать.'],
  ['Источник', 'Арен находит третий путь: отдать свет не избранным, а всем. Ранги исчезают, Мира открывает глаза. Гаст касается собранного Кристалла, и тот молчит.', 'За морем вспыхивает второй Кристалл. Там живёт ещё один Источник, и он проснулся злым.'],
]

const code = (t) => '```text\n' + t + '\n```'
const md = `# РАНГ: ПЕПЕЛ

Многосерийный ИИ-сериал DASTOVIA, вертикаль 9:16. Рабочее название, занятость названия не проверена.
Файл собран скриптом \`build.mjs\`: паспорта героев вставлены в каждый промпт дословно. Правьте скрипт, а не этот файл.

**Логлайн.** В городе, где ранг мага решает, кто ты, истопник с низшим рангом «Пепел» касается Кристалла под хохот толпы, и Кристалл взрывается, а ранги всех магов гаснут. Вся магия города десять лет была украдена у него, и чтобы вернуть её, придётся убить единственную, кто в него верил.

**Стиль.** Фотореалистичное тёмное фэнтези, как большое кино: белый мрамор, чёрный пепел, холодный синий свет против тёплых углей.

**Ранги.** Пепел → Медь → Серебро → Золото → Звезда. Выше Звезды был ещё один, Источник, его вычеркнули из книг.

## Сезон 1

${SEASON.map(([t, p, c], i) => `${i + 1}. **${t}.** ${p} *Крючок: ${c}*`).join('\n')}

## Визуальные паспорта

${CAST.map((c) => `### ${c.nameRu}, ${c.age}. Ранг: ${c.rank}\n\n${c.role}\n\nПаспорт (вставлять без изменений):\n\n${code(c.block)}\n\nРеференс-портрет для PuLID:\n\n${code(portrait(c))}`).join('\n\n')}

## Второстепенные роли

Паспорта так же обязательны, как паспорта героев, и дословно совпадают с \`props.json\`, \`scripts/common.py\` и \`shots.json\` ещё не снятых серий. Все персонажи взрослые.

${SUPPORTING.map((c) => `### ${c.nameRu}, ${c.age}. Ранг: ${c.rank}\n\n${c.role}\n\nПаспорт (вставлять без изменений):\n\n${code(c.block)}\n\nПромпт портрета (\`props.json\`, \`${c.id}/front\`):\n\n${code(guestPortrait(c))}`).join('\n\n')}

## Серия 1, сцены 1-6 (6 × 5 секунд)

${SCENES.map((s, i) => `### Сцена ${i + 1}. ${s.title}\n\n${s.whatRu}\n\n**${s.lineRu}**\n\nЗвук: ${s.soundRu}\n\nFLUX:\n\n${code(s.flux)}\n\nWan 2.1 / 2.2 (I2V):\n\n${code(s.wan)}`).join('\n\n')}

## Общий негативный промпт для Wan

${code('static image, frozen frame, slideshow, morphing face, changing clothes, extra fingers, deformed hands, extra limbs, duplicate person, text, subtitles, watermark, cartoon, plastic skin, oversaturated, blurry, flicker')}
`
for (const c of [...CAST, ...SUPPORTING]) {
  if (!Number.isInteger(c.age) || c.age < 25) throw new Error(`${c.id}: every character is an adult of 25 or older`)
  if (!c.block.includes(`a ${c.age}-year-old`)) throw new Error(`${c.id}: the passport does not carry the age ${c.age}`)
}
writeFileSync(here('README.md'), md)
writeFileSync(here('series.json'), JSON.stringify({
  slug: 'rang-pepel', titleRu: 'РАНГ: ПЕПЕЛ', style: STYLE, hall: HALL, crystal: CRYSTAL,
  season: SEASON.map(([title, plot, hook], i) => ({ episode: i + 1, title, plot, hook })),
  cast: CAST.map((c) => ({ ...c, portraitPrompt: portrait(c) })),
  supportingCast: SUPPORTING.map((c) => ({ ...c, portraitPrompt: guestPortrait(c) })), episode1: SCENES,
}, null, 2) + '\n')

for (const s of SCENES) {
  if (!s.flux.includes(block[s.hero])) throw new Error(`${s.id}: character block missing`)
  if (/hair colour|eyes are|wearing|scar|beard/.test(s.wan)) throw new Error(`${s.id}: the video prompt describes looks`)
}
console.log(SCENES.map((s) => `${s.id} flux ${s.flux.split(' ').length} words, wan ${s.wan.split(' ').length} words`).join('\n'))
