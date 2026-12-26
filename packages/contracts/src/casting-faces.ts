/**
 * «Нарисовать 4 лица» (docs/design/VIDEO_STUDIO_SPEC.md, 9.11): one plain line about an actor becomes the English words for
 * the free picture model FLUX.2 klein. Pure functions, no AI.
 *
 * What was measured in the castings of 2026-12-23 and 2026-12-24 and is built in here:
 * - One text with four seeds gives nearly the same person. So every picture gets a written passport of its own: bones, eyes,
 *   nose, lips, hair, a mark. What the person asked for stands in all four, the rest differs.
 * - "Flawless", "perfect", "airbrushed" and the like give plastic. Smooth skin is said with words about skin.
 * - Words that make somebody younger or barer than wanted are never used: young, girl, cute, sexy.
 * - The model has no negative prompt, so the text says what is there.
 *
 * The model reads English best. The usual words of a look are therefore translated by the tables below, in every Russian case.
 * A piece of the line with a word that no table knows goes to the model as it was written (`free`), and the screen names it.
 */

export { bareBodyIn, likenessIn } from './casting-faces-rules';

export type ActorSex = 'WOMAN' | 'MAN';

/** Pictures of one press. */
export const FACES_PER_ROUND = 4;
export const BODIES_PER_ROUND = 2;
/** Sizes of the measured castings: 832x1216 for faces; the full height is large, or the face in it is too small to be kept. */
export const FACE_SIZE = '832x1216';
export const BODY_SIZE = '1088x1920';

type HairLength = 'LONG' | 'MEDIUM' | 'SHORT';
interface Garment {
  say: string;
  /** `over` is worn over a top, `all` needs no trousers. */
  part: 'top' | 'over' | 'all' | 'bottom' | 'feet' | 'extra';
}

export interface ActorLook {
  sex: ActorSex | null;
  people: string | null;
  hair: { colour: string | null; length: HairLength | null; styles: string[]; isBald: boolean };
  eyeColour: string | null;
  eyes: string[];
  brows: string | null;
  nose: string | null;
  lips: string | null;
  /** Shape of the face, when the line names one. */
  face: string | null;
  bones: string[];
  skin: string | null;
  /** Without make-up. */
  isBare: boolean;
  /** Without wrinkles, whatever the age. */
  isSmooth: boolean;
  beard: string | null;
  marks: string[];
  /** Without scars, freckles and beauty marks. */
  isUnmarked: boolean;
  heightCm: number | null;
  build: string[];
  presence: string[];
  clothes: Garment[];
  /** Pieces of the line with a word that no table knows, as they were written. */
  free: string[];
}

// ---- words ----------------------------------------------------------------------------------------------------------

/** Beginnings of words, in lower case and with «е» for «ё», and what they mean for the model. The first match counts. */
type Table = readonly (readonly [RegExp, string])[];
const table = (...rows: readonly (readonly [string, string])[]): Table =>
  rows.map(([stems, say]) => [new RegExp(`^(?:${stems})`, 'u'), say]);

const HAIR_COLOUR = table(
  ['иссинячерн', 'black with a blue sheen'],
  ['темнорус', 'dark ash-brown'],
  ['темнокаштан', 'dark chestnut'],
  ['темнорыж|auburn', 'dark auburn'],
  ['светлорус', 'light honey-brown'],
  ['светлокаштан', 'light chestnut'],
  ['черн|смоль|смолян|воронов|black', 'jet-black'],
  ['темн|dark', 'DARK'],
  ['платин|белоснеж|platinum', 'platinum blonde'],
  ['белокур|блонд|белы|бело|светл|blond|fair|light', 'LIGHT'],
  ['каштан|chestnut', 'rich chestnut'],
  ['рус(?!с)', 'ash-brown'],
  ['рыж|медн|огнен|red|ginger|copper', 'copper red'],
  ['пепел', 'ash-blonde'],
  ['золот|медов|пшенич|golden', 'golden blonde'],
  ['шоколад|коричнев|brown|brunette', 'warm chocolate brown'],
  ['сед(?!ин)|серебр|silver|gr[ae]y', 'silver-grey'],
  ['розов|pink', 'soft rose-pink'],
  ['красн|бордов', 'deep crimson red'],
  ['син|голуб|blue', 'deep midnight-blue'],
  ['фиолет|сирен|violet|purple', 'dark violet'],
);
const HAIR_LENGTH = table(
  ['длинн|(?:до|ниже|по)(?:середины)?(?:пояс|тали|лопат|груд|спин)|нижеплеч|long', 'LONG'],
  ['средн|(?:до|по)плеч|удлинен|medium|shoulder', 'MEDIUM'],
  ['коротк|доподбородк|доскул|short|cropped', 'SHORT'],
);
/** Parting, fringe, ponytail, bun and braid have adjectives of their own: `readHair`. */
const HAIR_STYLE = table(
  ['кудр|кудер|вьющ|кучер|curl', 'in defined natural curls'],
  ['голливуд', 'in polished Hollywood waves'],
  ['волн|локон|wav', 'in loose glossy waves'],
  ['прям|гладк|straight|sleek', 'straight and sleek'],
  ['зализ|зачес|назад|slicked|back$', 'slicked back from the forehead'],
  ['мокр|wet', 'with a wet look'],
  ['распущ|loose', 'worn loose'],
  ['каре$|bob$', 'cut in a razor-sharp bob'],
  ['доуш', 'cut to the ears'],
  ['дред', 'in neat dreadlocks'],
  ['ежик', 'in a very short buzz cut'],
  ['пикси', 'in a short pixie cut'],
  ['ирокез', 'in a mohawk'],
  ['растреп|небреж|взъерош|messy|tousled', 'softly tousled'],
  ['каскад|слоист|лесенк|layer', 'in soft layers'],
  ['густ|пышн|объем|thick', 'thick and full'],
);
const HAIR_FILLER =
  'блест|крыл|ухож|уложен|уклад|аккурат|легк|мягк|окраш|крашен|красив|шикарн|роскош|здоров|блик|glossy|shiny';

const EYE_COLOUR = table(
  ['сероголуб', 'blue-grey'],
  ['серозелен', 'grey-green'],
  ['темнокар', 'dark brown'],
  ['светлокар', 'light brown'],
  ['темносер', 'dark grey'],
  ['светлосер', 'pale grey'],
  ['голуб|небес', 'light blue'],
  ['син|blue', 'deep blue'],
  ['зелен|изумруд|green', 'green'],
  ['кари|каре|шоколад|коричн|brown', 'dark brown'],
  ['сер(?:ы|о|ебр)|стальн|gr[ae]y', 'pale grey'],
  ['черн|темн|black|dark', 'black'],
  ['янтар|желт|медов|меда$|amber', 'amber'],
  ['орех|болот|hazel', 'hazel'],
  ['светл|light|pale', 'pale grey-blue'],
);
const EYE_KIND = table(
  ['раскос|миндал|азиат|almond', 'almond-shaped'],
  ['лись|лисьи|кошач|feline', 'feline'],
  ['больш|огром|круп|big|large', 'large'],
  ['узк|narrow', 'narrow'],
  ['глубок|deep', 'deep-set'],
  ['холодн|ледян|cold|icy', 'cold'],
  ['пронзит|остр|хищн|piercing|intense', 'piercing'],
  ['добр|тепл|мягк|нежн|warm|kind', 'warm'],
  ['груст|печал|sad', 'melancholic'],
  ['умн|внимат', 'intelligent'],
  ['устал|уставш|tired', 'tired'],
  ['выразит|ярк|красив|прекрас|expressive|beautiful', 'expressive'],
);
const LIDS = table(['тяжел|нависш|набрякш|heavy', 'heavy-lidded'], ['устал|уставш|tired', 'tired']);
const BROWS = table(
  ['густ|широк|толст|thick', 'thick'],
  ['тяжел|heavy', 'heavy'],
  ['тонк|thin', 'thin'],
  ['прям|straight', 'straight'],
  ['изогн|дуг|выгнут|arched', 'arched'],
  ['светл|light', 'light'],
  ['черн|темн|dark|black', 'dark'],
);
const NOSE = table(
  ['горбинк|орлин|римск|aquiline|roman', 'an aquiline nose'],
  ['курнос|вздерн', 'a slightly upturned nose'],
  ['слом|крив|bent|broken', 'a slightly bent nose'],
  ['крупн|больш|длинн|big|large|long', 'a strong prominent nose'],
  ['тонк|узк|аккурат|маленьк|небольш|изящ|slender|small', 'a slender nose'],
  ['прям|ровн|straight', 'a straight nose'],
);
const LIP_COLOUR = table(
  ['роз', 'deep rose'],
  ['ал(?:ая|ой|ую|ые|ыми|ых)$|красн|ярк|red', 'classic red'],
  ['темн|вишнев|бордов|винн|dark', 'dark berry'],
  ['естеств|натурал|нюд|бледн|natural|nude', 'nude'],
);
const LIP_SHAPE = table(
  ['полн|пухл|чувств|больш|накач|сочн|full', 'very full'],
  ['тонк|узк|thin', 'thin precise'],
);
const FACE_SHAPE = table(
  ['кругл|полн|round', 'round'],
  ['овал|oval', 'oval'],
  ['квадрат|square', 'square'],
  ['вытянут|удлин|длинн|long', 'long'],
  ['узк|тонк|худ|narrow|thin', 'narrow refined'],
  ['широк|broad|wide', 'broad'],
  ['сердц|heart', 'heart-shaped'],
);
const FEATURES = table(
  ['тонк|правильн|изящ|аккурат|благород|fine|delicate', 'fine refined features'],
  ['остр|резк|хищн|точен|четк|sharp|chisel', 'sharp chiselled features'],
  ['крупн|груб|мужеств|strong', 'strong heavy features'],
  ['мягк|нежн|soft', 'soft features'],
  ['восточн|азиат', 'eastern features'],
);
const CHIN = table(
  ['ямоч|раздво|dimple|cleft', 'a dimpled chin'],
  ['остр|узк|аккурат|тонк|маленьк|pointed|narrow', 'a narrow chin'],
  ['волев|тяжел|массив|сильн|квадрат|широк|мощн|strong|square', 'a strong square chin'],
);
const CHEEKS = table(
  ['впал|запав|hollow', 'hollow cheeks'],
  ['ямоч|dimple', 'dimples in the cheeks'],
  ['румян|розов', 'softly flushed cheeks'],
);
const SKIN = table(
  ['смугл|олив|olive|tan', 'warm olive skin'],
  ['бледн|фарфор|белоснеж|бел|светл|pale|fair|light', 'fair skin'],
  ['загорел|бронз|золот', 'sun-tanned skin'],
  ['темн|черн|шоколад|dark|black', 'deep dark skin'],
  ['обветр|weathered', 'weathered skin'],
);
const SKIN_FILLER = 'чист|гладк|матов|жив|ухож|красив|здоров|сияющ|нежн|идеал|smooth|clear|perfect';

const BEARD_SIZE = table(
  ['длинн|long', 'long full'],
  ['густ|окладист|пышн|больш|full|thick', 'full thick'],
  ['коротк|аккурат|ухож|небольш|стриж|легк|short|light', 'short'],
);
const BEARD_COLOUR = table(
  ['рыж|red', 'copper'],
  ['сед|gr[ae]y', 'silver'],
  ['черн|темн|black|dark', 'dark'],
  ['русы|русая|русой|светл|blond', 'dark-blond'],
);

const BUILD_KIND = table(
  ['модел|model', 'a tall slender model figure'],
  ['стройн|тонк|изящ|хрупк|точен|slender|slim', 'a slender figure'],
  ['спортив|атлет|подтян|накач|мускул|рельеф|athletic|toned|fit$', 'an athletic toned figure'],
  ['пышн|аппетит|женствен|округл|полн|фигурист|песочн|curvy|hourglass', 'a curvy hourglass figure'],
  ['худ|сух|жилист|поджар|lean', 'a lean figure'],
  ['крепк|мощн|плотн|корен|крупн|массив|богатыр|сильн|powerful|strong|big', 'a powerful broad build'],
);
/** A part of the body, what its adjectives mean, and what it means without one. */
const BUILD_PART: readonly (readonly [RegExp, Table, string])[] = [
  [
    /^(?:плеч|shoulders?$)/u,
    table(
      ['узк|хрупк|narrow', 'narrow shoulders'],
      ['широк|мощн|сильн|накач|рельеф|крепк|прям|broad|strong|wide', 'broad shoulders'],
    ),
    '',
  ],
  [
    /^(?:рост|height)/u,
    table(
      ['высок|tall', 'tall'],
      ['средн|medium|average', 'of medium height'],
      ['невысок|низк|небольш|маленьк|short', 'of less than average height'],
    ),
    '',
  ],
  [/^(?:ног(?:и|ами|ах)?$|legs)/u, table(['длинн|стройн|long', 'long slender legs']), ''],
  [/^(?:тали|waist)/u, table(['тонк|узк|осин|narrow|slim', 'a narrow waist']), ''],
  [/^(?:бедр|hips)/u, table(['узк|narrow', 'narrow hips'], ['широк|округл|wide', 'rounded hips']), ''],
  [
    /^(?:ше[яюией]|neck)/u,
    table(['длинн|тонк|изящ|лебед|long', 'a long neck'], ['мощн|сильн|толст', 'a powerful neck']),
    '',
  ],
  [
    /^(?:осанк|спин(?:а|ой|у)$|posture)/u,
    table(['прям|ровн|горд|царск|королев|балет|straight', 'a proud straight posture']),
    '',
  ],
  [/^(?:рук(?:и|ами|ах)$|arms)/u, table(['сильн|мощн|накач|мускул|strong', 'strong muscular arms']), ''],
  [
    /^(?:мышц|мускул(?!ист)|пресс|торс|muscle)/u,
    table(['сильн|рельеф|накач|мощн|крепк|strong|defined', 'strong defined muscles']),
    'strong defined muscles',
  ],
];

