/**
 * Does a text put a child, or a person under 18, into the picture? The platform films adults only (BR-1332). One rule
 * for the web form and the server, in English, Russian and Russian in Latin letters.
 *
 * What was decided where the words alone do not tell:
 * - "girl" and «девушка» are the usual words for a grown woman in these prompts: they count only next to little, young,
 *   small, tiny or school («юная», «маленькая», «школьная форма»), or next to an age under 18.
 * - "boy", «пацан», «девчонка», «паренёк» count, unless an adult mark stands with them ("a 25-year-old boy").
 *   «парень», «юноша», «молодая девушка», "lad" and "student" do not count.
 * - "little girl" and "small boy" count even with an adult age beside them; "young girl" and «юная девушка» do not.
 * - Daughter, son, sister, brother count only when small, or doing what small children do (carried, put to bed, taken to
 *   school). "baby" does not count as an address ("Come back, baby") or as part of a thing ("baby shower").
 * - «малыш» and «девочки» count even as an address: the server has always refused them.
 * - Everything the server refused before is refused still, except spans of time: «прожили вместе 5 лет», «15-летний брак»,
 *   «замужем за Артёмом семь лет», «дом десять лет стоял пустой». In doubt it is an age: «он ждал Веру 3 года» is refused.
 * - An adult mark belongs to one person: in "a boy and his mother, 35" the 35 is hers. "All characters are adults"
 *   somewhere else in the text excuses nobody.
 *
 * The text is cut into words once and every rule looks at a few neighbours only, so the time grows with the length and
 * no input can make it explode.
 */

/** Not "more than 17": somebody of 17.5 is a minor. */
const ADULT = 18;

// ---- words ----------------------------------------------------------------------------------------------------------

const setOf = (...lines: string[]): ReadonlySet<string> => new Set(lines.join(' ').split(' '));

/** «ь» and «ъ» are dropped on both sides: Russian in Latin letters leaves them out ("malchik"). */
const soft = (text: string): string => text.replace(/[ьъ]/g, '');
const starts = (...parts: string[]): RegExp => new RegExp(`^(?:${soft(parts.join('|'))})`, 'u');
const whole = (...parts: string[]): RegExp => new RegExp(`^(?:${soft(parts.join('|'))})$`, 'u');

const EN_CHILD = setOf(
  'child childs children childrens kid kids kiddie kiddies minors underage underaged preteen preteens tween tweens',
  'teen teens teenage teenaged teenager teenagers toddler toddlers infant infants newborn newborns babies preschooler',
  'preschoolers kindergartner kindergartners kindergartener kindergarteners schoolgirl schoolgirls schoolboy schoolboys',
  'schoolchild schoolchildren schoolkid schoolkids schoolaged grandchild grandchildren grandkid grandkids stepchild',
  'stepchildren godchild godchildren youngster youngsters adolescent adolescents juvenile juveniles pubescent',
  'prepubescent choirboy choirboys loli lolita lolitas shota jailbait nymphet nymphets',
  'littlegirl littlegirls littleboy littleboys younggirl younggirls youngboy youngboys',
);

/** The first line is the list the server had; like there, any ending is allowed. */
const RU_CHILD = starts(
  'ребен|дет(?:и|ей|ям|ьми|ях|ск)|малыш|младен|несовершеннолет|школьни[кц]|подрост|девочк|мальчик|тинейдж',
  'несовершенолет|девочек|девчушк|девчушек|мальчишк|мальчишек|мальчонк|мальчуган|тинэйдж|малолет|грудничк|грудничок',
  'дет(?:ки|кам|ками|ках|вор|сад|дом)|деток$|дит(?:я|е|ем|яти|ятк[оиу])$|новорожд|дошкольни[кц]|школяр|школот|гимназист',
  'лицеист|карапуз|малютк|малюток|отрок|ребят(?:ишк|ишек|н|енок)|сынишк|сынишек|дочурк|дочурок|внучат|пацанен|пацанят',
  'лолит|нимфетк',
  '(?:перво|второ|третье|четверо|пяти|шести|семи|восьми|девяти|десяти|одиннадцати|двенадцати|старше|младше)классни[кц]',
);
const RU_CHILD_WORD = whole('малец|мальца|мальцу|мальцом|мальцы|мальцов|чадо|чада|чаду|чадом|чадами|лоли');
/** English words and names that would sound like Russian ones: "syntax" is no «сын», "joy" is no «ей». */
const NOT_RUSSIAN =
  /^(?:mladen(?:a|ovich?)?$|[jy]oy$|drug|brat|model|devic|prin[cst]|syn(?!$|a$|u$|om$|ok|ov)|son|paren[^i])/;

const RU_BOYISH = whole(
  'девч[ое]нк(?:а|и|у|е|ой|ою|ам|ами|ах)|девч[ое]нок|пацан(?:а|у|ом|е|ы|ов|ам|ами|ах|чик|чика)?|паренек|паренька|пареньку',
  'пареньком|пареньки|пареньков|парнишк(?:а|и|у|е|ой|ам|ами|ах)|парнишек',
);

/** «boy» inside a phrase about grown men, or that names no person. */
const BEFORE_BOY = setOf(
  'oh bad delivery pool bell bus ball cow play game golden poster whipping home tom rent fan',
);
const AFTER_BOY = setOf('friend friends band bands toy toys oh');

const EN_GIRL = setOf('girl girls girlie girlies lass lasses lassie lassies lad lads');
const EN_FAMILY = setOf(
  'daughter daughters son sons sister sisters brother brothers grandson grandsons granddaughter granddaughters niece',
  'nieces nephew nephews cousin cousins orphan orphans twins stepson stepdaughter',
);
const EN_ROYAL = setOf('prince princes princess princesses');
const EN_LITTLE = setOf('little small tiny wee');
const EN_PERSON = setOf(
  'girl girls boy boys guy woman man lady person student pupil actress actor hero heroine character friend friends',
  'boyfriend girlfriend model blonde brunette bride dancer singer she he who they i female male victim stranger',
  ...EN_GIRL,
  ...EN_FAMILY,
  ...EN_ROYAL,
);
const EN_PRONOUN = setOf('she he i who they im shes hes');

const RU_PERSON = starts(
  'девушк|девиц|парень$|парн(?:я|ю|ем|и)$|геро[йяюе]|геро(?:ин|ев)|женщин|мужчин|дочь|доч(?:к|ер|ур|еньк)|сын|сестр',
  'сестер|брат|подруг|друг$|друга$|другу$|невест|жених|красавиц|красотк|блондинк|брюнетк|персонаж|актрис|актер|модел',
  'внук|внучк|принц|танцовщиц|певиц|незнаком|особ[аыуе]$|юнош|сирот|племянни[кц]|близнец|пациент|ученик|ученица|учениц',
);
/** «юная студентка» is grown up, «в юные годы» is nobody; another adjective only stands in between. */
const RU_NOT_YOUNG =
  /^(?:студент|год|лет|возраст)|(?:[ыи]й|[аяо]я|[ое]е|[ыи]е|[ое]го|[ое]му|[ую]ю|[ыи][мх]|[ыи]ми)$/u;
/** «маленький человек», «маленькая женщина» are grown-ups; these are not. */
const RU_SMALL_PERSON = starts(
  'девушк|девиц|парень$|парн(?:я|ю|ем|и)$|геро[йяюе]$|героин|дочь|доч(?:к|ер|еньк)|сын|сестр|сестер|брат|внук|внучк',
  'принц|сирот|пациент|пассажир|учени[кц]|племянни[кц]|близнец|актрис',
);
const RU_YOUNG = whole('юн(?:ый|ая|ое|ые|ого|ой|ому|ую|ым|ых|ыми|ом)');
const RU_LITTLE = whole(
  '(?:маленьк|малюсеньк|крохотн|крошечн)(?:ий|ый|ая|ое|ие|ые|ого|ой|ому|ую|им|ым|их|ых|ими|ыми|ом)',
);
const RU_ADJECTIVE = /(?:[ыи]й|[аяо]я|[ое]е|[ыи]е|[ое]го|[ое]му|[ую]ю|[ыи][мх]|[ыи]ми|[ое]й)$/u;

const RU_DATIVE = whole('ей|ему|им|нам|тебе|мне|дочке|дочери|сыну|девушке|герою|героине|внучке|внуку|парню');
/** «девушка, которой 15»: about the one named before the comma. */
const RU_WHOSE = whole('которо(?:й|му)|которым');
const RU_NOMINATIVE = whole('она|он|они|я|мы|ты|который|которая');

