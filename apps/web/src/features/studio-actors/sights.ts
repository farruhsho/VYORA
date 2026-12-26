/**
 * What one sentence says about the people whom it names: the picture shows them, only a voice or a photograph does, or they
 * are somewhere else. The rules are about the language and know no hero. Where a sentence leaves a doubt, they say so.
 */
import type { Mention } from './names';

/**
 * `out`: the text says that the frame does not show the person. `heard`: there is a voice, which alone shows nobody, and
 * `remote` when it comes out of a phone. `likeness`: a photograph or a screen shows the person.
 */
export type Sight = 'seen' | 'heard' | 'remote' | 'out' | 'likeness' | 'unsure';

/**
 * `acts`: does something, or something is done to the person. `leans`: only somebody without a name looks at the person,
 * «Смотрит на Ингу». `alone`: nobody else is there. `moves`: comes, goes or turns to somebody. `dials`: makes a call.
 * `silent`: does not answer. `before`: did it before the shot begins.
 */
export type Trait = 'acts' | 'leans' | 'alone' | 'moves' | 'dials' | 'silent' | 'before';

export interface Statement<A> {
  /** «Инга и Глеб»: one statement about both. */
  mentions: Mention<A>[];
  sight: Sight;
  is: ReadonlySet<Trait>;
  end: number;
}

const words = (list: string): string => `(?<!\\p{L})(?:${list})(?!\\p{L})`;
export const has = (list: string): RegExp => new RegExp(words(list), 'iu');
const endsWith = (list: string): RegExp => new RegExp(`${words(list)}\\s*$`, 'iu');
const startsWith = (list: string): RegExp => new RegExp(`^\\s+${words(list)}`, 'iu');

// ---- Words ------------------------------------------------------------------

export const BODY =
  /^(?:рук[аиуе]?|рукой|ладон|пал(?:ец|ьц)|кулак|запяст|лок[от]т|предплеч|плеч|ключиц|лиц|щек|лоб|лба|лбу|бров|глаз|взгляд|взор|губ|рот$|рта$|рту$|подбород|ше[яеию]|затыл|волос|голов|спин|груд[ьи]|живот|бедр|ног|колен|ступн|нос$|ух[оа]|уш|вис[ко]|профил|силуэт|фигур|тел[оа]|рукав|улыбк|слез|hands?|palms?|fingers?|thumbs?|fists?|wrists?|(?:fore)?arms?|elbows?|shoulders?|face|cheeks?|forehead|(?:eye)?brows?|eyes?|gaze|lips?|mouth|chin|jaw|neck|hair|head|back|chest|legs?|knees?|foot(?!step)|feet|silhouette|figure|body|sleeves?|smile|tears?)/iu;
const PREPOSITIONS =
  'у|к|ко|на|с|со|от|за|перед|над|под|возле|около|мимо|вокруг|против|напротив|для|из|из-за|до|между|позади|сзади|через|в|at|to|with|in|on|by|near|behind|beside';
const HAS_PREPOSITION = has(PREPOSITIONS);
const BEHIND_PREPOSITION = endsWith(PREPOSITIONS);

const NOW = '(?:[аеуюя]ет|(?:[дзсьм]|\\p{L}{2}н|бер|зов|рв)ет|ит|[жшчщ]ат|ят|[ую]т)(?:ся)?';
const PAST = '[аеиуя]л(?:[аи]|ся|[аи]сь)?';
/** «Обнимает Глеба» shows him, «комната Глеба» does not have to. */
const VERB = new RegExp(`(?:${NOW}|${PAST}|с[ья]|[ая]я|[аеиу]в)$`, 'u');
const FINITE = new RegExp(`(?:${NOW}|${PAST})$`, 'u');
const IS_NOW = new RegExp(`${NOW}$`, 'u');
const NOT_VERB =
  /^(?:(?:журнал|бокал|кинжал|материал|зал|вокзал|сигнал|канал|финал|скандал|подвал|терминал|персонал|генерал|стул)[ауеы]?|могила|сила|игла|пила|акула|кабинет|интернет|планет|монет|предмет|визит|магнит|маршрут|кредит|щит|кит|гранит|аппетит|солдат|халат|плакат|автомат|аромат|закат|брат)$/u;

