/** Unit tests of the words for a face. Node's own test runner on the built file, like `script-text.spec.ts`. */
import {
  BODY_SIZE,
  FACE_SIZE,
  FACES_PER_ROUND,
  actorBodyPrompt,
  actorFacePrompts,
  bareBodyIn,
  likenessIn,
  nextLookQuestion,
  readActorLook,
  unknownIn,
  type ActorSex,
} from './casting-faces';
import { nakedIn } from './casting-faces-rules';
import { minorIn } from './minors';
import { recipeErrors } from './video-studio';

declare const require: (id: string) => unknown;
const { describe, it } = require('node:test') as Record<
  'describe' | 'it',
  (name: string, fn: () => void) => void
>;
const assert = require('node:assert/strict') as {
  equal(a: unknown, b: unknown, msg?: string): void;
  deepEqual(a: unknown, b: unknown, msg?: string): void;
  ok(value: unknown, msg?: string): void;
  match(value: string, pattern: RegExp, msg?: string): void;
  doesNotMatch(value: string, pattern: RegExp, msg?: string): void;
};

const LOOK = '28 лет, яркое лицо с высокими скулами, длинные тёмные волосы, стройная, чёрное пальто';
const faces = (look: string, sex: ActorSex, round = 0, age = 28) =>
  actorFacePrompts({ look, sex, age, round });

/** Lines as a person types them, with nothing that the tables miss. */
const LINES: readonly (readonly [string, ActorSex])[] = [
  [LOOK, 'WOMAN'],
  ['Женщина 32 года, рыжие кудрявые волосы до плеч, зелёные глаза и веснушки, дерзкая', 'WOMAN'],
  ['Кыргызка, 30 лет, длинные чёрные волосы, карие глаза, гордая, красное платье', 'WOMAN'],
  ['Блондинка 27 лет с голубыми глазами, волосы собраны в пучок, холодный взгляд', 'WOMAN'],
  ['Высокая брюнетка, короткое каре, пухлые губы, смуглая кожа, белая рубашка', 'WOMAN'],
  ['Мужчина 35 лет, короткая стрижка, густая борода, широкие плечи, тяжёлый взгляд', 'MAN'],
  ['Казах, 40 лет, чёрные волосы назад, щетина, шрам на щеке, чёрный костюм', 'MAN'],
  ['Лысый мужчина 45 лет, мощный, со шрамом через правую бровь, кожаная куртка', 'MAN'],
  ['Стройный, 29 лет, русые волосы, серые глаза, без бороды, серое пальто', 'MAN'],
];