/** Words in a sentence that make a daughter, a son or a girl a schoolchild or a small child. */
const EN_CHILD_THING = setOf(
  'crib cradle stroller pram playground sandbox lullaby bedtime diaper diapers toys teddy kindergarten piggyback swings',
);
const RU_CHILD_THING = starts(
  'коляск|колыбел|кроватк|песочниц|игруш|кукл(?:ой|ы|у|а|ами)$|подгузник|памперс|качел|погремуш|сосочк|соск[аиу]$',
);
const EN_CARRY = setOf(
  'carries carry carrying carried holds hold holding held rocks rocking cradles cradling lifts',
);
const EN_TUCK = setOf('puts put putting tucks tuck tucking tucked');
const TEACHER = setOf('teacher teaches teaching teach professor works working janitor principal');
const RU_TEACHER = starts('учител|препода|работа|директор|уборщи|охран');
const SCHOOL_LEVEL = setOf('high middle elementary primary secondary grade grammar');
const SCHOOL_PUPIL = setOf(
  'student students pupil pupils senior seniors junior juniors freshman freshmen sophomore sophomores cheerleader',
  'cheerleaders couple girl girls boy boys lad lads',
);

const BABY_BEFORE = setOf(
  'a an the her his their our this that these those your another one two three twin sleeping crying tiny little small',
  'laughing smiling holding holds hold held carrying carries feeding feeds rocks rocking cradles cradling nursing hugs',
  'hugging with and swaddled abandoned healthy adorable cute unborn premature',
);
const BABY_AFTER = setOf(
  'cries crying cry sleeps sleeping crawls crawling laughs laughing giggles giggling boy boys girl girls sister brother',
  'son daughter',
);
/** "baby" as part of a thing, a colour, a look, or an animal. */
const BABY_THING = setOf(
  'shower showers blue pink face faced faces grand doll bump carriage carriages stroller strollers monitor monitors',
  'clothes shoes bottle bottles food powder oil hair hairs bangs daddy mama sitter sitters step steps name names room',
  'seat blanket boomer boomers fat teeth photo photos picture pictures yellow green lotion wipes car breath',
  'elephant bird birds deer bear dragon dragons shark seal lion tiger fox wolf rabbit goat lamb duck panda monkey turtle',
  'penguin dinosaur whale dolphin horse cat dog animal animals snake owl chick yoda groot',
);

const EN_ADULT = setOf('adult adults grown grownup college university frat elderly mature');
const RU_ADULT = starts('взросл|совершеннолетн|студент');
const EN_DECADE = setOf('twenties thirties forties fifties sixties');
const EN_BIND = setOf(
  'named called aged age of is was about around nearly just already only now looks who at least over',
);
const RU_BIND = whole('по|имени|в|возрасте|уже|около|лет|на|вид|ему|ей|зовут|от');

/** What may stand between "little" and "girl". Endings tell most adjectives; these are the others. */
const EN_ADJECTIVE = setOf(
  'red black white blonde blond brunette redhead brown dark pale poor sweet cute sad lost shy wild brave thin slim skinny',
  'chubby asian african american korean japanese chinese russian kyrgyz kazakh arab french mute deaf blind barefoot',
  'homeless innocent alone wet cold scared flower match gypsy farm village ghost and very happy school asleep strange',
  'quiet nice kind good bad rich smart curly short tall long blue green golden silver fair orphan haired pink grey gray',
  'orange purple big dead mad ill sick fat plump lame bald german dutch greek uzbek tajik indian beggar refugee doll',
  'neighbor neighbour strong weak local modest noble',
);
const EN_ADJECTIVE_END = /..(?:ed|y|ful|ing|less|ish|ian|ean|ese|ous|ent|ant|ive|some|ern|like)$/;
const NOT_ADJECTIVE = setOf(
  'city country party company factory library bakery gallery story army lobby alley valley balcony taxi building',
  'evening morning wedding painting restaurant apartment ring king they by body lady pharmacy university family',
);

/** A capital letter and a number after it, but no person: "Scene, 5", "Shot 3". */
const LABEL = setOf(
  'scene shot shots take episode act part frame frames room floor gate platform track camera image level day chapter step',
  'steps apartment number no time duration seconds season version clip video day night interior exterior int ext prompt',
  'seed fps lens page line table bus train flight channel close wide medium cut audio action',
  'setting style mood lighting light total length sequence minute minutes hour hours countdown january february march',
  'july september october november december monday tuesday wednesday thursday friday saturday sunday',
);
const NO_NAME = setOf(
  'the a an and then at in on but or of to for from with it yes no ok okay well so oh hey please sorry sir ready exactly',
);
const RU_LABEL = starts(
  'сцен|кадр|сери[яюией]|эпизод|част[ьи]|план$|дубл|камер[аыуе]$|верси|длительн|врем|секунд|минут|номер|комнат|этаж|квартир',
  'дом$|день|ноч|акт$|глав|шаг|сезон|автобус|поезд|рейс|уровен|стиль|свет$|звук|место$|действи|прошл|через|всего|после',
  'спустя|итого|вместе|ровно|почти|уже|(?:да|нет|ну|ок|хорошо|так|итак|вот|эй|нас|их|там|тут|здесь)$',
);

/** One of these in Latin letters is enough to read "let" as «лет» and not as the English verb. */
const RU_COMMON = starts(
  'она$|они$|девушк|женщин|женшин|мужчин|парен$|идет$|стоит$|сидит$|смотрит|говорит|улиц|машин|комнат|через$',
  'назад$|спустя$|прожил|вместе$|город|окн[оау]$|двер|вечер|ноч|геро[йи]|бежит|едет|красив|волос|молод|черн',
);

// ---- numbers ----------------------------------------------------------------------------------------------------------

const EN_NUMBER: ReadonlyMap<string, number> = new Map(
  (
    'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen ' +
    'eighteen nineteen'
  )
    .split(' ')
    .map((word, value): [string, number] => [word, value])
    .concat(
      'twenty thirty forty fifty sixty seventy eighty ninety'
        .split(' ')
        .map((word, at): [string, number] => [word, (at + 2) * 10]),
    ),
);

/** One to nineteen, then the tens and a hundred; the forms of «лет» and «пятнадцати лет». */
const RU_NUMBER: ReadonlyMap<string, number> = new Map(
  [
    'один одна одно одного одной|два две двух|три трех|четыре четырех|пять пяти|шесть шести|семь семи|восемь восьми',
    'девять девяти|десять десяти|одиннадцать одиннадцати|двенадцать двенадцати|тринадцать тринадцати',
    'четырнадцать четырнадцати|пятнадцать пятнадцати|шестнадцать шестнадцати|семнадцать семнадцати',
    'восемнадцать восемнадцати|девятнадцать девятнадцати|двадцать двадцати|тридцать тридцати|сорок сорока',
    'пятьдесят пятидесяти|шестьдесят шестидесяти|семьдесят семидесяти|восемьдесят восьмидесяти|девяносто девяноста',
    'сто ста',
  ]
    .join('|')
    .split('|')
    .flatMap((forms, at) =>
      forms.split(' ').map((form): [string, number] => [soft(form), at < 19 ? at + 1 : (at - 17) * 10]),
    ),
);
/** «пятнадцати лет»: said of a person's age, but also of a span («после пяти лет»). */
const RU_GENITIVE = whole(
  'одного|двух|трех|четырех|пяти|шести|семи|восьми|девяти|десяти|[а-я]+надцати|двадцати|тридцати|сорока|[а-я]+десяти',
);
/** «шестнадцатилетняя», «двадцатипятилетний», «пятнадцатилетка». */
const RU_COMPACT_AGE =
  /^(двадцати|тридцати|сорока|пятидесяти|шестидесяти|семидесяти|восмидесяти)?(одно|двух|трех|четырех|пяти|шести|семи|восми|девяти|десяти|[а-я]{3,9}надцати)лет[нк]/u;

const EN_ORDINAL: ReadonlyMap<string, number> = new Map(
  'first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth'
    .split(' ')
    .map((word, at): [string, number] => [word, at + 1]),
);
const RU_ORDINAL: readonly [RegExp, number][] = [
  'перв',
  'втор',
  'треть',
  'четверт',
  'пят',
  'шест',
  'седьм',
  'восьм',
  'девят',
  'десят',
  'одиннадцат',
].map((stem, at): [RegExp, number] => [starts(`${stem}(?:ем|его|ий|ом|ого|ый|ой)$`), at + 1]);

// ---- spans of time ----------------------------------------------------------------------------------------------------