/** A thing that speaks of a person who does not have to be there. */
const OF = '\\s+(?:(?:от|of|from|с|со|with)\\s+)?$';
const TRACE_OF = new RegExp(
  words(
    'им(?:я|ени)|письм\\p{L}*|записк\\p{L}*|сообщени\\p{L}*|звон(?:ок|к)\\p{L}*|номер\\p{L}*|разговор\\p{L}*|встреч\\p{L}*|names?|letters?|notes?|messages?|calls?|texts?|numbers?|rooms?|conversation|meeting|footsteps',
  ) + OF,
  'iu',
);
const LIKENESS_OF = new RegExp(
  words('фото\\p{L}*|портрет\\p{L}*|сним\\p{L}*|photo\\p{L}*|pictures?|portraits?') + '\\s+(?:of\\s+)?$',
  'iu',
);
const ABSENT = endsWith(
  'о|об|обо|про|без|вместо|ради|не|about|without|instead of|not|(?<!(?:вид|смотр|замеч)\\p{L}*,?\\s+)как(?: у)?',
);
/** Behind these verbs stands somebody who is somewhere else. */
const APART = has(
  '(?:по)?звон\\p{L}*|(?:на)?пиш\\p{L}*|вспомина\\p{L}*|вспомн\\p{L}*|помн\\p{L}*|дума\\p{L}*|мечта\\p{L}*|жд\\p{L}*|ищ\\p{L}*|(?:по)?зов[её]т|набира\\p{L}*|представля\\p{L}*|слыш\\p{L}*|call(?:s|ed|ing)?|phon(?:es|ed|ing)|dial\\p{L}*|text(?:s|ed|ing)|writ(?:es|ing)|remember\\p{L}*|think\\p{L}*|dream\\p{L}*|wait\\p{L}*|miss(?:es|ed|ing)|search\\p{L}*|hears?',
);
export const ON_THE_PHONE = has('по телефону|по рации|on the phone|over the radio|by phone');
const PHONE = has(
  'трубк\\p{L}*|телефон\\p{L}*|динамик\\p{L}*|наушник\\p{L}*|phone|receiver|speaker|headphones|earbuds?',
);
const LISTENS = has('(?:при|вы|по)?слуша\\p{L}*|listen\\p{L}*');
/** «Дверь за Романом закрывается», "It is from Roman", «мы смотрим глазами Инги». */
const NOT_HERE = endsWith(
  "двер\\p{L}*\\s+за|(?:door|gate)\\s+(?:closes?|shuts?|slams?)\\s+behind|(?:это|пришло|приходит|it is|it['’]s|comes)\\s+(?:от|from)|(?:смотри[мт]|види[мт])\\s+глазами|through",
);
const EYES_OF = has(
  '(?:смотри[мт]|види[мт])\\s+(?:е[её]|его|их)\\s+глазами|through\\s+(?:her|his)\\s+eyes|(?:her|his)\\s+point\\s+of\\s+view',
);