const HEIGHT = {
  tall: 'tall',
  medium: 'of medium height',
  short: 'of less than average height',
} as const;
/** Adjectives about the whole person: «высокая», «стройный». In «высокие сапоги» they are about a thing. */
const PERSON_BUILD = table(
  ['невысок|низк(?:ий|ая)$|низкоросл|миниатюрн|маленьк(?:ий|ая)$|short$', HEIGHT.short],
  ['высок|рослы|рослая|tall', HEIGHT.tall],
  ['стройн|строен|изящ|хрупк|тоненьк|тонк(?:ий|ая)$|slender|slim', 'a slender figure'],
  ['спортив|атлет|подтянут|накач|мускулист|athletic|toned|muscular', 'an athletic toned figure'],
  ['худ(?!о?ж|и$)|сух(?:ой|ая|ощав)|жилист|поджар|тощ|lean|skinny', 'a lean figure'],
  [
    'широкоплеч|плечист|широк(?:ий|ая)$|крупн(?:ый|ая)$|плотн(?:ый|ая)$|крепк|коренаст|мощн|массивн|powerful|stocky',
    'a powerful broad build',
  ],
  ['полн(?:ый|ая)$|полненьк|пухл|толст(?:ый|ая)$|грузн|тучн|упитан|plump', 'a heavy full build'],
  ['пышн|фигурист|аппетит|curvy', 'a curvy hourglass figure'],
  ['длинноног', 'long slender legs'],
);
const PRESENCE = table(
  ['холодн|ледян|cold|icy', 'cold and controlled'],
  ['опасн|хищн|dangerous', 'quietly dangerous'],
  ['властн|сильн|волев|мужеств|commanding|strong', 'commanding'],
  ['дерзк|смел|бунтар|наглы|наглая|bold|daring', 'bold and defiant'],
  ['нежн|мягк|добр|тепл|ласков|gentle|warm|kind', 'warm and gentle'],
  ['загадоч|таинств|mysterious', 'mysterious'],
  ['спокойн|уверен|невозмут|calm|confident', 'calm and self-assured'],
  ['груст|печал|меланхол|sad|melancholic', 'quietly melancholic'],
  ['горд|надмен|высокомер|proud', 'proud and haughty'],
  ['умн|интеллиг|проницат|smart|intelligent', 'sharp and intelligent'],
  ['пронзит|остр|цепк|внимат|piercing', 'watchful and piercing'],
  ['хитр|лукав|коварн|sly', 'sly'],
  ['страстн|роков|притягат|магнет|горяч|харизмат|сексуал|соблазн|magnetic|charismatic', 'magnetic'],
  ['суров|жестк|строг|тяжел|мрачн|жесток|серьезн|stern|serious|intense', 'stern and intense'],
  ['устал|уставш|измуч|tired', 'world-weary'],
  ['весел|озорн|игрив|жизнерад|playful|cheerful', 'lively, with a playful spark in the eyes'],
  ['элегант|изыск|стильн|утонч|аристокр|благород|статн|elegant', 'elegant and aristocratic'],
  ['романтич|мечтат|dreamy', 'dreamy'],
  ['нервн|тревож|насторож|tense', 'tense and watchful'],
);
const SMILE = 'a faint closed-lip smile';

/** Countries are none: «живёт в Японии» makes nobody Japanese. */
const PEOPLE = table(
  ['киргиз(?!и)|кыргыз(?!ст)|kyrgyz', 'Kyrgyz'],
  ['казах(?!ст)|казаш|kazakh', 'Kazakh'],
  ['узбе[кч](?!ист)|uzbek', 'Uzbek'],
  ['таджи[кч](?!ист)', 'Tajik'],
  ['уйгур', 'Uyghur'],
  ['татар(?!ст)', 'Tatar'],
  ['среднеазиат|центральноазиат', 'Central Asian'],
  ['азиат|asian', 'Asian'],
  ['коре(?:ян|ец|йц|йск)|korean', 'Korean'],
  ['япон(?!и)|japanese', 'Japanese'],
  ['кита(?:ян|ец|йц|йск)|chinese', 'Chinese'],
  ['русск|славян|украин(?:ск|к|ец)|белорус(?!си)|slavic|russian', 'Slavic'],
  ['европей|european', 'European'],
  ['кавказ(?!$|а$|е$|у$)|грузин|армян|азербайдж(?!ан$|ана$|ане$)|чечен|дагестан(?:ск|ец|к)', 'Caucasus-born'],
  ['турчан|турок|турец|turkish', 'Turkish'],
  ['араб|arab', 'Arab'],
  ['инди(?:йс|йк|ан)|индус|indian', 'Indian'],
  ['темнокож|чернокож|африкан|african', 'Black'],
  ['латин|испан(?!и)|latin|spanish', 'Latin American'],
  ['итальян|средиземн|italian', 'Mediterranean'],
  ['скандинав(?!и)|шведс|норвеж|nordic', 'Nordic'],
  ['метис', 'mixed European and Asian'],
);
/** Their own hair and eyes are dark, unless the line says otherwise. */
const DARK_PEOPLE =
  /^(?:Kyrgyz|Kazakh|Uzbek|Tajik|Uyghur|Central Asian|Asian|Korean|Japanese|Chinese|Turkish|Arab|Indian|Black|Caucasus|Latin|Mediterranean|mixed)/;

const ROLE = table(
  ['врач|доктор|хирург|doctor|surgeon', 'a surgeon'],
  ['медсестр|nurse', 'a nurse'],
  ['полицей|следоват|детектив|сыщик|detective|police', 'a police detective'],
  ['адвокат|юрист|прокурор|lawyer', 'a lawyer'],
  ['бизнес|предприним|миллион|миллиард|олигарх|businessman|billionaire', 'a wealthy business owner'],
  ['военн|солдат|офицер|спецназ|soldier|officer', 'a military officer'],
  ['бандит|мафи|гангстер|киллер|gangster', 'a crime boss'],
  ['охранник|телохран|bodyguard', 'a bodyguard'],
  ['боксер|боец|спортсмен|пловец|пловчих|fighter|boxer', 'a professional athlete'],
  ['учител|преподават|teacher', 'a university lecturer'],
  ['певи[цч]|певец|singer', 'a famous stage singer'],
  ['танцов|балерин|dancer', 'a professional dancer'],
  ['официант|бармен|waiter|waitress', 'a restaurant worker'],
  ['водител|таксист|driver', 'a driver'],
  ['принц|корол(?:ь|ев[ау]$)|цар(?:ь|иц)|king$|queen$', 'royalty'],
);

const COLOUR = table(
  ['темносин|navy', 'navy blue'],
  ['слоновойкост|слоноваякост|ivory', 'ivory'],
  ['черн|black', 'black'],
  ['бел|white', 'white'],
  ['красн|ал(?:ый|ое|ая|ом|ой|ую|ым|ого)$|red', 'red'],
  ['бордов|винн|burgundy', 'burgundy'],
  ['вишн', 'cherry red'],
  ['син|blue', 'dark blue'],
  ['голуб', 'light blue'],
  ['изумруд', 'emerald'],
  ['зелен|green', 'green'],
  ['сер(?:ы|о|ая|ой)|gr[ae]y', 'grey'],
  ['беж|песочн|beige|cream', 'beige'],
  ['коричн|brown', 'brown'],
  ['золот|gold', 'gold'],
  ['серебр|silver', 'silver'],
  ['розов|pink', 'pink'],
  ['фиолет|сирен|purple', 'violet'],
  ['желт|yellow', 'yellow'],
  ['оранж|orange', 'orange'],
  ['темн|dark', 'dark'],
  ['светл|light', 'light'],
);
const CLOTH = table(
  ['кожан|leather', 'leather'],
  ['шелк|атлас|silk|satin', 'silk'],
  ['бархат|velvet', 'velvet'],
  ['шерст|wool', 'wool'],
  ['джинсов|denim', 'denim'],
  ['мехов|fur$', 'fur'],
  ['вязан|трикотаж|knit', 'knitted'],
  ['льнян|linen', 'linen'],
  ['кашемир|cashmere', 'cashmere'],
);
const FIT = table(
  ['длинн|long', 'long'],
  ['коротк|short', 'short'],
  ['строг|делов|классич|официал|дорог|приталенн|tailored|formal|expensive', 'sharply tailored'],
  ['вечерн|evening', 'elegant evening'],
  ['обтяг|облег|узк|fitted|tight', 'fitted'],
  ['свободн|оверсайз|широк|oversized|loose', 'oversized'],
  ['тепл|плотн|толст|warm|thick', 'thick'],
  ['закрыт', 'high-necked'],
  ['простой|простая|простое|прост(?:ом|ую)|plain|simple', 'simple'],
  ['спортив|sport', 'sports'],
  ['военн|military', 'military'],
  ['полицей|police', 'police'],
  ['медиц|врачеб|хирургич|medical', 'medical'],
);
/** Stands next to the garment: «a green medical suit». */
const PURPOSE = /^(?:sports|military|police|medical)$/;
const GARMENTS: readonly (readonly [RegExp, string, Garment['part'], boolean?])[] = [
  [/^(?:пальто|coat$)/u, 'coat', 'over'],
  [/^(?:плащ|тренч|trench)/u, 'trench coat', 'over'],
  [/^(?:шуб|дублен)/u, 'fur coat', 'over'],
  [/^(?:косух|байкер)/u, 'leather biker jacket', 'over'],
  [/^(?:куртк|бомбер|пуховик|jacket)/u, 'jacket', 'over'],
  [/^(?:пиджак|жакет|блейзер|blazer)/u, 'blazer', 'over'],
  [/^(?:жилет|vest$)/u, 'waistcoat', 'over'],
  [/^(?:костюм|suit$)/u, 'suit', 'all'],
  [/^(?:плать|сарафан|dress$|gown)/u, 'dress', 'all'],
  [/^(?:комбинез|jumpsuit)/u, 'jumpsuit', 'all'],
  [/^(?:доспех|брон[яеию]|armou?r)/u, 'suit of armour', 'all'],
  [/^(?:форм[аеуы]$|форменн|мундир|uniform)/u, 'uniform', 'all'],
  [/^(?:халат)/u, 'medical coat', 'over'],
  [/^(?:водолазк|гольф|turtleneck)/u, 'turtleneck', 'top'],
  [/^(?:свитер|кофт|джемпер|пуловер|кардиган|sweater)/u, 'sweater', 'top'],
  [/^(?:рубашк|сорочк|shirt$)/u, 'shirt', 'top'],
  [/^(?:блуз|blouse)/u, 'blouse', 'top'],
  [/^(?:футболк|майк|tshirt)/u, 'T-shirt', 'top'],
  [/^(?:топ$|топе$|топик|top$)/u, 'top', 'top'],
  [/^(?:корсет|corset)/u, 'structured corset top', 'top'],
  [/^(?:худи$|толстовк|hoodie)/u, 'hoodie', 'top'],
  [/^(?:джинс|jeans)/u, 'jeans', 'bottom', true],
  [/^(?:брюк|штан|trousers|pants)/u, 'trousers', 'bottom', true],
  [/^(?:шорт|shorts)/u, 'shorts', 'bottom', true],
  [/^(?:юбк|skirt)/u, 'skirt', 'bottom'],
  [/^(?:туфл|каблук|шпильк|heels|shoes)/u, 'heels', 'feet', true],
  [/^(?:сапог|сапож|boots)/u, 'high boots', 'feet', true],
  [/^(?:ботин)/u, 'boots', 'feet', true],
  [/^(?:кроссов|кед|sneakers)/u, 'sneakers', 'feet', true],
  [/^(?:галстук|tie$)/u, 'tie', 'extra'],
  [/^(?:шарф|платок|платк|scarf)/u, 'scarf', 'extra'],
  [/^(?:шал(?:ь|и|ью)$|shawl)/u, 'shawl', 'extra'],
  [/^(?:шляп|hat$)/u, 'hat', 'extra'],
  [/^(?:перчат|gloves)/u, 'gloves', 'extra', true],
  [/^(?:цепоч|цеп[ьи]|кулон|подвеск|ожерел|колье|necklace)/u, 'fine necklace', 'extra'],
];

/** What a piece of the line is about, by its noun. The first one counts: «шрам на брови» is a mark, not eyebrows. */
type Topic =
  | 'mark'
  | 'beard'
  | 'hair'
  | 'eyes'
  | 'brows'
  | 'nose'
  | 'lips'
  | 'face'
  | 'skin'
  | 'clothes'
  | 'build'
  | 'presence';
const SCAR = /^(?:шрам|рубец|рубц|scar)/u;
const FRECKLES = /^(?:веснуш|веснуч|freckle)/u;
const MOLE = /^(?:родин(?:к|ок)|мушк|mole$)/u;
const TATTOO = /^(?:тату|наколк|tattoo)/u;
const GLASSES = /^(?:очк(?:и|ах|ами|ов)$|оправ|glasses)/u;
const EARRINGS = /^(?:серьг|сереж|серег|earring)/u;
/** «Косой пробор» is a side parting, «коса» a braid. */
const BRAID = /^(?:кос(?:а|у|ы|ой|ами|ичк[аиуо]\p{L}*)$|braid)/u;
const NOUNS: readonly (readonly [Topic, RegExp])[] = [
  [
    'mark',
    new RegExp([SCAR, FRECKLES, MOLE, TATTOO, GLASSES, EARRINGS].map(({ source }) => source).join('|'), 'u'),
  ],
  [
    'beard',
    /^(?:бород(?:а|ы|у|ой|к)|щетин|небритост|эспаньолк|ус(?:ы|ами|ов|ики|иками|иков)$|beard|stubble|moustache|mustache)/u,
  ],
  [
    'hair',
    /^(?:волос(?!ат)|стриж(?:к|ек)|причес|шевелюр|локон|кудр(?:и|ей|ями|ях|яш\p{L}*)$|волн(?:ы|ами|ах)$|каре$|боб$|ежик|пикси$|дред|ирокез|седин|просед|хвост|пуч(?:ок|к)|кос(?:а|у|ы|ой|ами|ичк[аиуо]\p{L}*)$|челк|пробор|пряд|виск|hair|braid|ponytail|bob$|bun$|curls$|fringe|bangs)/u,
  ],
  ['eyes', /^(?:глаз(?:а|ами|ах|ки|ками)?$|век(?:и|ами|ах)$|ресниц|eyes?$|lashes)/u],
  ['brows', /^(?:бров|eyebrow|brows?$)/u],
  ['nose', /^(?:нос(?:ом|а|ик|иком)?$|горбинк|nose$)/u],
  ['lips', /^(?:губ|помад|lips?$|lipstick)/u],
  [
    'face',
    /^(?:лиц(?:о|ом|а|е)$|овал(?:$|ом$)|лоб$|лба$|лбом$|скул|подбород|челюст|черт(?:ы|ами|ах|а)?$|щек|ямоч|face$|forehead|cheek|jaw|chin$|features)/u,
  ],
  ['skin', /^(?:кож(?:а|ей|у|и|е)$|skin$|complexion)/u],
  ['clothes', new RegExp(GARMENTS.map(([{ source }]) => source).join('|'), 'u')],
  ['build', /^(?:фигур(?!ист)|телослож|тел(?:о|а|ом)$|build$|figure|body$)/u],
  ['build', new RegExp(BUILD_PART.map(([{ source }]) => source).join('|'), 'u')],
  [
    'presence',
    /^(?:взгляд|характер|улыбк|энергетик|аур[аоу]|нрав|темперамент|голос|образ|вид(?:ом|а)?$|стил(?:ь|я|ем)$|gaze|smile|character$|presence)/u,
  ],
];
const topicOf = (word: string): Topic | null => NOUNS.find(([, noun]) => noun.test(word))?.[0] ?? null;

/** Hair and eyes inside one word: «темноволосая», «голубоглазый». */
const HAIR_WORD = table(
  ['черноволос', 'jet-black'],
  ['темноволос|брюнет', 'DARK'],
  ['светловолос|белокур|блондин', 'LIGHT'],
  ['рыжеволос', 'copper red'],
  ['русоволос', 'ash-brown'],
  ['шатен', 'rich chestnut'],
  ['седовлас|седоволос', 'silver-grey'],
);
const HAIR_OF_PERSON = table(['рыж', 'copper red'], ['сед(?:ой|ая)$', 'silver-grey']);
const EYE_WORD = table(
  ['голубоглаз', 'light blue'],
  ['синеглаз', 'deep blue'],
  ['зеленоглаз', 'green'],
  ['кареглаз', 'dark brown'],
  ['сероглаз', 'pale grey'],
  ['черноглаз', 'black'],
);
const SKIN_WORD = table(['смугл', 'warm olive skin'], ['бледн', 'fair skin'], ['загорел', 'sun-tanned skin']);