describe('readActorLook', () => {
  it('reads the usual words of a look, in every case', () => {
    const look = readActorLook(LOOK);
    assert.equal(look.sex, 'WOMAN');
    assert.deepEqual(look.hair, { colour: 'DARK', length: 'LONG', styles: [], isBald: false });
    assert.deepEqual(look.bones, ['very high sculpted cheekbones']);
    assert.deepEqual(look.build, ['a slender figure']);
    assert.deepEqual(look.clothes, [{ say: 'a black coat', part: 'over' }]);
    for (const [line, sex] of LINES) {
      const read = readActorLook(line);
      assert.equal(read.sex, sex, line);
      assert.deepEqual(read.free, [], line);
    }
  });

  it('reads silver at the temples and one streak as marks, not as the colour of the hair', () => {
    const look = readActorLook('Мужчина 38 лет, седые виски, тёмные волосы, седая прядь');
    assert.equal(look.hair.colour, 'DARK');
    assert.deepEqual(look.marks, ['silver hair at the temples', 'one silver-grey streak in the hair']);
    assert.deepEqual(look.free, []);
  });

  it('keeps the colour of the eyes, of the hair and of the clothes apart', () => {
    const look = readActorLook(
      'Мужчина, зелёные глаза и чёрные волосы, белая рубашка и синие джинсы, коричневые сапоги, рыжая борода',
    );
    assert.equal(look.eyeColour, 'green');
    assert.equal(look.hair.colour, 'jet-black');
    assert.equal(look.beard, 'a short copper beard');
    assert.deepEqual(
      look.clothes.map(({ say }) => say),
      ['a white shirt', 'dark blue jeans', 'brown high boots'],
    );
  });

  it('joins what belongs together: «волосы тёмные, длинные, кудрявые»', () => {
    const { hair, free } = readActorLook('Волосы тёмные, длинные, кудрявые');
    assert.deepEqual(hair, {
      colour: 'DARK',
      length: 'LONG',
      styles: ['in defined natural curls'],
      isBald: false,
    });
    assert.deepEqual(free, []);
    assert.equal(readActorLook('длинные и рыжие волосы до пояса').hair.length, 'LONG');
  });

  it('knows a woman from a man only when the line says so', () => {
    const of = (line: string) => readActorLook(line).sex;
    assert.equal(of('28-летняя, длинные волосы'), 'WOMAN');
    assert.equal(of('35-летний, широкие плечи'), 'MAN');
    assert.equal(of('кореянка, 30 лет'), 'WOMAN');
    assert.equal(of('кореец, 30 лет'), 'MAN');
    assert.equal(of('30 лет, щетина'), 'MAN');
    assert.equal(of('woman, 30 years old, long dark hair'), 'WOMAN');
    // The endings belong to the haircut, the voice and the coat.
    assert.equal(of('30 лет, короткая стрижка, холодный голос, кожаная куртка'), null);
    assert.equal(of('30 лет'), null);
  });

  it('takes no sex from a word that says nothing about the person', () => {
    const of = (line: string) => readActorLook(line).sex;
    for (const line of [
      '35 лет, выразительная внешность, широкие плечи',
      '30 лет, модельная внешность, тёмные волосы',
      '30 лет, сильная личность',
      '30 лет, холодная красота',
      'Врач, 40 лет',
      'кожа тёмная, смуглая',
      'голос низкий, хриплый',
      'стройная, высокий',
      'Мужчина и женщина',
    ])
      assert.equal(of(line), null, line);
    assert.equal(of('28 лет, славянская внешность, светлые длинные волосы, спортивный'), 'MAN');
    assert.equal(of('30 лет, экзотическая внешность, высокий, тёмные волосы'), 'MAN');
  });

  it('knows whose relative the person is from the person', () => {
    const of = (line: string) => readActorLook(line).sex;
    for (const line of [
      'Муж героини, 35 лет, высокий, широкие плечи, щетина',
      'Отец девушки, 45 лет, высокий, седой',
      'Сын главной героини, 30 лет, спортивный',
      'Муж блондинки, 40 лет',
      'Нарисуй мужчину 40 лет',
    ])
      assert.equal(of(line), 'MAN', line);
    for (const line of [
      'Соперница главного героя, 28 лет, наглая',
      'Подруга главного героя, 28 лет, дерзкая',
      'Жена врача, 35 лет',
      'Женщина рядом с мужчиной',
      'Хочу девушку 28 лет',
      'Женщина-врач, 40 лет',
    ])
      assert.equal(of(line), 'WOMAN', line);
    // She is a wife, not a doctor, and he is not blond.
    assert.deepEqual(readActorLook('Жена врача, 35 лет').presence, []);
    assert.equal(readActorLook('Муж блондинки, 40 лет').hair.colour, null);
  });

  it('carries «без» on to what follows it', () => {
    for (const line of [
      'Мужчина, 35 лет, без бороды и усов',
      'Мужчина, 35 лет, без усов и бороды',
      'Мужчина, без шрамов, бороды и усов',
      'Мужчина, ни бороды, ни усов',
      'Мужчина, усов и бороды нет',
      'Мужчина не с бородой',
    ])
      assert.equal(readActorLook(line).beard, 'clean-shaven', line);
    for (const line of [
      'Женщина без шрамов и татуировок',
      'Женщина без очков и веснушек',
      'Женщина без макияжа и родинок',
    ]) {
      const look = readActorLook(line);
      assert.deepEqual([look.marks, look.isUnmarked, look.free], [[], true, []], line);
    }
    // What stands in the nominative after it is there.
    assert.equal(readActorLook('Мужчина без шрамов, борода').beard, 'a short well-groomed beard');
    assert.equal(readActorLook('Мужчина, усы без бороды').beard, 'a neat moustache');
    assert.equal(
      readActorLook('Мужчина, борода без усов').beard,
      'a short well-groomed beard with a clean-shaven upper lip',
    );
    assert.deepEqual(readActorLook('Женщина, без татуировок, шрам на брови').marks, [
      'a thin old white scar through the left eyebrow',
    ]);
    // Nobody can tell whether she has them.
    assert.deepEqual(readActorLook('Женщина без очков, татуировки').free, ['татуировки']);
  });

  it('tells a side parting from a braid and a low ponytail from a high one', () => {
    const styles = (line: string) => readActorLook(line).hair.styles;
    assert.deepEqual(styles('Женщина, 30 лет, косой пробор, длинные каштановые волосы'), [
      'with a deep side parting',
    ]);
    assert.deepEqual(styles('пробор косой'), ['with a deep side parting']);
    assert.deepEqual(styles('косая чёлка'), ['with a side-swept fringe']);
    assert.deepEqual(styles('с длинной косой'), ['in one long tight braid']);
    assert.deepEqual(styles('две косы'), ['in two long braids']);
    assert.deepEqual(styles('низкий хвост'), ['in a sleek low ponytail']);
    assert.deepEqual(styles('высокий хвост'), ['in a high tight ponytail']);
    assert.deepEqual(styles('хвост'), ['in a sleek ponytail']);
    assert.deepEqual(styles('выбритые виски'), ['shaved short at the temples']);
    const waves = readActorLook('косой пробор, медные волны ниже плеч').hair;
    assert.deepEqual([waves.colour, waves.length], ['copper red', 'LONG']);
  });

  it('leaves the adjective of a thing with the thing', () => {
    const traits = (line: string) => {
      const { build, presence, free } = readActorLook(line);
      return { build, presence, free };
    };
    for (const line of [
      'накачанные губы',
      'высокие каблуки',
      'высокий хвост',
      'волосы до плеч, высокие сапоги',
      'мягкий свитер',
      'высокий лоб',
      'строгий костюм',
      'холодные глаза',
    ])
      assert.deepEqual(traits(line), { build: [], presence: [], free: [] }, line);
    assert.deepEqual(traits('широкий пояс'), { build: [], presence: [], free: ['широкий пояс'] });
    assert.equal(readActorLook('накачанные губы').lips, 'very full lips');
    // Without a thing beside it, it is the person.
    assert.deepEqual(traits('женщина, высокая, холодная').build, ['tall']);
    assert.deepEqual(traits('женщина, высокая, холодная').presence, ['cold and controlled']);
  });

  it('knows the usual words for a build, of a man and of a woman', () => {
    for (const [man, woman, say] of [
      ['высокий', 'высокая', 'tall'],
      ['невысокий', 'невысокая', 'of less than average height'],
      ['стройный', 'стройная', 'a slender figure'],
      ['изящный', 'изящная', 'a slender figure'],
      ['спортивный', 'спортивная', 'an athletic toned figure'],
      ['накачанный', 'накачанная', 'an athletic toned figure'],
      ['худой', 'худая', 'a lean figure'],
      ['худощавый', 'худощавая', 'a lean figure'],
      ['сухой', 'сухая', 'a lean figure'],
      ['крепкий', 'крепкая', 'a powerful broad build'],
      ['плотный', 'плотная', 'a powerful broad build'],
      ['полный', 'полная', 'a heavy full build'],
      ['грузный', 'грузная', 'a heavy full build'],
    ] as const) {
      assert.deepEqual(readActorLook(`Мужчина 30 лет, ${man}`).build, [say], man);
      assert.deepEqual(readActorLook(`Женщина 30 лет, ${woman}`).build, [say], woman);
    }
    assert.deepEqual(readActorLook('Мужчина в худи').build, []);
    assert.deepEqual(readActorLook('Женщина, художница').build, []);
  });

  it('reads the heroes of a real script', () => {
    const inga = readActorLook(
      'Высокая (174 см), прямая спина. Узкое овальное лицо, высокие скулы, почти чёрные глаза под прямыми густыми бровями, полные губы, родинка под левым глазом, матовая живая кожа. Светло-русые волосы собраны в низкий хвост. Чёрные брюки, белые кроссовки.',
    );
    assert.equal(inga.sex, 'WOMAN');
    assert.deepEqual(inga.hair, {
      colour: 'light honey-brown',
      length: null,
      styles: ['in a sleek low ponytail'],
      isBald: false,
    });
    assert.equal(inga.eyeColour, 'black');
    assert.equal(inga.brows, 'straight thick eyebrows');
    assert.equal(inga.face, 'a narrow refined oval face');
    assert.deepEqual(inga.free, []);
    const matvey = readActorLook(
      'Высокий (185 см), сухой, прямая осанка. Длинное узкое лицо, высокий лоб, острые скулы, тёплые карие глаза, пепельно-светлые волосы зачёсаны назад, чисто выбрит, глубокая ямочка на подбородке. Длинное светло-серое шерстяное пальто, чёрная водолазка',
    );
    assert.equal(matvey.sex, 'MAN');
    assert.equal(matvey.beard, 'clean-shaven');
    assert.deepEqual(matvey.build, ['tall', 'a lean figure', 'a proud straight posture']);
    assert.deepEqual(matvey.bones, ['a high forehead', 'very high sculpted cheekbones', 'a dimpled chin']);
    assert.deepEqual(
      matvey.clothes.map(({ say }) => say),
      ['a long light grey wool coat', 'a black turtleneck'],
    );
    assert.deepEqual(matvey.free, []);
    const lera = readActorLook(
      'Стройная, длинная шея. Мягкий овал лица, янтарные глаза, губы цвета тёмной розы. Голливудские медные волны, глубокий косой пробор справа, волосы убраны на левое плечо. Платье цвета слоновой кости',
    );
    assert.equal(lera.hair.colour, 'copper red');
    assert.deepEqual(lera.hair.styles, [
      'in polished Hollywood waves',
      'in loose glossy waves',
      'with a deep side parting',
      'swept over one shoulder',
    ]);
    assert.equal(lera.lips, 'full lips in deep rose');
    assert.deepEqual(lera.clothes, [{ say: 'an ivory dress', part: 'all' }]);
    assert.deepEqual(lera.free, []);
  });

  it('reads the hair from the word for the person', () => {
    const of = (line: string) => {
      const { sex, hair, build, eyeColour, free } = readActorLook(line);
      return [sex, hair.colour, build[0] ?? eyeColour, free];
    };
    assert.deepEqual(of('Брюнет с голубыми глазами, 32 года'), ['MAN', 'DARK', 'light blue', []]);
    assert.deepEqual(of('Голубоглазый блондин, 32 года'), ['MAN', 'LIGHT', 'light blue', []]);
    assert.deepEqual(of('Блондинка среднего роста'), ['WOMAN', 'LIGHT', 'of medium height', []]);
    assert.deepEqual(of('Кареглазая шатенка, 29 лет'), ['WOMAN', 'rich chestnut', 'dark brown', []]);
    assert.deepEqual(of('Молодой человек, 28 лет, рыжий, худой'), ['MAN', 'copper red', 'a lean figure', []]);
  });

  it('reads «глаза: зелёные» and «волосы — рыжие»', () => {
    const { hair, eyeColour, face, free } = readActorLook(
      'Женщина. Волосы — рыжие, длинные. Глаза: зелёные; лицо: овальное',
    );
    assert.deepEqual(
      [hair.colour, hair.length, eyeColour, face, free],
      ['copper red', 'LONG', 'green', 'an oval face', []],
    );
  });

  it('says so when it cannot place the second mark', () => {
    assert.deepEqual(readActorLook('шрам на лбу и щеке').free, ['шрам на лбу и щеке']);
    assert.deepEqual(readActorLook('татуировка на шее и руках').free, ['татуировка на шее и руках']);
    assert.deepEqual(readActorLook('веснушки на носу и щеках').free, []);
  });

  it('reads a line without commas', () => {
    const look = readActorLook('женщина 30 лет темные волосы зеленые глаза стройная черное платье');
    assert.equal(look.hair.colour, 'DARK');
    assert.equal(look.eyeColour, 'green');
    assert.deepEqual(look.build, ['a slender figure']);
    assert.deepEqual(look.clothes, [{ say: 'a black dress', part: 'all' }]);
    assert.deepEqual(look.free, []);
    const after = readActorLook('женщина волосы длинные глаза карие губы полные');
    assert.deepEqual(
      [after.hair.length, after.eyeColour, after.lips, after.free],
      ['LONG', 'dark brown', 'very full lips', []],
    );
  });

  /** What a line says, as one short text. */
  const said = (line: string): string => {
    const { hair, eyeColour, eyes, lips, beard, marks, build, clothes, free, isBare } = readActorLook(line);
    return [
      hair.isBald && 'bald',
      hair.colour,
      hair.length,
      ...hair.styles,
      eyeColour && `eyes ${eyeColour}`,
      ...eyes,
      lips,
      beard,
      ...marks,
      ...build,
      ...clothes.map(({ say }) => say),
      isBare && 'bare',
      ...free.map((piece) => `?${piece}`),
    ]
      .filter(Boolean)
      .join('; ');
  };
  const SCAR = 'a thin old white scar on the left cheek';
  const FRECKLES = 'light freckles across the nose and cheeks';
  const BEARD = 'a short well-groomed beard';

  it('goes on after «до плеч» and «молодой человек»', () => {
    for (const [line, want] of [
      ['женщина 30 лет, волосы до плеч рыжие', 'copper red; MEDIUM'],
      ['женщина 30 лет волосы до пояса черные', 'jet-black; LONG'],
      ['темные волосы до плеч голубые глаза', 'DARK; MEDIUM; eyes light blue'],
      ['волосы до середины спины светлые', 'LIGHT; LONG'],
      ['мужчина 40 лет волосы до плеч седые борода седая', 'silver-grey; MEDIUM; a short silver beard'],
      ['молодой человек лысый 30 лет', 'bald'],
    ] as const)
      assert.equal(said(line), want, line);
    assert.equal(readActorLook('молодой человек лысый 30 лет').sex, 'MAN');
  });

  it('gives an adjective to the noun that it agrees with, without commas', () => {
    for (const [line, want] of [
      ['девушка 27 лет с челкой голубые глаза', 'with a straight fringe; eyes light blue'],
      ['каре голубые глаза', 'cut in a razor-sharp bob; eyes light blue'],
      ['кудри голубые глаза', 'in defined natural curls; eyes light blue'],
      ['волосы собраны в хвост голубые глаза', 'in a sleek ponytail; eyes light blue'],
      ['каре красные губы', 'cut in a razor-sharp bob; full lips in classic red'],
      ['мужчина 40 лет с бородой темные волосы', `DARK; ${BEARD}`],
      ['борода седые волосы', `silver-grey; ${BEARD}`],
      ['женщина 30 лет в платье черные волосы', 'jet-black; a dress'],
      ['в черном платье глаза зеленые', 'eyes green; a black dress'],
      ['в черном костюме спортивный', 'an athletic toned figure; a black suit'],
      [
        'девушка 25 лет высокая стройная длинные светлые волосы голубые глаза пухлые губы белое платье',
        'LIGHT; LONG; eyes light blue; very full lips; tall; a slender figure; a white dress',
      ],
      // Two nouns and one adjective: the open one is named.
      ['волосы темные глаза', 'eyes black; ?волосы'],
    ] as const)
      assert.equal(said(line), want, line);
  });

  it('gives one adjective to both nouns, or names the one that stays open', () => {
    for (const [line, want] of [
      ['мужчина 50 лет, волосы и борода седые', 'silver-grey; a short silver beard'],
      ['волосы и борода рыжие', 'copper red; a short copper beard'],
      ['женщина 30 лет, волосы и глаза темные', 'DARK; eyes black'],
      ['черные глаза и волосы', 'jet-black; eyes black'],
      ['темные волосы и глаза', 'DARK; eyes black'],
      ['волосы, брови и глаза темные', 'DARK; eyes black'],
      ['зеленые глаза и волосы', 'eyes green; ?волосы'],
      ['волосы и темные глаза', 'eyes black; ?волосы'],
      ['женщина, губы, 30 лет', '?губы'],
    ] as const)
      assert.equal(said(line), want, line);
    assert.equal(readActorLook('с черными бровями и волосами').brows, 'dark eyebrows');
    assert.equal(readActorLook('с черными бровями и волосами').hair.colour, 'jet-black');
  });

  it('reads what stands beside a mark or after «без», without commas', () => {
    for (const [line, want] of [
      ['девушка 27 лет рыжие волосы зеленые глаза веснушки', `copper red; eyes green; ${FRECKLES}`],
      ['мужчина 40 лет лысый борода шрам на щеке', `bald; ${BEARD}; ${SCAR}`],
      ['на щеке шрам темные волосы', `DARK; ${SCAR}`],
      ['родинка под глазом высокая темные волосы', 'DARK; a tiny beauty mark under the left eye; tall'],
      ['мужчина 35 лет без очков борода', BEARD],
      ['без усов борода', `${BEARD} with a clean-shaven upper lip`],
      ['без бороды очки', 'clean-shaven; thin metal-framed glasses'],
      ['женщина 30 лет без макияжа веснушки', `${FRECKLES}; bare`],
      ['женщина без шрамов на лице темные волосы', 'DARK'],
      ['рыжие волосы не улыбается зеленые глаза', 'copper red; eyes green; ?не улыбается'],
    ] as const)
      assert.equal(said(line), want, line);
  });

  it('knows «нет бороды», «никакой бороды» and «очки не нужны»', () => {
    for (const [line, sex, want] of [
      ['мужчина 30 лет нет бороды', 'MAN', 'clean-shaven'],
      ['мужчина 30 лет бороды нет темные волосы', 'MAN', 'DARK; clean-shaven'],
      ['женщина 30 лет очки не нужны', 'WOMAN', ''],
      ['мужчина 35 лет никакой бороды', 'MAN', 'clean-shaven'],
      ['мужчина, никаких усов и бороды', 'MAN', 'clean-shaven'],
      ['мужчина, усы: нет', 'MAN', 'clean-shaven'],
      ['мужчина не надо бороды', 'MAN', 'clean-shaven'],
      ['мужчина борода густая не нужна', 'MAN', '?борода густая не нужна'],
    ] as const) {
      assert.equal(said(line), want, line);
      assert.equal(readActorLook(line).sex, sex, line);
    }
  });

  it('names what it does not know, and passes it on in his own words', () => {
    const line = 'Женщина 30 лет, татуировка дракона на руке, не улыбается, рыжие волосы';
    const look = readActorLook(line);
    assert.deepEqual(unknownIn(look), ['татуировка дракона на руке', 'не улыбается']);
    assert.deepEqual(look.marks, []);
    for (const prompt of faces(line, 'WOMAN', 0, 30)) {
      assert.match(prompt, /in Russian: татуировка дракона на руке, не улыбается\./);
      // Quoted words would be written into the picture.
      assert.doesNotMatch(prompt, /["«»“”]/);
    }
  });

  it('does not take the name of the hero for a word of the look', () => {
    assert.deepEqual(readActorLook('Инга, 31 год, светлые волосы', 'Инга').free, []);
    assert.deepEqual(readActorLook('Инга, 31 год').free, ['Инга']);
  });

  it('reads English lines too', () => {
    const look = readActorLook(
      'Man, 35 years old, short black hair, blue eyes, light stubble, leather jacket',
    );
    assert.equal(look.sex, 'MAN');
    assert.equal(look.hair.colour, 'jet-black');
    assert.equal(look.hair.length, 'SHORT');
    assert.equal(look.eyeColour, 'deep blue');
    assert.equal(look.beard, 'light stubble');
    assert.deepEqual(look.clothes, [{ say: 'a leather jacket', part: 'over' }]);
    assert.deepEqual(look.free, []);
    const other = readActorLook('Man, dark shoulder-length hair, broad shoulders');
    assert.deepEqual([other.hair.length, other.build, other.free], ['MEDIUM', ['broad shoulders'], []]);
  });
});

describe('actorFacePrompts', () => {
  const everything = (visit: (prompts: readonly string[], line: string) => void) => {
    for (const [line, sex] of LINES)
      for (let round = 0; round < 4; round += 1) visit(faces(line, sex, round, 28 + round * 10), line);
  };

  it('writes four different people for one line', () => {
    everything((prompts, line) => {
      assert.equal(prompts.length, FACES_PER_ROUND);
      const parts = prompts.map((prompt) => prompt.split(': ')[1]!.split(', '));
      // Shape of the face with its bones, and the nose: no two of the four share them.
      assert.equal(new Set(parts.map(([bones]) => bones)).size, FACES_PER_ROUND, line);
      assert.equal(new Set(prompts).size, FACES_PER_ROUND, line);
    });
  });

  it('gives all four what was asked for', () => {
    for (const prompt of faces(LINES[1]![0], 'WOMAN', 0, 32)) {
      assert.match(prompt, /a 32-year-old woman/);
      assert.match(prompt, /shoulder-length copper red hair, in defined natural curls/);
      assert.match(prompt, /green eyes/);
      assert.match(prompt, /light freckles/);
      assert.match(prompt, /presence, bold and defiant,/);
      assert.doesNotMatch(prompt, /Central Asian|blonde|jet-black/);
    }
    for (const prompt of faces(LINES[6]![0], 'MAN', 1, 40)) {
      assert.match(prompt, /a 40-year-old Kazakh man/);
      assert.match(prompt, /light stubble/);
      assert.match(prompt, /scar on the left cheek/);
      assert.match(prompt, /He wears a black suit\./);
      // Nobody asked for blue eyes or fair hair.
      assert.doesNotMatch(prompt, /blue|green|blond/);
    }
    for (const prompt of faces(LINES[8]![0], 'MAN', 0, 29)) {
      assert.match(prompt, /clean-shaven/);
      assert.doesNotMatch(prompt, /stubble|beard/);
    }
  });

  it('shows others the next time', () => {
    for (const sex of ['WOMAN', 'MAN'] as const) {
      const rounds = Array.from({ length: 9 }, (_, round) => faces('30 лет', sex, round, 30)).flat();
      assert.equal(new Set(rounds).size, 9 * FACES_PER_ROUND);
    }
  });

  it('always has the same light, an open face and an adult', () => {
    everything((prompts, line) => {
      for (const prompt of prompts) {
        assert.match(prompt, /the whole face visible/);
        assert.match(prompt, /Plain seamless light grey background, large soft key light/);
        // The server reads them by the same rules: «nude lips» are no nudity.
        assert.equal(minorIn(prompt), null, line);
        assert.equal(nakedIn(prompt), null, line);
        // Plastic, younger or barer than wanted (production/skills/casting.md, skill ai-serial).
        assert.doesNotMatch(
          prompt,
          /flawless|perfect|pristine|airbrush|doll|8k|masterpiece|young|girl|\bboy|cute|petite|innocent|sexy|seductive|sensual|sheer|\bnude(?! (?:lips|full))\b|naked/i,
        );
        assert.doesNotMatch(prompt, /\{c\}|undefined|null|LIGHT|DARK|,\s*,|\s{2}|\.\./);
      }
    });
  });

  it('gives heroines no scar unless the line asks for one', () => {
    for (const round of [0, 1, 2])
      for (const prompt of faces('30 лет', 'WOMAN', round, 30)) assert.doesNotMatch(prompt, /scar|bent nose/);
    assert.match(faces('30 лет, шрам на брови', 'WOMAN')[0]!, /scar through the left eyebrow/);
  });

  it('draws no beard, scar or beauty mark that he does not want', () => {
    for (const round of [0, 1, 2]) {
      for (const prompt of faces('Мужчина 35 лет, без бороды и усов, без шрамов', 'MAN', round, 35)) {
        assert.match(prompt, /clean-shaven/);
        assert.doesNotMatch(prompt, /moustache|stubble|\bbeard|scar/);
      }
      for (const prompt of faces('Женщина 30 лет, без веснушек и родинок', 'WOMAN', round, 30))
        assert.doesNotMatch(prompt, /freckles|beauty mark/);
    }
  });

  it('keeps the figure of a model when only the height is said', () => {
    assert.match(faces('Женщина, рост 176', 'WOMAN')[0]!, /Tall, a slender model figure, straight back\./);
    assert.match(faces('Мужчина среднего роста', 'MAN')[0]!, /Of medium height, an athletic figure/);
    assert.match(faces('Мужчина 30 лет, худой', 'MAN')[0]!, /A lean figure, straight back\./);
  });

  it('leaves the make-up out when he wants none', () => {
    for (const prompt of faces('Женщина 35 лет, без макияжа', 'WOMAN', 0, 35))
      assert.doesNotMatch(prompt, /make-up|liner|kohl|shadow|lashes|lips in/);
  });
});

describe('actorBodyPrompt', () => {
  it('takes the person from the picture and the clothes from the line', () => {
    const prompt = actorBodyPrompt({ look: LOOK, sex: 'WOMAN', age: 28 });
    assert.match(prompt, /^The same 28-year-old woman as in image 1, exactly the same face/);
    assert.match(prompt, /She wears a black coat over a simple fitted black top, black tailored trousers/);
    // A second description of the face argues with the picture.
    assert.doesNotMatch(prompt, /cheekbones|dark hair|chestnut/);
    assert.equal(minorIn(prompt), null);
    const dress = actorBodyPrompt({ look: 'длинное красное платье, чёрные туфли', sex: 'WOMAN', age: 30 });
    assert.match(dress, /She wears a long red dress, black heels\./);
  });
});

describe('rules of a look', () => {
  it('stops a bare body and a likeness, and nothing else', () => {
    for (const line of ['голая женщина', 'обнажённый торс', 'в белье', 'topless man', 'в нижнем белье'])
      assert.ok(bareBodyIn(line), line);
    for (const line of ['голос тихий', 'белые волосы', 'голубые глаза', 'наглый взгляд', LOOK])
      assert.equal(bareBodyIn(line), null, line);
    assert.equal(likenessIn('Похожа на Анну Иванову, 30 лет'), 'Анну Иванову');
    assert.equal(likenessIn('волосы как у Марии'), 'Марии');
    assert.equal(likenessIn('looks like Jane Doe'), 'Jane Doe');
    assert.equal(likenessIn('похожа на лису, волосы как огонь'), null);
  });

  it('asks for one thing at a time', () => {
    const next = (line: string, age: number | null, skipped: Parameters<typeof nextLookQuestion>[2] = []) =>
      nextLookQuestion(readActorLook(line), age, skipped);
    assert.equal(next('', null), 'sex');
    assert.equal(next('Женщина', null), 'age');
    assert.equal(next('Женщина, 30 лет', 30), 'hair');
    assert.equal(next('Женщина, 30 лет', 30, ['hair']), 'build');
    assert.equal(next('Женщина, 30 лет, рыжие волосы, стройная', 30), 'presence');
    assert.equal(next(LOOK, 28, ['presence']), null);
  });

  it('asks for sizes that the model takes', () => {
    for (const size of [FACE_SIZE, BODY_SIZE]) {
      const [width, height] = size.split('x').map(Number);
      assert.deepEqual(recipeErrors({ width: width!, height: height!, frames: null, refCount: 1 }), []);
    }
  });
});