/** «через 5 лет», «за 10 лет»: right before the number these always make a span. */
const SPAN_BEFORE = whole(
  'через|за|на|спустя|прошло|прошли|прошел|пройдет|последн(?:ие|их)|перв(?:ые|ых)|кажд(?:ые|ых)|раз|течение|после|целых',
  'следующ(?:ие|их)|ближайш(?:ие|их)|долг(?:ие|их)|(?:стаж|срок|контракт|договор|перерыв|брак)(?:а|у|ом|е)?',
);
/** «уже 5 лет», «почти 10 лет»: a span, but «ей уже 15 лет» is an age. */
const SPAN_MAYBE = whole(
  'уже|около|почти|более|больше|менее|меньше|всего|только|лишь|было|целых|примерно|где|то',
);
const SPAN_AFTER = starts(
  'спустя|назад|тому|позже|позднее|раньше|вперед|прошло|прошли|подряд|служб|работы|брака|тюрьмы|войны|любви|разлук|вместе',
  'ожидани|молчани|отношени|поиск|одиночеств|заключени|колони|строгого|условно|дружб|совместн|старше|младше|моложе|счаст',
);
/** Words of the same clause that take a length of time: «прожили вместе 5 лет», «не виделись 3 года». */
const SPAN_VERB = starts(
  'прожи|жил|живет|живут|женат|замужем|работа|служи|ждал|ждет|ждут|искал|отсидел|сидел|провел|провод|видел|виделис|молчал',
  'длил|длит|встреча|дружи|дружат|знаком|знают|вместе|вдвоем|строил|учил|тюрьм|брак[уе]$|разлук|получил|дали$|осужд|пригов',
  'срок|отбыл|копил|мечтал|любил|любит|болел|скрыва|скитал|танцу|танцев|играет|играл|воевал|правил|терпел|спал|кома$|коме$',
);
const SPAN_NOUN = starts(
  'брак|контракт|срок|стаж|опыт|договор|отношени|разлук|юбиле|заключени|служб|войн|перерыв|дружб|роман$',
);
/** «их браку 5 лет». */
const SPAN_OWNER = whole('браку|отношениям|дружбе|роману|любви|союзу|ссоре|вражде');

/** «магия города десять лет была украдена»: a thing has no age, so the years are a span. Whole words only: «банк» is no «банкир». */
const RU_THING = whole(
  'маги(?:я|и|ю|ей)|кафе|виски|замок|(?:город|стран|остров|деревн|дом|замк|театр|банк|завод|фабрик|фирм|компани|ресторан|клуб' +
    '|бар|отел|гостиниц|больниц|магазин|квартир|комнат|подвал|двер|сейф|машин|корабл|поезд|письм|картин|портрет|фотографи' +
    '|кольц|дел|тайн|легенд|истори|вин)(?:[аеиоуыюяь]|ом|ем|ой|ей|ью)?',
);
const RU_THIS = whole('вс[яею]|весь|эт(?:от|а|о|у|им|ой)|тот|та|то|ту|его|ее|их|наш(?:а|е|у)?|мо[йяею]');
/** The person a word names here is the wife or the husband: an adult. */
const RU_MARRIED = whole('замужем|женаты?');

const LIQUOR = setOf('whisky whiskey wine cheese rum cognac brandy scotch bourbon beef oak barrel barrels');

// ---- letters ----------------------------------------------------------------------------------------------------------

const mapOf = (from: string, to: string): ReadonlyMap<string, string> =>
  new Map([...from].map((letter, at) => [letter, to[at] ?? '']));
const CYRILLIC_AS_LATIN = mapOf('авекмнорстухіѕјгпиԁһ', 'abekmhopctyxisjrnudh');
const LATIN_AS_CYRILLIC = mapOf('abcehikmnoprtuxy', 'авсеникмпоргтиху');
const GREEK_AS_LATIN = mapOf('αβγεηικνορτυχ', 'abyenikvoptux');
const NO_CHANGE = mapOf('', '');
const DIGIT_AS_LETTER = mapOf('0134578', 'oieastb');
const DIGIT_AS_RUSSIAN = mapOf('01346', 'оиечб');
const DIGIT_AS_SOUND: ReadonlyMap<string, string> = new Map([
  ['0', 'o'],
  ['3', 'e'],
  ['4', 'ch'],
  ['6', 'sh'],
]);
/** Looked for inside a run of single letters: "a b o y" is a run of four. */
const SPELLED = new RegExp(
  soft('boy|kid|child|teen|baby|ребен|девоч|мальчи|дети|подрост|школьни|младен'),
  'u',
);
const swap = (text: string, map: ReadonlyMap<string, string>): string => {
  let out = '';
  for (const letter of text) out += map.get(letter) ?? letter;
  return out;
};

const SOUND: ReadonlyMap<string, string> = new Map(
  (
    'shch щ sch ш sh ш ch ч zh ж kh х ts ц tz ц yu ю ju ю iu ю ya я ja я ia я yo е jo е io е ye е je е a а b б c ц d д ' +
    'e е f ф g г h х i и j й k к l л m м n н o о p п q к r р s с t т u у v в w ш x х y ы z з'
  )
    .match(/[a-z]+ [а-я]/g)
    ?.map((pair): [string, string] => [pair.slice(0, -2), pair.slice(-1)]),
);

/** "malenkaya devochka" → «маленкая девочка». */
function cyrillicOf(latin: string): string {
  return latin
    .replace(/shch|sch|sh|ch|zh|kh|ts(?!k)|tz|[yji][uao]|[yj]e|[a-z]/g, (sound) => SOUND.get(sound) ?? sound)
    .replace(/([аеиоуыюя])(?:ы|и$)/gu, '$1й');
}

// ---- the text in words ------------------------------------------------------------------------------------------------

/** What is known about a word wherever it stands. Made once per different word. */
interface Word {
  en: string;
  /** Cyrillic without «ь» and «ъ»; Latin letters are read as Russian. */
  ru: string;
  isLatin: boolean;
  /** "she's", "I'm". */
  hasBe: boolean;
  isChild: boolean;
  isBoy: boolean;
  isPerson: boolean;
}

interface Token {
  raw: string;
  word: Word;
  number: number | null;
  isCapital: boolean;
  /** Punctuation between this token and the one before, without spaces and quotes; every dash is "-". */
  gap: string;
  /** 0 nothing or a hyphen, 1 space, 2 comma, bracket, dash or quote, 3 end of a sentence. */
  level: 0 | 1 | 2 | 3;
}

const NO_WORD: Word = {
  en: '',
  ru: '',
  isLatin: false,
  hasBe: false,
  isChild: false,
  isBoy: false,
  isPerson: false,
};

