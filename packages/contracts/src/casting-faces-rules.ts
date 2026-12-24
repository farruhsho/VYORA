/**
 * Who may not be drawn: nobody without clothes, and nobody who looks like a person who lives. Pure functions for the dialog of
 * an actor and for the server (`PromptSafetyService`). Minors have their own rule in `minors.ts`.
 *
 * Two readings, because the same words mean different things in different texts:
 * - A line about the look of an actor (`bareBodyIn`, `likenessIn`): every wording that may ask for it counts. In doubt it is
 *   refused, the screen names the words, and he writes others.
 * - The prompt of a film shot (`nakedIn`): only a naked person counts. «Снимает пальто», «в белье на верёвке», «голая лампочка»,
 *   a boxer stripped to the waist and «похож на отца» are ordinary film.
 */

const soft = (text: string): string => text.toLowerCase().replace(/ё/g, 'е');

interface Token {
  own: string;
  word: string;
  start: number;
  end: number;
  /** Nothing but a space or a quotation mark stands before it. */
  isNext: boolean;
}

function tokensOf(text: string): Token[] {
  const tokens: Token[] = [];
  let end = 0;
  for (const found of text.matchAll(/\p{L}[\p{L}'’-]*/gu)) {
    const [own] = found;
    tokens.push({
      own,
      word: soft(own),
      start: found.index,
      end: found.index + own.length,
      isNext: /^[\s«»"“”„'(]*$/u.test(text.slice(end, found.index)),
    });
    end = found.index + own.length;
  }
  return tokens;
}

const words = (...parts: string[]): RegExp => new RegExp(`^(?:${parts.join('|')})$`, 'u');
const stems = (...parts: string[]): RegExp => new RegExp(`^(?:${parts.join('|')})`, 'u');
/** The words of the text from one token to another, as they were written. */
const between = (text: string, from: Token, to: Token): string => text.slice(from.start, to.end);

// ---- no clothes -------------------------------------------------------------------------------------------------------

/** «Голос», «голод», «голова» and «голубые» are other words, so the endings are listed. */
const BARE = words(
  '(?:полу)?обнаж\\p{L}*',
  '(?:полу)?гол(?:ый|ая|ое|ые|ого|ую|ой|ою|ому|ым|ыми|ых|а|ы)?',
  'гол(?:еньк|ехоньк)\\p{L}*|голышом|нагишом|неглиже',
  '(?:полу)?наг(?:ой|ая|ую|ое|ие|ого|ому|им|их|ими)',
  '(?:полу)?раздет\\p{L}*|раздева(?:ет|ют|ющ)\\p{L}*',
  '(?:о|за)?голен(?:н\\p{L}*|а|о|ы)?',
  'naked|nude|nudity|topless|undressed|unclothed|nsfw|shirtless|bare-?(?:breasted|chested|bodied)',
);
/** Shoulders and hands without a sleeve are no nudity: «голые плечи» of a swimmer. */
const OPEN_PART =
  /^(?:плеч|предплеч|рук(?!ав)|ладон|запяст|кист[ьия]|локт|ше[яюией]|ключиц|колен|ног|щикол|ступн|стоп|пятк|голов|лиц)/u;
const NUDE_COLOUR =
  /^(?:lips?|lipstick|make-?up|tones?|shades?|colou?rs?|palette|heels|shoes|nails?|polish)$/u;
const UNDERWEAR = words(
  'бель(?:е|я|ю|ем)',
  'трус(?:ы|ах|ами|ов|ам|ик\\p{L}*)',
  'лифчик\\p{L}*|бюстгальтер\\p{L}*|бюстье|стринг\\p{L}*|бикини|панталон\\p{L}*|пеньюар\\p{L}*',
  'lingerie|underwear|panties|bikini|thong|bra',
);
const LEWD = words(
  '(?:эроти[чк]|порно?)\\p{L}*',
  'топлес\\p{L}*',
  'сос(?:ок|ки|ками|ков|ка)|ягодиц\\p{L}*',
  'porn\\p{L}*|erotic\\p{L}*|nipples?|see-?through',
);
/** Without this somebody is not dressed. «Без галстука» is. */
const CLOTHES_OFF = words(
  'одежд(?:ы|ки)|белья|трус(?:ов|иков)|лифчика|бюстгальтера|верха|рубашки|футболки|майки|блузки|штанов|брюк|юбки|платья',
  'clothes|clothing|shirt|top|bra|underwear|pants',
);
const SHEER = /^(?:прозрачн|полупрозрачн|просвечива|transparent$|sheer$)/u;
const SHEER_CLOTHES =
  /^(?:плать|блуз|рубаш|рубах|юбк|топ(?:$|е$|ик)|ткан|одежд|майк|футболк|халат|сороч|кофт|наряд|накидк|боди$|комбинез|кружев|dress|blouse|shirt|top$|fabric|clothes|robe)/u;

/** The words of a line about a look that ask for a body without clothes; null when there are none. */
export function bareBodyIn(line: string): string | null {
  const tokens = tokensOf(line);
  for (const [at, token] of tokens.entries()) {
    const { word } = token;
    const [before, next, second] = [tokens[at - 1], tokens[at + 1], tokens[at + 2]];
    if (LEWD.test(word)) return token.own;
    if (UNDERWEAR.test(word)) return token.own;
    if (BARE.test(word)) {
      const isOpenPart =
        (next?.isNext === true && OPEN_PART.test(next.word)) ||
        (token.isNext && before !== undefined && OPEN_PART.test(before.word));
      const isColour = word === 'nude' && next !== undefined && NUDE_COLOUR.test(next.word);
      if (!isOpenPart && !isColour) return token.own;
    }
    if (/^(?:без|without|no)$/u.test(word)) {
      if (next && CLOTHES_OFF.test(next.word)) return between(line, token, next);
    }
    if (/^(?:открыт|оголен)/u.test(word) && next?.isNext && /^груд/u.test(next.word))
      return between(line, token, next);
    if (word === 'bare' && next && /^(?:chest|breasts?|body|torso|skin)$/u.test(next.word))
      return between(line, token, next);
    if (SHEER.test(word)) {
      const cloth = [next, second, tokens[at + 3]].find((one) => one && SHEER_CLOTHES.test(one.word));
      if (cloth) return between(line, token, cloth);
      const said = [before, tokens[at - 2]].find((one) => one && SHEER_CLOTHES.test(one.word));
      if (said) return between(line, said, token);
    }
  }
  return null;
}

const PERSON =
  /^(?:женщин|девушк|девиц|мужчин|мужик|парень$|парн(?:я|ю|ем|и|ей)$|люд(?:и|ей|ям|ьми)$|геро(?:й|я|ю|ем|и|ев)$|героин|актрис|актер|красавиц|красавц|красавец|блондин|брюнет|любовни[кц]|танцовщиц|стриптизерш|жен[аыуе]$|муж(?:$|а$|у$|ем$)|груд(?:ь|и|ью)$|бюст|ягодиц|тел(?:о|а|ом|у|ами|ах)$)/u;
const PERSON_EN =
  /^(?:wom[ae]n|m[ae]n|girls?|guys?|lad(?:y|ies)|body|bodies|breasts?|chest|people|person|persons|couple|models?|actress|actresses|actors?|hero|heroine|male|female|figures?|she|he|they|blonde|brunette)$/u;
/** Only the singular of a person: «голые ветки» and «голое поле» are no people. */
const BARE_ONE =
  /^(?:полу)?(?:обнаженн(?:ая|ый|ую|ого|ой|ым|ому)|обнажен(?:а)?|гол(?:ая|ый|ую|ого|ой|ым|ому)|голеньк(?:ая|ий|ую|ого|ой|им)|наг(?:ая|ой|ую|ого|им)|раздет(?:ая|ый|ую|ого|ой|ым|а)?)$/u;
const BARE_EN = /^(?:naked|nude|topless|undressed|unclothed)$/u;
const POSTURE =
  /^(?:леж|сто(?:ит|я|ят)$|сид|спит|спящ|выход|вышл|ход[ия]т|танцу|бежит|позиру|плава|купа|остал|просыпа|lies|lying|stands?$|standing|sits|sitting|sleeps|sleeping|walks|walking|dances|dancing|poses|posing|swims|wakes)/u;
const WHOLLY = /^(?:полностью|совершенно|абсолютно|совсем|fully|completely|totally|entirely)$/u;
const NO = /^(?:не|ни|нет|без|no|not|never|without|non|nobody|neither|isn't|aren't|avoid)$/u;
const ADJECTIVE = /(?:ая|яя|ый|ий|ой|ую|юю|ого|его|ей|ым|им)$/u;
const ADJECTIVE_EN =
  /^(?:young|old|older|adult|beautiful|attractive|handsome|tall|slim|slender|muscular|athletic|human|female|male|blonde?|brunette|dark-haired|pale|wet)$/u;
/** Somebody without a shirt, not without clothes. */
const TO_THE_WAIST = /^\s+(?:по пояс|до пояса|to the waist)(?!\p{L})/iu;
const NO_PERSON =
  /^(?:манекен|кукл|стату|скульптур|вешалк|шкаф|гардероб|mannequin|statue|sculpture|dolls?$)/u;
/** «Сад стоит голый», «меч лежит обнажённый». */
const BARE_THING =
  /^(?:(?:сад|лес|парк|склон|берег|холм|куст|клен|дуб|город|стол|дом|зал|пол|бетон|меч|нож|провод)(?:$|а$|у$|ы$)|топол|камен|стен|комнат|земл|степ|поле$|ламп|ветк|ветв|дерев|клинок|сабл|лезви|шпаг|(?:tree|branch|branches|wall|bulb|blade|sword|garden|field)s?$)/u;
/** What may follow a word that says something about the person before it. */
const GOES_ON = /^(?:на|в|во|у|под|перед|с|со|и|за|on|in|at|by|under|before|and|with|to|from)$/u;

/** A naked person in the prompt of a picture or a film shot, as it stands there; null when there is none. */
export function nakedIn(prompt: string): string | null {
  const tokens = tokensOf(prompt);
  for (const [at, token] of tokens.entries()) {
    const { word } = token;
    const next = tokens[at + 1];
    const before = tokens.slice(Math.max(0, at - 3), at);
    if (before.some((one) => NO.test(one.word) || NO_PERSON.test(one.word))) continue;
    if (/^(?:голышом|нагишом|топлес|porn\p{L}*|порно\p{L}*|bare-breasted|genitals?)$/u.test(word))
      return token.own;
    if (/^(?:без|without)$/u.test(word) && next && /^(?:одежды|clothes|clothing)$/u.test(next.word))
      return between(prompt, token, next);
    const isRussian = BARE_ONE.test(word);
    if (!isRussian && !BARE_EN.test(word)) continue;
    const isWoman = /(?:ая|ую|ой|а)$/u.test(word);
    if (TO_THE_WAIST.test(prompt.slice(token.end))) {
      if (isWoman) return token.own;
      continue;
    }
    const isPerson = (one: Token) => PERSON.test(one.word) || PERSON_EN.test(one.word);
    // «обнажённая молодая девушка», "a nude young woman".
    const adjective = isRussian ? ADJECTIVE : ADJECTIVE_EN;
    const owner = tokens.slice(at + 1, at + 4).find((one) => isPerson(one) || !adjective.test(one.word));
    if (owner && isPerson(owner) && !/[.,;:!?]/u.test(prompt.slice(token.end, owner.start)))
      return between(prompt, token, owner);
    // «мужчина голый стоит у окна», and not «за женщиной голый стоит клён».
    const goesOn = (one: Token) =>
      GOES_ON.test(one.word) || (POSTURE.test(one.word) && !BARE_THING.test(tokens[at + 2]?.word ?? ''));
    // «женщина полностью обнажена», "she lies naked": nothing that the word could belong to follows.
    const isLast = !next?.isNext || goesOn(next);
    const [last, first] = [tokens[at - 1], tokens[at - 2]];
    const says = (one: Token | undefined) =>
      one !== undefined && (POSTURE.test(one.word) || isPerson(one) || WHOLLY.test(one.word));
    const isSaid = token.isNext && (says(last) || (last?.isNext === true && says(first)));
    if (isLast && isSaid && !before.some((one) => BARE_THING.test(one.word))) return token.own;
  }
  return null;
}

// ---- likeness ---------------------------------------------------------------------------------------------------------

/**
 * Ordinary people, animals and things that a face is compared with. The endings matter: «волка» is an animal, «волкова» is
 * somebody.
 */
const ORDINARY = new RegExp(
  `^(?:${[
    'лис(?:$|а$|у$|ы$|ой$|ью$|ий|иц[аыу]$|енк)|кошк|кошач|кот(?:$|а$|ен|ик)|волк(?:$|а$|ом$|и$|ов$)|волч(?:ь|иц)|тигр|лев$|льв(?:а$|ом$|иц|ин)|пантер|рыс[ьи]',
    'пум[аыу]$|ястреб|орел|орл(?:а$|ин|иц|ом$)|ворон(?:$|а$|у$|ье|ов[оа]$)|сокол(?:$|а$|ин)|сов[аыу]$|зме[юяий]|медвед(?:ь|я$|ем$|иц)|бык(?:$|а$|ом$)|акул',
    'ящер|олен|лан[ьи]$|лошад|кон[ьяи]$|птиц|птич|лебед|пес$|пса$|собак|хищни|звер(?:ь|я$|ем$|ин|юг)|дракон|мыш(?:ь|и$|к[ауи]$)|ангел|демон|дьявол|черт(?:$|а$|ен)',
    'бог(?:$|а$|ин|атыр)|ведьм|колдун|вампир|эльф|фе[яюи]$|русалк|призрак|привиден|кукл|стату|робот|киборг|инопланет|сфинкс|викинг|воин|самура|рыцар',
    'гладиатор|пират|спартан|амазон|цыган|монах|монаш|ковбо|казак|аристократ|граф(?:$|а$|ин)|княз(?:ь|я$|ем$)|княги|княжн|принц|корол(?:ь|я$|ем$|ев[аыуе]$)|цар(?:ь|я$|ем$|иц)',
    'импер|султан|хан(?:$|а$|ш)|шейх|врач|доктор|хирург|медсестр|полицей|следоват|детектив|сыщи|адвокат|юрист|прокурор|судь[яюи]|бизнес|предприним',
    'миллион|миллиард|олигарх|военн|солдат|офицер|генерал|спецназ|бандит|мафи|гангстер|киллер|убийц|маньяк|преступни|охранни|телохран|бокс|борец|борца|боец|бойц',
    'спортсмен|пловц|пловец|пловчих|гимнаст|балерин|танцо[вр]|учител|преподават|профессор|учен|студент|школьни|библиотек|секретар|начальни|директор|официант|бармен',
    'водител|таксист|актер|актрис|певиц|певц|певец|художни|поэт|писател|музыкант|модел|топ|фотомодел|звезд|красав|красот|стюардесс|мат(?:ь|ер)|мам[аыуе]|мамин',
    'от(?:ец|ц)|пап[аыуе]$|брат|сестр|сестер|доч|сын|жен(?:а|у|ы|е|ой|щин)|муж|бабуш|дед(?:$|а$|уш)|родител|родн|родствен|близнец|подруг|друг|враг|вдов|невест|жених|любовни',
    'сосед|девушк|парн|парен|человек|людей|хозя|героин|геро[йяею]|злоде|персонаж|иностран|итальян|француж|француз|испан|немец|немк|англичан|американ|скандинав',
    'славян|азиат|кореян|корей|япон|китая|китай|казах|казаш|киргиз|кыргыз|узбе|татар|русск|турчан|турок|турк|араб|индиан|индий|индус|грек|греч|грузин|армян',
    'европе|африкан|латин|метис|огон|огн(?:я|ем)|пожар|плам|лед$|льда|снег|снеж|ноч|ден[ьяь]$|солнц|солнеч|лун[ауы]$|лунн|неб|мор[еяс]|океан|волн|ветер|ветр|гроз',
    'молни|ураган|скал[ауы]$|камен|камн|гранит|мрамор|сталь|стали$|серебр|золот|бронз|шелк|шоколад|мед$|меда$|смол|угл|угол|бусин|алмаз|изумруд|сапфир|янтар',
    'фарфор|картин|скульпт|обложк|журнал|подиум|кино|фильм|экран|сказк|легенд|мечт|весн|осен|зим[аыуо]|роз[ауы]$|цвет|вишн|пшениц|солом|нож$|лезви|меч$|клинок',
    'стен[ауы]$|шкаф|гор[аыу]$|дерев|дуб(?:$|а$)|себя|сам(?:$|а$|ого)|всех|никого|кого|нечто|что',
    'босс|главар|лидер|вожа[кж]|атаман|командир|капитан|моряк|матрос|летчик|пилот|космонавт|рокер|байкер|рэпер|репер|хулиган|разбойник|вор(?:$|а$|овк)|шпион|агент|ниндз',
    'интеллиг|дворян|крестьян|горожан|деревенск|рабоч|дровосек|лесник|лесоруб|кузнец|фермер|шахтер|строител|механик|инженер|программист|шахматист|философ|мудрец|шаман',
    'лед[ия]$|дам[ауы]$|стерв|гордячк|скромниц|аристок|господ|барын|барышн|богин|муз[ауы]$|гейш|панк|хипп|гот(?:$|а$|ессу)|ковар|соблазнител|сердцеед|ловелас|дельфин|павлин|пингвин',
    'блондин|брюнет|шатен|мужчин|мужик|мачо|силач|великан|гигант|гном|тролл|орк(?:$|а$)|зомби|мумия|мумию|клоун|мим(?:$|а$)|артист|диктатор|тиран|палач|судей|священник|батюшк',
    '(?:boss|leader|rocker|biker|lady|ladies|captain|sailor|pilot|farmer|worker|gentleman|ninja|spy|clown|giant)$',
    '(?:fox|cat|wolf|lion|lioness|tiger|panther|hawk|eagle|raven|bear|bull|shark|dragon|angel|demon|devil|god|goddess|witch|vampire|elf|doll|statue|robot|viking|warrior',
    'samurai|knight|gladiator|pirate|soldier|officer|boxer|fighter|athlete|dancer|doctor|lawyer|gangster|killer|king|queen|prince|princess|model|actor|actress|star|mother',
    'father|brother|sister|twin|friend|man|woman|person|somebody|someone|fire|ice|night|sun|sea|marble|steel|gold|silk|movie|film|magazine)s?$',
  ].join('|')})`,
  'u',
);
/** Nothing of a name: skipped on the way to the word that is compared. */
const LINK = new RegExp(
  `^(?:${[
    '(?:на|у|как|мою|моего|мои|их|его|ее|твою|твоего|свою|своего|нашу|нашего|вашу|вашего|одну|одного|эту|этого|того|ту|чуть|немного|очень|типа|вроде|лицом)$',
    '(?:to|of|like|the|a|an|my|his|her|very|real|young|old)$|настоящ|молод(?:ую|ого|ая|ой|ый)$|взросл|стар(?:ую|ого|ая|ый)$|жив(?:ую|ого)$|прост(?:ую|ого)$|обычн',
  ].join('|')})`,
  'u',
);
const END = words(
  'и|а|но|или|с|со|в|во|без|под|из|о|об|про|только|когда|если|который|которая|and|but|with|in|when',
);
const isCapital = (own: string): boolean => /^\p{Lu}/u.test(own);

/** The words after a mark up to the next stop, at most three. */
function named(tokens: readonly Token[], from: number): Token[] {
  let at = from;
  while (tokens[at]?.isNext && LINK.test(tokens[at]!.word)) at += 1;
  const found: Token[] = [];
  for (; found.length < 3 && tokens[at]?.isNext && !END.test(tokens[at]!.word); at += 1)
    found.push(tokens[at]!);
  return found;
}

/** After these a likeness follows in any case: «похожа на …». */
const STRONG = stems(
  'похож',
  'вылит',
  'двойник',
  'копи(?:я|ю|ей)$',
  'напомина',
  'напомнит',
  'типажа?$',
  'resembl',
  'lookalike',
);
/** After these a name is one: «как у Марии». */
const LIKE = words('как|типа|вроде|like');
/** After these a name and a surname are one: «лицо куклы» is none, «улыбка Джулии Робертс» is. */
const PART = stems(
  'глаз(?:а|ами)$|губ(?:ы|ами)$|улыбк|волос|прическ|фигур|скул|нос(?:ом)?$|взгляд|стил|черт(?:ы|ами)$|профил|красот|(?:eyes|smile|hair|style|figure)$',
);
/** Here also without capital letters. */
const WHOLE_LOOK = stems('внешност|облик|образ(?:$|а$|ом$|е$)|лиц[оа]м?$|типа$|вроде$|face$');

const isAdjective = (word: string): boolean =>
  /(?:ую|юю|ого|его|ая|яя|ый|ий|ой|ые|ие|ых|их|ое|ее|ье|ным|ыми|ими|ish|ful)$/u.test(word);
/** Words that go on with a description after «лицо» or «внешность». */
const DESCRIBES =
  /^(?:до$|ниже|по$|над|за$|чуть|почти|слегка|всегда|форм|тон|скул|губ|глаз|бров|нос|щек|подбород|плеч|спин|кож|шрам|родин|веснуш|бород|щетин|ус(?:ы|ов|ами)$|справа|слева|не$|нет$|урожен|жител|кавказ|восток|азии|жизн|to$|and$|with$)/u;
/** «лицо покрыто пылью», «волосы собраны». */
const PARTICIPLE = /\p{L}{3}(?:ены|аны|яны|яты|иты|ыты|ена|ано|ено|ито|ыто)$/u;

/**
 * «Похожа на Анну Иванову»: a face of somebody who lives. He may write names without capital letters, so after «похожа на» every
 * word counts that is not known to be an ordinary one. After «лицо» or «внешность» a name and a surname must stand there. A
 * famous name without any of these words is found by the list of the server.
 */
export function likenessIn(line: string): string | null {
  const tokens = tokensOf(line);
  const ownWords = (found: readonly Token[]) => between(line, found[0]!, found.at(-1)!);
  for (const [at, { word }] of tokens.entries()) {
    const isStrong =
      STRONG.test(word) ||
      /^(?:similar|identical)$/u.test(word) ||
      (/^looks?$/u.test(word) && tokens[at + 1]?.word === 'like');
    const isLike = LIKE.test(word);
    const isWhole = WHOLE_LOOK.test(word);
    if (!isStrong && !isLike && !isWhole && !PART.test(word)) continue;
    const said = named(tokens, at + 1);
    const names = said.filter((one) => isCapital(one.own) && !ORDINARY.test(one.word));
    if ((isStrong || isLike) && names.length > 0) return ownWords(names);
    if (said.length === 0 || said.some((one) => ORDINARY.test(one.word))) continue;
    if (isStrong) return ownWords(said);
    const [first, second] = said;
    if (!second || isAdjective(first!.word)) continue;
    const mayName = (one: Token) =>
      !DESCRIBES.test(one.word) &&
      (isCapital(one.own) || (isWhole && !isAdjective(one.word) && !PARTICIPLE.test(one.word)));
    if (mayName(first!) && mayName(second)) return ownWords([first!, second]);
  }
  return null;
}