// ---- who it is ----------------------------------------------------------------------------------------------------------

/**
 * The person of the line stands in the nominative. «Муж героини» is a man, «отец девушки» too: what follows a relative says whose
 * relative it is. In another case a word names somebody else, so nothing is taken from it and the screen asks «Кто это?».
 */
const WOMAN =
  /^(?:женщина|девушка|дама|леди|героиня|актриса|красавица|красотка|блондинка|брюнетка|шатенка|она|певица|танцовщица|балерина|медсестра|учительница|официантка|спортсменка|королева|принцесса|царица|княжна|хозяйка|злодейка|ведьма|монахиня|старушка|старуха|woman|female|lady|she|actress|heroine|queen|princess|waitress)$/u;
const MAN =
  /^(?:мужчина|мужик|парень|молодойчеловек|герой|актер|красавец|красавчик|блондин|брюнет|шатен|он|певец|танцовщик|спортсмен|бизнесмен|король|принц|царь|князь|граф|злодей|хозяин|монах|старик|man|male|guy|he|actor|hero|king|prince|waiter)$/u;
const HER_RELATION =
  /^(?:жена|мать|мама|сестра|дочь|подруга|невеста|вдова|любовница|бабушка|тетя|мачеха|свекровь|теща|соперница|начальница|помощница|wife|mother|sister|daughter|girlfriend|widow|bride)$/u;
const HIS_RELATION =
  /^(?:муж|отец|папа|брат|сын|друг|жених|вдовец|любовник|дедушка|дед|дядя|отчим|свекор|тесть|зять|соперник|husband|father|brother|son|boyfriend|widower|groom)$/u;
/** «Нарисуй женщину». Only when nobody else is named. */
const HER_ASKED = /^(?:женщину|девушку|даму|героиню|актрису|красавицу|блондинку|брюнетку|шатенку|певицу)$/u;
const HIS_ASKED = /^(?:мужчину|парня|героя|актера|красавца|блондина|брюнета|шатена|певца)$/u;
/** Any of them in any case. */
const SOMEBODY =
  /^(?:женщин|девушк|девушек|дам[аыуе]$|дамой$|леди$|героин|актрис|красавиц|красотк|блондин|брюнет|шатен|он[аи]?$|мужчин|мужик|парень$|парн(?:я|ю|ем|и|ей)$|геро(?:й|я|ю|ем|и|ев)$|актер|красавец|красавц|красавч|стари[кч]|стару[хш]|молодойчеловек|woman$|man$|she$|he$|wife$|husband$)/u;
const RELATIVE =
  /^(?:жен(?:а|ы|е|у|ой)$|мат(?:ь|ер)|мам[аыуе]$|сестр|дочь$|дочер|подруг|невест|вдов|любовни|бабушк|тет[яию]$|мачех|свекров|тещ|соперни|начальни|помощни|муж(?:$|а$|у$|ем$)|отец$|отц|пап[аыуе]$|брат|сын|друг(?:$|а$|у$|ом$)|жених|дед|дяд|отчим|тест[ья]|зят|wife$|mother$|sister$|daughter$|girlfriend$|widow$|bride$|husband$|father$|brother$|son$|boyfriend$|widower$|groom$)/u;
/** Whose relative it is, when that says nothing about the look: «подруга главного героя». */
const OF_THE_STORY =
  /^(?:геро|главн|женщин|девушк|мужчин|парн|ее$|его$|бывш|старш|младш|родн|лучш|двоюродн)/u;

/** Says nothing new to the model: everybody here is striking, and the age comes from its own field. */
const FILLER = new RegExp(
  `^(?:${[
    'красив|эффект|ярк|шикарн|роскош|привлекат|симпатич|обворож|прекрасн|идеал|стильн|необычн|запомин|выразит|модел|взросл|молод|аккурат|ухожен|обложк|подиум|журнал',
    'очень$|такой|такая|такие|немного|чуть|слегка|довольно|достаточно$|почти$|совсем$|при$|этом$|же$|который|которая|сам[аы]?$|его$|ее$|она$|он$|у$|нее$|него$|на$|над$|под$|через|возле|около|по$|от$',
    'мо[йяю]$|зовут$|имя$|из$|к$|за$|цвет|внешн|вид$|вида$|человек|лет$|год|летн|возраст|одет|носит|всегда|как$|это$|наш|наша|главн|геро|актер|актрис|парень|дама|стать$|рост(?:ом)?$',
    'примет|двадцат|тридцат|сорок|пятьдесят|пятидесят|шестьдесят|шестидесят|см$|сантим|метр|м$|нарису|хочу$|нуж[не]|покажи|сделай|создай|мне$|striking|beautiful|handsome|very|a$|an$|the$|of$|her$|his$|on$|over$',
    'she$|he$|year|years|old$|aged|age$|is$|has$|wears|wearing|adult|pretty|attractive|draw$',
  ].join('|')})`,
  'u',
);
/** Size and side of a small thing: a scar, a beauty mark, a pair of glasses. */
const DETAIL =
  /^(?:лев|прав|маленьк|небольш|крошечн|тонк|узк|легк|едва|заметн|видн|стар(?:ый|ая|ое|ые|ым|ой)$|бел|светл|темн|длинн|коротк|глубок|аккурат|изящ|верхн|left$|right$|small|thin|old|white|tiny|long|faint)/u;

// ---- reading ----------------------------------------------------------------------------------------------------------

const soft = (text: string): string => text.toLowerCase().replace(/ё/g, 'е');

const saysNothing = (word: string): boolean => /^\d{0,3}$/.test(word) || FILLER.test(word);

interface Word {
  own: string;
  word: string;
  start: number;
  end: number;
}

const rowOf = (rows: Table, word: string): string | null =>
  rows.find(([stems]) => stems.test(word))?.[1] ?? null;

const SHADE: Readonly<Record<string, string>> = {
  темно: 'dark',
  светло: 'light',
  ярко: 'bright',
  бледно: 'pale',
  нежно: 'soft',
};
const SHADED = /^(темно|светло|ярко|бледно|нежно)(\p{L}{3,})$/u;
/** The colour that one word names: «зелёный», «тёмно-зелёный», «чёрно-белый». «Тёмно-» alone would lose the green. */
function colourIn(rows: Table, { own, word }: Word): string | null {
  const [, shade, rest] = SHADED.exec(word) ?? [];
  const halves = soft(own).split('-');
  const head = shade ?? (halves.length === 2 ? halves[0]! : null);
  if (head === null) return rowOf(rows, word);
  const whole = rows.find(([stems]) => (stems.exec(word)?.[0].length ?? 0) > head.length);
  if (whole) return whole[1];
  const second = rowOf(rows, rest ?? halves[1]!);
  if (second === null) return null;
  if (shade) return second.startsWith(SHADE[shade]!) ? second : `${SHADE[shade]} ${second}`;
  const first = rowOf(rows, head);
  if (first === null) return null;
  return second === first || second === 'DARK' || second === 'LIGHT' ? first : `${first} and ${second}`;
}

/** How a piece is joined to the one before it. */
type Joint = 'with' | 'in' | 'and' | 'comma' | null;

/** One idea of the line. A word is known as soon as something was read from it. */
class Piece {
  /** «без …», «нет …». */
  isWithout = false;
  /** After «кожа тёмная» stands «смуглая»: the ending may belong to the skin. */
  isDoubtful = false;
  /** «бороды нет»: it is said of what stands before it. */
  isNoneBefore = false;

  constructor(
    private readonly line: string,
    readonly joint: Joint,
    readonly words: Word[] = [],
    private readonly known = new Set<Word>(),
  ) {}

  /** The same words, nothing read yet. */
  again(more: readonly Word[] = []): Piece {
    const copy = new Piece(this.line, this.joint, [...this.words, ...more]);
    copy.isWithout = this.isWithout;
    copy.isDoubtful = this.isDoubtful;
    copy.isNoneBefore = this.isNoneBefore;
    return copy;
  }
  /** Some of the words. What is read there is read here too. */
  part(from: number, to: number): Piece {
    return new Piece(this.line, this.joint, this.words.slice(from, to), this.known);
  }
  /** Some of the words as a piece of their own. Only the first one is joined to what stands before. */
  cut(from: number, to = this.words.length): Piece {
    return new Piece(this.line, from === 0 ? this.joint : null, this.words.slice(from, to));
  }
  /** To try something without marking it. */
  trial(): Piece {
    return new Piece(this.line, this.joint, this.words, new Set(this.known));
  }
  topic(): Topic | null {
    return NOUNS.find(([, noun]) => this.words.some(({ word }) => noun.test(word)))?.[0] ?? null;
  }
  has(pattern: RegExp): boolean {
    let isThere = false;
    for (const one of this.words)
      if (pattern.test(one.word)) {
        this.known.add(one);
        isThere = true;
      }
    return isThere;
  }
  /** The first row of the table that a word fits. */
  take(rows: Table): string | null {
    for (const [stems, say] of rows)
      for (const one of this.words)
        if (!this.known.has(one) && stems.test(one.word)) {
          this.known.add(one);
          return say;
        }
    return null;
  }
  colour(rows: Table): string | null {
    for (const one of this.words) {
      const say = this.known.has(one) ? null : colourIn(rows, one);
      if (say === null) continue;
      this.known.add(one);
      return say;
    }
    return null;
  }
  /** Every word that fits a row. */
  takeAll(rows: Table, fits: (word: string) => boolean = () => true): string[] {
    const found: string[] = [];
    for (const one of this.words) {
      const say = this.known.has(one) || !fits(one.word) ? null : rowOf(rows, one.word);
      if (say === null) continue;
      this.known.add(one);
      if (!found.includes(say)) found.push(say);
    }
    return found;
  }
  isKnown(one: Word): boolean {
    return this.known.has(one) || saysNothing(one.word);
  }
  unread(): number {
    return this.words.filter((one) => !this.isKnown(one)).length;
  }
  isRead(): boolean {
    return this.unread() === 0;
  }
  /** As it stands in the line. */
  text(): string {
    const [starts, ends] = [this.words.map(({ start }) => start), this.words.map(({ end }) => end)];
    return this.words.length > 0 ? this.line.slice(Math.min(...starts), Math.max(...ends)) : '';
  }
}

const PLURAL = /(?:[ыи]е|[ыи]х|[ыи]ми)$/u;
/** «до плеч», «ниже лопаток», «слоновой кости», «молодой человек» and «песочные часы» are one word each: the end of one, the next. */
const JOINED: readonly (readonly [RegExp, RegExp])[] = [
  [
    /^(?:до|ниже|по)(?:середины)?$/u,
    /^(?:середины$|плеч|пояс|тали|лопат|груди$|спины$|подбородка$|скул$|уш)/u,
  ],
  [/^слонов(?:ой|ая|ую)$/u, /^кост/u],
  [/^молодой$/u, /^человек$/u],
  [/^песочн/u, /^час(?:ы|ов|ами)$/u],
];
const isJoined = (last: string, next: string): boolean =>
  JOINED.some(([one, other]) => one.test(last) && other.test(next));