const VOICE = '(?:голос|шепот|шёпот|крик|смех|voices?|whisper|scream|laughter)\\p{L}*';
const VOICE_BEFORE = new RegExp(`${words(VOICE)}\\s+(?:of\\s+)?$`, 'iu');
const VOICE_BEHIND = new RegExp(`^['’]s?\\s+(?:\\p{L}+\\s+){0,2}${words(VOICE)}`, 'iu');
/** «С лица Глеба», «за его спиной»: a direction or a place. The body that does something has no preposition. */
const TOWARDS = new RegExp(
  `${words(`${PREPOSITIONS}|into|from|over`)}\\s+(?:\\p{L}+(?:[оыи][йхм]|[ую]ю|ое|ее|[ое]го|[ыи]е|[её]|их)\\s+){0,2}(?:\\p{L}+\\s*)?$`,
  'iu',
);
const POSSESSIVE = /^['’]s?\s+((?:[\p{L}-]+\s+){0,3}[\p{L}-]+)/u;

// ---- What somebody does -----------------------------------------------------

/** Gone, dead or not come: what the text tells about somebody who is somewhere else. */
const GONE = has(
  "не\\s+(?:при(?:ш|д|ех|ез|хо)|верн|возвра|яви|появ)\\p{L}*(?!\\s+в\\s+себя)|уш(?:[её]л|л[аи])(?!\\s+(?:под|в\\s+(?:тень|себя)|впер[её]д))|уех\\p{L}+|улете\\p{L}+|погиб(?:л[аи])?|умер(?:л[аи])?|исчез(?:л[аи])?|пропа(?:л|л[аи])|сбежа\\p{L}+|м[её]ртв[аы]?|опаздыва\\p{L}+|опозда\\p{L}+|задержива\\p{L}+|(?:is|are|was|has|have)\\s+(?:\\p{L}+\\s+)?(?:gone|dead|missing|late|away|absent|died)|(?:has|have)\\s+left|left(?=\\s*(?:[.!…]|$))|never\\s+(?:came|comes|show(?:s|ed)|return(?:s|ed))|(?:did|does|has|is)(?:\\s+not|n['’]t)\\s+(?:com(?:e|ing)|show|arrive[d]?|return(?:ed)?|here|there)|died|vanished|disappeared",
);
const CALLS_BEFORE = endsWith('(?:по)?звон(?:ит|ят)|пишет');
/** Whom he calls, nobody says: so it is the call that the hero of the shot gets. */
const CALLS_BEHIND = /^\s+(?:звон(?:ит|ят)|пишет|is\s+calling|calls)\s*[.!…]*\s*$/iu;
const DIALS = has(
  'набира\\p{L}*|(?:по|пере)?звон\\p{L}*|гудк\\p{L}*|трубк\\p{L}*|(?:телефон|смартфон)\\p{L}*\\s+к\\s+уху|dial\\p{L}*|redial\\p{L}*|calls?|calling|phone\\s+to\\s+(?:her|his)\\s+ear',
);
const SILENT = has(
  "не\\s+(?:отвеча|бер[её]|подход|снима|перезванив)\\p{L}*|(?:does|will|is|has)(?:\\s+not|n['’]t)\\s+(?:answer|pick|repl|respond)\\p{L}*|won['’]t\\s+(?:answer|pick|reply)|never\\s+(?:answers?|answered|picks?|picked)",
);
const MOVES = has(
  '(?:в|вы|под|по|при|у|за|пере)?(?:ход[ия]т|бега[ею]т|ид[её]т|идут)|врыва[ею]тся|появля\\p{L}+|подса\\p{L}+|возвраща\\p{L}+|приближа\\p{L}+|подкрад\\p{L}+|стучит\\p{L}*|(?:enter|come|walk|step|leave|appear|approache|return|run|rushe|sneak|knock)s|не[её]|ней|него|нему|ним|е[её]|его|ей|ему|her|him',
);
/** «Одна Инга» and «Инга одна», not «одна за другой» and not «одна рука». */
const ALONE = new RegExp(
  `^\\s+(?:\\p{L}+\\s+){0,3}?(?:один|одна|одни|alone|by\\s+(?:her|him)self)(?=\\s*(?:[.,;!…—–]|$)|\\s+(?!за\\s+друг)(?:в|во|на|у|за|под|перед|среди|посреди|сид|сто|ид|леж|оста|in|at|on|by|near|behind|under)\\p{L}*(?!\\p{L}))`,
  'iu',
);
/** «Тимура ведут», «Глеба вталкивают»: it happens to him before our eyes. */
const DONE_TO =
  /^\s+(?:(?:не|уже|снова|опять|грубо|молча|быстро|\p{L}+о)\s+)?(?!(?:ждут|ищут|зовут|помнят|любят|знают|хватятся)(?!\p{L}))\p{L}+(?:[ую]т|[ая]т)(?!\p{L})/iu;
/** The camera looks at somebody, so somebody is in its picture. */
const CAMERA = has(
  'камер\\p{L}*|план\\p{L}*|крупно|ракурс\\p{L}*|фокус\\p{L}*|кадр\\p{L}*|camera|shots?|close(?:-?up)?|frames?|focus(?:es)?|insert',
);

// ---- Marks ------------------------------------------------------------------

const MEDIA_ON =
  'фото|фотографи[ия]|фотокарточк[еи]|снимк[еа]х?|портрет[еа]х?|экран[еа]х?|афиш[еа]х?|плакат[еа]х?|диспле[ея]х?|монитор[еа]х?|телевизор[еа]х?|видео(?:записи)?|записи|обложк[еа]х?';
const MEDIA_EN =
  'photo(?:graph)?s?|portraits?|posters?|screens?|displays?|monitors?|tv|television|video|footage';
const ON_MEDIA = `(?:на|в)\\s+(?:\\p{L}+\\s+){0,2}?(?:${MEDIA_ON})|по\\s+телевизору|(?:in|on)\\s+(?:the|an?|her|his|their)\\s+(?:\\p{L}+\\s+){0,3}?(?:${MEDIA_EN})`;

/** Marks beside a name. They speak of the person next to them. */
const MARKS: readonly { mark: RegExp; sight: Sight; needs?: RegExp; notActing?: true }[] = [
  {
    mark: /за\s+кадром|закадр\p{L}*|вне\s+кадра|(?:выше|ниже)\s+кадра|за\s+(?:\p{L}+\s+)?краем\s+кадра|не\s+в\s+кадре|не\s+видн[оаы]?(?!\p{L})|(?:в\s+кадре\s+)?(?<!\p{L})нет(?:\s+в\s+кадре)?(?!\p{L})|off[- ]?(?:screen|camera)|(?:just\s+)?(?:outside\s+(?:of\s+)?|above\s+|below\s+)the\s+frame|not\s+(?:visible|in\s+(?:the\s+)?(?:frame|shot|picture))|unseen/giu,
    sight: 'out',
  },
  // «Смотрит на Глеба, вправо за кадр»: he is out there. «Глеб уходит за кадр»: he was in the picture.
  { mark: /за\s+кадр(?!\p{L})|out\s+of\s+(?:the\s+)?(?:frame|shot)/giu, sight: 'out', notActing: true },
  {
    mark: /(?:в|из)\s+(?:трубк[еи]|динамик[еа]|телефон[еа]|смартфон[еа])|(?:по|на)\s+громкой\s+связи|(?:from|through|over|in)\s+the\s+(?:\p{L}+\s+)?(?:phone|receiver|speaker)/giu,
    sight: 'remote',
    needs:
      /голос|говор|отвеч|шепч|крич|звуч|молч|слыш|слуша|voice|speak|say|answer|whisper|shout|talk|silent|hear|listen/iu,
  },
  {
    mark: /слыш(?:ен|на|ны)(?!\p{L})|слышно\s+как|(?:is|are|can\s+be)\s+(?:only\s+)?heard/giu,
    sight: 'heard',
  },
  { mark: new RegExp(words(ON_MEDIA), 'giu'), sight: 'likeness' },
];
/** Between a name and a mark: then the mark is about somebody or something else. */
const OTHER = has(
  '(?:по)?смотр\\p{L}*|(?:вз|по)?гля\\p{L}*|(?:у)?слыш(?:ит|ат|ала?|али|а)|(?:при)?слуша\\p{L}*|вид\\p{L}+|(?:раз)?гляд\\p{L}*|\\p{L}+-то|голос\\p{L}*|look\\p{L}*|gaz\\p{L}*|star(?:es|ing)|watch\\p{L}*|hear\\p{L}*|listen\\p{L}*|some(?:one|body)|voice|замеча\\p{L}*|чита\\p{L}*|узна\\p{L}*|нажима\\p{L}*|листа\\p{L}*|набира\\p{L}*|печата\\p{L}*|sees?|reads?|notices?|types?|taps?|scrolls?',
);
/** In front of a screen, not on it. */
const READS = startsWith(
  '(?:\\p{L}+\\s+)?(?:видит|замеча\\p{L}+|чита\\p{L}+|узна[её]т|нажима\\p{L}+|листа\\p{L}+|набира\\p{L}+|печата\\p{L}+|sees|reads|notices|recognizes|types|taps|scrolls)',
);
/** What may stand beside a mark in a clause that is only about the place: «он за правым краем кадра». */
const PLACE = new RegExp(
  words(
    'голос|voice|сам[аи]?|он[аи]?|его|е[её]|их|нигде|больше|здесь|тут|уже|котор\\p{L}+|всё|ещё|сто\\p{L}+|остаётся|где-то|рядом|слева|справа|вправо|влево|he|she|they|him|her|who|is|are|stays?|still|somewhere|on|the|left|right|to|just',
  ),
  'giu',
);

/**
 * Words after which the rest of the sentence is about another place or time. A person who stands behind a new comma and does
 * something there is back in the shot, «На экране — Глеб, Инга сбрасывает», unless the words speak of all that follows.
 */
const ELSEWHERE: readonly { opens: RegExp; sight: Sight; isWhole?: true }[] = [
  { opens: new RegExp(words(ON_MEDIA), 'giu'), sight: 'likeness' },
  {
    opens: new RegExp(
      `${words('фото|фотографи[яию]|фотокарточк[ау]|сним(?:ок|ки)|портрет|экран|афиша|плакат|телевизор|монитор|видео|запись')}(?:\\s+[\\p{L}]+){0,3}?\\s*(?::|[—–]|,?\\s*(?:на|в)\\s+котор\\p{L}+|,\\s*где|показыва\\p{L}+)`,
      'giu',
    ),
    sight: 'likeness',
  },
  {
    opens: new RegExp(`${words(MEDIA_EN)}(?:\\s+\\p{L}+){0,3}?\\s*(?::|[—–]|(?<=\\s)shows?(?=\\s))`, 'giu'),
    sight: 'likeness',
  },
  {
    opens: new RegExp(
      `${words('входящ\\p{L}+|вызов|сообщени[ея]|смс|call|message|text')}(?:\\s+\\p{L}+){0,2}?\\s*(?::|[—–])`,
      'giu',
    ),
    sight: 'unsure',
  },
  // «Марк говорит, что Роман погиб», "Vera tells Mark that Roman is dead", «Вера вспоминает: Роман смеётся».
  {
    opens: new RegExp(
      `${words('(?:с|рас|под)?каз(?:ал|ыва)\\p{L}*|говор\\p{L}*|шепч\\p{L}*|крич\\p{L}*|кричит|отвеча\\p{L}*|пиш\\p{L}*|зна[ею]\\p{L}*|помн\\p{L}*|понима\\p{L}*|вер(?:ит|ят)|дума\\p{L}*|узна\\p{L}*|слыш\\p{L}*|реша\\p{L}*|сообща\\p{L}*')}[^.;:]{0,40}?,\\s*(?:что|как|где|куда|почему|будто)(?!\\p{L})`,
      'giu',
    ),
    sight: 'unsure',
  },
  {
    opens:
      /(?<!\p{L})(?:say|tell|know|think|believe|learn|remember|write|whisper|hear|read|explain)s?(?!\p{L})[^.;:]{0,40}?\sthat(?!\p{L})/giu,
    sight: 'unsure',
  },
  {
    opens:
      /(?<!\p{L})(?:вспомина\p{L}*|вспомн\p{L}*|представля\p{L}*|(?:remember|recall|imagine)s?)(?!\p{L})[^.;:]{0,30}?\s*[:—–]/giu,
    sight: 'unsure',
    isWhole: true,
  },
  // «В зале в эту секунду Глеб встаёт»: the shot is not in that hall.
  {
    opens:
      /^\s*(?:в|на|за|у|под)\s+\p{L}+(?:\s+\p{L}+)?\s+(?:в\s+эту\s+(?:секунду|минуту)|в\s+это\s+(?:время|мгновение)|тем\s+временем)(?!\p{L})/giu,
    sight: 'unsure',
    isWhole: true,
  },
];
const NEW_STATEMENT = /[,;(]\s*(?:(?:а|и|но|пока|and|but|while)\s+)?$/iu;

// ---- The sentence -----------------------------------------------------------

interface Group<A> {
  mentions: Mention<A>[];
  start: number;
  end: number;
  clause: number;
  isRussian: boolean;
  /** The one of whom the clause speaks. */
  isSubject: boolean;
}

const lastWord = (text: string): string =>
  /([\p{L}-]+)\s*$/u.exec(text)?.[1]?.toLowerCase().replaceAll('ё', 'е') ?? '';

/** One person does it, not several. */
const DOES_ALONE = /^\s+(?:не\s+)?(?:\p{L}+(?:[её]т|ит|л|ла)(?:ся|сь)?|(?:is|has|\p{L}{2,}s))(?!\p{L})/iu;
const isVerb = (word: string): boolean => FINITE.test(word) && !NOT_VERB.test(word);
const wordsOf = (text: string): { text: string; at: number }[] =>
  [...text.matchAll(/[\p{L}-]+/gu)].map((found) => ({
    text: found[0].toLowerCase().replaceAll('ё', 'е'),
    at: found.index,
  }));
const verbsOf = (text: string): string[] =>
  wordsOf(text)
    .map((word) => word.text)
    .filter(isVerb);

/** Words that stand before a verb and are no subject: «Потом обнимает», «на второй поднимает», «Она смотрит». */
const NO_SUBJECT =
  /(?:[уюо]|[оеё]й|[оеиы]м|[ыиая]ми|[ыи]х)$|^(?:он|она|они|и|а|но|не|уже|вдруг|опять|тут|там|теперь|сейчас|ещё|еще|затем|сразу|сзади|слева|справа|сверху|снизу|все|всё|лишь|только)$/iu;

/** Whether the sentence says who looks at the person: «Врач улыбается Вере» does, «Улыбается Вере» does not. */
function hasSubject(sentence: string, { start, end, isRussian }: Group<unknown>): boolean {
  if (!isRussian) {
    const before = sentence.slice(0, start);
    return !has('she|he|they').test(before) && !/^\s*\p{L}+s\s+(?:\p{L}+\s+){0,2}$/u.test(before);
  }
  const all = wordsOf(sentence);
  const verb = all.findLastIndex((one) => one.at < start && isVerb(one.text));
  const at = verb >= 0 ? verb : all.findIndex((one) => one.at >= end && isVerb(one.text));
  // «Глаза поверх бокала, на Глебе» are the eyes of somebody else. «Рядом с Глебом чужая сумка» are not.
  if (at < 0) return !endsWith('на|к|ко|от').test(sentence.slice(0, start));
  // «Лену зовёт голос»: the object stands first, and who does it stands behind the verb.
  const isFirst = /(?:^|[,;:—–(])\s*$/u.test(sentence.slice(0, start));
  const who = isFirst && verb < 0 ? all[at + 1] : all[at - 1];
  return (
    who !== undefined &&
    // «За спиной Глеба открывается дверь» does not say who stands before him.
    !(who.at >= start && who.at < end) &&
    !NO_SUBJECT.test(who.text) &&
    !HAS_PREPOSITION.test(who.text) &&
    !BEHIND_PREPOSITION.test(all[at - 2]?.text ?? '')
  );
}

function groupsOf<A>(sentence: string, mentions: Mention<A>[]): Group<A>[] {
  const groups: Group<A>[] = [];
  for (const mention of mentions) {
    const last = groups.at(-1);
    const between = last ? sentence.slice(last.end, mention.start) : '';
    // «На экране Глеб, Инга молчит»: two statements, because only she is silent.
    const isOwn = between.includes(',') && DOES_ALONE.test(sentence.slice(mention.end));
    const joined =
      last !== undefined &&
      !isOwn &&
      /^(?:\s*,\s*|\s*&\s*|\s+(?:и|and)\s+)$/u.test(between) &&
      (last.mentions[0]!.case === 'nominative') === (mention.case === 'nominative');
    if (joined) {
      last.mentions.push(mention);
      last.end = mention.end;
    } else
      groups.push({
        mentions: [mention],
        start: mention.start,
        end: mention.end,
        clause: 0,
        isRussian: /\p{Script=Cyrillic}/u.test(sentence.slice(mention.start, mention.end)),
        isSubject: false,
      });
  }
  return groups;
}

/** What one sentence says about each person in it, in the order of the names. */
export function statementsOf<A>(sentence: string, mentions: Mention<A>[]): Statement<A>[] {
  const groups = groupsOf(sentence, mentions);
  if (groups.length === 0) return [];
  const clauses: { start: number; end: number }[] = [];
  let from = 0;
  for (const cut of sentence.matchAll(/[,;:—–→()]|\s(?:и|а|но|пока|когда|and|but|while|as)(?=\s)/giu)) {
    if (groups.some(({ start, end }) => cut.index >= start && cut.index < end)) continue;
    clauses.push({ start: from, end: cut.index });
    from = cut.index + cut[0].length;
  }
  clauses.push({ start: from, end: sentence.length });
  for (const group of groups) group.clause = clauses.findIndex(({ end }) => group.end <= end);
  const inClause = (at: number) => groups.filter(({ clause }) => clause === at);
  for (const [at, clause] of clauses.entries()) {
    const here = inClause(at).filter(({ mentions: [first] }) => first!.case === 'nominative');
    const subject = here.find(
      ({ isRussian, start, end }) =>
        isRussian ||
        /^\s*(?:(?:\p{L}+ly|then|now|suddenly|as|when)\s+)*$/iu.test(sentence.slice(clause.start, start)) ||
        /^\s+(?:\p{L}+ly\s+)?(?:is|are|was|were|has|had|never|\p{L}{2,}s)(?!\p{L})/iu.test(
          sentence.slice(end, clause.end),
        ),
    );
    if (subject) subject.isSubject = true;
  }

  const marked = marksOn(sentence, groups, clauses);
  const isElsewhere = (group: Group<A>): Sight | null => {
    for (const { opens, sight, isWhole } of ELSEWHERE)
      for (const found of sentence.matchAll(opens)) {
        const begin = found.index + found[0].length;
        // «Экран гаснет — Инга вздрагивает» is about her and not about the screen.
        if (group.start < begin || (/[—–]$/u.test(found[0]) && verbsOf(found[0]).length > 0)) continue;
        const isBack = groups.some(
          ({ start, isSubject }) =>
            isSubject &&
            start > begin &&
            start <= group.start &&
            NEW_STATEMENT.test(sentence.slice(begin, start)),
        );
        if (isWhole || !isBack) return sight;
      }
    return null;
  };

  return groups.map((group) => {
    const { mentions: named, start, end, isSubject } = group;
    const clause = clauses[group.clause]!;
    const here = inClause(group.clause);
    const index = here.indexOf(group);
    const before = sentence.slice(clause.start, start);
    const behind = sentence.slice(end, clause.end);
    /** The words of this person: up to the next name of the clause. */
    const lead = sentence.slice(here[index - 1]?.end ?? clause.start, start);
    const tail = sentence.slice(end, here[index + 1]?.start ?? clause.end);
    const which = named[0]!.case;
    const bodyOfOwner = POSSESSIVE.exec(behind)?.[1]
      ?.split(/\s+/u)
      .some((word) => BODY.test(word));
    const isBody = bodyOfOwner ?? (which === 'genitive' && BODY.test(lastWord(before)));
    const isBodyActing = isBody && !TOWARDS.test(before);
    // «У Инги дрожат руки», «У Инги звонит телефон».
    const isOwner = which === 'genitive' && /^\s*у\s+$/iu.test(before);
    const isDoneTo = which !== 'nominative' && before.trim() === '' && DONE_TO.test(tail);
    const acts =
      (isSubject && bodyOfOwner === undefined) ||
      isBodyActing ||
      isOwner ||
      isDoneTo ||
      CAMERA.test(before) ||
      CAMERA.test(behind);

    const sight = ((): Sight => {
      const own = marked.get(group);
      if (own) return own;
      if (VOICE_BEFORE.test(before) || VOICE_BEHIND.test(behind)) return 'heard';
      if (LIKENESS_OF.test(before)) return 'likeness';
      const elsewhere = isElsewhere(group);
      if (elsewhere && !(elsewhere === 'likeness' && isSubject && READS.test(tail))) return elsewhere;
      if (ABSENT.test(sentence.slice(0, start)) || TRACE_OF.test(before)) return 'unsure';
      if (NOT_HERE.test(before) || (isSubject && EYES_OF.test(sentence))) return 'unsure';
      if (isSubject) {
        if (GONE.test(lead) || GONE.test(tail)) return 'unsure';
        if (CALLS_BEFORE.test(lead) || CALLS_BEHIND.test(sentence.slice(end))) return 'unsure';
      } else if (APART.test(before) || (LISTENS.test(before) && PHONE.test(sentence))) return 'unsure';
      // «Стул, где сидела Вера», "the chair where Vera used to sit".
      if (/(?<!\p{L})(?:где|where)\s+(?:\S+\s+){0,3}$/iu.test(before) && isOver(lead, tail)) return 'unsure';
      if (index > 0 && ON_THE_PHONE.test(sentence.slice(clause.start, clause.end))) return 'unsure';
      if (bodyOfOwner !== undefined) return bodyOfOwner ? 'seen' : 'unsure';
      if (which !== 'genitive' || isBody || isDoneTo) return 'seen';
      const last = lastWord(before);
      const isShown = BEHIND_PREPOSITION.test(before) || (VERB.test(last) && !NOT_VERB.test(last));
      return isShown ? 'seen' : 'unsure';
    })();

    const is = new Set<Trait>();
    if (acts) is.add('acts');
    else if (!hasSubject(sentence, group)) is.add('leans');
    if (ALONE.test(sentence.slice(end)) || /(?<!\p{L})(?:одна|один|only)\s+$/iu.test(before)) is.add('alone');
    if (isSubject && !APART.test(tail) && (MOVES.test(tail) || MOVES.test(lead))) is.add('moves');
    if (isSubject && DIALS.test(tail)) is.add('dials');
    if (isSubject && SILENT.test(tail)) is.add('silent');
    if (isSubject && isOver(lead, /^[^:;—–→]*/u.exec(sentence.slice(end))![0])) is.add('before');
    return { mentions: named, sight, is, end };
  });
}

/** What the words tell has happened already, and nothing goes on. */
function isOver(lead: string, tail: string): boolean {
  if (/(?<!\p{L})(?:used\s+to|once|had|sat|stood|was|were)(?!\p{L})/iu.test(tail)) return true;
  const verbs = verbsOf(`${lead} ${tail}`);
  return verbs.length > 0 && !verbs.some((word) => IS_NOW.test(word));
}

function marksOn<A>(
  sentence: string,
  groups: readonly Group<A>[],
  clauses: readonly { start: number; end: number }[],
): Map<Group<A>, Sight> {
  const marked = new Map<Group<A>, Sight>();
  for (const { mark, sight, needs, notActing } of MARKS)
    for (const found of sentence.matchAll(mark)) {
      const start = found.index;
      const end = start + found[0].length;
      const at = clauses.findIndex((clause) => start < clause.end);
      const clause = clauses[at]!;
      const here = groups.filter((group) => group.clause === at);
      const before = here.filter((group) => group.end <= start).at(-1);
      const behind = here.find((group) => group.start >= end);
      const text = sentence.slice(clause.start, clause.end);
      const without = (value: string) => value.replace(found[0], ' ').replace(PLACE, ' ');
      const isBare = !/\p{L}/u.test(
        here.reduce(
          (left, group) => left.replace(sentence.slice(group.start, group.end), ' '),
          without(text),
        ),
      );
      const reaches = (group: Group<A> | undefined): Sight | null => {
        if (!group || (notActing && group.mentions[0]!.case === 'nominative' && !isBare)) return null;
        if (needs && !isBare && !needs.test(text)) return null;
        const between =
          group.end <= start ? sentence.slice(group.end, start) : sentence.slice(end, group.start);
        if (OTHER.test(between)) return null;
        // «На экране Инга читает письмо»: she sits in front of it.
        if (sight === 'likeness' && group === behind && READS.test(sentence.slice(group.end, clause.end)))
          return null;
        return HAS_PREPOSITION.test(between) ? 'unsure' : sight;
      };
      let target = before;
      let result = reaches(before);
      if (!result) {
        target = behind;
        result = reaches(behind);
      }
      if (!result && here.length === 0 && isBare) {
        target = groups.filter((group) => group.clause < at).at(-1);
        result = target && !(notActing && target.mentions[0]!.case === 'nominative') ? sight : null;
      }
      if (target && result && !marked.has(target)) marked.set(target, result);
    }
  return marked;
}