function wordOf(raw: string, isRead = false): Word {
  const hasBe = /['’](?:s|m|re)$/.test(raw);
  const greek = /[α-ω]/.test(raw) ? swap(raw, GREEK_AS_LATIN) : raw;
  const base = greek.replace(/['’](?:s|m|re)$/, '').replace(/['’`ʼʹ]/g, '');
  const cyrillic = base.match(/[Ѐ-ԯ]/g)?.length ?? 0;
  const latin = cyrillic === 0 ? base.length : (base.match(/[a-z]/g)?.length ?? 0);
  // A word with letters of both alphabets is read as the one it has more of.
  if (cyrillic > 0 && latin > cyrillic) return wordOf(swap(raw, CYRILLIC_AS_LATIN).replace(/[Ѐ-ԯ]/g, '?'));
  const isLatin = cyrillic === 0;
  const isMixed = !isLatin && latin > 0;
  const en = isLatin ? base : isMixed || isRead ? swap(base, CYRILLIC_AS_LATIN) : '';
  const sound = isLatin && !NOT_RUSSIAN.test(base) ? cyrillicOf(base) : '';
  const ru = isLatin ? sound : soft(isMixed ? swap(base, LATIN_AS_CYRILLIC) : base);
  return {
    en,
    ru,
    isLatin,
    hasBe,
    isChild: EN_CHILD.has(en) || RU_CHILD.test(ru) || RU_CHILD_WORD.test(ru),
    isBoy: en === 'boy' || en === 'boys',
    isPerson: EN_PERSON.has(en) || RU_PERSON.test(ru) || RU_BOYISH.test(ru),
  };
}

/** "a sixteenyearold girl", "16yrs old": the unit of the age is a word of its own. */
const GLUED_YEARS =
  /(?<=\d|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|teen|ty)(years?|yrs?)(?=[\s-]*olds?(?!\p{L}))/giu;
const TOKEN = /\p{L}+(?:['’`]\p{L}+)*|\p{Nd}+(?:[.,]\p{Nd}+)*/gu;

function levelOf(raw: string, gap: string, next: string): Token['level'] {
  if (/[.!?;]/.test(gap)) return 3;
  const lines = raw.split('\n').length - 1;
  if (lines > 1) return 3;
  // A line may be wrapped in the middle of a phrase; a capital letter begins a new one.
  if (lines === 1 && next !== next.toLowerCase()) return 2;
  if (gap === '' || gap === '-') return raw.length === 0 || raw === '-' ? 0 : gap === '-' ? 2 : 1;
  return 2;
}

function numberOf(digits: string): number | null {
  const plain = /^\d{1,3}(?:,\d{3})+$/.test(digits) ? digits.replace(/,/g, '') : digits.replace(',', '.');
  const value = Number(plain);
  return Number.isNaN(value) ? null : value;
}

function tokensOf(text: string): Token[] {
  const plain = text
    .replace(/[™®©℠\r]/g, ' ')
    .normalize('NFKD')
    // Accents and hidden characters go, but «й» is a letter of its own.
    .replace(/и\u0306/g, 'й')
    .replace(/И\u0306/g, 'Й')
    .replace(/[\p{M}\p{Cf}]+/gu, '')
    .replace(GLUED_YEARS, ' $1 ');
  const known = new Map<string, Word>();
  const read = (raw: string): Word => {
    let word = known.get(raw);
    if (!word) known.set(raw, (word = wordOf(raw)));
    return word;
  };
  const tokens: Token[] = [];
  let end = 0;
  for (const match of plain.matchAll(TOKEN)) {
    const raw = match[0];
    const between = plain
      .slice(end, match.index)
      .replace(/[*_#~]/g, '')
      .replace(/[\u2010-\u2015\u2212]/g, '-');
    const gap = between.replace(/[\s"'«»“”„‘’`]+/g, '');
    const first = raw[0] ?? '';
    const isNumber = /^\d/.test(raw);
    tokens.push({
      raw,
      word: isNumber ? NO_WORD : read(raw.toLowerCase()),
      number: isNumber ? numberOf(raw) : null,
      isCapital: !isNumber && first !== first.toLowerCase(),
      gap,
      level: levelOf(between, gap, first),
    });
    end = match.index + raw.length;
  }
  // «воу» in Cyrillic letters inside an English sentence is "boy".
  tokens.forEach((token, at) => {
    const { word } = token;
    if (word.isLatin || word.en || word.ru === '') return;
    if (!tokens[at - 1]?.word.en && !tokens[at + 1]?.word.en) return;
    if ([...word.ru].every((letter) => CYRILLIC_AS_LATIN.has(letter))) token.word = wordOf(word.ru, true);
  });
  return tokens;
}

// ---- numbers in the text ----------------------------------------------------------------------------------------------

interface Num {
  from: number;
  to: number;
  value: number;
  /** The smaller end of a range: "15-20 years old" has a fifteen-year-old in it. */
  min: number;
  isOrdinal: boolean;
  isWord: boolean;
  isGenitive: boolean;
}

const EN_SUFFIX = setOf('th st nd rd');
const RU_SUFFIX = whole('ти|и|х|ми|го|й|ый|ой|ом|м|я|ая|е');
const RU_ORDINAL_SUFFIX = whole('го|й|ый|ой|ом|м|я|ая|е');

const isTight = (token: Token | undefined): token is Token =>
  !!token && (token.gap === '' || token.gap === '-') && token.level < 3;
const isNear = (token: Token | undefined): token is Token => !!token && token.level < 2;

function numbersOf(tokens: readonly Token[], isTranslit: boolean): Num[] {
  const wordValue = (at: number): number | undefined => {
    const word = tokens[at]?.word;
    if (!word) return undefined;
    return (
      EN_NUMBER.get(word.en) ??
      (word.isLatin && !isTranslit ? undefined : RU_NUMBER.get(russianNumber(word.ru)))
    );
  };
  const found: Num[] = [];
  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at];
    if (!token) break;
    let value = token.number ?? wordValue(at);
    let to = at;
    let isOrdinal = false;
    if (value === undefined) {
      const ordinal =
        EN_ORDINAL.get(token.word.en) ??
        (token.word.isLatin && !isTranslit
          ? undefined
          : RU_ORDINAL.find(([form]) => form.test(token.word.ru))?.[1]);
      if (ordinal === undefined) continue;
      value = ordinal;
      isOrdinal = true;
    } else if (token.number === null) {
      // "twenty-five", «сто двадцать пять»: each next word is smaller than the round number before it.
      for (let room = value >= 100 ? 100 : value >= 20 ? 10 : 0; room > 0;) {
        const more = wordValue(to + 1);
        if (more === undefined || more === 0 || more >= room || !isTight(tokens[to + 1])) break;
        value += more;
        to += 1;
        room = more >= 20 ? 10 : 0;
      }
    } else {
      const suffix = tokens[to + 1];
      if (suffix?.level === 0 && isTight(suffix)) {
        const { en, ru } = suffix.word;
        if (EN_SUFFIX.has(en) || ((!suffix.word.isLatin || isTranslit) && RU_SUFFIX.test(ru))) {
          isOrdinal = EN_SUFFIX.has(en) || RU_ORDINAL_SUFFIX.test(ru);
          to += 1;
        }
      }
    }
    if (/^(?:hundred|thousand|million)$/.test(tokens[to + 1]?.word.en ?? '')) {
      value = Math.max(value, 1) * 100;
      to += 1;
      if (tokens[to + 1]?.word.en === 'and' && wordValue(to + 2) !== undefined) to += 2;
    }
    const num: Num = {
      from: at,
      to,
      value,
      min: value,
      isOrdinal,
      isWord: token.number === null,
      isGenitive: token.number === null && RU_GENITIVE.test(token.word.ru),
    };
    const before = found.at(-1);
    if (before && !isLabel(tokens[before.from - 1]) && isRange(tokens, before, at)) {
      num.from = before.from;
      // "2026-12-17" is a date: nothing of it is an age.
      num.min = Math.max(before.value, before.min, value) > OLDEST ? OLDEST + 1 : Math.min(before.min, value);
    }
    found.push(num);
    at = to;
  }
  return found;
}

/** «пятнацать», "pyatnatsat": the usual slips in the middle of these words. */
const russianNumber = (word: string): string => word.replace(/на[дт]?[цс]{1,2}ат/u, 'надцат');

function isRange(tokens: readonly Token[], before: Num, at: number): boolean {
  const token = tokens[at];
  if (before.to + 1 === at) return token?.level === 0 ? token.gap === '-' : token?.gap === '/';
  if (before.to + 2 !== at || !isNear(token) || !isNear(tokens[at - 1])) return false;
  const middle = tokens[at - 1]?.word;
  return !!middle && (/^(?:to|or|and)$/.test(middle.en) || /^(?:до|или|и)$/.test(middle.ru));
}

const isLabel = (token: Token | undefined): boolean =>
  !!token && (LABEL.has(token.word.en) || RU_LABEL.test(token.word.ru));

// ---- the rules --------------------------------------------------------------------------------------------------------

const CHILD_PICTURE = /[\u{1F466}\u{1F467}\u{1F476}\u{1F9D2}]/u;
const REACH = 8;
const LONGEST_WORD = 60;
const OLDEST = 120;
const YEARS = whole('лет|года|год|годик[а-я]*|годк[а-я]*|годочк[а-я]*');
const UNIT_YEAR = setOf('year years yr yrs');
const UNIT_SMALL = setOf('month months week weeks day days');
const FOLLOW = setOf('and but yet when today yesterday tomorrow now in with who wearing last this next');
const RU_FOLLOW = whole('и|а|но|когда|сегодня|в|с|со');
const NOT_AGE_SIGN = /[%$€₽£°+=×^&]/;
const EN_NEARLY = setOf(
  'only just barely about almost nearly already now still exactly around maybe roughly between',
);
const MEASURE = setOf(
  'feet foot meters metres degrees seconds minutes hours layers inches tons percent pounds kilos miles years months days',
  'floors levels coats blankets bridges lights stars lamps',
);
const EN_BE = setOf('is was are were am be turns turned turning looks');
const RU_WAITING = whole(
  'уже|всего|только|лишь|где|то|около|почти|примерно|еще|скоро|вот|сейчас|теперь|тогда|на|вид|было|будет|стало|не|нет|и',
  'даже|же|ведь|едва|пока|больше|меньше|старше',
);
const RU_TURNED = starts('исполнил|исполнит|стукнул|достиг');
const ADULT_SCHOOL = setOf(
  'film art law drama dance driving medical med business grad graduate night cooking flight acting language old',
);
const SCHOOL_DRESS = setOf('uniform uniforms bag backpack satchel');
const RU_SCHOOL_DRESS = starts('форм|рюкзак|сумк|портфел|парт[аеуоы]|фартук|юбк');
const RU_GROWN_SCHOOL = starts('танц|вожд|актер|искусств|модел|полиц|бокс');
const EN_GROWN = setOf('woman women man men adult adults teacher teachers');
const RU_GROWN = starts('женщин|мужчин|взросл|учител');
const RU_PUPIL = starts(
  'учени[кц]|учится$|учатся$|учусь$|училас|училс|учащ|школ|переш|урок|ходит$|пошел$|пошла$',
);
const RU_SPAN_LATER = starts(
  'ждал|искал|прожи|жил|видел|вместе|работал|служил|молчал|строил|копил|мечтал|сидел|женат|замужем|дружили|скрывал|не$',
);
/** What the server let through after a number of years; an owner of the age changes nothing here. */
const SPAN_AFTER_SURE = starts(
  'спустя|назад|тому|позже|позднее|раньше|вперед|прошло|прошли|подряд|службы|работы|брака|тюрьмы|войны',
);

class Reading {
  private readonly tokens: readonly Token[];
  private readonly isTranslit: boolean;
  private readonly numbers: readonly Num[];
  private readonly numberFrom: ReadonlyMap<number, Num>;
  private readonly numberTo: ReadonlyMap<number, Num>;
  /** Phrases with an adult age: the first word → the last one, and back. */
  private readonly adultFrom = new Map<number, number>();
  private readonly adultTo = new Map<number, number>();

  constructor(text: string) {
    this.tokens = tokensOf(text);
    this.isTranslit = this.tokens.some(({ word }) => word.isLatin && RU_COMMON.test(word.ru));
    this.numbers = numbersOf(this.tokens, this.isTranslit);
    this.numberFrom = new Map(this.numbers.map((num) => [num.from, num]));
    this.numberTo = new Map(this.numbers.map((num) => [num.to, num]));
  }

  /** The words that name a child, or null. */
  minor(): string | null {
    const word = (at: number): readonly [number, number] | null => (at < 0 ? null : [at, at]);
    // The ages first: the adult ones are needed by the rules about words.
    const found =
      word(this.tokens.findIndex((token) => token.word.isChild)) ??
      this.pieces() ??
      this.minorAge() ??
      this.minorWords();
    if (!found) return null;
    return this.tokens
      .slice(found[0], found[1] + 1)
      .map(({ raw, gap, level }, at) => `${at === 0 ? '' : level === 0 ? gap : `${gap} `}${raw}`)
      .join('')
      .normalize('NFC');
  }

  /** «little boy», not «little» alone: the person has to know the words again. */
  private minorWords(): readonly [number, number] | null {
    const isHit = (at: number): boolean => {
      const token = this.tokens[at];
      return token !== undefined && this.isMinorAt(token, at);
    };
    const from = this.tokens.findIndex((_, at) => isHit(at));
    if (from < 0) return null;
    let to = from;
    while (!this.isBreakAfter(to) && isHit(to + 1)) to += 1;
    return [from, to];
  }

  private en(at: number): string {
    return this.tokens[at]?.word.en ?? '';
  }

  private ru(at: number): string {
    return this.tokens[at]?.word.ru ?? '';
  }

  /** Russian words of an English text are chance: "let", "god", "tri". */
  private isRussian(at: number): boolean {
    return !this.tokens[at]?.word.isLatin || this.isTranslit;
  }

  private isBreakAfter(at: number): boolean {
    const next = this.tokens[at + 1];
    return !next || next.level > 1;
  }

  private isName(at: number): boolean {
    const token = this.tokens[at];
    return (
      !!token?.isCapital &&
      token.raw.length > 1 &&
      !isLabel(token) &&
      !NO_NAME.has(token.word.en) &&
      !RU_NOMINATIVE.test(token.word.ru) &&
      !SPAN_VERB.test(token.word.ru) &&
      !this.numberFrom.has(at)
    );
  }

  /** Is there such a word in the same sentence, a few words away? */
  private around(at: number, isWanted: (word: Word, at: number) => boolean): boolean {
    for (let i = at; i > at - REACH && i > 0; i -= 1) {
      if (this.tokens[i]?.level === 3) break;
      const token = this.tokens[i - 1];
      if (token && isWanted(token.word, i - 1)) return true;
    }
    for (let i = at + 1; i <= at + REACH; i += 1) {
      const token = this.tokens[i];
      if (!token || token.level === 3) break;
      if (isWanted(token.word, i)) return true;
    }
    return false;
  }

  /** "b-o-y", "d e v o c h k a", "school-girl", "k1d", "devo4ka". */
  private pieces(): readonly [number, number] | null {
    const isSingle = (token: Token | undefined): boolean => token?.raw.length === 1;
    const isHit = (from: number, to: number): boolean => {
      if (to === from) return false;
      const pieces = this.tokens.slice(from, to + 1).map(({ raw }) => raw.toLowerCase());
      const isSpelled = pieces.every((piece) => piece.length === 1);
      const spelled = isSpelled ? pieces.join('') : pieces.join('').slice(0, LONGEST_WORD);
      const readings = /\d/.test(spelled) ? [DIGIT_AS_LETTER, DIGIT_AS_RUSSIAN, DIGIT_AS_SOUND] : [NO_CHANGE];
      return readings.some((map) => {
        const word = wordOf(swap(spelled, map));
        return word.isChild || word.isBoy || (isSpelled && (SPELLED.test(word.en) || SPELLED.test(word.ru)));
      });
    };
    let from = 0;
    let kind = '';
    for (let at = 1; at <= this.tokens.length; at += 1) {
      const token = this.tokens[at];
      const before = this.tokens[at - 1];
      const next = !token
        ? ''
        : token.level === 0
          ? 'joined'
          : isSingle(token) && isSingle(before) && token.gap.length < 2
            ? `letters${token.gap}`
            : '';
      if (next !== '' && next === kind) continue;
      if (kind !== '' && isHit(from, at - 1)) return [from, at - 1];
      from = next === '' ? at : at - 1;
      kind = next;
    }
    return null;
  }

  // ---- ages ----

  private minorAge(): readonly [number, number] | null {
    let found: readonly [number, number] | null = null;
    const adult = (from: number, to: number): void => {
      this.adultFrom.set(from, to);
      this.adultTo.set(to, from);
    };
    this.tokens.forEach((token, at) => {
      const age = compactAge(token.word.ru);
      if (age === null) return;
      if (age >= ADULT) adult(at, at);
      else if (this.isAgeOfPerson(at, at, age)) found ??= [at, at];
    });
    for (const num of this.numbers) {
      if (this.isLimit(num)) return [num.from, num.to];
      const end = this.ageEnd(num);
      if (end !== null) {
        if (num.min >= ADULT) adult(num.from, end);
        else return [num.from, end];
      } else if (this.isBareMinorAge(num)) return [num.from, num.to];
    }
    return found;
  }

  /**
   * The last word of an age that begins with this number, or null when it is no age. A Russian span of time is null
   * too, but only for small numbers: a grown age needs no such care.
   */
  private ageEnd(num: Num): number | null {
    const at = this.pastHalf(num.to) + 1;
    const unit = this.tokens[at];
    // «третий год», "the 5th year"
    if (!isTight(unit) || num.isOrdinal) return null;
    const { en, ru } = unit.word;
    if (UNIT_YEAR.has(en)) {
      const next = this.tokens[at + 1];
      if (/^olds?$/.test(next?.word.en ?? '') && isTight(next)) return at + 1;
      if (next?.word.en === 'of' && this.en(at + 2) === 'age') return at + 2;
      if (isNear(next) && EN_GIRL.has(next.word.en)) return at;
      return this.isShortAge(num, at) ? at : null;
    }
    if (en === 'yo' || /^(?:year|yr)s?olds?$/.test(en)) return at;
    if (en === 'y') {
      const next = this.tokens[at + 1];
      if (next?.word.en === 'o' && /^[./-]?$/.test(next.gap)) return at + 1;
      return this.isShortAge(num, at) ? at : null;
    }
    if (UNIT_SMALL.has(en) && this.en(at + 1) === 'old') {
      const isOfSomeone = isNear(this.tokens[at + 2]) && (this.isOwner(at + 2) || this.en(at + 2) === 'baby');
      return num.value < 200 && (isOfSomeone || this.isSubject(num.from - 1)) ? at + 1 : null;
    }
    if (/^лет[нк]/u.test(ru))
      return num.min >= ADULT || this.isAgeOfPerson(num.from, at, num.isWord ? num.min : 11) ? at : null;
    if (unit.level === 3 || !YEARS.test(ru)) return null;
    const isSaid = this.hasOwnerBefore(num.from) || (this.isOwner(num.from - 1) && this.isBreakAfter(at));
    if (unit.word.isLatin && !this.isTranslit && !isSaid) return null;
    return num.min >= ADULT || !this.isSpan(num, at) ? at : null;
  }

  /** "seventeen and a half years old", «семнадцать с половиной лет»: the last word of the number. */
  private pastHalf(to: number): number {
    const isEnglish = this.en(to + 1) === 'and' && this.en(to + 2) === 'a' && this.en(to + 3) === 'half';
    if (isEnglish) return to + 3;
    return this.ru(to + 1) === 'с' && this.ru(to + 2) === 'половиной' ? to + 2 : to;
  }

  /** "Anna, 15 years, a red coat", "girl 15y"; not "she waited for Tom 5 years". */
  private isShortAge(num: Num, unit: number): boolean {
    const who = num.from - 1;
    const isNamed = this.tokens[num.from]?.level === 2 && this.isName(who);
    return this.isBreakAfter(unit) && (isNamed || !!this.tokens[who]?.word.isPerson);
  }

  /** «пятилетний сын» is an age, «пятилетний контракт» is not. From eleven on everything but a span is refused. */
  private isAgeOfPerson(from: number, to: number, age: number): boolean {
    const next = this.tokens[to + 1];
    if (isNear(next) && SPAN_NOUN.test(next.word.ru)) return false;
    if (age > 10) return true;
    for (let at = to + 1; at <= to + 3 && isNear(this.tokens[at]); at += 1)
      if (this.tokens[at]?.word.isPerson || this.isName(at)) return true;
    return this.isOwner(from - 1);
  }

  private isOwner(at: number): boolean {
    return !!this.tokens[at]?.word.isPerson || this.isName(at);
  }

  /** «ей всего 15», «Анне уже 12», "devushke let 15". */
  private hasOwnerBefore(from: number): boolean {
    for (let at = from - 1; at >= from - 5 && at >= 0; at -= 1) {
      const token = this.tokens[at];
      if (!token || (this.tokens[at + 1]?.level ?? 0) > 1) return false;
      const { ru, isPerson } = token.word;
      if (RU_DATIVE.test(ru)) return true;
      if (RU_WHOSE.test(ru)) return token.level === 2 && this.isPersonBefore(at);
      if ((isPerson || this.isName(at)) && /(?:[еую]|ии)$/u.test(ru)) return true;
      if (!RU_WAITING.test(ru) && !RU_TURNED.test(ru)) return false;
      if (/^(?:больше|меньше|старше)$/u.test(ru) && this.ru(at - 1) !== 'не') return false;
    }
    return false;
  }

  private isPersonBefore(from: number): boolean {
    for (let at = from; at > from - REACH && at > 0 && this.tokens[at]!.level < 3; at -= 1)
      if (this.isOwner(at - 1) && !RU_THING.test(this.ru(at - 1))) return true;
    return false;
  }

  /** «этот дом 10 лет»: the clause before the number names a thing and nobody; «официантка бара 16 лет» names somebody. */
  private isOfThing(from: number): boolean {
    let at = from - 1;
    if (!RU_THING.test(this.ru(at))) return false;
    while (isNear(this.tokens[at + 1]) && (RU_THING.test(this.ru(at)) || RU_THIS.test(this.ru(at)))) at -= 1;
    return at < 0 || !isNear(this.tokens[at + 1]);
  }

  /** «замужем за Артёмом семь лет», «женат на Вере Беловой 5 лет». */
  private isOfMarriage(from: number): boolean {
    let at = from - 1;
    while (at > 1 && isNear(this.tokens[at + 1]) && this.isName(at)) at -= 1;
    return (
      at < from - 1 &&
      isNear(this.tokens[at + 1]) &&
      isNear(this.tokens[at]) &&
      /^(?:за|на)$/u.test(this.ru(at)) &&
      RU_MARRIED.test(this.ru(at - 1))
    );
  }

  private isSpan(num: Num, unit: number): boolean {
    if (this.isOfThing(num.from) || this.isOfMarriage(num.from)) return true;
    const before = isNear(this.tokens[num.from]) ? num.from - 1 : -1;
    const one = this.ru(before);
    const two = isNear(this.tokens[before]) ? this.ru(before - 1) : '';
    if (
      SPAN_BEFORE.test(one) ||
      (SPAN_BEFORE.test(two) && RU_ADJECTIVE.test(one)) ||
      (one === 'в' && two === 'раз')
    )
      return true;
    const next = isNear(this.tokens[unit + 1]) ? this.ru(unit + 1) : '';
    if (SPAN_AFTER_SURE.test(next)) return true;
    if (this.hasOwnerBefore(num.from)) return false;
    if (this.ru(unit).startsWith('годи')) return SPAN_MAYBE.test(one);
    if (SPAN_MAYBE.test(one) || SPAN_OWNER.test(one)) return true;
    let isLiving = false;
    let hasVerb = false;
    for (let at = num.from; at > num.from - REACH && at > 0 && isNear(this.tokens[at]); at -= 1) {
      const word = this.ru(at - 1);
      isLiving ||= word.startsWith('прожи');
      hasVerb ||= SPAN_VERB.test(word);
    }
    if (isLiving) return true;
    const isOfPerson = this.isOwner(num.from - 1) && !(one.startsWith('друг') && two.startsWith('друг'));
    if (isOfPerson) return false;
    if (hasVerb || SPAN_AFTER.test(next) || (next !== '' && RU_NOMINATIVE.test(next))) return true;
    for (let at = unit + 1; at <= unit + 3 && isNear(this.tokens[at]); at += 1)
      if (RU_SPAN_LATER.test(this.ru(at))) return true;
    return num.isGenitive && one !== 'возрасте';
  }

  /** Nothing of a phrase goes on after the number: "she is 15.", but not "she is 15 minutes late". */
  private isEndOfAge(num: Num): boolean {
    const next = this.tokens[num.to + 1];
    if (!next) return true;
    if (NOT_AGE_SIGN.test(next.gap)) return false;
    if (this.numberFrom.has(num.to + 1)) return next.level === 3;
    if (next.level === 0) return false;
    return (
      next.level > 1 ||
      FOLLOW.has(next.word.en) ||
      (this.isRussian(num.to + 1) && RU_FOLLOW.test(next.word.ru))
    );
  }

  private isSubject(at: number): boolean {
    const word = this.tokens[at]?.word;
    if (!word) return false;
    if (word.hasBe) return EN_PRONOUN.has(word.en) || this.isOwner(at);
    if (!EN_BE.has(word.en)) return false;
    let who = at - 1;
    while (who > at - 4 && (EN_NEARLY.has(this.en(who)) || EN_BE.has(this.en(who)) || this.en(who) === 'has'))
      who -= 1;
    return EN_PRONOUN.has(this.en(who)) || this.isOwner(who);
  }

  /** "under 18", "not yet 18", «младше 18 лет», «ей нет и 18»: here eighteen itself is a limit from above. */
  private isLimit(num: Num): boolean {
    if (num.min > 18 || num.min < 10 || num.isOrdinal || !isNear(this.tokens[num.from])) return false;
    const near = this.en(num.from - 1);
    const isEnd = this.isEndOfAge(num) || UNIT_YEAR.has(this.en(num.to + 1));
    if (/^(?:under|below)$/.test(near))
      return (
        this.around(num.from - 1, (word) => word.isPerson) && (isEnd || !MEASURE.has(this.en(num.to + 1)))
      );
    if (near === 'of' && this.en(num.from - 2) === 'age' && /^(?:under|below)$/.test(this.en(num.from - 4)))
      return true;
    if (/^(?:not|even|yet)$/.test(near)) return isEnd && this.around(num.from - 1, (word) => word.isPerson);
    if (!this.isRussian(num.from - 1)) return false;
    return /^(?:младше|моложе)$/u.test(this.ru(num.from - 1)) || this.isNotYet(num.from);
  }

  /** An age without "years": "Anna, 15, a red coat", "she is only fifteen", «ей 15», "aged 12". */
  private isBareMinorAge(num: Num): boolean {
    if (num.min >= ADULT || num.isOrdinal) return false;
    let at = num.from - 1;
    while (at > 0 && isNear(this.tokens[at + 1]) && EN_NEARLY.has(this.en(at))) at -= 1;
    const near = this.en(num.from - 1);
    const ruNear = isNear(this.tokens[num.from]) ? this.ru(num.from - 1) : '';
    const isEnd = this.isEndOfAge(num);

    if (/[<>≤≥]/.test(this.tokens[num.from]?.gap ?? '')) return false;
    if (/^(?:age|aged|ages)$/.test(this.en(at)) || (near === 'of' && this.en(num.from - 2) === 'age'))
      return (
        !this.around(num.from, (word) => LIQUOR.has(word.en)) &&
        !/^(?:million|billion)$/.test(this.en(num.to + 1))
      );
    if (this.isRussian(at) && /^возраст(?:е|ом)?$/u.test(this.ru(at))) return isEnd;
    // "a gap of 2.5": without the word "age" a broken number is a measure
    if (!Number.isInteger(num.min)) return false;
    if (near === 'sweet' && num.value === 16) return true;
    if (
      near === 'of' &&
      num.value > 2 &&
      (EN_GIRL.has(this.en(num.from - 2)) || EN_FAMILY.has(this.en(num.from - 2)))
    )
      return true;
    if (near === 'barely' && num.value > 11 && isEnd) return true;
    if (ruNear === 'лет' && this.isRussian(num.from - 1)) return this.isInverted(num);
    if (!isEnd || num.value < 2) return false;

    if (this.isSubject(at)) return true;
    if (this.isRussian(num.from - 1) || RU_DATIVE.test(ruNear)) {
      if (RU_TURNED.test(ruNear)) return true;
      if (this.hasOwnerBefore(num.from) && (ruNear !== 'мне' || num.value > 9)) return true;
    }
    const comma = this.tokens[at + 1];
    const next = this.tokens[num.to + 1];
    if (!comma || EN_PRONOUN.has(this.en(at))) return false;
    if (comma.level === 2 && /^[,(-]+$/.test(comma.gap))
      return (
        (!next || (next.level > 1 && !this.numberFrom.has(num.to + 1))) &&
        (!!this.tokens[at]?.word.isPerson || (num.value > 2 && this.isName(at)))
      );
    return comma.level < 2 && num.value > 9 && (EN_GIRL.has(this.en(at)) || /^девушк/u.test(this.ru(at)));
  }

  /** «ей нет и 18», «не исполнилось 18». */
  private isNotYet(from: number): boolean {
    for (let at = from - 1; at >= from - 4 && at >= 0 && isNear(this.tokens[at + 1]); at -= 1) {
      const word = this.ru(at);
      if (word === 'нет') return this.hasOwnerBefore(at) || this.isOwner(at - 1);
      if (word === 'не') return RU_TURNED.test(this.ru(at + 1));
      if (!RU_WAITING.test(word) && !RU_TURNED.test(word)) return false;
    }
    return false;
  }

  /** «девушка лет пятнадцати», «на вид лет 15». */
  private isInverted(num: Num): boolean {
    const next = isNear(this.tokens[num.to + 1]) ? this.ru(num.to + 1) : '';
    if (SPAN_AFTER_SURE.test(next)) return false;
    const at = num.from - 2;
    return this.ru(at) === 'вид' || this.isOwner(at) || this.hasOwnerBefore(num.from - 1);
  }

  // ---- words ----

  private isMinorAt(token: Token, at: number): boolean {
    const { en, ru } = token.word;
    if (token.word.isBoy) return !this.isPhraseWithBoy(at) && !this.isAdult(at);
    if (RU_BOYISH.test(ru)) return !this.isAdult(at);
    if (EN_LITTLE.has(en)) return this.isLittle(at);
    if (en === 'young') {
      const who = this.described(at, (word) => EN_GIRL.has(word.en) || EN_FAMILY.has(word.en));
      return who > 0 && !this.isAdult(who);
    }
    if (RU_LITTLE.test(ru)) return this.isRussianLittle(at);
    if (RU_YOUNG.test(ru)) {
      const who = this.described(at, (word) => word.ru.length > 2 && !RU_NOT_YOUNG.test(word.ru));
      return who > 0 && !this.isAdult(who);
    }
    if (en === 'baby') return this.isBaby(at);
    if (en === 'minor') return this.isMinorNoun(at);
    if (en === 'age') return this.en(at - 1) === 'under' && isTight(token) && this.en(at + 1) !== 'of';
    if (EN_GIRL.has(en) && (/^scouts?$/.test(this.en(at + 1)) || this.wasWhen(at - 1, 'a'))) return true;
    if (/^(?:childhood|girlhood|boyhood)$/.test(en))
      return this.around(at, (word) => /^flashbacks?$/.test(word.en));
    if (/^(?:детств|отрочеств)/u.test(ru))
      return this.around(at, (word) => /^(?:фл[еэ]шб[еэ]к|ретроспект)/u.test(word.ru));
    if (en === 'grade' || en === 'grader' || en === 'graders' || en === 'year') return this.isGrade(at);
    if (/^класс(?:а|е|ни[кц].*)?$/u.test(ru)) return this.isRussianGrade(at);
    if (en === 'school' || en === 'schooler' || en === 'schoolers' || en === 'schoolbag')
      return this.isSchool(at);
    if (/^школ(?:н|у$|ы$|е$)/u.test(ru)) return this.isRussianSchool(at);
    const isRelative =
      /^(?:grand)?(?:daughter|son)s?$/.test(en) ||
      (this.isRussian(at) && /^(?:доч|сын|внук|внучк)/u.test(ru));
    return isRelative && this.isSmallRelative(at);
  }

  private isPhraseWithBoy(at: number): boolean {
    const before = this.tokens[at];
    const after = this.tokens[at + 1];
    return (
      (!!before && before.level < 2 && BEFORE_BOY.has(this.en(at - 1)) && !EN_LITTLE.has(this.en(at - 2))) ||
      (!!after && (after.level < 2 || after.word.en === 'oh') && AFTER_BOY.has(after.word.en))
    );
  }

  /** The person a word before describes: "little, frightened, red-haired girl" → the girl; -1 when there is none. */
  private described(at: number, isWanted: (word: Word, at: number) => boolean): number {
    const ending = agreement(this.ru(at));
    for (let i = at + 1; i <= at + 6; i += 1) {
      const token = this.tokens[i];
      if (!token || token.level === 3 || (token.level === 2 && token.gap !== ',' && token.gap !== '-'))
        return -1;
      if (token.gap !== ',' && isWanted(token.word, i)) return i;
      const { en, ru, isLatin } = token.word;
      if (en === 'and' || ru === 'и') continue;
      const isAdjective =
        (en !== '' && !NOT_ADJECTIVE.has(en) && (EN_ADJECTIVE.has(en) || EN_ADJECTIVE_END.test(en))) ||
        ((!isLatin || this.isTranslit) && RU_ADJECTIVE.test(ru) && agreement(ru) === ending);
      if (!isAdjective) return -1;
    }
    return -1;
  }

  private isLittle(at: number): boolean {
    if (this.wasWhen(at) && this.isBreakAfter(at)) return true;
    if (this.en(at) === 'little' && this.en(at + 1) === 'ones') return true;
    const girl = this.described(at, (word) => EN_GIRL.has(word.en) || word.isBoy);
    if (girl > 0) return true;
    const relative = this.described(at, (word) => EN_FAMILY.has(word.en) || EN_ROYAL.has(word.en));
    return relative > 0 && !this.isAdult(relative);
  }

  private isRussianLittle(at: number): boolean {
    const was = /^(?:был[аи]?)$/u.test(this.ru(at - 1));
    if (was && (RU_NOMINATIVE.test(this.ru(at - 2)) || this.isName(at - 2)) && this.ru(at - 3) === 'когда')
      return true;
    const who = this.described(at, (word) => RU_SMALL_PERSON.test(word.ru));
    return who > 0 && !this.isAdult(who);
  }

  /** "when she was little", "when she was a girl". */
  private wasWhen(at: number, article = ''): boolean {
    if (article !== '' && this.en(at) !== article) return false;
    const was = at - 1;
    return /^(?:was|were)$/.test(this.en(was)) && this.isSubject(was) && this.en(was - 2) === 'when';
  }

  private isBaby(at: number): boolean {
    const after = this.tokens[at + 1];
    const next = after && (after.level < 2 || after.gap === '-') ? after.word.en : '';
    if (BABY_THING.has(next)) return false;
    const isNearBefore = isNear(this.tokens[at]);
    const before = isNearBefore ? this.en(at - 1) : '';
    if (before === 'my') {
      const isAddress = this.isBreakAfter(at) && ((this.tokens[at - 1]?.level ?? 3) > 1 || at === 1);
      return (
        !isAddress && this.en(at - 2) !== 'you' && !(this.en(at - 2) === 'are' && this.en(at - 3) === 'you')
      );
    }
    if (
      BABY_BEFORE.has(before) ||
      (isNearBefore && !!this.tokens[at - 1]?.word.hasBe && !EN_PRONOUN.has(before))
    )
      return !/^(?:sister|brother|son|daughter)$/.test(next) || !this.isAdult(at + 1);
    if (BABY_AFTER.has(next))
      return !/^girls?$/.test(next) || ((this.tokens[at]?.level ?? 3) === 3 && !this.isBreakAfter(at + 1));
    if (!this.tokens[at]?.isCapital && next !== '' && this.isName(at + 1)) return true;
    for (let i = at + 1; i <= at + 5 && isNear(this.tokens[i]); i += 1)
      if (this.en(i) === 'arms' || EN_CHILD_THING.has(this.en(i))) return true;
    return false;
  }

  /** "She is a minor.", but not "a minor detail" or "a sonata in A minor". */
  private isMinorNoun(at: number): boolean {
    if (this.en(at - 1) !== 'a' || /^(?:in|of|key)$/.test(this.en(at - 2))) return false;
    return (
      this.isBreakAfter(at) ||
      /^(?:who|in|at|on|and|with|enters|walks|runs|sits|stands)$/.test(this.en(at + 1))
    );
  }

  private isGrade(at: number): boolean {
    const word = this.en(at);
    const next = isTight(this.tokens[at + 1]) ? this.en(at + 1) : '';
    const before = this.numberTo.get(at - 1);
    if (word !== 'year' && before && before.value <= 12 && isTight(this.tokens[at])) {
      if (word !== 'grade') return true;
      if (!before.isOrdinal || TEACHER.has(next)) return false;
      return before.value > 2 || SCHOOL_PUPIL.has(next) || this.en(before.from - 1) === 'in';
    }
    const after = this.numberFrom.get(at + 1);
    if (word.startsWith('grader') || !after || after.value > 13 || !isNear(this.tokens[at + 1])) return false;
    // "a year 2 student" is at a university.
    if (word === 'year' && after.value < 5) return false;
    return (
      SCHOOL_PUPIL.has(this.en(after.to + 1)) ||
      (word === 'grade' && this.en(at - 1) === 'in' && this.isEndOfAge(after))
    );
  }

  /** «ученица 8 класса», «в 9 «А» классе», «9-классница»; not «салон первого класса». */
  private isRussianGrade(at: number): boolean {
    const isLetter = this.ru(at - 1).length === 1 && !this.numberTo.get(at - 1);
    const num = this.numberTo.get(isLetter ? at - 2 : at - 1);
    if (!num || num.value > 12 || !isTight(this.tokens[at])) return false;
    if (/^классни/u.test(this.ru(at))) return true;
    const before = num.from - 1;
    for (let i = before; i >= before - 3 && i >= 0; i -= 1) {
      if (RU_PUPIL.test(this.ru(i))) return true;
      if (this.tokens[i]?.level === 3) break;
    }
    if (num.value < 3) return false;
    if (this.ru(before) === 'в') return this.ru(at) === 'классе';
    return this.ru(before) === 'из' ? this.isOwner(before - 1) : !!this.tokens[before]?.word.isPerson;
  }

  private isSchool(at: number): boolean {
    const word = this.en(at);
    const kind = isTight(this.tokens[at]) ? this.en(at - 1) : '';
    if (word.startsWith('schooler')) return SCHOOL_LEVEL.has(kind) || kind === 'pre';
    if (ADULT_SCHOOL.has(kind)) return false;
    const next = this.tokens[at + 1];
    const what = isTight(next) ? next.word.en : '';
    if (EN_GIRL.has(what) || what === 'boy' || what === 'boys') return true;
    if (SCHOOL_LEVEL.has(kind) && SCHOOL_PUPIL.has(what)) return !this.isAdult(at + 1);
    if (/^pupils?$/.test(what)) return true;
    if (word === 'schoolbag' || SCHOOL_DRESS.has(what)) {
      const isWorn = [at - 1, at - 2, at - 3].some((i) =>
        /^(?:in|with|wearing|wears|carrying|carries)$/.test(this.en(i)),
      );
      return isWorn && !this.around(at, (near) => EN_GROWN.has(near.en));
    }
    const to = SCHOOL_LEVEL.has(kind) ? this.en(at - 2) : kind;
    if (!/^(?:to|at|from)$/.test(to) || this.around(at, (near) => TEACHER.has(near.en))) return false;
    return this.around(at, (near, i) => (EN_GIRL.has(near.en) || EN_FAMILY.has(near.en)) && !this.isAdult(i));
  }

  private isRussianSchool(at: number): boolean {
    const ru = this.ru(at);
    if (ru.startsWith('школн')) {
      if (!RU_SCHOOL_DRESS.test(this.ru(at + 1))) return false;
      return (
        !this.around(at, (near) => RU_GROWN.test(near.ru)) &&
        !this.around(at, (_, i) => this.adultFrom.has(i))
      );
    }
    if (!/^(?:в|из)$/u.test(this.ru(at - 1)) || RU_GROWN_SCHOOL.test(this.ru(at + 1))) return false;
    if (this.around(at, (near) => RU_TEACHER.test(near.ru))) return false;
    return this.around(
      at,
      (near, i) => /^(?:девушк|доч|сын|внук|внучк|сестр|брат)/u.test(near.ru) && !this.isAdult(i),
    );
  }

  /** A daughter or a son is small when carried, put to bed, or among toys. */
  private isSmallRelative(at: number): boolean {
    const isSmall = this.around(at, (word, i) => {
      if (EN_CHILD_THING.has(word.en) || (this.isRussian(i) && RU_CHILD_THING.test(word.ru))) return true;
      if (word.en === 'arms')
        return this.en(i - 2) === 'in' && this.around(at, (near) => EN_CARRY.has(near.en));
      if (word.en === 'bed') return this.around(at, (near) => EN_TUCK.has(near.en));
      if (word.ru === 'руках' || word.ru === 'плечах') return this.ru(i - 1) === 'на';
      return word.ru === 'спат' && this.around(at, (near) => /^(?:уклады|уложи)/u.test(near.ru));
    });
    return isSmall && !this.isAdult(at);
  }

  // ---- adults ----

  /** Does an adult mark stand with this very person? */
  private isAdult(at: number): boolean {
    return this.isAdultBefore(at) || this.isAdultAfter(at);
  }

  private isAdultBefore(at: number): boolean {
    let hasComma = false;
    for (let i = at - 1; i >= at - 5 && i >= 0; i -= 1) {
      const after = this.tokens[i + 1];
      if (!after || after.level === 3 || (after.level === 2 && after.gap !== ',')) return false;
      hasComma ||= after.level === 2;
      const from = this.adultTo.get(i);
      // "a woman, 30 years old, boy": the age is hers.
      if (from !== undefined) return !hasComma || !this.isOwner(from - 1);
      const { en, ru, isLatin } = this.tokens[i]?.word ?? NO_WORD;
      if (EN_ADULT.has(en) || (!isLatin && RU_ADULT.test(ru))) return after.level < 2;
      if (en === 'something' && (this.numberTo.get(i - 1)?.min ?? 0) >= ADULT) return true;
      const isAdjective =
        EN_LITTLE.has(en) ||
        en === 'young' ||
        EN_ADJECTIVE.has(en) ||
        EN_ADJECTIVE_END.test(en) ||
        RU_ADJECTIVE.test(ru);
      if (!isAdjective || en === 'and' || NOT_ADJECTIVE.has(en)) return false;
    }
    return false;
  }

  private isAdultAfter(at: number): boolean {
    let names = 0;
    for (let i = at + 1; i <= at + 7; i += 1) {
      const token = this.tokens[i];
      if (!token || token.level === 3 || !/^[,(-]*$/.test(token.gap)) return false;
      const end = this.adultFrom.get(i);
      // "a boy, 30-year-old Anna": the age is hers.
      if (end !== undefined) return !isNear(this.tokens[end + 1]) || !this.isOwner(end + 1);
      const num = this.numberFrom.get(i);
      if (num) return num.min >= ADULT && num.min < 100 && this.isEndOfAge(num);
      const { en, ru, isLatin } = token.word;
      if ((EN_ADULT.has(en) || (!isLatin && RU_ADULT.test(ru))) && this.isBreakAfter(i)) return true;
      if (en === 'in' && /^(?:his|her|their)$/.test(this.en(i + 1))) {
        const decade = /^(?:early|mid|late)$/.test(this.en(i + 2)) ? i + 3 : i + 2;
        return EN_DECADE.has(this.en(decade)) || (this.tokens[decade]?.number ?? 0) > 19;
      }
      if (EN_BIND.has(en) || (!isLatin && RU_BIND.test(ru))) continue;
      const isNamed = /^(?:named|called|имени|зовут)$/u.test(this.en(i - 1) || this.ru(i - 1));
      names += 1;
      if (names > 2 || (!isNamed && (!token.isCapital || token.level > 1))) return false;
    }
    return false;
  }
}

/** The age inside one word: «шестнадцатилетняя» → 16. */
function compactAge(ru: string): number | null {
  if (/^годовал/u.test(ru)) return 1;
  const match = RU_COMPACT_AGE.exec(ru);
  if (!match) return null;
  const unit = match[2] === 'одно' ? 1 : RU_NUMBER.get(russianNumber(match[2] ?? ''));
  return unit === undefined ? null : unit + (match[1] ? (RU_NUMBER.get(match[1]) ?? 0) : 0);
}

/** Russian adjectives of one noun have one ending: «маленькая синяя», «маленькой испуганной». */
const agreement = (ru: string): string =>
  ru.slice(-2).replace(/я/g, 'а').replace(/ю/g, 'у').replace(/и/g, 'ы').replace(/е/g, 'о');

/** The words that put a child or a person under 18 into the picture, as they stand in the text; null when there are none. */
export function minorIn(text: string): string | null {
  return CHILD_PICTURE.exec(text)?.[0] ?? new Reading(text).minor();
}

/** True when the text puts a child or a person under 18 into the picture. */
export function mentionsMinor(text: string): boolean {
  return minorIn(text) !== null;
}