const PARTS = /[\p{L}\d][\p{L}\d'’-]*|[,;:.!?()\n\r«»"“”]+|\s[-–—]\s/gu;

/** «борода не нужна», «не надо очков» */
const isNotWanted = (word: string, next: string): boolean =>
  word === 'не' && /^(?:нуж(?:ен|на|но|ны)|надо|хочу)$/u.test(next);

function piecesOf(line: string, name: string): Piece[] {
  const pieces: Piece[] = [];
  const names = new Set(soft(name).match(/\p{L}+/gu) ?? []);
  let now = new Piece(line, null);
  const cut = (joint: Joint) => {
    if (now.words.length > 0) pieces.push(...runOf(now));
    now = new Piece(line, joint);
  };
  const put = (own: string, start: number) => {
    const word = soft(own)
      .replace(/-/g, '')
      .replace(/^\d+(?=\p{L})/u, '');
    const end = start + own.length;
    const last = now.words.at(-1);
    if (last && isJoined(last.word, word))
      now.words.splice(-1, 1, {
        own: line.slice(last.start, end),
        word: last.word + word,
        start: last.start,
        end,
      });
    else now.words.push({ own, word, start, end });
  };
  /** «бороды нет», «очки не нужны» say it of what stands before them, «нет бороды» of what follows. */
  const none = (own: string, start: number, isAnyCase: boolean) => {
    const isNone = ({ word }: Word) => NONE_OF.test(word) || NONE_OR_SOME.test(word);
    let from = now.words.length;
    while (from > 0 && isNone(now.words[from - 1]!)) from -= 1;
    if (isAnyCase && from === now.words.length) {
      const noun = now.words.map(({ word }) => topicOf(word) !== null).lastIndexOf(true);
      if (noun >= 0 && now.words.slice(noun + 1).every(({ word }) => formsOfAdjective(word) !== null))
        from = noun;
    }
    const isBefore = from < now.words.length;
    if (isBefore) {
      const said = now.words.splice(from);
      if (from > 0) cut('comma');
      now.words.push(...said);
      now.isNoneBefore = true;
    } else cut('and');
    now.isWithout = true;
    now.words.push({ own, word: 'без', start, end: start + own.length });
    if (isBefore) cut(null);
  };
  const parts = [...line.matchAll(PARTS)];
  for (const [at, { 0: own, index }] of parts.entries()) {
    const word = soft(own);
    const next = parts[at + 1];
    const isLast = !next || !/[\p{L}\d]/u.test(next[0]);
    // «глаза: зелёные», «волосы — рыжие»
    if (/^(?::|\s[-–—]\s)$/u.test(own) && now.words.length === 1 && now.topic()) continue;
    // «не нужны»: read with «не».
    if (isNotWanted(soft(parts[at - 1]?.[0] ?? ''), word)) continue;
    if (!/[\p{L}\d]/u.test(own)) cut(own === ',' ? 'comma' : null);
    else if (names.has(word)) continue;
    else if (/^(?:с|со|в|во|with|in)$/u.test(word) && now.words.at(-1)?.word === 'не') {
      // «не с бородой»
      const no = now.words.pop()!;
      cut('and');
      now.isWithout = true;
      now.words.push({ ...no, word: 'без' });
    } else if (
      word === 'не' &&
      !now.topic() &&
      now.words.some((one) => SOMEBODY.test(one.word)) &&
      !isNotWanted(word, soft(next?.[0] ?? ''))
    ) {
      cut('comma');
      put(own, index);
    } else if (/^(?:с|со|with)$/u.test(word)) cut('with');
    else if (/^(?:в|во|in)$/u.test(word)) cut('in');
    // «глаза под густыми бровями» are two things, «родинка под глазом» is one.
    else if (/^(?:под|за|над)$/u.test(word) && now.topic() && now.topic() !== 'mark') cut('with');
    else if (/^(?:но|или|зато|but|or)$/u.test(word)) cut('comma');
    else if (/^(?:и|а|and)$/u.test(word)) {
      // «длинные и тёмные волосы» is one idea, «волосы до плеч и борода» are two.
      if (now.isWithout || now.topic() || now.words.some((one) => SOMEBODY.test(one.word))) cut('and');
    } else if (/^(?:без|ни|without|no)$/u.test(word)) {
      cut('and');
      now.isWithout = true;
      now.words.push({ own, word: 'без', start: index, end: index + own.length });
    } else if (/^(?:нет|никак(?:ой|ая|их|ие))$/u.test(word)) none(own, index, isLast);
    else if (isNotWanted(word, soft(next?.[0] ?? '')))
      none(line.slice(index, next!.index + next![0].length), index, true);
    else {
      // «женщина-врач» are two words, «серо-голубой» is one.
      const [, who, rest] = /^(\p{L}+)-(\p{L}+)$/u.exec(own) ?? [];
      if (who && (WOMAN.test(soft(who)) || MAN.test(soft(who)))) {
        put(who, index);
        put(rest!, index + who.length + 1);
      } else put(own, index);
    }
  }
  cut(null);
  return share(goOn(pieces));
}

/** Whose ending an adjective has. In the other cases nobody can tell. */
const genderOf = (word = ''): string | null => {
  const ending = /(ая|яя|ый|ий|ой|ое|ее|ые|ие)$/u.exec(word)?.[1];
  // «телосложение» and «выражение» are nouns.
  if (!ending || topicOf(word) || /(?:[аея]ни|ти)е$/u.test(word)) return null;
  return ending === 'яя'
    ? 'ая'
    : /^[иоы]й$/u.test(ending)
      ? 'ый'
      : ending.replace('ее', 'ое').replace('ие', 'ые');
};

/** What an ending says: number or gender, then the case. «mn» is «прямой» and «нос», «pi» is «тёмными» and «глазами». */
type Forms = readonly string[];
const endings = (...rows: readonly (readonly [string, string])[]): readonly (readonly [RegExp, Forms])[] =>
  rows.map(([ends, forms]) => [new RegExp(`(?:${ends})$`, 'u'), forms.split(' ')]);
const ADJECTIVE_ENDS = endings(
  ['ый|ий', 'mn'],
  ['ой', 'mn fo'],
  ['ей', 'fo'],
  ['ая|яя|ья', 'fn'],
  ['ое|ее|ье', 'nn'],
  ['ые|ие|ьи', 'pn'],
  ['ую|юю', 'fa'],
  ['ого|его', 'mg'],
  ['ому|ему', 'md'],
  ['ым|им', 'mi pd'],
  ['ом|ем', 'ml'],
  ['ых|их', 'pg'],
  ['ыми|ими', 'pi'],
  // «собраны», «распущены»
  ['[аея]ны|яты|иты', 'pn'],
);
const NOUN_ENDS = endings(
  ['^глаза', 'pn'],
  ['^мужчина|^парень', 'mn'],
  ['^мужчину', 'mg'],
  ['^леди', 'fn'],
  ['^(?:каре|пальто|боди|худи|пикси)', 'mn nn mg md mi ml'],
  ['ами|ями', 'pi'],
  ['ах|ях|ов|ев', 'pg'],
  ['ам|ям', 'pd'],
  ['ом|ем', 'mi'],
  ['ой|ей|ью', 'fo pg'],
  ['[ьи]е', 'nn ml fo'],
  ['е', 'fo ml'],
  ['о', 'nn'],
  ['[ая]', 'fn mg'],
  ['[ыи]', 'pn fo'],
  ['[ую]', 'fa md ml'],
  ['ь', 'fn fa mn'],
  ['й|[бвгджзклмнпрстфхцчшщ]', 'mn pg'],
);
const formsIn = (rows: readonly (readonly [RegExp, Forms])[], word: string): Forms | null =>
  rows.find(([end]) => end.test(word))?.[1] ?? null;
/** Null for everything that is no adjective, and for words that say nothing: «красивые» may stand anywhere. */
const formsOfAdjective = (word: string): Forms | null =>
  word.length < 4 ||
  saysNothing(word) ||
  topicOf(word) ||
  SOMEBODY.test(word) ||
  /(?:[аея]ни|ти)е$/u.test(word)
    ? null
    : formsIn(ADJECTIVE_ENDS, word);
/** «челкой голубые» do not belong together, «голубые глаза» do. When nobody can tell, they may. */
const agree = (adjective: string, noun: Forms | null): boolean => {
  const forms = noun && formsOfAdjective(adjective);
  return !forms || forms.some((form) => noun.includes(form));
};

/** Nouns of these say nothing alone: «волосы и борода седые» without the last word. */
const NEEDS_A_WORD: readonly (Topic | null)[] = [
  'hair',
  'eyes',
  'brows',
  'nose',
  'lips',
  'face',
  'skin',
  'build',
];
/** «волосы» with nothing beside it. «Каре» alone says something. */
function isBare(piece: Piece): boolean {
  if (piece.isWithout || !NEEDS_A_WORD.includes(piece.topic())) return false;
  if (!piece.words.every(({ word }) => topicOf(word) !== null || /^(?:цвет|ее|его)$/u.test(word)))
    return false;
  const look = emptyLook();
  readPiece(piece.again(), look);
  return JSON.stringify(look) === JSON.stringify(emptyLook());
}

/** A noun of a run with what can only belong to it: «шрам на щеке», «глаза цвета моря», «подруга главного героя». */
interface Unit {
  from: number;
  to: number;
  /** `other`: a noun that no table knows. `not`: «не очень длинные». */
  kind: 'topic' | 'person' | 'other' | 'not';
  forms: Forms | null;
}
/** Begins a phrase that says more about a noun. */
const LINKS = /^(?:на|под|над|за|у|через|около|возле|вокруг|из|от|для|поверх|цвета)$/u;
/** «на щеке шрам»: such a phrase may also stand before its noun. */
const PLACE = /^(?:на|под|над|за|у|через|около|возле)$/u;
const PRONOUN = /^(?:нее|ней|него|нем|них|меня)$/u;
const BODY_PART =
  /^(?:глаз|ух|уш|лб|запяст|ладон|рук|ног|спин|груд|живот|локт|пальц|затыл|голов|перенос|ключиц|бедр|колен)/u;
/** Two nouns for one thing: «стрижка каре», «черты лица». */
const isOneThing = (first: string, second: string): boolean =>
  (/^(?:стриж|причес|волос)/u.test(first) &&
    /^(?:каре$|боб$|ежик|пикси$|хвост|пуч|кос|кудр|локон|волн|ирокез|дред)/u.test(second)) ||
  (/^(?:форм|овал|черт|кож|цвет$)/u.test(first) &&
    /^(?:лица|глаз|губ|бровей|волос|носа|кожи|подбородка|скул)$/u.test(second));

function unitsOf(piece: Piece): Unit[] {
  const { words } = piece;
  const wordAt = (at: number): string => words[at]?.word ?? '';
  // «косой пробор»
  const adjective = words.some(({ word }) => /^(?:пробор|челк)/u.test(word)) ? BRAID : null;
  const isNoun = (at: number) => topicOf(wordAt(at)) !== null && !adjective?.test(wordAt(at));
  const units: Unit[] = [];
  /** The start of a phrase that stands before its noun. */
  let ahead: number | null = null;
  const add = (kind: Unit['kind'], at: number, to: number, forms: Forms | null) => {
    units.push({ from: ahead ?? at, to, kind, forms });
    ahead = null;
  };
  const isRead = (at: number, others: readonly number[]) => {
    const one = new Piece(
      '',
      null,
      [...others, at].sort((a, b) => a - b).map((place) => words[place]!),
    );
    readPiece(one, emptyLook());
    return one.isKnown(words[at]!);
  };
  /** A word that goes with a noun, or with the person: anything but another noun. */
  const isLoose = (at: number) => {
    const word = wordAt(at);
    if (saysNothing(word) || /(?:[ыи]й|[ая]я|[оеыи]е|[ую]ю|[ое]го|[ое]му|[ыи]х|[ыи]ми|ьи)$/u.test(word))
      return true;
    const nouns = words.map((_, place) => isNoun(place));
    const [before, after] = [nouns.lastIndexOf(true, at), nouns.indexOf(true, at)];
    const near = [before, after].filter((place) => place >= 0);
    return (
      (after >= 0 && formsOfAdjective(word) !== null && agree(word, formsIn(NOUN_ENDS, wordAt(after)))) ||
      [[], ...near.map((place) => [place])].some((others) => isRead(at, others))
    );
  };
  for (let at = 0; at < words.length; at += 1) {
    const word = wordAt(at);
    const last = units.at(-1);
    const isNext = last?.to === at && last.kind !== 'not';
    if (word === 'не') {
      let to = at + 1;
      while (/^(?:очень|слишком|такой|такая|такие|совсем)$/u.test(wordAt(to))) to += 1;
      if (formsOfAdjective(wordAt(to)) !== null && isNoun(to + 1)) to += 1;
      add('not', at, Math.min(to + 1, words.length), null);
      at = to;
    } else if (word === 'цвета' && /[ое]го$/u.test(wordAt(at - 1))) {
      // «волосы тёмного цвета», «тёмного цвета волосы»
      if (last?.kind === 'topic') last.to = at + 1;
      else ahead = at - 1;
    } else if (LINKS.test(word) && at + 1 < words.length && !PRONOUN.test(wordAt(at + 1))) {
      let to = at + 1;
      while (
        to + 1 < words.length &&
        !isNoun(to) &&
        !BODY_PART.test(wordAt(to)) &&
        (/^вс[юейм]{1,2}$/u.test(wordAt(to)) || formsIn(ADJECTIVE_ENDS, wordAt(to)) !== null)
      )
        to += 1;
      to += 1;
      let next = to;
      while (formsOfAdjective(wordAt(next)) !== null) next += 1;
      // «на каблуках» is worn, not a place.
      if (topicOf(wordAt(to - 1)) === 'clothes') continue;
      const isAtNext =
        PLACE.test(word) &&
        /^(?:mark|clothes)$/u.test(topicOf(wordAt(next)) ?? '') &&
        !(isNext && topicOf(wordAt(at - 1)) === 'mark');
      if (isAtNext) ahead = at;
      else if (last && last.kind !== 'not') last.to = to;
      at = to - 1;
    } else if (isNoun(at)) {
      const forms = formsIn(NOUN_ENDS, word);
      if (isNext && isOneThing(wordAt(at - 1), word)) {
        last.to = at + 1;
        last.forms = [...(last.forms ?? []), ...(forms ?? [])];
      } else if (wordAt(at - 1) === 'цвет') add('topic', at - 1, at + 1, ['mn', ...(forms ?? [])]);
      else add('topic', at, at + 1, forms);
    } else if (SOMEBODY.test(word) || RELATIVE.test(word)) {
      // «муж героини»: the first one is the person.
      if (isNext && last.kind === 'person') last.to = at + 1;
      else add('person', at, at + 1, formsIn(NOUN_ENDS, word));
    } else if (isNext && last.kind === 'person' && (OF_THE_STORY.test(word) || saysNothing(word)))
      last.to = at + 1;
    else if (!isLoose(at)) {
      // «татуировка дракона»
      if (isNext) last.to = at + 1;
      else add('other', at, at + 1, formsIn(NOUN_ENDS, word));
    }
  }
  return units;
}

/** Said of things as well as of people: beside «голос» nobody knows that «низкий» is the person. */
const OF_THINGS =
  /^(?:низк|(?:не)?высок|широк|узк|тонк|крупн|плотн|полн|больш|маленьк|холодн|тепл|мягк|нежн|остр|тяжел|сильн|крепк|жестк)/u;
/** So many adjectives may stand beside one noun. */
const REACH = 6;
/**
 * «длинные волосы карие глаза», written without commas. Every noun takes the words beside it that agree with it and that its
 * table knows; what stands alone is about the person. Of all ways to cut the line the one with the fewest open words wins.
 */
function runOf(piece: Piece): Piece[] {
  if (piece.isWithout) return withoutOf(piece);
  const { words } = piece;
  // English has no endings, and "a coat over a black shirt" is one idea.
  if (words.some(({ word }) => /^(?:on|over|of)$/u.test(word))) return [piece];
  const units = unitsOf(piece);
  if (units.every(({ kind }) => kind === 'person')) {
    /** «стройная, высокий»: they do not belong together. */
    const breaks = words.flatMap((_, at) => {
      const [before, now] = [genderOf(words[at - 1]?.word), genderOf(words[at]!.word)];
      return before && now && before !== now ? [at] : [];
    });
    return [0, ...breaks].map((from, index) => piece.cut(from, breaks[index]));
  }
  const costOf = (from: number, to: number): number => {
    const one = piece.cut(from, to);
    readPiece(one, emptyLook());
    return one.unread() * 10;
  };
  const isSaid = ({ word }: Word) => !saysNothing(word);
  const mayBelong = (at: number, unit: Unit | undefined): boolean => {
    if (unit?.kind !== 'topic' || unit.to - unit.from > 1) return false;
    // «смуглая кожа высокая»: the noun has its word already.
    const own = words[unit.from - 1]?.word ?? '';
    if (at !== unit.from - 1 && formsOfAdjective(own) && agree(own, unit.forms)) return false;
    return OF_THINGS.test(words[at]!.word) && agree(words[at]!.word, unit.forms);
  };
  /** Words between two nouns that belong to neither. `index`: the noun after them. */
  const alone = (from: number, to: number, index: number): number => {
    if (!words.slice(from, to).some(isSaid)) return 0;
    const isDoubtful =
      (units[index - 1]?.to === from && mayBelong(from, units[index - 1])) ||
      (units[index]?.from === to && mayBelong(to - 1, units[index]));
    return 3 + costOf(from, to) + (isDoubtful ? 10 : 0);
  };
  const beside = ({ from, to, kind, forms }: Unit, start: number, end: number): number => {
    const [before, after] = [words.slice(start, from), words.slice(to, end)];
    // «волосы и борода седые»: after the second noun the plural is about both.
    const later = piece.joint === 'and' && from === units[0]!.from && forms ? [...forms, 'pn', 'pi'] : forms;
    const isStrange =
      kind === 'not'
        ? before.length + after.length > 0
        : before.some(({ word }) => !agree(word, forms)) || after.some(({ word }) => !agree(word, later));
    if (isStrange) return 1000;
    if (kind === 'person') return costOf(start, end);
    // In doubt an adjective stands before its noun.
    const late = after.filter(isSaid).length;
    if (kind !== 'topic') return 10 + late;
    return costOf(start, end) + late + (isBare(piece.cut(start, end)) ? 5 : 0);
  };
  interface Way {
    cost: number;
    cuts: readonly number[];
  }
  const known = new Map<string, Way>();
  const best = (index: number, from: number): Way => {
    const unit = units[index];
    if (!unit) return { cost: alone(from, words.length, index), cuts: [from] };
    const key = `${index} ${from}`;
    const found = known.get(key);
    if (found) return found;
    let way: Way | null = null;
    const last = Math.min(units[index + 1]?.from ?? words.length, unit.to + REACH);
    for (let start = Math.max(from, unit.from - REACH); start <= unit.from; start += 1)
      for (let end = unit.to; end <= last; end += 1) {
        const rest = best(index + 1, end);
        const cost = alone(from, start, index) + beside(unit, start, end) + rest.cost;
        if (!way || cost < way.cost) way = { cost, cuts: [from, start, ...rest.cuts] };
      }
    known.set(key, way!);
    return way!;
  };
  const cuts = [...new Set([...best(0, 0).cuts, words.length])];
  return cuts.slice(0, -1).map((from, index) => piece.cut(from, cuts[index + 1]));
}

/** «без очков борода»: «без» reaches the genitives after it. Another noun begins something new. */
function withoutOf(piece: Piece): Piece[] {
  if (piece.isNoneBefore) return [piece];
  const { words } = piece;
  /** After «без» and after «на»: adjectives, then one noun. */
  const nounFrom = (at: number): number => {
    let to = at;
    while (
      to + 1 < words.length &&
      !topicOf(words[to]!.word) &&
      /(?:[ое]го|[ое]й|[ое]м|[ыи]х)$/u.test(words[to]!.word)
    )
      to += 1;
    return to + 1;
  };
  let end = nounFrom(1);
  while (end < words.length)
    if (AT.test(words[end]!.word)) end = nounFrom(end + 1);
    else if (NONE_OF.test(words[end]!.word)) end += 1;
    else break;
  if (end >= words.length) return [piece];
  const own = piece.cut(0, end);
  own.isWithout = true;
  const rest = runOf(piece.cut(end));
  // «без очков татуировки»: nobody can tell.
  rest[0]!.isDoubtful = NONE_OR_SOME.test(words[end]!.word);
  return [own, ...rest];
}

/** What «без» may go on to: «без бороды и усов». The second group is also «татуировки на шее», which somebody has. */
const NONE_OF =
  /^(?:бороды$|щетины$|ус(?:ов|иков)$|очков$|шрам(?:ов|а)$|рубц|веснушек$|родинок$|татуировок$|тату$|морщин$|серег$|сережек$|украшений$|колец$|пирсинга$|макияжа$|косметики$|помады$|челки$|волос$|седины$|улыбки$|маникюра$|\p{L}+(?:ого|его|ых|их)$)/u;
const NONE_OR_SOME = /^(?:родинки|татуировки|тату|морщины|косы|стрелки|ямочки)$/u;

const AT = /^(?:на|под|над)$/u;
/** Gives a piece what the one before it says about it too. */
function goOn(pieces: readonly Piece[]): Piece[] {
  const joined: Piece[] = [];
  // «усов и бороды нет»
  for (let at = pieces.length - 1; at > 0; at -= 1) {
    const [before, piece] = [pieces[at - 1]!, pieces[at]!];
    const isNext = piece.joint === 'and' || piece.joint === 'comma';
    if (piece.isNoneBefore && isNext && NONE_OF.test(before.words[0]!.word))
      before.isWithout = before.isNoneBefore = true;
  }
  for (const piece of pieces) {
    const before = joined.at(-1);
    const isNext = piece.joint === 'and' || piece.joint === 'comma';
    if (before?.isWithout && isNext && !piece.isWithout) {
      const [first] = piece.words;
      const isEither = NONE_OR_SOME.test(first!.word);
      if (isEither && (piece.joint === 'comma' || piece.words.length > 1)) piece.isDoubtful = true;
      else if (isEither || NONE_OF.test(first!.word)) piece.isWithout = true;
    } else if (
      // «шрам на лбу и щеке»
      piece.joint === 'and' &&
      before?.topic() === 'mark' &&
      before.words.some(({ word }) => AT.test(word)) &&
      (piece.words.length === 1 || AT.test(piece.words[0]!.word))
    ) {
      before.words.push(...piece.words);
      continue;
    } else if (
      // «волосы тёмные, длинные»: what follows alone in the plural belongs to the noun before it.
      isNext &&
      before?.topic() &&
      !piece.topic() &&
      piece.words.every(({ word }) => PLURAL.test(word))
    ) {
      before.words.push(...piece.words);
      continue;
    } else if (
      // «длинные, густые, чёрные волосы»
      isNext &&
      before &&
      !before.isWithout &&
      before.words.every(({ word }) => PLURAL.test(word)) &&
      (piece.topic() ? PLURAL.test(piece.words[0]!.word) : piece.words.every(({ word }) => PLURAL.test(word)))
    ) {
      before.words.push(...piece.words);
      continue;
    }
    joined.push(piece);
  }
  return joined;
}

/** «волосы и борода седые», «чёрные глаза и волосы»: one adjective for both, when both can have it. */
function share(pieces: Piece[]): Piece[] {
  const isAlone = (piece: Piece) => isBare(piece) || (piece.words.length === 1 && piece.topic() === 'beard');
  const given = new Set<Piece>();
  const give = (from: Piece | undefined, to: Piece, isAfter: boolean): boolean => {
    const topic = from?.topic() ?? null;
    if (!from || from.isWithout || !(NEEDS_A_WORD.includes(topic) || topic === 'beard')) return false;
    const noun = from.words.findIndex(({ word }) => topicOf(word) !== null);
    const said =
      isAfter && !given.has(from)
        ? from.words.slice(noun + 1)
        : given.has(from)
          ? from.words
          : from.words.slice(0, noun);
    const forms = formsIn(NOUN_ENDS, to.words[0]!.word);
    for (const one of said) {
      const own = formsOfAdjective(one.word);
      if (!own || !(own.includes('pn') || own.includes('pi') || (agree(one.word, forms) && !isAfter)))
        continue;
      if (to.topic() === 'beard' && rowOf(BEARD_COLOUR, one.word) === null) continue;
      const both = to.again([one]);
      readPiece(both, emptyLook());
      if (both.isRead()) {
        to.words.push(one);
        given.add(to);
      }
    }
    return given.has(to);
  };
  const isAnd = (piece: Piece | undefined) => piece?.joint === 'and';
  for (let at = pieces.length - 2; at >= 0; at -= 1) {
    const [piece, next] = [pieces[at]!, pieces[at + 1]!];
    if (isAlone(piece) && (isAnd(next) || (next.joint === 'comma' && given.has(next))))
      give(next, piece, true);
  }
  for (let at = 1; at < pieces.length; at += 1) {
    const [piece, before] = [pieces[at]!, pieces[at - 1]!];
    if (isAlone(piece) && (isAnd(piece) || (piece.joint === 'comma' && isAnd(pieces[at + 1]))))
      give(before, piece, false);
  }
  return pieces;
}

/** «кожа тёмная, смуглая»: after a noun with its adjective the next adjective of the same gender may belong to it too. */
function mayGoOn(before: Piece, piece: Piece | undefined): piece is Piece {
  if (!piece || (piece.joint !== 'and' && piece.joint !== 'comma') || piece.isWithout || piece.topic())
    return false;
  const last = before.words.at(-1)?.word;
  const gender = genderOf(last);
  const isAfterNoun = before.isDoubtful || (before.topic() !== null && topicOf(last ?? '') === null);
  return isAfterNoun && gender !== null && gender === genderOf(piece.words[0]?.word);
}

const an = (text: string): string => `${/^(?:[aeio]|8\d)/i.test(text) ? 'an' : 'a'} ${text}`;

/** What is still open while the line is read. */
interface Draft extends ActorLook {
  moustache: string | null;
  isShaven: { chin: boolean; lip: boolean };
  isTied: boolean;
}

/** Where a scar or a beauty mark sits. `{side}` is left or right. */
const SCAR_PLACES = table(
  ['бров|eyebrow|brow', 'a thin old white scar through the {side} eyebrow'],
  ['щек|cheek$', 'a thin old white scar on the {side} cheek'],
  ['скул|cheekbone', 'a thin old white scar on the {side} cheekbone'],
  ['подбород|chin', 'a short white scar on the chin'],
  ['ше[яеию]$|neck', 'a thin white scar on the neck'],
  ['лоб|лбу|forehead', 'a thin white scar on the forehead'],
  ['нос|перенос|nose', 'a thin white scar across the bridge of the nose'],
  ['вис(?:ок|к)|temple', 'a thin white scar at the {side} temple'],
);
const MOLE_PLACES = table(
  ['глаз|eye', 'a tiny beauty mark under the {side} eye'],
  ['щек|cheek', 'a small beauty mark on the {side} cheek'],
  ['подбород|chin', 'a small beauty mark on the chin'],
  ['ше[яеию]$|neck', 'a small beauty mark on the neck'],
);

function readMark(piece: Piece, look: Draft): void {
  const side = piece.has(/^(?:прав|right)/u) ? 'right' : 'left';
  const isBelow = piece.has(/^(?:нижн|lower|below)/u);
  piece.has(/^(?:лиц|face$)/u);
  const [isScar, isMole] = [piece.has(SCAR), piece.has(MOLE)];
  const isAtLip = piece.has(/^(?:губ|lip)/u);
  const place = isScar ? piece.take(SCAR_PLACES) : isMole ? piece.take(MOLE_PLACES) : null;
  const isGold = GLASSES.test(piece.words.at(-1)?.word ?? '') && piece.has(/^(?:золот|gold)/u);
  const isBlack = piece.words.some(({ word }) => /^оправ/u.test(word)) && piece.has(/^(?:черн|black)/u);
  const isLarge = piece.words.some(({ word }) => EARRINGS.test(word)) && piece.has(/^(?:крупн|больш|длинн)/u);
  // Dark glasses hide the eyes, and these four pictures are there to show them.
  if (
    piece.words.some(({ word }) => /^очк/u.test(word)) &&
    piece.words.some(({ word }) => /^(?:темн|солн|черн)/u.test(word))
  )
    return;
  const metal =
    piece.words.some(({ word }) => EARRINGS.test(word)) &&
    piece.take(table(['золот|gold', 'gold'], ['серебр|silver', 'silver'], ['жемч|pearl', 'pearl']));
  piece.has(DETAIL);
  const isTattoo = piece.has(TATTOO);
  const isOnNeck = isTattoo && piece.has(/^(?:ше[яеию]|neck)/u);
  const [isGlasses, isEarrings, isFreckles] = [piece.has(GLASSES), piece.has(EARRINGS), piece.has(FRECKLES)];
  // A place that no portrait shows («на спине») stays in his words, and nothing is put on the face instead.
  const isClear = piece.isRead();
  if (isAtLip) {
    if (isScar) look.marks.push(`a small white scar ${isBelow ? 'below the lower' : 'above the upper'} lip`);
    if (isMole) look.marks.push(`a small beauty mark ${isBelow ? 'below' : 'above'} the lip`);
  } else if (place) look.marks.push(place.replace('{side}', side));
  else if (isClear && isScar) look.marks.push(`a thin old white scar through the ${side} eyebrow`);
  else if (isClear && isMole) look.marks.push(`a tiny beauty mark under the ${side} eye`);
  if (isFreckles) piece.has(/^(?:нос|переносиц|щек|плеч)/u);
  if (isFreckles) look.marks.push('light freckles across the nose and cheeks');
  if (isTattoo && (isOnNeck || isClear)) look.marks.push('a small dark tattoo on the side of the neck');
  if (isGlasses && isClear) {
    // «в очках в чёрной оправе»
    if (isGold || isBlack) look.marks = look.marks.filter((mark) => !mark.endsWith('glasses'));
    if (!look.marks.some((mark) => mark.endsWith('glasses')))
      look.marks.push(`thin ${isGold ? 'gold' : isBlack ? 'black' : 'metal'}-framed glasses`);
  }
  if (isEarrings)
    look.marks.push(`${isLarge ? 'large' : 'small'} elegant ${metal ? `${metal} ` : ''}earrings`);
}

function readBeard(piece: Piece, look: Draft): void {
  if (piece.has(/^(?:щетин|небритост|stubble)/u)) {
    piece.has(/^(?:легк|небольш|коротк|аккурат|трехдневн|недельн|light)/u);
    look.beard = piece.has(/^(?:густ|тяжел|темн|heavy)/u) ? 'heavy stubble' : 'light stubble';
    return;
  }
  const isMoustache = piece.has(/^(?:ус(?:ы|ами|ов|ики|иками|иков)$|moustache|mustache)/u);
  const isGoatee = piece.has(/^(?:эспаньолк|козлин)/u);
  piece.has(/^(?:бород|beard)/u);
  const size = piece.take(BEARD_SIZE);
  const colour = piece.take(BEARD_COLOUR);
  piece.has(/^(?:коротк|аккурат|ухож|short)/u);
  if (isMoustache)
    look.moustache = `a ${size === null || size === 'short' ? 'neat' : 'thick'}${colour ? ` ${colour}` : ''} moustache`;
  else if (isGoatee) look.beard = `a neat${colour ? ` ${colour}` : ''} goatee`;
  else
    look.beard = `a ${size ?? 'short'}${colour ? ` ${colour}` : size === null || size === 'short' ? ' well-groomed' : ''} beard`;
}

function readHair(piece: Piece, look: Draft): void {
  const { hair } = look;
  const style = (say: string) => {
    if (!hair.styles.includes(say)) hair.styles.push(say);
  };
  if (piece.has(/^виск/u)) {
    if (piece.has(/^(?:сед|просед|серебр|бел)/u)) look.marks.push('silver hair at the temples');
    else if (piece.has(/^(?:выбрит|брит|коротк)/u)) style('shaved short at the temples');
    return;
  }
  if (piece.has(/^(?:седин|просед)/u)) {
    piece.has(/^(?:легк|ранн|благород|заметн|рыжеват|первая)/u);
    look.marks.push('fine streaks of silver in the hair');
    return;
  }
  if (piece.has(/^пряд/u)) {
    const colour = piece.colour(HAIR_COLOUR);
    const shade = colour === null || colour === 'LIGHT' ? 'silver' : colour === 'DARK' ? 'dark' : colour;
    look.marks.push(`one ${shade} streak in the hair`);
    return;
  }
  const isFringe = piece.has(/^(?:челк|fringe|bangs)/u);
  const isParting = piece.has(/^(?:пробор|parting)/u);
  if (isFringe || isParting) {
    const isSide = piece.has(/^(?:кос|бок|набок|сбоку|лев|прав|справа|слева|side)/u);
    const isDeep = isParting && piece.has(/^(?:глубок|deep)/u);
    const isLong = isFringe && piece.has(/^(?:длинн|удлин|long)/u);
    const isMiddle = piece.has(/^(?:прям|ровн|централ|посередин|густ|коротк|straight|centre|center)/u);
    if (isParting)
      style(
        isSide || isDeep
          ? 'with a deep side parting'
          : isMiddle
            ? 'with a centre parting'
            : 'with a clean parting',
      );
    if (isFringe)
      style(isSide ? 'with a side-swept fringe' : isLong ? 'with a long fringe' : 'with a straight fringe');
  }
  if (piece.has(/^(?:хвост|ponytail)/u))
    style(
      piece.has(/^(?:низк|low)/u)
        ? 'in a sleek low ponytail'
        : piece.has(/^(?:высок|туго|high)/u)
          ? 'in a high tight ponytail'
          : 'in a sleek ponytail',
    );
  if (piece.has(/^(?:пуч(?:ок|к)|bun$|chignon)/u))
    style(
      piece.has(/^(?:высок|high)/u)
        ? 'in a high bun'
        : piece.has(/^(?:низк|low)/u)
          ? 'in a sleek low chignon'
          : 'in a neat bun',
    );
  if (!isFringe && !isParting && piece.has(BRAID)) {
    piece.has(/^(?:толст|туг)/u);
    const isTwo =
      piece.has(/^(?:две|двумя|two)$/u) ||
      piece.words.some(({ word }) => /^кос(?:ы|ами|ички|ичками)$/u.test(word));
    style(
      piece.has(/^(?:корон|вокруг)/u)
        ? 'in a braided crown'
        : isTwo
          ? 'in two long braids'
          : 'in one long tight braid',
    );
  }
  const colour = piece.colour(HAIR_COLOUR);
  hair.colour = colour ?? hair.colour;
  // «чёрные как смоль»
  piece.takeAll(HAIR_COLOUR.filter(([, say]) => say === colour));
  hair.length = (piece.take(HAIR_LENGTH) as HairLength | null) ?? hair.length;
  if (piece.has(/^плеч[ое]$/u)) {
    piece.has(/^(?:на|одно|лев|прав)/u);
    style('swept over one shoulder');
  }
  piece.takeAll(HAIR_STYLE).forEach(style);
  if (piece.has(/^(?:собран|убран|забран|стянут|подвяз|заплет)/u)) look.isTied = true;
  piece.has(new RegExp(`^(?:волос|стриж|причес|шевелюр|hair|${HAIR_FILLER})`, 'u'));
}

function readEyes(piece: Piece, look: Draft): void {
  if (piece.has(/^(?:ресниц|lashes)/u)) {
    if (piece.has(/^(?:длинн|густ|пышн|черн|long|thick)/u)) look.bones.push('long thick dark lashes');
    return;
  }
  if (piece.has(/^век/u)) {
    look.eyes.push(...piece.takeAll(LIDS));
    return;
  }
  piece.has(/^(?:глаз|eye)/u);
  if (piece.words.some(({ word }) => /^глубок/u.test(word))) piece.has(/^посаж/u);
  look.eyes.push(...piece.takeAll(EYE_KIND));
  look.eyeColour = piece.colour(EYE_COLOUR) ?? look.eyeColour;
}

function readLips(piece: Piece, look: Draft): void {
  piece.has(/^(?:губ|помад|lip)/u);
  const colour = piece.take(LIP_COLOUR);
  const shape = piece.take(LIP_SHAPE);
  // «цвета тёмной розы»
  if (colour === 'deep rose') piece.has(/^(?:темн|нежн)/u);
  if (colour === 'nude') look.lips = `${shape ? `${shape} ` : ''}natural nude lips`;
  else if (colour) look.lips = `${shape ?? 'full'} lips in ${colour}`;
  else if (shape) look.lips = `${shape} lips`;
}

function readFace(piece: Piece, look: Draft): void {
  piece.has(/^(?:форм[аыу]$|shape)/u);
  // The usual meaning of a noun holds only when every word beside it is understood: «низкие скулы» are not high.
  const push = (say: string) => {
    if (piece.isRead()) look.bones.push(say);
  };
  if (piece.has(/^(?:скул|cheekbone)/u)) {
    const isBroad = piece.has(/^(?:широк|wide|broad)/u);
    piece.has(/^(?:высок|остр|выраж|четк|выдающ|точен|резк|прям|high|sharp)/u);
    push(isBroad ? 'broad high cheekbones' : 'very high sculpted cheekbones');
  }
  if (piece.has(/^(?:челюст|jaw)/u)) {
    piece.has(/^(?:квадрат|сильн|мощн|тяжел|широк|остр|четк|волев|strong|square|sharp)/u);
    push('a strong defined jaw');
  }
  if (piece.has(/^(?:лоб$|лба$|лбом$|forehead)/u)) {
    if (piece.has(/^(?:высок|больш|открыт|широк|high|broad)/u)) look.bones.push('a high forehead');
    return;
  }
  if (piece.has(/^(?:подбород|chin$)/u)) {
    const chin = piece.take(CHIN);
    if (chin === 'a dimpled chin') piece.has(/^(?:глубок|легк|небольш|маленьк)/u);
    if (chin) look.bones.push(chin);
  } else if (piece.has(/^(?:щек|cheeks?$)/u)) {
    look.bones.push(...piece.takeAll(CHEEKS));
    piece.has(/^(?:глубок|легк)/u);
  } else if (piece.has(/^(?:ямоч|dimple)/u)) push('dimples in the cheeks');
  if (piece.has(/^(?:черт|features)/u)) {
    piece.has(/^лиц/u);
    look.bones.push(...piece.takeAll(FEATURES));
  } else if (piece.has(/^(?:лиц|face$)/u) || piece.topic() === 'face') {
    const shapes = piece.takeAll(FACE_SHAPE);
    if (shapes.length > 0) look.face = `${an(shapes.join(' '))} face`;
    if (shapes.includes('oval')) piece.has(/^(?:мягк|правильн|четк)/u);
    look.bones.push(...piece.takeAll(FEATURES));
  }
}

function readClothes(piece: Piece, look: Draft): void {
  const row = GARMENTS.find(([noun]) =>
    piece.words.some(({ word }) => noun.test(word) && !/^джинсов/u.test(word)),
  );
  // «джинсовая» alone says no garment.
  if (!row) return;
  const [noun, garment, part, isPlural] = row;
  // «в хорошей форме»
  if (garment === 'uniform' && piece.has(/^(?:хорош|отличн|прекрасн|физическ|идеальн|спортивн)/u)) {
    piece.has(noun);
    look.build.push('an athletic toned figure');
    return;
  }
  const fit = piece.takeAll(FIT);
  const colour = piece.colour(COLOUR);
  const cloth = piece.take(CLOTH);
  piece.has(noun);
  piece.has(/^(?:легк|тонк|изящ|мягк)/u);
  if (part === 'feet') piece.has(/^(?:высок|high)/u);
  // A second «пальто» only says more about the first one: «пальто, которое он не снимает», «это костюм одной ночи».
  const isSame = look.clothes.some(({ say, part: worn }) =>
    piece.isRead()
      ? fit.length === 0 && !colour && !cloth && say.endsWith(` ${garment}`)
      : worn === part || worn === 'all' || part === 'all',
  );
  if (isSame) return;
  const isTracksuit = garment === 'suit' && fit.includes('sports');
  const isRobe =
    garment === 'medical coat' &&
    (cloth !== null || (colour !== null && colour !== 'white')) &&
    !fit.includes('medical');
  const words = [
    ...fit.filter((word) => !PURPOSE.test(word)),
    colour,
    cloth,
    ...fit.filter((word) => PURPOSE.test(word) && !isTracksuit),
    isTracksuit ? 'tracksuit' : isRobe ? 'robe' : garment,
  ]
    .filter((word): word is string => word !== null)
    .join(' ');
  look.clothes.push({ say: isPlural ? words : an(words), part });
}

function readBuild(piece: Piece, look: Draft): void {
  for (const [noun, kinds, usual] of BUILD_PART) {
    if (!piece.words.some(({ word }) => noun.test(word))) continue;
    const say = piece.take(kinds);
    // «и руках» after a tattoo says nothing about a build: it stays unread.
    if (say || usual) piece.has(noun);
    if (say) {
      look.build.push(say);
      // «сильные широкие плечи»
      piece.takeAll(kinds.filter(([, same]) => same === say));
      piece.has(/^(?:пловц|атлет|модел)/u);
    } else if (usual && piece.isRead()) look.build.push(usual);
  }
  if (piece.has(/^(?:фигур|телослож|тел(?:о|а|ом)$|build$|figure|body$)/u))
    look.build.push(...piece.takeAll(BUILD_KIND));
  // «песочные часы»
  if (look.build.includes('a curvy hourglass figure')) piece.has(/^час(?:ы|ов)$/u);
}

const isOne = (word: string): boolean => !PLURAL.test(word);
const PEOPLE_ADJECTIVE = /(?:ая|ый|ий|ой|ое|ого|ую|ом|ей)$/u;

/** A piece without a noun of its own is about the person. */
function readPerson(piece: Piece, look: Draft): void {
  const relative = piece.words.findIndex(({ word }) => RELATIVE.test(word));
  if (relative >= 0) {
    piece.part(relative, relative + 1).has(RELATIVE);
    piece.has(OF_THE_STORY);
  }
  // «муж блондинки»: she is fair, not he.
  const own = relative >= 0 ? piece.part(0, relative) : piece;
  if (own.has(/^(?:лыс|бритоголов|bald)/u)) {
    look.hair.isBald = true;
    own.has(/^голов/u);
  } else if (own.words.some(({ word }) => /^голов/u.test(word)) && own.has(/^(?:выбрит|брит|побрит)/u)) {
    look.hair.isBald = true;
    own.has(/^голов/u);
  }
  look.hair.colour = own.take(HAIR_WORD) ?? look.hair.colour;
  own.has(SOMEBODY);
  if (own.has(/^(?:длинноволос)/u)) look.hair.length = 'LONG';
  if (own.has(/^(?:коротковолос|коротко?стриж)/u)) look.hair.length = 'SHORT';
  if (own.has(/^(?:кудряв|curly)/u)) look.hair.styles.push('in defined natural curls');
  look.eyeColour = own.take(EYE_WORD) ?? look.eyeColour;
  if (own.has(/^(?:бородат|bearded)/u)) look.beard = 'a short well-groomed beard';
  if (own.has(/^(?:небрит|unshaven)/u)) look.beard = 'light stubble';
  if (own.has(/^усат/u)) look.moustache = 'a neat moustache';
  if (own.has(/^(?:выбрит|гладковыбрит|cleanshaven)/u)) {
    own.has(/^(?:гладк|чист)/u);
    look.isShaven = { chin: true, lip: true };
  }
  look.people = own.takeAll(PEOPLE, (word) => !PEOPLE_ADJECTIVE.test(word))[0] ?? look.people;
  // Beside a word that nobody knows an adjective may be about that thing: «высокая должность», «холодный макияж».
  const read = (from: Piece, into: Draft) => {
    into.people = from.take(PEOPLE) ?? into.people;
    into.hair.colour = from.take(HAIR_OF_PERSON) ?? into.hair.colour;
    into.skin = from.take(SKIN_WORD) ?? into.skin;
    into.build.push(...from.takeAll(PERSON_BUILD, isOne));
    into.presence.push(...from.takeAll(ROLE).map((role) => `the bearing of ${role}`));
    into.presence.push(...from.takeAll(PRESENCE, isOne));
  };
  const trial = own.trial();
  read(trial, structuredClone(look));
  if (trial.isRead()) read(own, look);
}

/** «без бороды», «без макияжа». What nobody draws by itself is not said at all. */
function readWithout(piece: Piece, look: Draft): void {
  piece.has(/^(?:без|единого|единой|всяк|лишн|никак)/u);
  const isChin = piece.has(/^(?:бород|щетин|beard|stubble)/u);
  const isLip = piece.has(/^(?:ус(?:ов|иков|ы)$|moustache|mustache)/u);
  const isBare = piece.has(/^(?:макияж|косметик|помад|makeup)/u);
  const isUnmarked = piece.has(/^(?:шрам|рубц|веснуш|родин|мушек|scar|freckle|mole)/u);
  if (isUnmarked) piece.has(/^(?:лиц|тел[ео]$|кож)/u);
  const isSmooth = piece.has(/^(?:морщин|wrinkle)/u);
  const isBald = piece.has(/^(?:волос$|hair$)/u);
  piece.has(
    /^(?:очк|оправ|тату|украшен|сереж|серьг|серег|колец|кольц|цепоч|пирсинг|челк|седин|просед|улыбк|галстук|шляп|шапк|кепк|маникюр|фильтр|линз|glasses|tattoo|jewel|earring|fringe|bangs|smile|tie$|hat$)/u,
  );
  // «без длинной бороды» may mean a short one, «без волос на груди» is about the chest.
  if (!piece.isRead()) return;
  if (isChin) look.isShaven.chin = true;
  if (isLip) look.isShaven.lip = true;
  look.isBare ||= isBare;
  look.isUnmarked ||= isUnmarked;
  look.isSmooth ||= isSmooth;
  look.hair.isBald ||= isBald;
}

function readPiece(piece: Piece, look: Draft): void {
  if (piece.isWithout) return readWithout(piece, look);
  const topic = piece.topic();
  // «женщина невысокого роста», «брюнетка среднего роста»
  if (topic) {
    look.hair.colour = piece.take(HAIR_WORD) ?? look.hair.colour;
    piece.has(SOMEBODY);
  }
  switch (topic) {
    case 'mark':
      return readMark(piece, look);
    case 'beard':
      return readBeard(piece, look);
    case 'hair':
      return readHair(piece, look);
    case 'eyes':
      return readEyes(piece, look);
    case 'brows': {
      piece.has(/^(?:бров|eyebrow|brow)/u);
      const kinds = piece.takeAll(BROWS);
      if (kinds.length > 0) look.brows = `${kinds.join(' ')} eyebrows`;
      return;
    }
    case 'nose':
      look.nose = piece.take(NOSE) ?? look.nose;
      piece.has(/^(?:нос|nose)/u);
      return;
    case 'lips':
      return readLips(piece, look);
    case 'face':
      readFace(piece, look);
      // «волевое лицо», «славянское лицо»: the whole person looks like that.
      if (piece.has(/^(?:лиц|face$)/u)) {
        look.people = piece.take(PEOPLE) ?? look.people;
        look.presence.push(...piece.takeAll(PRESENCE));
      }
      return;
    case 'skin':
      piece.has(/^(?:кож|skin|complexion)/u);
      look.skin = piece.take(SKIN) ?? look.skin;
      piece.has(new RegExp(`^(?:${SKIN_FILLER})`, 'u'));
      return;
    case 'clothes':
      return readClothes(piece, look);
    case 'build':
      return readBuild(piece, look);
    case 'presence': {
      piece.has(
        /^(?:взгляд|характер|энергетик|аур|нрав|темперамент|голос|образ|вид|стил|gaze|character|presence)/u,
      );
      const isSmile = piece.has(/^(?:улыбк|smile)/u);
      look.presence.push(...piece.takeAll(PRESENCE));
      if (isSmile) piece.has(/^(?:легк|едва|тонк|слаб|faint|light)/u);
      if (isSmile && piece.isRead()) look.presence.push(SMILE);
      return;
    }
    case null: {
      // «одета в чёрное»
      const colour = piece.joint === 'in' && piece.words.length === 1 ? piece.colour(COLOUR) : null;
      if (colour) look.clothes.push({ say: `${colour} clothes`, part: 'all' });
      else readPerson(piece, look);
    }
  }
}

/** «Мужественная внешность»: the ending belongs to the noun, not to the person. */
const NOUN_IN_BETWEEN =
  /^(?:внешн|красот|вид|человек|цвет|возраст|рост|обложк|подиум|журнал|стать$|тип|персон|личност)|(?:ость|ости|остью|ство|ание|ение)$/u;
/** «молодой» and «седой» are said of a man, «красивой» is a case. */
const MAN_IN_OJ = /^(?:молодой|немолодой|седой|худой|сухой|крутой|простой|больной)$/u;
const HE_IS = /^(?:одет|выбрит|небрит|побрит|строен|высок|красив|накачан|подтянут|спортивен|умен)$/u;
const SHE_IS = /^(?:одета|накрашена|стройна|высока|красива|подтянута|спортивна|умна)$/u;

/** The sex that the endings of a piece about the person say: «стройная», «высокий», «28-летняя», «казашка», «кореец». */
function endingsOf(piece: Piece): ActorSex[] {
  if (piece.words.some(({ word }) => NOUN_IN_BETWEEN.test(word))) return [];
  return piece.words.flatMap(({ word }): ActorSex[] => {
    if (/(?:ая|яя)$/u.test(word) || SHE_IS.test(word)) return ['WOMAN'];
    if (/(?:ый|ий)$/u.test(word) || MAN_IN_OJ.test(word) || HE_IS.test(word)) return ['MAN'];
    if (rowOf(PEOPLE, word) === null) return [];
    return /ка$/u.test(word) ? ['WOMAN'] : /[бвгдзкмнпрстхц]$/u.test(word) ? ['MAN'] : [];
  });
}

/** Whom the pieces name. Null when nobody is named, or when it is not clear who of them is meant. */
class Who {
  private sex: ActorSex | null = null;
  private asked: ActorSex | null = null;
  private isSomebody = false;
  private isUnclear = false;
  /** Something unknown came first, perhaps the person: «Соперница, муж героини ушёл». */
  private isLate = false;
  private isRelative = false;
  private readonly endings = new Set<ActorSex>();

  add(piece: Piece, topic: Topic | null): void {
    const first = piece.words.find(
      ({ word }) => SOMEBODY.test(word) || RELATIVE.test(word) || isPerson(word),
    );
    if (!first) {
      if (topic !== null || piece.isDoubtful || piece.joint === 'with' || piece.joint === 'in') return;
      if (piece.isRead()) endingsOf(piece).forEach((sex) => this.endings.add(sex));
      else this.isLate = true;
      return;
    }
    const { word } = first;
    const own: ActorSex | null = WOMAN.test(word) ? 'WOMAN' : MAN.test(word) ? 'MAN' : null;
    const relative: ActorSex | null = HER_RELATION.test(word)
      ? 'WOMAN'
      : HIS_RELATION.test(word)
        ? 'MAN'
        : null;
    if (own) {
      this.isUnclear ||= this.sex !== null && this.sex !== own && !this.isRelative;
      if (this.sex === null) this.sex = own;
    } else if (relative && !this.isLate && this.sex === null) {
      this.sex = relative;
      this.isRelative = true;
    } else if (!this.isSomebody)
      this.asked = HER_ASKED.test(word) ? 'WOMAN' : HIS_ASKED.test(word) ? 'MAN' : null;
    this.isSomebody = true;
  }

  answer(isBearded: boolean): ActorSex | null {
    if (this.isUnclear) return null;
    const named = this.sex ?? this.asked;
    if (named) return named;
    // Endings that disagree belong to something else.
    if (this.endings.size > 1) return null;
    const [ending] = this.endings;
    if (!isBearded) return ending ?? null;
    return ending === 'WOMAN' ? null : 'MAN';
  }
}
const isPerson = (word: string): boolean =>
  [WOMAN, MAN, HER_RELATION, HIS_RELATION].some((pattern) => pattern.test(word));

const HEIGHT_CM =
  /(?<!\d)(1[4-9]\d|2[01]\d)\s*(?:см|сантим|cm)|рост\p{L}*\s+(1[4-9]\d|2[01]\d)(?!\d)|(?<!\d)([12])[.,](\d{2})\s*м(?!\p{L})/iu;
function heightOf(line: string): number | null {
  const [, cm, tall, metres, rest] = HEIGHT_CM.exec(line) ?? [];
  return Number(cm ?? tall ?? (metres ? `${metres}${rest}` : 0)) || null;
}

const emptyLook = (): Draft => ({
  sex: null,
  people: null,
  hair: { colour: null, length: null, styles: [], isBald: false },
  eyeColour: null,
  eyes: [],
  brows: null,
  nose: null,
  lips: null,
  face: null,
  bones: [],
  skin: null,
  isBare: false,
  isSmooth: false,
  beard: null,
  marks: [],
  isUnmarked: false,
  heightCm: null,
  build: [],
  presence: [],
  clothes: [],
  free: [],
  moustache: null,
  isShaven: { chin: false, lip: false },
  isTied: false,
});

/** What one line says about an actor. `name` is the name of the hero, which is no description. */
export function readActorLook(line: string, name = ''): ActorLook {
  const look: Draft = { ...emptyLook(), heightCm: heightOf(line) };
  const who = new Who();
  const pieces = piecesOf(line, name);
  for (let at = 0; at < pieces.length; at += 1) {
    let piece = pieces[at]!;
    // «не улыбается», and «без бороды, татуировки» where nobody can tell.
    if (piece.words.some(({ word }) => /^(?:не|not)$/u.test(word)) || (piece.isDoubtful && piece.topic())) {
      look.free.push(piece.text());
      continue;
    }
    for (let next = pieces[at + 1]; mayGoOn(piece, next); next = pieces[at + 1]) {
      const whole = piece.again(next.words);
      readPiece(whole, structuredClone(look));
      if (piece.isDoubtful || !whole.isRead()) {
        next.isDoubtful = true;
        break;
      }
      piece = whole.again();
      at += 1;
    }
    readPiece(piece, look);
    if (!piece.isWithout) who.add(piece, piece.topic());
    if (!piece.isRead() || isBare(piece)) look.free.push(piece.text());
  }
  look.sex = who.answer(look.beard !== null || look.moustache !== null);
  const { isShaven, moustache, hair } = look;
  if (look.beard) {
    if (isShaven.lip && !isShaven.chin) look.beard += ' with a clean-shaven upper lip';
    else if (moustache) look.beard += ` and ${moustache}`;
  } else if (moustache) look.beard = moustache;
  else if (isShaven.chin || isShaven.lip) look.beard = 'clean-shaven';
  if (look.isTied && !hair.styles.some((say) => /ponytail|bun|chignon|braid|slicked|shoulder/.test(say)))
    hair.styles.push('tied back neatly');
  return look;
}

/**
 * From so many unknown pieces on, the line is the whole description of a hero from a script: habits, things, scenes. They say
 * nothing about a portrait, so only what was read is drawn, and the screen says so.
 */
export const LONG_LINE = 7;

/** Pieces in Russian that no table knows: the model may miss them, and the screen says so. */
export const unknownIn = (look: ActorLook): string[] =>
  look.free.filter((piece) => /\p{Script=Cyrillic}/u.test(piece));

// ---- questions --------------------------------------------------------------------------------------------------------

export const LOOK_QUESTIONS = ['sex', 'age', 'hair', 'build', 'presence'] as const;
export type LookQuestion = (typeof LOOK_QUESTIONS)[number];

/** What the line does not say yet, one thing at a time. */
export function nextLookQuestion(
  look: ActorLook,
  age: number | null,
  skipped: readonly LookQuestion[] = [],
): LookQuestion | null {
  const { hair } = look;
  const isSaid: Record<LookQuestion, boolean> = {
    sex: look.sex !== null,
    age: age !== null,
    hair: hair.isBald || hair.colour !== null || hair.length !== null || hair.styles.length > 0,
    build: look.build.length > 0,
    presence: look.presence.length > 0,
  };
  return LOOK_QUESTIONS.find((question) => !isSaid[question] && !skipped.includes(question)) ?? null;
}

// ---- passports --------------------------------------------------------------------------------------------------------

/** `{c}` is the place of the colour. */
interface Passport {
  people?: string;
  face: string;
  bones: string;
  eyes: string;
  eyeColour: string;
  brows: string;
  nose: string;
  lips?: string;
  beard?: string;
  hair: string;
  hairColour: string;
  mark?: string;
}

/** Four neighbours are one press, so they differ in everything. The first three are the women whom the founder saw on 2026-12-24. */
const WOMEN: readonly Passport[] = [
  {
    face: 'an oval face',
    bones: 'sharp high cheekbones',
    eyes: 'feline almond-shaped {c} eyes with smoky dark eyeliner',
    eyeColour: 'green',
    brows: 'strong arched dark eyebrows',
    nose: 'a slender nose',
    lips: 'full sculpted lips in deep rose',
    hair: 'long glossy {c} hair in loose waves over one shoulder',
    hairColour: 'dark chestnut',
    mark: 'a tiny beauty mark under the left eye',
  },
  {
    face: 'a long angular face',
    bones: 'hollow cheeks and a strong defined jaw',
    eyes: 'wide-set {c} eyes with a sharp black winged liner',
    eyeColour: 'icy blue',
    brows: 'straight eyebrows',
    nose: 'a straight nose',
    lips: 'full nude lips',
    hair: '{c} hair slicked back wet from the forehead',
    hairColour: 'platinum blonde',
  },
  {
    people: 'Central Asian',
    face: 'a broad elegant face',
    bones: 'broad high cheekbones and a clean jawline',
    eyes: 'lifted almond-shaped {c} eyes with graphic eyeliner',
    eyeColour: 'black',
    brows: 'straight black eyebrows',
    nose: 'a delicate straight nose',
    lips: 'sculpted full lips in dark berry',
    hair: 'very long straight glossy {c} hair worn loose with a centre parting',
    hairColour: 'jet-black',
  },
  {
    face: 'a diamond-shaped face',
    bones: 'wide cheekbones and a firm narrow chin',
    eyes: 'deep-set {c} eyes with warm bronze shadow',
    eyeColour: 'amber',
    brows: 'thick natural eyebrows',
    nose: 'a straight nose with a high bridge',
    lips: 'a wide mouth with full lips in warm terracotta',
    hair: '{c} hair cut in a razor-sharp chin-length bob',
    hairColour: 'copper red',
    mark: 'light freckles across the nose',
  },
  {
    face: 'a square elegant face',
    bones: 'a wide sculpted jaw and flat cheeks',
    eyes: 'hooded {c} eyes with soft smoky liner',
    eyeColour: 'grey-green',
    brows: 'low straight dark eyebrows',
    nose: 'a narrow straight nose',
    lips: 'full lips with a sharp bow in muted rose',
    hair: '{c} hair in a sleek low chignon with a side parting',
    hairColour: 'deep espresso brown',
  },
  {
    face: 'a narrow refined face',
    bones: 'flat high cheekbones and a long neck',
    eyes: 'deep-set {c} eyes with long dark lashes',
    eyeColour: 'pale grey',
    brows: 'soft straight eyebrows',
    nose: 'a fine straight nose',
    lips: 'satin lips in pale rose',
    hair: 'long straight {c} hair tucked behind the ears',
    hairColour: 'ash-blonde',
  },
  {
    people: 'Kazakh',
    face: 'a long elegant face',
    bones: 'lifted cheekbones and a narrow chin',
    eyes: 'narrow {c} eyes with a lifted outer corner and a thin black liner',
    eyeColour: 'dark brown',
    brows: 'arched black eyebrows',
    nose: 'a slender nose with a high bridge',
    lips: 'full lips in classic red',
    hair: 'glossy {c} hair in a high tight ponytail',
    hairColour: 'black',
  },
  {
    people: 'Mediterranean',
    face: 'a long oval face',
    bones: 'a high forehead and sculpted cheekbones',
    eyes: 'heavy-lidded {c} eyes with dark kohl',
    eyeColour: 'warm brown',
    brows: 'thick arched dark eyebrows',
    nose: 'an elegant long nose',
    lips: 'wide full lips in brick red',
    hair: 'thick {c} hair in defined glossy curls to the shoulders',
    hairColour: 'black-brown',
  },
  {
    face: 'a sculpted triangular face',
    bones: 'very high cheekbones and a pointed chin',
    eyes: 'upturned {c} eyes with plum shadow',
    eyeColour: 'hazel',
    brows: 'sharp arched eyebrows',
    nose: 'a slender straight nose',
    lips: 'full lips in deep plum',
    hair: '{c} hair in a soft wavy bob with a deep side parting',
    hairColour: 'honey blonde',
  },
  {
    face: 'a strong rectangular face',
    bones: 'a square chin and sculpted cheeks',
    eyes: 'wide {c} eyes with a clean black liner',
    eyeColour: 'deep blue',
    brows: 'thick dark eyebrows',
    nose: 'a strong straight nose',
    lips: 'bold lips in true red',
    hair: 'a short cropped {c} pixie cut brushed back',
    hairColour: 'jet-black',
  },
  {
    people: 'Korean',
    face: 'a smooth oval face',
    bones: 'high cheekbones and a slim jawline',
    eyes: 'long narrow {c} eyes with a fine liner',
    eyeColour: 'dark brown',
    brows: 'straight soft black eyebrows',
    nose: 'a straight narrow nose',
    lips: 'satin lips in rosewood',
    hair: 'long {c} hair in soft waves with a centre parting',
    hairColour: 'black-brown',
  },
  {
    people: 'Latin American',
    face: 'a wide sculpted face',
    bones: 'strong cheekbones and a full jaw',
    eyes: 'almond-shaped {c} eyes with golden shadow',
    eyeColour: 'light brown',
    brows: 'bold natural eyebrows',
    nose: 'a straight nose with a soft tip',
    lips: 'very full lips in warm caramel',
    hair: 'voluminous {c} curls to the collarbones',
    hairColour: 'rich chestnut',
  },
];

const MEN: readonly Passport[] = [
  {
    face: 'a square face',
    bones: 'a strong jaw and a broad forehead',
    eyes: '{c} eyes',
    eyeColour: 'pale grey',
    brows: 'low dark eyebrows',
    nose: 'a straight nose',
    beard: 'light stubble',
    hair: 'thick {c} hair falling in strands to the cheekbones',
    hairColour: 'dark brown',
    mark: 'a thin old white scar through the left eyebrow',
  },
  {
    face: 'a long lean face',
    bones: 'hollow cheeks and very high cheekbones',
    eyes: 'deep-set {c} eyes',
    eyeColour: 'bright green',
    brows: 'straight eyebrows',
    nose: 'a narrow straight nose',
    beard: 'a short rough beard',
    hair: '{c} hair to the shoulders, swept back',
    hairColour: 'honey blond',
  },
  {
    people: 'Central Asian',
    face: 'a broad face',
    bones: 'broad high cheekbones and a sharp wide jaw',
    eyes: 'piercing almond-shaped {c} eyes',
    eyeColour: 'black',
    brows: 'thick straight eyebrows',
    nose: 'a strong straight nose',
    beard: 'clean-shaven',
    hair: 'short {c} hair pushed back',
    hairColour: 'black',
  },
  {
    face: 'an angular aristocratic face',
    bones: 'a sharp jawline and a dimpled chin',
    eyes: 'hooded {c} eyes',
    eyeColour: 'amber',
    brows: 'straight dark eyebrows',
    nose: 'a slightly bent nose',
    beard: 'clean-shaven',
    hair: '{c} hair slicked back from the forehead',
    hairColour: 'jet-black',
  },
  {
    face: 'a refined narrow face',
    bones: 'high cheekbones and a firm chin',
    eyes: 'piercing {c} eyes',
    eyeColour: 'light blue',
    brows: 'dark arched eyebrows',
    nose: 'a fine straight nose',
    beard: 'a precise short beard',
    hair: '{c} hair in a clean side parting',
    hairColour: 'dark ash-brown',
  },
  {
    face: 'a strong rectangular face',
    bones: 'a heavy brow and a massive jaw',
    eyes: 'warm deep-set {c} eyes',
    eyeColour: 'dark brown',
    brows: 'thick low eyebrows',
    nose: 'a broad straight nose',
    beard: 'heavy stubble',
    hair: 'thick wavy {c} hair brushed off the forehead',
    hairColour: 'black-brown',
  },
  {
    people: 'Kazakh',
    face: 'an elegant long face',
    bones: 'high cheekbones and a sharp jaw',
    eyes: 'calm narrow {c} eyes',
    eyeColour: 'dark brown',
    brows: 'straight black eyebrows',
    nose: 'a straight narrow nose',
    beard: 'light stubble',
    hair: '{c} hair combed smoothly back',
    hairColour: 'black',
  },
  {
    face: 'a chiselled angular face',
    bones: 'flat cheeks and a wide jaw',
    eyes: 'narrow {c} eyes',
    eyeColour: 'icy blue',
    brows: 'light straight eyebrows',
    nose: 'a strong straight nose',
    beard: 'clean-shaven',
    hair: 'a short textured {c} crop',
    hairColour: 'ash-blond',
    mark: 'a short white scar on the chin',
  },
  {
    face: 'a lean triangular face',
    bones: 'sharp cheekbones and a narrow chin',
    eyes: 'intense {c} eyes',
    eyeColour: 'hazel',
    brows: 'arched dark eyebrows',
    nose: 'an aquiline nose',
    beard: 'a short full beard',
    hair: '{c} curls falling over the forehead',
    hairColour: 'dark chestnut',
  },
  {
    face: 'a wide powerful face',
    bones: 'a square chin and strong cheekbones',
    eyes: 'heavy-lidded {c} eyes',
    eyeColour: 'grey-green',
    brows: 'thick straight eyebrows',
    nose: 'a slightly bent nose',
    beard: 'light stubble',
    hair: 'a very short {c} buzz cut',
    hairColour: 'dark brown',
  },
  {
    people: 'Korean',
    face: 'a smooth long face',
    bones: 'high cheekbones and a clean jaw',
    eyes: 'long narrow {c} eyes',
    eyeColour: 'black',
    brows: 'straight black eyebrows',
    nose: 'a straight narrow nose',
    beard: 'clean-shaven',
    hair: '{c} hair with a centre parting, falling to the cheekbones',
    hairColour: 'black',
  },
  {
    people: 'Mediterranean',
    face: 'a long oval face',
    bones: 'strong cheekbones and a cleft chin',
    eyes: '{c} eyes with thick dark lashes',
    eyeColour: 'warm brown',
    brows: 'thick arched dark eyebrows',
    nose: 'an elegant long nose',
    beard: 'a thick short beard',
    hair: 'glossy wavy {c} hair to the jaw',
    hairColour: 'black-brown',
  },
];

/** Four ways to wear hair of an asked length. */
const CUTS: Record<ActorSex, Record<HairLength, readonly string[]>> = {
  WOMAN: {
    LONG: [
      'long glossy {c} hair in loose waves over one shoulder',
      'long {c} hair slicked back from the forehead and falling behind the shoulders',
      'very long straight glossy {c} hair worn loose with a centre parting',
      'long {c} hair in a high tight ponytail',
    ],
    MEDIUM: [
      'glossy shoulder-length {c} hair with a deep side parting',
      'straight shoulder-length {c} hair tucked behind the ears',
      'shoulder-length {c} hair in soft waves with a centre parting',
      'thick shoulder-length {c} hair brushed back',
    ],
    SHORT: [
      '{c} hair cut in a razor-sharp chin-length bob',
      'a short cropped {c} pixie cut brushed back',
      'a short {c} bob with a deep side parting',
      'short {c} hair slicked back wet from the forehead',
    ],
  },
  MAN: {
    LONG: [
      'long {c} hair to the shoulders, swept back',
      'long {c} hair tied at the nape',
      'long straight {c} hair with a centre parting',
      'long wavy {c} hair falling to the collar',
    ],
    MEDIUM: [
      'thick {c} hair falling in strands to the cheekbones',
      '{c} hair combed back to the nape',
      'wavy {c} hair to the jaw',
      '{c} hair with a centre parting, falling to the cheekbones',
    ],
    SHORT: [
      'a short textured {c} crop',
      'short {c} hair in a clean side parting',
      'short {c} hair pushed back',
      'a very short {c} buzz cut',
    ],
  },
};
const LENGTH_WORD: Record<HairLength, string> = { LONG: 'long', MEDIUM: 'shoulder-length', SHORT: 'short' };
/** «тёмные волосы» in four shades, so that the four people differ in this too. */
const SHADES: Readonly<Record<string, readonly string[]>> = {
  DARK: ['dark chestnut', 'jet-black', 'deep espresso brown', 'dark ash-brown'],
  LIGHT: ['honey blonde', 'platinum blonde', 'light ash-blonde', 'golden blonde'],
};
const DARK_HAIR = ['jet-black', 'black-brown', 'deep black', 'dark chestnut'];
const DARK_EYES = ['black', 'dark brown', 'deep brown', 'warm brown'];

// ---- the texts for the model ------------------------------------------------------------------------------------------

const STUDIO =
  'Front view, head and shoulders, looking straight into the lens, the whole face visible and evenly lit. Plain seamless light grey background, large soft key light from the front, sharp focus on the eyes, 85mm lens, photorealistic studio photograph, natural colour, subtle film grain, no text.';
const FULL_LENGTH =
  'Full-length fashion photograph from head to shoes, front view, standing relaxed, arms slightly away from the body, the whole body in the frame with space above the head and below the feet. Plain seamless light grey background, soft even light, 50mm lens. Photorealistic, natural skin texture, natural anatomy, no text.';
const DEFAULT_TOP: Record<ActorSex, string> = {
  WOMAN: 'a simple fitted black top',
  MAN: 'a plain black crew-neck T-shirt',
};

export interface ActorPictureAsk {
  /** The line as it was written. */
  look: string;
  sex: ActorSex;
  age: number;
  name?: string;
}

const inOrder = (parts: readonly (string | null | undefined | false)[], glue = ', '): string =>
  parts.filter((part): part is string => !!part).join(glue);
const sentence = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
const unique = (items: readonly string[]): string[] => [...new Set(items)];

function hairOf(look: ActorLook, passport: Passport, sex: ActorSex, place: number, isDark: boolean): string {
  const { colour, length, styles, isBald } = look.hair;
  if (isBald) return 'a clean-shaven head';
  const shade =
    (colour && (SHADES[colour]?.[place] ?? colour)) || (isDark ? DARK_HAIR[place]! : passport.hairColour);
  const said = sex === 'MAN' ? shade.replace('blonde', 'blond') : shade;
  if (styles.length > 0)
    return `${length ? `${LENGTH_WORD[length]} ` : ''}${said} hair, ${styles.join(', ')}`;
  return (length ? CUTS[sex][length][place]! : passport.hair).replace('{c}', said);
}

/** The words that no table knows. Without quotation marks: the model would write quoted words into the picture. */
function noteOf(look: ActorLook): string {
  const plain = (piece: string) => piece.replace(/[«»"“”]/g, '');
  if (unknownIn(look).length >= LONG_LINE) return '';
  const russian = unknownIn(look).map(plain);
  const other = look.free.filter((piece) => !/\p{Script=Cyrillic}/u.test(piece)).map(plain);
  return inOrder(
    [
      other.length > 0 && `Also: ${other.join(', ')}.`,
      russian.length > 0 && `Also true of this person, in Russian: ${russian.join(', ')}.`,
    ],
    ' ',
  );
}

function skinOf(look: ActorLook, sex: ActorSex, age: number): string {
  const lines =
    age >= 50 && !look.isSmooth
      ? `fine natural lines of ${an(String(age))}-year-old face`
      : 'smooth relaxed forehead';
  if (sex === 'MAN')
    return `Smooth matte healthy skin with fine natural texture and visible pores, ${lines}, even skin tone, well-groomed.`;
  const finish = look.isBare
    ? 'bare natural face, glossy finished hair'
    : 'refined finished make-up, long defined lashes, glossy finished hair';
  return `Harmonious symmetrical model features, clear smooth luminous skin with a soft even tone, ${lines}, fine natural skin texture, ${finish}.`;
}

function presenceOf(look: ActorLook): string {
  const own = unique(look.presence).filter((word) => word !== SMILE);
  return `High-fashion editorial presence, ${own.length > 0 ? own.join(', ') : 'commanding and quietly dangerous'}, steady level gaze, chin slightly lowered, ${look.presence.includes(SMILE) ? SMILE : 'lips closed'}.`;
}

/** What the number of centimetres means. A word about the height says more than the number. */
function heightWord({ heightCm, build }: ActorLook, sex: ActorSex): string | null {
  if (heightCm === null || build.some((say) => HEIGHTS.includes(say))) return null;
  const [tall, low] = sex === 'WOMAN' ? [172, 160] : [183, 170];
  return heightCm >= tall ? HEIGHT.tall : heightCm <= low ? HEIGHT.short : HEIGHT.medium;
}
const HEIGHTS: readonly string[] = Object.values(HEIGHT);

function buildOf(look: ActorLook, sex: ActorSex): string {
  const height = heightWord(look, sex);
  const own = unique(height ? [height, ...look.build] : look.build);
  if (own.length === 0)
    return sex === 'WOMAN'
      ? 'Tall slender model figure, straight back, long neck.'
      : 'Tall athletic figure, broad shoulders, powerful neck.';
  // A height alone leaves the rest of the figure as it is for everybody here.
  const isOnlyHeight = own.every((say) => HEIGHTS.includes(say));
  const usual = sex === 'WOMAN' ? 'a slender model figure' : 'an athletic figure, broad shoulders';
  return sentence(inOrder([...own, isOnlyHeight && usual, 'straight back']));
}

/** A coat is worn over something, and a picture of the full height shows the shoes too. */
function clothesOf(look: ActorLook, sex: ActorSex, isFull: boolean): string {
  const of = (...parts: Garment['part'][]) =>
    look.clothes.filter(({ part }) => parts.includes(part)).map(({ say }) => say);
  const [over, top, all, extra] = [of('over'), of('top'), of('all'), of('extra')];
  const under = top.length > 0 ? top : all.length > 0 ? all : [DEFAULT_TOP[sex]];
  const upper = over.length > 0 ? `${over.join(' and ')} over ${under.join(' and ')}` : under.join(' and ');
  if (!isFull) return inOrder([upper, ...extra]);
  const [bottom, feet] = [of('bottom'), of('feet')];
  return inOrder([
    upper,
    ...(bottom.length > 0 ? bottom : all.length > 0 ? [] : ['black tailored trousers']),
    ...(feet.length > 0 ? feet : [sex === 'WOMAN' ? 'black heeled ankle boots' : 'black leather boots']),
    ...extra,
  ]);
}

/** Drops «with smoky dark eyeliner» and «in deep rose». */
const bare = (text: string): string => text.replace(/ (?:with|in) .*$/, '');

/** After the last passport the same bones come back with the hair, the brows, the nose and the lips of others. */
function passportOf(passports: readonly Passport[], index: number): Passport {
  const own = passports[index % passports.length]!;
  const cycle = Math.floor(index / passports.length);
  const other = passports[(index + 5 * cycle) % passports.length]!;
  const { hair, brows, nose, lips, beard } = other;
  return { ...own, hair, brows, nose, lips, beard };
}

/**
 * Four English texts for four really different people who all have what the line asks for. `round` counts the presses before
 * this one: «Ещё 4» shows four others.
 */
export function actorFacePrompts({
  look: line,
  sex,
  age,
  name,
  round,
}: ActorPictureAsk & { round: number }): string[] {
  const look = readActorLook(line, name);
  // Fair hair or light eyes with a Central Asian face would be somebody painted.
  const asksForLight =
    /blonde|LIGHT|red|honey/.test(look.hair.colour ?? '') ||
    /blue|green|grey|amber/.test(look.eyeColour ?? '');
  return Array.from({ length: FACES_PER_ROUND }, (_, place) => {
    const passport = passportOf(sex === 'WOMAN' ? WOMEN : MEN, round * FACES_PER_ROUND + place);
    const people =
      look.people ?? (asksForLight || look.skin === 'deep dark skin' ? null : passport.people) ?? null;
    const isDark = look.people !== null && DARK_PEOPLE.test(look.people);
    const eyeColour = look.eyeColour ?? (isDark ? DARK_EYES[place]! : passport.eyeColour);
    const eyes = `${look.eyes.map((kind) => `${kind} `).join('')}${passport.eyes.replace('{c}', eyeColour)}`;
    const lips = look.lips ?? passport.lips;
    const who = `${an(String(age))}-year-old ${people ? `${people} ` : ''}${sex === 'WOMAN' ? 'woman of striking high-fashion beauty' : 'man with the striking looks of a high-fashion model'}`;
    // Asked cheekbones are in most passports already.
    const bones = unique(look.bones).filter(
      (say) => !say.endsWith('cheekbones') || !passport.bones.includes('cheekbones'),
    );
    const passportText = inOrder([
      `${look.face ?? passport.face} with ${inOrder([passport.bones, ...bones])}`,
      look.isBare ? bare(eyes) : eyes,
      look.brows ?? passport.brows,
      look.nose ?? passport.nose,
      lips && (look.isBare ? bare(lips) : lips),
      sex === 'MAN' && (look.beard ?? passport.beard),
      hairOf(look, passport, sex, place, isDark),
      look.skin,
      ...(look.marks.length > 0 ? unique(look.marks) : [!look.isUnmarked && passport.mark]),
    ]);
    return inOrder(
      [
        `Studio casting portrait of ${who}: ${passportText}.`,
        buildOf(look, sex),
        `${sex === 'WOMAN' ? 'She' : 'He'} wears ${clothesOf(look, sex, false)}.`,
        skinOf(look, sex, age),
        presenceOf(look),
        noteOf(look),
        STUDIO,
      ],
      ' ',
    );
  });
}

/** The full height of the person in picture 1. The face, the hair and the skin come from the picture, not from words. */
export function actorBodyPrompt({ look: line, sex, age, name }: ActorPictureAsk): string {
  const look = readActorLook(line, name);
  const who = sex === 'WOMAN' ? 'woman' : 'man';
  return inOrder(
    [
      `The same ${age}-year-old ${who} as in image 1, exactly the same face, bone structure, eyes, skin and hair.`,
      buildOf(look, sex),
      `${sex === 'WOMAN' ? 'She' : 'He'} wears ${clothesOf(look, sex, true)}.`,
      noteOf(look),
      FULL_LENGTH,
    ],
    ' ',
  );
}
