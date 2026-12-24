/**
 * One free prompt becomes the shots of one clip: the thresholds and the seven laws of docs/design/ONE_PROMPT.md, section 2.
 * The three sets in `test/one-prompt.*.json` were written before the rules; the examples of the laws stand in none of them.
 * Run by Node's own test runner on the built file, like `script-text.spec.ts`.
 *
 * What to expect on new text. The 20 prompts of `fresh-b` were divided once by rules that had never seen them:
 * 3 right and sure, 16 unsure, 1 sure but wrong; 3 of 5 single pictures stayed single; the outside view was right in 13 of 20.
 * On 130 more new prompts, each set counted before any repair for it: 64 sure, 11 of them wrong.
 * The thresholds below are higher because the rules were repaired on these very sets. They guard against steps back, no more.
 */
import {
  type ClipPlan,
  type ClipShot,
  type Division,
  ONE_PROMPT,
  castOf,
  castWithin,
  peopleOf,
  changeShot,
  changesIn,
  checkPlan,
  composeClip,
  divide,
  filmOf,
  isOutsideRewritten,
  keepChanges,
  playedBy,
  removeShot,
  showOutside,
  sideOf,
  singleText,
  totalSeconds,
} from './one-prompt';
import { mentionsMinor } from './minors';
import { ClipPlanSchema } from './one-prompt-schema';

declare const require: (id: string) => unknown;
declare const __dirname: string;
const { describe, it } = require('node:test') as Record<
  'describe' | 'it',
  (name: string, fn: () => void) => void
>;
const assert = require('node:assert/strict') as {
  equal(actual: unknown, expected: unknown, message?: string): void;
  notEqual(actual: unknown, expected: unknown, message?: string): void;
  deepEqual(actual: unknown, expected: unknown, message?: string): void;
  ok(value: unknown, message?: string): void;
  doesNotThrow(fn: () => unknown, message?: string): void;
};
const { readFileSync } = require('node:fs') as { readFileSync(path: string, encoding: 'utf8'): string };

// ---- the three sets and the judge ------------------------------------------------------------------------------------

type Side = 'inside' | 'outside';
interface IdealShot {
  /** Words of his text the shot must come from; null is the outside view of the studio. */
  anchor: string | null;
  camera?: string;
  side?: Side | null;
}
interface Prompt {
  id: string;
  language: string;
  prompt: string;
  ideal: { shots: IdealShot[] } | null;
}
const setOf = <T = object>(name: string) =>
  JSON.parse(readFileSync(`${__dirname}/../test/one-prompt.${name}.json`, 'utf8')) as {
    prompts: Prompt[];
  } & T;
const corpus = setOf('corpus').prompts;
const unseen = setOf('unseen').prompts;
const { prompts: third, unseenSides } = setOf<{ unseenSides: Record<string, (Side | null)[]> }>('third');

const clean = (text: string) =>
  text
    .toLowerCase()
    .replace(/ё/gu, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const wordsOf = (text: string): string[] => text.match(/[\p{L}\p{N}'’]+/gu) ?? [];

/** An anchor in Latin letters, as it stands in the Cyrillic text of the plan: the same words at the same place. */
function anchorIn({ language, prompt }: Prompt, plan: ClipPlan, anchor: string): string {
  if (language !== 'ru-latn') return clean(anchor);
  const all = wordsOf(prompt);
  const own = wordsOf(anchor);
  const at = all.findIndex((_, i) => own.every((word, k) => all[i + k] === word));
  return clean(
    wordsOf(plan.story)
      .slice(at, at + own.length)
      .join(' '),
  );
}
/** The side of the camera in the words of the first set: "the camera stands outside, across from the house". */
function sideInWords(camera: string): Side | null {
  const isOutside =
    /(?:^|\s)(?:the )?camera[^,]*\boutside\b|outside|on the (?:street|square|pavement|shore|beach|platform)|out in the|in the market|by the car|beside her|across from|fish|low beside|follows right|on the bea|on the pla|low above|where she/u.test(
      camera,
    ) && !/^the camera is inside/u.test(camera);
  return isOutside ? 'outside' : /inside/u.test(camera) ? 'inside' : null;
}

type Order = 'exact' | 'extra-cuts' | 'wrong';
interface Verdict {
  id: string;
  order: Order;
  isSure: boolean;
  /** What is wrong besides the order of the shots. */
  faults: string[];
}
function judge(prompt: Prompt): Verdict {
  const { id, ideal } = prompt;
  const division = divide(prompt.prompt);
  const wanted = ideal?.shots ?? [];
  if (division.kind !== 'film')
    return { id, order: wanted.length <= 1 ? 'exact' : 'wrong', isSure: division.kind === 'one', faults: [] };
  const { plan } = division;
  if (!ideal) return { id, order: 'wrong', isSure: plan.sure, faults: [] };
  const places = wanted.map(({ anchor }) =>
    plan.shots.findIndex(({ id: own, src, line }) => {
      if (anchor === null || own === 'studio') return anchor === null && own === 'studio';
      const words = anchorIn(prompt, plan, anchor);
      return clean(src).includes(words) || (line !== null && clean(line.words).includes(words));
    }),
  );
  const isInOrder = places.every((at, i) => at >= 0 && (i === 0 || at > places[i - 1]!));
  const sides =
    unseenSides[id] ?? wanted.map(({ side, camera }) => side ?? (camera ? sideInWords(camera) : null));
  const faults = places.flatMap((at, i) => {
    const want = sides[i];
    return want && at >= 0 && sideOf(plan.shots[at]!.at) !== want ? [`shot ${i + 1} must be ${want}`] : [];
  });
  const hasStudio = plan.shots.some((shot) => shot.id === 'studio');
  if (hasStudio !== wanted.some(({ anchor }) => anchor === null))
    faults.push('the outside view of the studio');
  // more shots than the ideal in the right order cost nothing; a lost or merged event does
  const order = !isInOrder ? 'wrong' : places.length === plan.shots.length ? 'exact' : 'extra-cuts';
  return { id, order, isSure: plan.sure, faults };
}
const verdicts = { corpus: corpus.map(judge), unseen: unseen.map(judge), third: third.map(judge) };
const exact = (list: readonly Verdict[]) => list.filter(({ order }) => order === 'exact').length;

// ---- the two later sets ------------------------------------------------------------------------------------------------

interface FreshPrompt {
  id: string;
  prompt: string;
  expected: {
    single: boolean;
    addOutside: boolean;
    shots: { moment: string; side: Side | null }[];
    events: string[];
    /** The same words as they stand in the plan, for Russian in Latin letters. */
    eventsCyrillic?: string[];
    shotCount: { min: number; max: number };
  };
}
const freshSet = (name: string) =>
  JSON.parse(readFileSync(`${__dirname}/../test/one-prompt.${name}.json`, 'utf8')) as FreshPrompt[];
const fresh = { a: freshSet('fresh-a'), b: freshSet('fresh-b') };

interface FreshVerdict {
  id: string;
  isSure: boolean;
  isSingleRight: boolean;
  isOutsideRight: boolean;
  /** An event that is in no shot, a camera on the wrong side, too few shots. */
  faults: string[];
}
function judgeFresh({ id, prompt, expected }: FreshPrompt): FreshVerdict {
  const division = divide(prompt);
  const isSingleRight = expected.single === (division.kind === 'one');
  if (division.kind !== 'film')
    return { id, isSure: true, isSingleRight, isOutsideRight: !expected.addOutside, faults: [] };
  const { plan } = division;
  const hasStudio = plan.shots.some((shot) => shot.id === 'studio');
  const own = plan.shots.filter((shot) => shot.id !== 'studio');
  const texts = own.map(({ src, action, line }) => clean(`${src} ${action} ${line?.words ?? ''}`));
  const lost = (expected.eventsCyrillic ?? expected.events).filter(
    (event) => !texts.some((text) => text.includes(clean(event))),
  );
  // each shot is compared with the expected moment it shares the most words with
  const sides = own.flatMap(({ id: shot, at }, i) => {
    const words = new Set(texts[i]!.split(' '));
    const shared = (moment: string) =>
      clean(moment)
        .split(' ')
        .filter((word) => word.length > 2 && words.has(word)).length;
    const [best] = expected.shots
      .map(({ moment, side }) => ({ side, count: shared(moment) }))
      .sort((one, two) => two.count - one.count);
    return best && best.count > 0 && best.side && best.side !== sideOf(at)
      ? [`${shot} is ${sideOf(at)}`]
      : [];
  });
  const faults = [...lost.map((event) => `lost: ${event}`), ...sides];
  if (own.length < expected.shotCount.min) faults.push(`${own.length} shots`);
  // where the text tells nothing of the outside, the button for it is right
  if (hasStudio !== expected.addOutside && !plan.offerOutside) faults.push('the outside view');
  return {
    id,
    isSure: plan.sure,
    isSingleRight,
    isOutsideRight: hasStudio === expected.addOutside,
    faults,
  };
}

const planOf = (text: string): ClipPlan => {
  const division = divide(text);
  if (division.kind !== 'film') throw new Error(`${division.kind}: ${text}`);
  return division.plan;
};
const his = corpus[0]!.prompt;
const everyPrompt = [...corpus, ...unseen, ...third, ...fresh.a, ...fresh.b];
const shotOf = (plan: ClipPlan, words: string): ClipShot => {
  const shot = plan.shots.find(({ src, action, line }) =>
    `${src} ${action} ${line?.words ?? ''}`.includes(words),
  );
  if (!shot) throw new Error(`no shot with «${words}»`);
  return shot;
};
const studioOf = (plan: ClipPlan) => plan.shots.find(({ id }) => id === 'studio') ?? null;
const composed = (plan: ClipPlan) => composeClip(plan, { how: 'shots', known: [], sound: true });

const HIS_TEXT = `A live-action film scene, 3 shots with hard cuts.

OVERALL SETUP
Place and time: nighttime, heavy rain falling over a luxury European city, a black luxury sedan.
People: Alex: a handsome 27-year-old man with dark chestnut slightly messy hair, hazel-green eyes, sharp jawline and light stubble, wearing a tailored black suit and white shirt.
Look: A photorealistic cinematic romantic thriller, realistic skin pores, natural facial microexpressions, cinematic lighting, shallow depth of field, 35mm film look, subtle handheld camera movement, premium streaming drama aesthetic.
Always: live-action footage of real people, natural skin with visible pores, natural hands, the same face in every shot, the same hairstyle in every shot.
Same people, same clothes, same light and same weather in every shot. Cuts only at the times given below.
No on-screen text, no subtitles. No watermarks, no logos. No music. No other people.

Shot 1 (0:00–0:03): Wide shot, the camera is outside, low above the road, a few metres from the car. The black luxury sedan rolls slowly along the wet street, street lights slide over its roof; its windows are dark; heavy rain falling over a luxury European city. No people in this shot. Sound: rain, a low engine and tyres on the road.
Shot 2 (0:03–0:06): Hard cut, the same sound goes on without a gap and becomes muffled. Extreme close-up, the camera is inside the car, on the front passenger seat, turned back to Alex on the back seat. Alex’s hand holding a modern smartphone; the screen lights up with a new message. The camera stays inside the car until the end. Sound: rain, muffled by the roof of the car, one short vibration of the phone.
Shot 3 (0:06–0:11): Cut on action, the movement goes on. Close-up, the camera is inside the car, on the front passenger seat, turned back to Alex on the back seat, slow push-in. Camera slowly pushes toward his eyes, the light of the phone screen is reflected in them. Alex’s expression changes from relaxed confidence to genuine shock. Sound: rain, muffled by the roof of the car.

Nobody speaks, all lips stay closed.`;

describe('the prompts of the three sets', () => {
  it('gives his own prompt the text of the design, letter for letter', () => {
    const plan = planOf(his);
    assert.equal(composed(plan), HIS_TEXT);
    assert.equal(plan.sure, true);
    assert.equal(totalSeconds(plan, 'shots'), 11);
  });

  it('divides at least 23 of 24 and 26 of 36 exactly', () => {
    const missed = (list: readonly Verdict[]) =>
      list.flatMap(({ id, order }) => (order === 'exact' ? [] : [id])).join(' ');
    assert.ok(
      exact(verdicts.corpus) >= 23,
      `corpus: ${exact(verdicts.corpus)}, not exact: ${missed(verdicts.corpus)}`,
    );
    assert.ok(
      exact(verdicts.unseen) >= 26,
      `unseen: ${exact(verdicts.unseen)}, not exact: ${missed(verdicts.unseen)}`,
    );
  });

  it('is never sure and wrong, on none of the 72', () => {
    const all = [...verdicts.corpus, ...verdicts.unseen, ...verdicts.third];
    assert.equal(all.length, 72);
    const wrong = all.filter(
      ({ isSure, order, faults }) => isSure && (order === 'wrong' || faults.length > 0),
    );
    assert.deepEqual(wrong, []);
  });

  it('does not doubt everything: at least 36 of the first 60 stay sure', () => {
    const sure = [...verdicts.corpus, ...verdicts.unseen].filter(({ isSure }) => isSure).length;
    assert.ok(sure >= 36, `${sure} sure`);
  });

  it('makes plans that pass their own check and can be stored', () => {
    for (const { id, prompt } of everyPrompt) {
      const division = divide(prompt);
      if (division.kind !== 'film') continue;
      assert.deepEqual(checkPlan(division.plan, prompt), [], id);
      assert.deepEqual(ClipPlanSchema.parse(JSON.parse(JSON.stringify(division.plan))), division.plan, id);
    }
  });

  it('writes no child into a text that has none, and hides none: the server checks both texts', () => {
    for (const { id, prompt } of everyPrompt) {
      const division = divide(prompt);
      if (division.kind !== 'film') continue;
      const { plan } = division;
      for (const how of ['shots', 'story'] as const)
        for (const known of [[], plan.shared.people.map(({ name }) => name)])
          assert.equal(
            mentionsMinor(composeClip(plan, { how, known, sound: true })),
            mentionsMinor(prompt),
            `${id}, ${how}`,
          );
    }
  });

  it('never divides a composed text a second time, and its times join', () => {
    for (const { id, prompt } of everyPrompt) {
      const division = divide(prompt);
      if (division.kind !== 'film') continue;
      const { plan } = division;
      for (const how of ['shots', 'story'] as const) {
        const text = composeClip(plan, { how, known: [], sound: how === 'shots' });
        assert.deepEqual(divide(text), { kind: 'one' }, id);
        const seconds = (clock: string) => Number(clock.split(':')[0]) * 60 + Number(clock.split(':')[1]);
        const ranges = [
          ...text.matchAll(/\((\d:\d\d)–(\d:\d\d)\):|^From (\d:\d\d) until (\d:\d\d) film/gmu),
        ].map((hit) => [hit[1] ?? hit[3]!, hit[2] ?? hit[4]!].map(seconds));
        let at = 0;
        for (const [from, to] of ranges) {
          assert.equal(from, at, id);
          at = to!;
        }
        assert.equal(at, totalSeconds(plan, how), id);
        assert.ok(
          at >= ONE_PROMPT.filmSec.min && (at <= ONE_PROMPT.filmSec.max || plan.notes.includes('too-long')),
          id,
        );
      }
    }
  });
});

describe('the two later sets', () => {
  const results = { a: fresh.a.map(judgeFresh), b: fresh.b.map(judgeFresh) };
  const count = (list: readonly FreshVerdict[], is: (verdict: FreshVerdict) => boolean) =>
    list.filter(is).length;
  it('has no plan that is sure and wrong', () => {
    const all = [...results.a, ...results.b];
    assert.equal(all.length, 40);
    assert.deepEqual(
      all.filter(({ isSure, isSingleRight, faults }) => isSure && (!isSingleRight || faults.length > 0)),
      [],
    );
  });
  it('is sure of at least 18 and 9 of 20', () => {
    const sure = [results.a, results.b].map((list) => count(list, ({ isSure }) => isSure));
    assert.ok(sure[0]! >= 18 && sure[1]! >= 9, `sure: ${sure.join(' and ')}`);
  });
  it('keeps one picture one picture: 5 of 5 and 4 of 5', () => {
    const kept = [fresh.a, fresh.b].map(
      (list) =>
        list.filter(({ prompt, expected }) => expected.single && divide(prompt).kind === 'one').length,
    );
    assert.ok(kept[0]! >= 5 && kept[1]! >= 4, `single: ${kept.join(' and ')}`);
  });
  it('shows the outside view where it is expected: 19 and 15 of 20', () => {
    const right = [results.a, results.b].map((list) => count(list, ({ isOutsideRight }) => isOutsideRight));
    assert.ok(right[0]! >= 19 && right[1]! >= 15, `outside view: ${right.join(' and ')}`);
  });
});

describe('law 1: no event disappears', () => {
  const examples: [text: string, events: string[]][] = [
    [
      'Inside a small bakery, Vera flambés a pear. She zests a lemon. The oven explodes.',
      ['flambés a pear', 'zests a lemon', 'oven explodes'],
    ],
    [
      'Night, an empty gym. A boxer unlaces his gloves. He chucks them into a bin and leaves the gym.',
      ['unlaces his gloves', 'chucks them into a bin'],
    ],
    [
      'Кухня, вечер. Тимур снимает наушники. Он кемарит за столом. Кот опрокидывает вазу.',
      ['снимает наушники', 'кемарит за столом', 'опрокидывает вазу'],
    ],
    [
      'Двадцать лет назад он не открыл это письмо. Сегодня он сидит на кухне и рвёт конверт.',
      ['не открыл это письмо', 'рвёт конверт'],
    ],
  ];
  it('keeps every sentence with a verb as a shot, also with a verb nobody knows', () => {
    for (const [text, events] of examples) {
      const plan = planOf(text);
      const setup = [...plan.shared.place, ...plan.shared.style, ...plan.shared.light].join(' | ');
      for (const event of events) {
        assert.ok(shotOf(plan, event), event);
        assert.ok(!setup.includes(event), `${event} in the setup: ${setup}`);
      }
    }
  });
  it('loses no word: each one is in a shot, in the setup, in a list or in `lost`', () => {
    for (const [text] of examples) {
      const { shots, shared, keep, never, lost, changed } = planOf(text);
      const kept = [
        ...shots.flatMap(({ src, action, cameraWords }) => [src, action, cameraWords ?? '']),
        ...[shared.place, shared.style, shared.light, keep, never, lost].flat(),
        ...shared.people.flatMap(({ name, look }) => [name, look]),
        ...changed.map(({ from }) => from),
      ].join(' ');
      const have = new Set(clean(kept).split(' '));
      assert.deepEqual(
        clean(text)
          .split(' ')
          .filter((word) => !have.has(word)),
        [],
        text,
      );
    }
  });
  it('is not sure when a word has no place, and the whole text goes out', () => {
    const plan = planOf(
      'A merchant opens a chest in a dark cellar. Title: The Salt Road. He takes out a crown.',
    );
    assert.equal(plan.sure, false);
    assert.ok(plan.lost.includes('Salt'), plan.lost.join());
    assert.ok(composeClip(plan, { how: 'story', known: [], sound: true }).includes('He takes out a crown.'));
  });
});

describe('law 2: nothing is invented', () => {
  it('builds the outside view from the noun and the words before it only', () => {
    const cases: [text: string, action: RegExp, never: RegExp][] = [
      [
        'Night, heavy snow. Inside an old yellow taxi, Omar, 40, grey beard, counts red banknotes. He looks into the mirror.',
        /^The old yellow taxi /u,
        /red|Omar|beard/u,
      ],
      [
        'Ночь, ливень над городом. В старом чёрном джипе Руслан, 35 лет, держит красную розу. Он бросает розу на сиденье.',
        /^Старый чёрный джип /u,
        /красн|роз|Руслан/u,
      ],
      [
        'Rain over the harbour. A woman sits in her silver van. She opens a red envelope.',
        /^The silver van /u,
        /her|red|envelope/u,
      ],
    ];
    for (const [text, action, never] of cases) {
      const studio = studioOf(planOf(text));
      assert.ok(studio, text);
      assert.ok(action.test(studio!.action), studio!.action);
      assert.ok(!never.test(studio!.action), studio!.action);
      assert.equal(studio!.src, '');
      assert.equal(studio!.person, null);
    }
  });
  it('does not let a parked car drive', () => {
    for (const text of [
      'Night, rain. Inside a parked car, Dina counts the money. She hears a knock and hides the bag.',
      'Ночь, дождь. В припаркованной машине сидит Дина. Она прячет сумку под сиденье.',
      'Snow outside. Two detectives wait in a parked van. One of them drinks coffee. The other one loads a gun.',
    ]) {
      const studio = studioOf(planOf(text));
      assert.ok(studio && !/rolls|едет/u.test(studio.action), studio?.action ?? text);
      assert.ok(!studio!.sounds.join().includes('tyres'), text);
    }
  });
  it('adds nothing when the outside is unknown, and offers it instead', () => {
    for (const text of [
      'Inside a taxi, Omar counts the money. He looks into the mirror.',
      'В лимузине сидит Руслан. Он открывает конверт.',
      'In a train compartment, Lena reads a letter. She tears it up.',
    ]) {
      const plan = planOf(text);
      assert.equal(studioOf(plan), null, text);
      assert.equal(plan.offerOutside, true, text);
    }
  });
});

describe('law 3: his sentence stays his sentence', () => {
  it('adds a person only before the verb of a person', () => {
    const rain = planOf('Девушка выходит из ресторана. Идёт сильный снег. Она ловит такси.');
    assert.ok(
      ![...rain.shots.map(({ action }) => action), ...rain.shared.place].some((text) =>
        /Девушка идёт/u.test(text),
      ),
    );
    const tears = planOf('Nora reads the letter in the kitchen. Smoke fills the room. She drops the letter.');
    assert.equal(shotOf(tears, 'Smoke fills').action, 'Smoke fills the room');
    const lamp = planOf('Тимур сидит в кабинете. Гаснет лампа. Он достаёт спички.');
    assert.equal(shotOf(lamp, 'Гаснет').action, 'Гаснет лампа');
  });
  it('exchanges a pronoun for a name only when there is one person of that sex', () => {
    assert.equal(
      shotOf(planOf('Nora opens the safe in the office. She takes out a gun.'), 'gun').action,
      'Nora takes out a gun',
    );
    assert.equal(
      shotOf(planOf('Nora and Vera stand in the office. She takes out a gun.'), 'gun').action.includes(
        'Nora takes',
      ),
      false,
    );
    assert.equal(
      shotOf(planOf('Тимур и Руслан сидят в баре. Он достаёт пистолет.'), 'пистолет').action.includes(
        'Тимур достаёт',
      ),
      false,
    );
  });
  it('keeps names and does not double a brand', () => {
    const plan = planOf('Rain. Nora sits in a black Mercedes. She lights a cigarette.');
    assert.ok(!/Mercedes/u.test(composed(plan)));
    assert.ok(!/black (?:\w+ )?(?:black|dark)/u.test(composed(plan)), composed(plan));
    assert.ok(/Nora/u.test(composed(plan)));
    assert.ok(plan.notes.includes('brand'));
  });
});

describe('law 4: the camera stands where the sentence is', () => {
  const sides = (text: string) => planOf(text).shots.map(({ at }) => sideOf(at));
  it('goes in and out only with a sentence that says so', () => {
    const cases: [text: string, want: Side[]][] = [
      [
        'A detective walks into a pharmacy. He shows a photo to the clerk. She shakes her head.',
        ['outside', 'inside', 'inside'],
      ],
      [
        'Dina steps out of a taxi in front of a theatre. She drops her glove. A stranger picks it up.',
        ['outside', 'outside', 'outside'],
      ],
      [
        'К дому подъезжает грузовик. Двое мужчин выгружают ящик. Соседка смотрит с балкона.',
        ['outside', 'outside', 'outside'],
      ],
      ['Руслан садится в такси. Он называет адрес. Водитель кивает.', ['inside', 'inside', 'inside']],
      [
        'An old man feeds pigeons on a rooftop. A drone lands beside him. He picks it up.',
        ['outside', 'outside', 'outside'],
      ],
    ];
    for (const [text, want] of cases) assert.deepEqual(sides(text), want, text);
  });
  it('sits in the car with a person who is introduced there', () => {
    for (const text of [
      'Поздний вечер. В старом такси сидит Аскар, 38 лет, серое пальто. Он читает письмо. Он плачет.',
      'Поздний вечер. Внутри лимузина Анна, 30 лет, красное платье. Она снимает кольцо. Она плачет.',
      'Late evening. Inside a taxi, Zoltan Stone, a 41-year-old man, wearing a green scarf. He opens a letter. He cries.',
    ])
      assert.ok(
        planOf(text).shots.every(({ id, at }) => id === 'studio' || at.startsWith('car.')),
        `${text} ${sides(text).join()}`,
      );
  });
  it('is not moved by lights that go out, by a sound from outside or by an empty car', () => {
    const cases: [text: string, want: Side[]][] = [
      [
        'A crowded subway car. An old woman pulls the emergency brake. The lights go out.',
        ['inside', 'inside'],
      ],
      [
        'Inside a cabin, a hunter loads his rifle. Something scratches from outside. He freezes.',
        ['inside', 'inside', 'inside'],
      ],
      [
        'Красный кабриолет стоит у обрыва. В машине никого. Следы ведут к краю.',
        ['outside', 'inside', 'outside'],
      ],
    ];
    for (const [text, want] of cases) assert.deepEqual(sides(text), want, text);
  });
  it('is inside at the window, in both languages', () => {
    for (const text of [
      'A widow stands by the window. She closes the curtain. Tears roll down her cheeks.',
      'Старик сидит у окна. Он чистит яблоко. Нож выпадает из его рук.',
      'Lena waits at the window of a hotel room. She bites her nails.',
    ])
      assert.ok(
        sides(text).every((side) => side === 'inside'),
        `${text} ${sides(text).join()}`,
      );
  });
  it('adds no outside view when the author begins outside', () => {
    for (const text of [
      'A white limousine stops at the gates of a palace in heavy rain. Inside the limousine, Dina puts on a mask. She takes a deep breath.',
      'По ночному шоссе мчится скорая помощь. Внутри врач держит женщину за руку. Она открывает глаза.',
      'A helicopter lands on a snowy field. Two soldiers jump out. They run to the forest.',
    ]) {
      const plan = planOf(text);
      assert.equal(studioOf(plan), null, text);
      assert.equal(sideOf(plan.shots[0]!.at), 'outside', text);
    }
  });
});

describe('law 5: labels are not story', () => {
  const texts = [
    'Scene: An abandoned theatre at night.\nCharacter: Nora, 33, red scarf, grey coat.\nAction: Nora walks across the stage. She finds a violin. The lights go on.\nCamera: slow dolly in.\nLighting: cold moonlight.\nStyle: gothic, 35mm.\nMood: lonely.',
    'Место: старая библиотека, ночь.\nГерой: Руслан, 41 год, шрам на щеке, чёрный плащ.\nДействие: Руслан открывает книгу. Из книги выпадает ключ. Он поднимает ключ.\nКамера: медленный наезд.\nСвет: одна свеча.\nСтиль: мрачный триллер.',
    'Setting: A small kitchen, early morning.\nCharacters: Dina, 29, short black hair.\nAction: Dina kneads the dough. The phone rings. She wipes her hands and answers.\nAudio: rain on the roof.\nNegative: cartoon, blurry.',
  ];
  it('takes the word away and puts the rest where it belongs', () => {
    for (const text of texts) {
      const plan = planOf(text);
      const label =
        /(?:Scene|Setting|Characters?|Action|Camera|Lighting|Style|Mood|Audio|Negative|Место|Герой|Действие|Камера|Свет|Стиль):/u;
      for (const { action, person } of plan.shots)
        assert.ok(!label.test(`${action} ${person ?? ''}`), action);
      assert.ok(plan.shared.people.length === 1, JSON.stringify(plan.shared.people));
      assert.ok(plan.shared.place.length > 0 && plan.shared.style.length > 0, text);
      assert.equal(plan.shots.length, 3, plan.shots.map(({ action }) => action).join(' | '));
    }
  });
  it('drops the request itself', () => {
    for (const text of [
      'Make a video: a nurse opens a letter in a hospital corridor. She faints.',
      'Сделай видео: официантка роняет поднос в ресторане. Она плачет.',
      'Cinematic, 9:16. A priest lights a candle in a dark church. The candle goes out.',
    ]) {
      const plan = planOf(text);
      assert.ok(!/make a video|сделай видео|9:16/iu.test(composed(plan)), composed(plan));
      assert.ok(plan.shared.people.every(({ name }) => !/cinematic/iu.test(name)));
      assert.equal(plan.shots.length, 2, text);
    }
  });
});

describe('law 6: a line belongs to who says it', () => {
  it('gives the line to the subject of the verb of speech', () => {
    const cases: [text: string, speaker: string][] = [
      ['Nora and Omar sit in a cafe. Nora looks at him. "You are fired," says Omar.', 'Omar'],
      ['Руслан стоит на кухне. Дина вбегает. «Они нашли нас», — шепчет Дина.', 'Дина'],
      ['A judge enters the courtroom. The widow stands up. The widow says: "He is innocent."', 'The widow'],
    ];
    for (const [text, speaker] of cases) {
      const line = planOf(text).shots.find((shot) => shot.line)?.line;
      assert.equal(line?.speaker, speaker, text);
      assert.equal(line?.offScreen, false, text);
    }
  });
  it('lets a voice speak off-screen', () => {
    for (const text of [
      'Nora opens the door of the attic. A voice says: "Do not turn around." She freezes.',
      'Тимур сидит в пустом кинотеатре. Голос за кадром говорит: «Ты опоздал». Он встаёт.',
      'Dina walks through the empty museum. A voice whispers: "Closer." She runs to the exit.',
    ]) {
      const plan = planOf(text);
      const shot = plan.shots.find(({ line }) => line)!;
      assert.equal(shot.line?.offScreen, true, text);
      assert.ok(
        /Off-screen voice, in (?:English|Russian)[^:]*: "[^"]+" Nobody in the frame speaks\./u.test(
          composed(plan),
        ),
        composed(plan),
      );
      assert.ok(!plan.notes.includes('who-speaks'), text);
    }
  });
  it('asks when nobody is named', () => {
    for (const text of [
      'Nora and Omar stand in the lobby of a hotel. "Where is the money?" The elevator opens.',
      'Руслан и Дина сидят в кафе. «Мы разводимся». Официантка роняет чашку.',
      'Two men stand in a garage. "It is over." One of them drops the gun.',
    ]) {
      const plan = planOf(text);
      assert.ok(plan.notes.includes('who-speaks'), text);
      const asked = plan.shots.find(({ line }) => line)!;
      const line = { ...asked.line!, speaker: 'Nora' };
      assert.ok(!changeShot(plan, asked.id, { line }).notes.includes('who-speaks'), text);
    }
  });
});

describe('law 7: cuts and sound are described truthfully', () => {
  it('says "eyeline match" only after somebody has looked', () => {
    const cases: [text: string, words: string, join: ClipShot['join']][] = [
      ['Nora looks out of the window of the cabin. A wolf stands at the fence.', 'wolf', 'look'],
      ['Nora locks the door of the cabin. The clock stops.', 'clock', 'cut'],
      ['Руслан смотрит на сцену театра. Занавес падает.', 'Занавес', 'look'],
      ['Руслан закрывает рояль в пустом театре. Занавес падает.', 'Занавес', 'cut'],
    ];
    for (const [text, words, join] of cases) assert.equal(shotOf(planOf(text), words).join, join, text);
  });
  it('muffles the sound only on the way in from the street, and opens it up into a party', () => {
    const goesIn = (text: string) => composed(planOf(text));
    assert.ok(
      goesIn(
        'Heavy rain. A courier runs across the street. He enters a pharmacy. He takes off his wet jacket.',
      ).includes('becomes muffled'),
    );
    assert.ok(
      goesIn(
        'Ночь, ливень. К отелю подъезжает лимузин. В лимузине Дина надевает маску. Она прячет нож.',
      ).includes('becomes muffled'),
    );
    const club = goesIn(
      'Neon lights over a wet street. Dina walks into a nightclub. Inside, hundreds of people dance. She takes off her coat.',
    );
    assert.ok(!club.includes('becomes muffled') && club.includes('opens up'), club);
    const stays = goesIn('Nora opens a box in the attic. She finds a doll. The doll blinks.');
    assert.ok(!/becomes muffled|opens up/u.test(stays), stays);
  });
});

describe('texts that are not divided', () => {
  const kinds: [text: string, kind: Division['kind']][] = [
    ['', 'empty'],
    ['  \n ', 'empty'],
    ['a'.repeat(ONE_PROMPT.maxTextChars + 1), 'long-text'],
    ['ИНТ. КУХНЯ — НОЧЬ\nЛейла входит.\nЛЕЙЛА:\nТы где был?', 'script'],
    ['A calm sunset over the sea, golden light, 35mm film look.', 'one'],
    ['Одним планом: девушка идёт по улице, заходит в кафе и садится за стол.', 'one'],
    ['One continuous shot. A waiter crosses the hall and drops a tray.', 'one'],
    ['A dancer spins on an empty stage.', 'one'],
  ];
  it('says why', () => {
    for (const [text, kind] of kinds) assert.equal(divide(text).kind, kind, text.slice(0, 60));
  });
  it('never throws, and the same text gives the same answer', () => {
    const odd = [
      '😀😀😀 🎬',
      '.',
      '«',
      '"""',
      ':::',
      '1. 2. 3.',
      '—',
      '((((',
      'Negative prompt:',
      '⟦style⟧',
      'Shot 1',
      'он',
      '\u0000',
      'She',
      '…',
    ];
    for (const text of [
      ...odd,
      ...odd.map((own) => `${own} ${his}`),
      ...odd.map((own) => his.replaceAll('.', own)).filter(({ length }) => length <= 4_000),
    ]) {
      assert.deepEqual(divide(text), divide(text), text.slice(0, 40));
      const division = divide(text);
      if (division.kind !== 'film' || division.plan.shots.length > ONE_PROMPT.maxShots) continue;
      assert.ok(ClipPlanSchema.safeParse(division.plan).success, text.slice(0, 60));
    }
  });
  it('divides 4,000 characters in less than 100 ms and keeps them storable', () => {
    const fill = (sentence: string) => sentence.repeat(Math.floor(ONE_PROMPT.maxTextChars / sentence.length));
    for (const text of [
      fill('She opens the door of the old house and looks at him. '),
      fill('Она открывает дверь старого дома и смотрит на него. '),
      fill('dozhd idet ona stoit u okna '),
      fill('a, '),
      fill('слово '),
      his.padEnd(4_000, ' rain'),
    ]) {
      divide(text);
      const start = Date.now();
      for (let i = 0; i < 3; i += 1) divide(`${text.slice(0, 3_990)} ${i}`);
      const ms = (Date.now() - start) / 3;
      assert.ok(ms < 100, `${ms} ms: ${text.slice(0, 40)}`);
      const division = divide(text);
      if (division.kind === 'film' && division.plan.shots.length <= ONE_PROMPT.maxShots)
        assert.ok(ClipPlanSchema.safeParse(division.plan).success, text.slice(0, 40));
    }
  });
});

describe('what he writes about his pictures', () => {
  it('goes unchanged into the setup', () => {
    for (const [text, sentence] of [
      [
        'Image 1 is the ring. Image 2 is the hero. A man in a cafe opens a small box. He takes out the ring.',
        'Image 1 is the ring. Image 2 is the hero.',
      ],
      ['Фото 1 — героиня. Девушка в кафе открывает письмо. Она плачет.', 'Фото 1 — героиня.'],
      [
        'Use image 1 as the face of Anna. Anna sits in a bar. She orders a whisky.',
        'Use image 1 as the face of Anna.',
      ],
    ] as const) {
      const plan = planOf(text);
      assert.ok(composed(plan).split('\n').includes(sentence), composed(plan));
      assert.equal(plan.shots.length, 2, text);
    }
  });
});

describe('his cards', () => {
  const text =
    'Night, rain. Inside an old taxi, Omar, 40, grey beard, counts the money. He looks into the mirror. The taxi brakes. Omar opens the door.';
  it('changes a card, and the sum follows', () => {
    const plan = planOf(text);
    const [first, second] = plan.shots.filter(({ id }) => id !== 'studio');
    const next = changeShot(plan, second!.id, { action: 'Omar smiles', seconds: 99, side: 'outside' });
    const shot = next.shots.find(({ id }) => id === second!.id)!;
    assert.equal(shot.action, 'Omar smiles');
    assert.equal(shot.seconds, ONE_PROMPT.shotSec.max);
    assert.equal(sideOf(shot.at), 'outside');
    assert.equal(shot.edited, true);
    assert.equal(
      totalSeconds(next, 'shots'),
      totalSeconds(plan, 'shots') - second!.seconds + ONE_PROMPT.shotSec.max,
    );
    assert.equal(
      plan.shots.find(({ id }) => id === second!.id)!.edited,
      false,
      'the old plan stays as it was',
    );
    assert.equal(
      changeShot(plan, first!.id, { seconds: 0 }).shots.find(({ id }) => id === first!.id)!.seconds,
      ONE_PROMPT.shotSec.min,
    );
    assert.equal(changeShot(plan, 'nobody', { seconds: 4 }), plan);
    assert.deepEqual(checkPlan(next, text), []);
  });
  it('sets the length of the whole text', () => {
    const plan = planOf(text);
    const next = changeShot(plan, 'whole', { seconds: 9 });
    assert.equal(next.wholeSeconds, 9);
    assert.equal(totalSeconds(next, 'story'), 9 + (studioOf(plan)?.seconds ?? 0));
    assert.equal(totalSeconds(changeShot(plan, 'whole', { seconds: 500 }), 'story'), ONE_PROMPT.filmSec.max);
  });
  it('takes the outside view away and brings it back', () => {
    const plan = planOf(text);
    assert.ok(studioOf(plan));
    const without = removeShot(plan, 'studio');
    assert.equal(studioOf(without), null);
    assert.deepEqual(without.removed, ['']);
    assert.equal(without.offerOutside, true);
    assert.equal(without.shots[0]!.join, 'start');
    const again = showOutside(without);
    assert.equal(again.shots[0]!.id, 'studio');
    assert.deepEqual(again.removed, []);
    assert.equal(composed(again), composed(plan));
    assert.equal(again.offerOutside, false);
  });
  it('never takes the last card away', () => {
    let plan = planOf(text);
    for (const { id } of plan.shots) plan = removeShot(plan, id);
    assert.equal(plan.shots.length, 1);
  });
  it('has a length also when only the view of the studio is left', () => {
    let plan = planOf(text);
    for (const { id } of plan.shots) if (id !== 'studio') plan = removeShot(plan, id);
    assert.deepEqual(
      plan.shots.map(({ id }) => id),
      ['studio'],
    );
    const longer = changeShot(plan, 'studio', { seconds: 5 });
    assert.equal(longer.wholeSeconds, plan.wholeSeconds);
    assert.deepEqual(checkPlan(longer, text), []);
  });
  it('keeps his changes while he goes on writing, and an undo brings back the first plan', () => {
    const before = planOf(text);
    const [, second, third_] = before.shots.filter(({ id }) => id !== 'studio');
    const changed = removeShot(
      changeShot(before, second!.id, { action: 'Omar smiles', seconds: 6 }),
      third_!.id,
    );
    const longer = `${text} He runs across the street.`;
    const after = keepChanges(changed, planOf(longer));
    assert.equal(shotOf(after, 'Omar smiles').seconds, 6);
    assert.ok(!after.shots.some(({ src }) => src === third_!.src));
    assert.deepEqual(after.removed, [third_!.src]);
    assert.ok(shotOf(after, 'runs across the street'));
    assert.deepEqual(checkPlan(after, longer), []);
    assert.deepEqual(keepChanges(before, planOf(text)), before);
  });
  it('keeps his own words for the outside view, and otherwise lets them follow the text', () => {
    const before = planOf(text);
    const words = 'The car stands under a broken lamp';
    const longer = `${text} He runs across the street.`;
    const mine = changeShot(before, 'studio', { action: words, seconds: 5 });
    assert.equal(isOutsideRewritten(mine), true);
    const kept = studioOf(keepChanges(mine, planOf(longer)))!;
    assert.deepEqual([kept.action, kept.seconds, kept.edited], [words, 5, true]);

    const snowy = `Snow falls. ${text}`;
    const longerOnly = changeShot(before, 'studio', { seconds: 5 });
    assert.equal(isOutsideRewritten(longerOnly), false);
    const followed = studioOf(keepChanges(longerOnly, planOf(snowy)))!;
    assert.deepEqual([followed.action, followed.seconds], [studioOf(planOf(snowy))!.action, 5]);
    assert.notEqual(followed.action, studioOf(before)!.action);
  });
  it('knows equal sentences by their order', () => {
    const twice = 'Omar sits in a bar. He drinks. The phone rings. He drinks. The phone rings.';
    const before = planOf(twice);
    const rings = before.shots.filter(({ src }) => src === 'The phone rings.');
    assert.equal(rings.length, 2);
    const after = keepChanges(changeShot(before, rings[1]!.id, { seconds: 7 }), planOf(twice));
    assert.deepEqual(
      after.shots.filter(({ src }) => src === 'The phone rings.').map(({ seconds }) => seconds === 7),
      [false, true],
    );
  });
  it('begins with his photo when there is one', () => {
    const plan = planOf(text);
    const film = filmOf(plan, { firstFrame: true });
    assert.equal(studioOf(film), null);
    assert.equal(film.offerOutside, false);
    assert.equal(film.shots[0]!.join, 'start');
    assert.equal(filmOf(plan, { firstFrame: false }), plan);
  });
});

describe('his actors', () => {
  it('finds a person by the first name in both alphabets', () => {
    const cast = castOf(planOf(his), ['Алекс Морган']);
    assert.deepEqual(cast.known, ['Алекс Морган']);
    assert.deepEqual(cast.withoutPhoto, []);
    const text = composeClip(cast.plan, { how: 'shots', known: cast.known, sound: true });
    assert.ok(!text.includes('hazel-green'), 'the picture decides about the look');
    assert.ok(text.includes('Алекс Морган'));
  });
  it('takes one actor and one person for the same', () => {
    const cast = castOf(planOf('Night. A nurse opens a letter in a hospital corridor. The nurse faints.'), [
      'Лейла',
    ]);
    assert.deepEqual(cast.known, ['Лейла']);
    assert.ok(cast.plan.shots.every(({ person }) => person === null || person === 'Лейла'));
    assert.ok(!/nurse/iu.test(cast.plan.shots.map(({ action }) => action).join()));
  });
  it('leaves every word of his whole text, and says who is who', () => {
    const own = 'Anna opens the door. She sees the empty room. She drops the keys.';
    const sentWith = (...actors: string[]) => {
      const { plan, known } = castOf(planOf(own), actors);
      return composeClip(plan, { how: 'story', known, sound: true });
    };
    assert.ok(sentWith('Лена').includes(`${own}\nIn this story Anna is Лена from the images.\n`));
    assert.ok(sentWith('Анна', 'Марк').includes(`${own}\nIn this story Anna is Анна from the images.\n`));
    // the same name: nothing to say
    assert.ok(!sentWith('Anna').includes('In this story'));
    assert.ok(sentWith('Вера', 'Марк').includes(`${own}\nIn this story Anna is Вера from the images.\n`));
  });
  it('names the people without a picture', () => {
    const cast = castOf(planOf('Nora and Omar sit in a cafe. Nora slaps Omar. Omar leaves the cafe.'), [
      'Нора',
      'Дина',
    ]);
    assert.deepEqual(cast.known, ['Нора']);
    assert.deepEqual(cast.withoutPhoto, ['Omar']);
  });
});

/** The cards in short: the side of the camera and the words, "studio" for the outside view he did not write. */
const cardsOf = (text: string): string[] =>
  planOf(text).shots.map(({ id, at, action, line }) =>
    [id === 'studio' ? 'studio' : sideOf(at), line ? `${action} «${line.words}»`.trim() : action].join(': '),
  );
const isCards = (text: string, cards: string[]) => {
  assert.deepEqual(cardsOf(text), cards);
  assert.equal(planOf(text).sure, true, text);
};
const isUnsure = (...texts: string[]) => {
  for (const text of texts) assert.equal(planOf(text).sure, false, text);
};

describe('how chat programs write a prompt', () => {
  it('reads numbers in pictures, in brackets and as "opening" and "final" shot', () => {
    isCards(
      'Vertical film\n1️⃣ A nurse opens a metal locker in a dark hospital corridor.\n2️⃣ She finds a wedding dress in it.\n3️⃣ The dress starts to bleed.',
      [
        'inside: A nurse opens a metal locker in a dark hospital corridor',
        'inside: She finds a wedding dress in it',
        'inside: The dress starts to bleed',
      ],
    );
    const plan = planOf(
      '[0-4s] In a dim cellar a diver puts on his mask.\n[4-8s] He opens a hatch in the floor.\n[8-13s] Blue light rises out of it.',
    );
    assert.deepEqual(
      plan.shots.map(({ seconds }) => seconds),
      [4, 4, 5],
    );
    assert.equal(
      planOf(
        'Opening shot: a red kite flies over a burning field.\nFinal shot: a farmer holds the broken string.',
      ).shots.length,
      2,
    );
  });
  it('leaves a shot he numbered whole, with his seconds', () => {
    const plan = planOf(
      'Shot 1 (5s): Outside a small bank at noon. A clerk smokes by the door. He throws the cigarette away and goes in.\nShot 2 (4s): The vault door opens. The shelves are empty. The clerk sits down on the floor.',
    );
    assert.deepEqual(
      plan.shots.map(({ seconds, at }) => [seconds, sideOf(at)]),
      [
        [5, 'outside'],
        [4, 'inside'],
      ],
    );
    assert.ok(shotOf(plan, 'The shelves are empty').action.includes('sits down on the floor'));
    assert.equal(plan.sure, true);
  });
  it('takes the side of the camera from "Exterior" and "Interior", and the place holds for one scene only', () => {
    isCards(
      'Scene 1 (Exterior, fishing village, dawn): Boats leave the pier.\nScene 2 (Interior, a small kitchen): A widow lights a candle.\nScene 3 (Exterior, pier): One boat comes back empty.',
      [
        'outside: Fishing village, dawn: Boats leave the pier',
        'inside: A small kitchen: A widow lights a candle',
        'outside: Pier: One boat comes back empty',
      ],
    );
  });
  it('makes no shots of a numbered list of people', () => {
    const plan = planOf(
      'Characters:\n1. Nadia, 34, grey coat\n2. Viktor, 40, beard\n\nStory:\nNadia rings a bell in a hotel lobby. Viktor comes out with a baby bottle in his hand.',
    );
    assert.equal(plan.shots.length, 2);
    assert.deepEqual(plan.shared.people, [
      { name: 'Nadia', look: '34, grey coat' },
      { name: 'Viktor', look: '40, beard' },
    ]);
    assert.deepEqual(plan.lost, []);
  });
  it('takes a title out in the open', () => {
    const plan = planOf(
      'Title: The Salt Road\nA merchant opens a chest in a dark cellar. He takes out a crown.',
    );
    assert.equal(plan.sure, true);
    assert.deepEqual(plan.changed, [{ from: 'Title: The Salt Road', to: '', why: 'screen-text' }]);
    assert.ok(!composed(plan).includes('Salt Road'));
  });
  it('puts advice, camera, sound and the idea of the story into the setup, never into a shot', () => {
    const plan = planOf(
      'Story idea: A nun robs a bank.\nScene: A bank hall, morning.\nAction: A nun puts a bag on the counter. The cashier smiles and gives her the money.\nCamera direction: slow push-in.\nAudio: no music, only a wall clock.\n\nKeep the same face in every shot.\nNo text on screen.',
    );
    assert.deepEqual(
      plan.shots.map(({ action }) => action),
      ['A nun puts a bag on the counter', 'The cashier smiles and gives her the money'],
    );
    assert.ok(plan.shared.style.includes('story: A nun robs a bank'), plan.shared.style.join(' | '));
    assert.ok(plan.shared.style.includes('slow push-in'));
    assert.ok(
      plan.never.includes('No music') && plan.never.some((own) => own.startsWith('No on-screen text')),
    );
    assert.ok(planOf('Visual: A cook tastes the soup in a hotel kitchen. He spits it out.').sure);
  });
  it('leaves nothing of the words "Shot list", and reads an English size in a Russian text', () => {
    const list = planOf('Shot list:\n1) A cook opens a fridge in a dark kitchen.\n2) A swan looks at him.');
    assert.deepEqual([list.shared.style, list.lost, list.shots.length], [[], [], 2]);
    const mixed = planOf('Кухня, ночь. Повар открывает холодильник. Close-up: лебедь смотрит на повара.');
    assert.deepEqual([mixed.shots.at(-1)!.size, mixed.shared.style], ['close', []]);
  });
  it('makes a sound, no place, of what is left without music', () => {
    const plan = planOf(
      'Kitchen, night. A cook sharpens a knife. The lamp goes out. No music, only the wind.',
    );
    assert.deepEqual(plan.shared.style, ['sound: only the wind']);
    assert.ok(plan.never.includes('No music'));
  });
  it('gives a voice from the radio to nobody in the picture', () => {
    const plan = planOf(
      'Shot 1: Inside the cockpit, a pilot turns a knob. Radio voice: "You are not alone."\nShot 2: She looks at the empty seat next to her.',
    );
    assert.equal(plan.shots.length, 2);
    assert.equal(plan.shots[0]!.line?.offScreen, true);
    const female = planOf(
      'A dark radio studio. The host leans to the microphone. A female voice says from the speaker: "I am in your house." The host stands up.',
    );
    assert.equal(shotOf(female, 'in your house').line?.offScreen, true);
    assert.ok(composed(female).includes('Off-screen female voice'), composed(female));
  });
});

describe('sentences the first rules read wrongly', () => {
  it('divides sentences that begin with a small letter', () => {
    isCards(
      "a woman wakes up in a hotel bed. there is a stranger's shoe on the pillow. she looks under the bed. nobody is there",
      [
        'inside: A woman wakes up in a hotel bed',
        "inside: There is a stranger's shoe on the pillow",
        'inside: She looks under the bed',
        'inside: Nobody is there',
      ],
    );
  });
  it('puts no person in front of a sentence that has its own subject', () => {
    isCards('Кабинет, ночь. Прокурор листает дело. Тут звонит телефон. Прокурор снимает трубку.', [
      'inside: Прокурор листает дело',
      'inside: Тут звонит телефон',
      'inside: Прокурор снимает трубку',
    ]);
    isCards('Актёр бреется перед зеркалом. Отражение не двигается. Актёр роняет бритву.', [
      'inside: Актёр бреется перед зеркалом',
      'inside: Отражение замирает',
      'inside: Актёр роняет бритву',
    ]);
    isCards(
      'Следователь включает лампу в кабинете. Подозреваемая прикрывает глаза рукой. Следователь закрывает дверь.',
      [
        'inside: Следователь включает лампу в кабинете',
        'inside: Подозреваемая прикрывает глаза рукой',
        'inside: Следователь закрывает дверь',
      ],
    );
    const plan = planOf('Кабинет. Савелий считает деньги. За его спиной кто-то тихо закрывает дверь.');
    assert.equal(plan.shots[1]!.action, 'За его спиной кто-то тихо закрывает дверь');
  });
  it('knows a person by the surname and does not lose the verb behind "she"', () => {
    const plan = planOf(
      'Кабинет. Следователь Громов (52 года, седые виски) закрывает папку. Громов молча кладёт на стол ключ. Адвокат бледнеет.',
    );
    assert.equal(plan.shots[1]!.action, 'Громов молча кладёт на стол ключ');
    assert.equal(plan.shots[1]!.person, 'Громов');
    assert.equal(plan.sure, true);
    assert.ok(
      shotOf(
        planOf('A florist stands in her shop. She snips a black rose. She wraps it.'),
        'snips a black rose',
      ),
    );
  });
  it('leaves an event out of the look in brackets', () => {
    const plan = planOf(
      'In a small casino, Greta (41, red dress, silver hair) plays cards with a blind man. She puts a key on the table.',
    );
    assert.equal(plan.shots[0]!.action, 'Greta plays cards with a blind man');
    assert.deepEqual(plan.shared.people, [{ name: 'Greta', look: '41, red dress, silver hair' }]);
  });
  it('gives "he says" to the one who has just done something', () => {
    const plan = planOf(
      'A king sits down on his throne. The gravedigger stops in the doorway of the hall. "Your bed is ready," he says.',
    );
    assert.equal(shotOf(plan, 'Your bed is ready').line?.speaker, 'The gravedigger');
  });
  it('makes a look of "she\'s around 40, white coat"', () => {
    const plan = planOf(
      "A woman sits in a night pharmacy. She's around 40, white coat, tired eyes. A man puts a snake on the counter.",
    );
    assert.deepEqual(plan.shared.people, [{ name: 'the woman', look: 'around 40, white coat, tired eyes' }]);
    assert.equal(plan.shots.length, 2);
  });
  it('tells names and letters from spoken words', () => {
    const car = planOf('Ночь, деревня. У забора стоит старая «Волга». Сторож светит фонарём в окно.');
    assert.equal(car.shots[0]!.line, null);
    assert.ok(car.shots[0]!.action.startsWith('У забора стоит старая машина'), car.shots[0]!.action);
    const phone = planOf(
      'A widow sits in an empty waiting room. Her phone shows a message from an unknown number: Stop looking for me. She turns off the lamp.',
    );
    assert.ok(phone.shots.every(({ line }) => line === null));
    assert.ok(
      phone.changed.some(({ from, why }) => from.includes('Stop looking for me') && why === 'screen-text'),
    );
    const inner = planOf(
      'Кухня. Мать накрывает на стол. «Садись, — говорит она, — суп стынет». Сын не двигается с места.',
    );
    assert.equal(shotOf(inner, 'Садись').line?.words, 'Садись, суп стынет');
    assert.equal(inner.shots.at(-1)!.action, 'Сын замирает');
  });
  it('leaves letters on a mirror or a wall on the mirror and the wall', () => {
    const plan = planOf(
      'A bathroom, night. A singer wipes the steam off the mirror. A lipstick message: "RUN". She locks the door.',
    );
    assert.ok(!composed(plan).includes('screen lights up'), composed(plan));
    assert.ok(!composed(plan).includes('phone'), composed(plan));
    assert.ok(!composed(plan).includes('RUN'));
  });
  it('keeps what did not happen with the movement before it', () => {
    isCards(
      'Мужчина сидит в машине. Он поворачивает ключ, но мотор не заводится. На стекле появляется отпечаток ладони.',
      [
        'inside: Мужчина сидит в машине; он поворачивает ключ, но мотор не заводится',
        'inside: На стекле появляется отпечаток ладони',
      ],
    );
  });
  it('reads Russian in Latin letters with the usual spellings', () => {
    const { shots } = planOf(
      'Nachalnik porta zakryvaet kabinet. On snimaet kolco. On breyetsya pered zerkalom. Ofitsiant prinosit nomer pyat.',
    );
    assert.deepEqual(
      shots.map(({ action }) => action),
      [
        'Начальник порта закрывает кабинет',
        'Он снимает кольцо',
        'Он бреется перед зеркалом',
        'Официант приносит номер пять',
      ],
    );
  });
});

describe('inside or outside, once more', () => {
  it('follows people into a taxi and out of a van', () => {
    isCards('Вечер, вокзал. Женщина ловит такси. Она садится на заднее сиденье и закрывает глаза.', [
      'outside: Женщина ловит такси',
      'inside: Она садится на заднее сиденье и закрывает глаза',
    ]);
    isCards(
      'Inside a parked van, two thieves count coins. One of them opens the door and gets out. He looks at the sky.',
      [
        'inside: Two thieves count coins',
        'outside: One of them opens the door and gets out',
        'outside: He looks at the sky',
      ],
    );
  });
  it('stays in the street when somebody drives away', () => {
    assert.deepEqual(
      cardsOf(
        'A thief gets into a red car. The owner runs out of a bakery. The thief waves at him. He drives away.',
      ),
      [
        'inside: A thief gets into a red car',
        'outside: The owner runs out of a bakery',
        'inside: The thief waves at him',
        'outside: He drives away',
      ],
    );
  });
  it('feels the brakes from the seat', () => {
    assert.deepEqual(
      planOf(
        'Inside a crowded bus, a student holds a cake box. The bus brakes, everybody falls forward. The cake lands on a judge.',
      ).shots.map(({ at }) => sideOf(at)),
      ['inside', 'inside', 'inside'],
    );
  });
  it('knows places of two words', () => {
    const container = (text: string) => planOf(text).container;
    assert.equal(
      container('Inside the dining car, a man folds a paper swan. A woman puts a gun next to his plate.'),
      'train',
    );
    assert.equal(container('A crowded subway car. A monk reads a comic book. The lights go out.'), 'train');
    const motel = cardsOf('A small roadside motel at dawn. A cleaner opens room 6. She drops the towels.');
    assert.ok(
      motel.slice(1).every((card) => card.startsWith('inside')),
      motel.join(' | '),
    );
    const ship = cardsOf(
      'Inside a spaceship, a captain sleeps in her chair. Stars drift behind the oval windows. An alarm wakes her up.',
    );
    assert.ok(
      ship.slice(1).every((card) => card.startsWith('inside')),
      ship.join(' | '),
    );
  });
  it('leaves a table in the yard outside, and a suitcase is no room', () => {
    isCards('Двор деревенского дома, длинный стол, вечер. Дед разливает суп. Внук роняет ложку.', [
      'outside: Дед разливает суп',
      'outside: Внук роняет ложку',
    ]);
    isCards(
      'Перрон, ночь. Проводник поднимает забытый чемодан. Замок чемодана открывается, внутри мокрая фата. Проводник отступает.',
      [
        'outside: Проводник поднимает забытый чемодан',
        'outside: Замок чемодана открывается, внутри мокрая фата',
        'outside: Проводник отступает',
      ],
    );
  });
  it('gives a car that stands no sound of tyres', () => {
    const plan = planOf('Ночь, деревня. У забора стоит чёрный джип. Сторож светит фонарём в окно.');
    assert.ok(
      !plan.shots
        .flatMap(({ sounds }) => sounds)
        .join()
        .includes('tyres'),
    );
  });
});

describe('what no rule can know is not sure', () => {
  it('a yacht has a deck and a cabin', () => {
    isUnsure('A white yacht at anchor. Lena pours champagne. Marco drops his glass.');
    assert.equal(
      planOf('A white yacht at anchor. In the cabin Lena pours champagne. Marco drops his glass.').sure,
      true,
    );
  });
  it('he leaves the office and sees his car', () => {
    isUnsure(
      'Директор выходит из кабинета и видит, что его машину грузят на эвакуатор. Он бежит к эвакуатору.',
    );
  });
  it('the one who acts stands only in the setup', () => {
    isUnsure(
      'A blacksmith in his workshop. He lifts a glowing sword. The sword sings.',
      'Create a video (9:16) of a glassmith in his workshop. He turns the hot glass. The glass breaks.',
    );
  });
  it('somebody no list knows does it', () => {
    isUnsure('Регистратура. Заведующая закрывает журнал. Дежурная роняет ключи.');
  });
  it('the camera changes sides and no word says so', () => {
    isUnsure(
      'Inside a night train, a nun peels an apple. The train enters a tunnel and everything goes dark. When the light returns, the apple is gone.',
      'На причале стоит катер. В каюте никого. Следы ведут к воде.',
    );
    // here the words do say it
    isCards('Inside a limousine, a bride counts to ten. The driver gets out. He opens the gate.', [
      'inside: A bride counts to ten',
      'outside: The driver gets out',
      'outside: He opens the gate',
    ]);
  });
});

describe('one take', () => {
  it('sends his words and turns the negative tail into short lines', () => {
    const plain = 'A dancer spins on an empty stage.';
    assert.equal(singleText(plain, { noCuts: false }), plain);
    const text = singleText(`${plain}\nNegative prompt: cartoon, watermark, text`, { noCuts: true });
    assert.ok(text.startsWith(plain), text);
    assert.ok(!/negative prompt|cartoon/iu.test(text), text);
    assert.ok(/no watermarks/iu.test(text) && text.endsWith('One continuous shot, no cuts.'), text);
  });
  it('does not ask for one take twice', () => {
    const own = 'One continuous shot. A waiter crosses the hall.';
    assert.equal(singleText(own, { noCuts: true }), own);
  });
});

describe('texts written to break it', () => {
  const scene = 'Nora opens the safe in the office. She takes out a gun. The phone rings. ';
  /** The seconds of the cards, of the text and of the request are one number, and the ranges join. */
  const isTimed = (plan: ClipPlan, name: string) => {
    for (const how of ['shots', 'story'] as const) {
      const seconds = totalSeconds(plan, how);
      const text = composeClip(plan, { how, known: [], sound: true });
      const clocks = [
        ...text.matchAll(/(\d+):(\d\d)–(\d+):(\d\d)\):|From (\d+):(\d\d) until (\d+):(\d\d) film/gu),
      ];
      let at = 0;
      for (const hit of clocks) {
        const [from, to] = [hit[1] ?? hit[5], hit[2] ?? hit[6], hit[3] ?? hit[7], hit[4] ?? hit[8]]
          .map(Number)
          .reduce<number[]>(
            (all, part, i) => (i % 2 ? [...all.slice(0, -1), all.at(-1)! * 60 + part] : [...all, part]),
            [],
          );
        assert.equal(from, at, name);
        assert.ok(to! > from!, name);
        at = to!;
      }
      if (how === 'shots') assert.equal(clocks.length, plan.shots.length, name);
      assert.equal(at, seconds, `${name}, ${how}`);
      if (!plan.notes.includes('too-long'))
        assert.ok(
          seconds >= ONE_PROMPT.filmSec.min && seconds <= ONE_PROMPT.filmSec.max,
          `${name}: ${seconds}`,
        );
    }
  };
  it('counts characters to the last one', () => {
    const long = scene.repeat(60);
    assert.equal(divide('').kind, 'empty');
    assert.equal(divide(' \n\t ').kind, 'empty');
    assert.equal(divide(long.slice(0, 3_999)).kind, 'film');
    assert.equal(divide(`${long.slice(0, 4_000)}x`).kind, 'long-text');
    // most series scripts are longer than any prompt
    assert.equal(divide(`ИНТ. КУХНЯ — НОЧЬ\n\nАнна наливает чай. ${long}`).kind, 'script');
    assert.equal(singleText('', { noCuts: true }).includes('undefined'), false);
  });
  it('makes no shots of style, of a list of what he does not want, or of pictures', () => {
    for (const text of [
      'cinematic, photorealistic, 35mm film grain, teal and orange, soft light, 9:16, 8K',
      'кинематографично, фотореализм, мягкий свет, зерно плёнки, вертикально 9:16',
      'Negative prompt: cartoon, anime, extra fingers, watermark, blurry',
      '🔥🚗💥📱😱',
    ])
      assert.notEqual(divide(text).kind, 'film', text);
  });
  it('knows a script by its scene headings, also with a number, and a film by its numbered scenes', () => {
    assert.equal(divide('СЦЕНА 1. ИНТ. ПОДВАЛ — НОЧЬ\nНора спускается.\n\nНОРА\nКто здесь?').kind, 'script');
    assert.equal(
      divide('SCENE 4. INT. CELLAR - NIGHT\nNora comes down.\n\nNORA\nWho is there?').kind,
      'script',
    );
    assert.equal(planOf('Сцена 1. Нора спускается в подвал.\nСцена 2. Она находит сундук.').shots.length, 2);
  });
  it('keeps twelve moments, and fits what must take 60 seconds into the length of the model', () => {
    const twelve = planOf(
      'Night, an old hotel. A maid opens the door of room 9. She sees a suitcase on the bed. She unlocks it. Banknotes fall on the floor. The phone rings. She picks it up. A shadow moves behind the curtain. She drops the phone. A man steps out. He grabs the suitcase. She throws a lamp at him.',
    );
    assert.ok(twelve.shots.length >= 11, `${twelve.shots.length} shots`);
    const minute = planOf(
      `Make a 60 second video. ${'A cook lights the stove. A waiter drops a plate. '.repeat(4)}`,
    );
    assert.ok(!/second/u.test(minute.shared.style.join()), minute.shared.style.join());
    for (const plan of [twelve, minute]) {
      isTimed(plan, 'long');
      assert.ok(totalSeconds(plan, 'shots') <= ONE_PROMPT.filmSec.max);
    }
  });
  it('gives each line of two people who speak in turn to the right one', () => {
    const speakers = (text: string) =>
      planOf(text).shots.flatMap(({ line }) => (line ? [`${line.speaker}: ${line.words}`] : []));
    assert.deepEqual(
      speakers('Kitchen. "Where is the ring?" Ada asks. "I sold it," Otto answers. Ada drops a plate.'),
      ['Ada: Where is the ring?', 'Otto: I sold it.'],
    );
    assert.deepEqual(
      speakers('Кухня. «Где кольцо?» — спрашивает Ада. «Я его продал», — отвечает Отто. Ада роняет тарелку.'),
      ['Ада: Где кольцо?', 'Отто: Я его продал'],
    );
  });
  it('reads a quote in single marks with apostrophes in it, and a name with one', () => {
    const plan = planOf(
      "In a cellar, O'Neill lights a match. He whispers: 'It's Tom's key, isn't it?' A door creaks.",
    );
    assert.ok(shotOf(plan, "O'Neill lights a match"));
    assert.equal(plan.shots.find(({ line }) => line)?.line?.words, "It's Tom's key, isn't it?");
  });
  it('makes a message on the phone a picture, never a voice', () => {
    for (const text of [
      'Night. In the back of a taxi, Dina reads a text: "Do not come home." She covers her mouth.',
      'Ночь. Дина едет в такси. Приходит сообщение: «Не приходи домой». Она закрывает рот рукой.',
    ]) {
      const plan = planOf(text);
      assert.ok(
        plan.shots.every(({ line }) => line === null),
        text,
      );
      assert.ok(plan.notes.includes('screen-text'), text);
    }
  });
  it('does not see HTML, control characters and lines that a mail program has broken', () => {
    const cards = [
      'inside: Anna opens the oven',
      'inside: A cat jumps out',
      'inside: Anna drops the plate on the floor',
    ];
    for (const text of [
      '<div><p>Kitchen, night.</p><p>Anna opens the <b>oven</b>.</p><br/><p>A cat jumps out.</p><script>alert(1)</script><p>Anna drops the plate on the floor.</p></div>',
      'Kitchen, night.\u0000 Anna opens\u200b the oven.\u2028A cat jumps out.\ud800 Anna drops the plate on the floor.',
      'Kitchen, night. Anna\nopens the oven. A cat\njumps out. Anna drops\nthe plate on\nthe floor.',
      'Kitchen, night.\r\n\r\nAnna opens the oven.\r\nA cat jumps out.\r\nAnna drops the plate on the floor.',
    ])
      isCards(text, cards);
  });
  it('is not confused by the words of a programmer', () => {
    for (const word of ['constructor', '__proto__', 'toString', 'hasOwnProperty'])
      assert.doesNotThrow(() => divide(`The ${word} opens a door in a garage. He says "${word}". ${word}.`));
  });
  it('sends as many seconds as the cards show, whatever he does with them', () => {
    for (const { id, prompt } of everyPrompt) {
      const division = divide(prompt);
      if (division.kind !== 'film') continue;
      const { plan } = division;
      const first = plan.shots[0]!.id;
      isTimed(plan, id);
      isTimed(filmOf(plan, { firstFrame: true }), `${id} with a photo`);
      isTimed(showOutside(plan), `${id} from outside`);
      isTimed(changeShot(plan, first, { seconds: 2 }), `${id} shorter`);
      isTimed(changeShot(plan, first, { seconds: 9 }), `${id} longer`);
      if (plan.shots.length > 1) isTimed(removeShot(plan, first), `${id} without the first`);
    }
  });
});

describe('what the last judge found', () => {
  it('does not show from outside what he forbids', () => {
    for (const text of [
      'Night, rain. In a black sedan Lena counts coins. She hides them. Do not show the car from outside.',
      'Ночь, дождь. Снаружи машину не показывать. В чёрном седане Лена считает монеты. Она прячет их.',
      'Ночь, дождь. Без наружных съёмок. В чёрном седане Лена считает монеты. Она прячет их.',
      'Night, rain. No shot from outside. In a black sedan Lena counts coins. She hides them.',
    ]) {
      const plan = planOf(text);
      assert.equal(studioOf(plan), null, text);
      assert.equal(plan.offerOutside, false, text);
    }
    assert.ok(studioOf(planOf('Night, rain. In a black sedan Lena counts coins. She hides them.')));
  });
  it('hears from the room what is outside', () => {
    isCards('Locker room. A jockey ties his boots. The crowd cheers outside. He stands up.', [
      'inside: A jockey ties his boots',
      'inside: The crowd cheers outside',
      'inside: He stands up',
    ]);
  });
  it('doubts the side when somebody walks in on a person who was outside', () => {
    isUnsure(
      'Night, a gas station. The cashier reads a comic. A clown walks in. The cashier screams.',
      'Ночь, заправка. Кассир читает книгу. Входит монах. Кассир встаёт.',
      'A bus stops at a museum. Inside, a guard switches off the light. He yawns.',
      'Таксист везёт монахиню. Он смотрит в зеркало. Она плачет.',
    );
  });
  it('knows which part of a car, a train or a ship is meant', () => {
    for (const [text, at] of [
      ['In the back of a taxi, Rosa opens a letter. She tears it up.', /^car\.(?!outside)/u],
      ['In the front of a bus, Leo counts coins. A nun watches him.', /^ride\.inside$/u],
      ['Subway car, night. A nun opens a book. The lights go out.', /^ride\.inside$/u],
      ['A cargo ship in a storm. In the engine room a sailor turns a valve. A pipe bursts.', /^room\./u],
    ] as const) {
      const plan = planOf(text);
      for (const shot of plan.shots.filter(({ id }) => id !== 'studio'))
        assert.ok(at.test(shot.at), `${shot.at}: ${text}`);
      assert.equal(plan.sure, true, text);
    }
    assert.equal(
      planOf('A bus stops in front of a bank. A nun gets out. She waves.').shots[0]!.at,
      'ride.outside',
    );
    assert.ok(
      planOf('Гараж. Вор открывает бардачок. Он находит фотографию. Гаснет свет.').container !== 'car',
    );
  });
  it('takes a heading of one or two words for the place', () => {
    for (const text of [
      'Taxi, night, rain. Nina ties her scarf. She laughs.',
      'Jewelry store. A guard yawns. A cat walks past him.',
      'Кабинет дантиста. Дантист снимает маску. Пациент молчит.',
      'Лофт, утро. Рабочий поднимает ящик. Он роняет его.',
    ]) {
      const plan = planOf(text);
      assert.equal(plan.sure, true, text);
      assert.ok(plan.shared.place.length > 0, text);
      assert.equal(plan.shots.filter(({ id }) => id !== 'studio').length, 2, text);
      assert.ok(
        plan.shots.every(({ id, at }) => id === 'studio' || sideOf(at) === 'inside'),
        text,
      );
    }
  });
  it('shows a house from outside before somebody is seen inside it', () => {
    const plan = planOf(
      'An old lighthouse at dawn. Inside, a keeper polishes the lamp. A gull hits the window.',
    );
    assert.equal(sideOf(plan.shots[0]!.at), 'outside');
    assert.equal(sideOf(plan.shots[1]!.at), 'inside');
  });
  it('leaves a clause with "while" or «пока» with its sentence', () => {
    isCards('Kitchen. While Omar reaches for the salt, Ada hides the keys. He turns.', [
      'inside: While Omar reaches for the salt, Ada hides the keys',
      'inside: Omar turns',
    ]);
    isCards('Hall. A nun waits until the music stops. She stands up.', [
      'inside: A nun waits until the music stops',
      'inside: She stands up',
    ]);
    assert.equal(planOf('Кухня. Пока Омар ищет соль, Ада прячет ключи. Он оборачивается.').shots.length, 2);
  });
  it('makes no shot of "seven years later", and tells it with the next one', () => {
    isCards('Garden. A boxer plants a rose. Seven years later. The same garden, snow. He cuts the rose.', [
      'outside: A boxer plants a rose',
      'outside: Seven years later. He cuts the rose',
    ]);
    isCards('Сад. Боксёр сажает розу. Семь лет спустя. Тот же сад, снег. Он срезает розу.', [
      'outside: Боксёр сажает розу',
      'outside: Семь лет спустя. Он срезает розу',
    ]);
  });
  it('introduces two people at once', () => {
    isCards('Hall. Two men, Oleg and Tim, both in their fifties, carry a piano. The piano slips.', [
      'inside: Two men Oleg and Tim carry a piano',
      'inside: The piano slips',
    ]);
  });
  it('reads a list of people with a dash and an age', () => {
    const plan = planOf(
      'Characters:\n- Otto - 60, monocle, velvet coat\n- Ada - 31, white cap\n\nKitchen, night. Otto coughs. Ada opens the window.',
    );
    assert.deepEqual(plan.shared.people, [
      { name: 'Otto', look: '60, monocle, velvet coat' },
      { name: 'Ada', look: '31, white cap' },
    ]);
    assert.equal(plan.shots.length, 2);
  });
  it('knows who reads aloud, who records a message, and asks who "one of them" is', () => {
    const speaker = (text: string) => planOf(text).shots.find(({ line }) => line)?.line?.speaker;
    assert.equal(speaker('Kitchen. Nora reads the letter aloud: "Come home." She burns it.'), 'Nora');
    assert.equal(speaker('Кухня. Нора читает письмо вслух: «Вернись домой». Она сжигает его.'), 'Нора');
    assert.equal(
      speaker('Kitchen. A maid records a voice message: "I quit." She throws the phone into the sink.'),
      'The maid',
    );
    const plan = planOf('Kitchen, night. Two cooks argue. A pan burns. One of them says: "It was you!"');
    assert.equal(plan.shots.at(-1)!.line!.speaker, null);
    assert.ok(plan.notes.includes('who-speaks'));
  });
  it('leaves letters on glass on the glass', () => {
    for (const text of [
      'Attic. Vera wipes the mirror. Letters appear on the glass: "RUN". She steps back.',
      'Чердак. Вера вытирает зеркало. На зеркале помадой написано: «Уходи». Она отступает.',
    ]) {
      const plan = planOf(text);
      assert.equal(plan.shots.length, 3, text);
      assert.ok(
        plan.shots.every(({ line, action }) => line === null && !/phone|телефон/u.test(action)),
        text,
      );
    }
  });
  it('puts nobody in front of a sentence that has its doer behind the verb', () => {
    isCards('Garage. A thief opens a van. On the floor behind him lies a dog. He freezes.', [
      'inside: A thief opens a van',
      'inside: On the floor behind him lies a dog',
      'inside: He freezes',
    ]);
    assert.ok(
      shotOf(
        planOf('Kitchen. Vera opens the box. Inside lies a dead rose. She cries.'),
        'Inside lies a dead rose',
      ),
    );
  });
  it('hears no sea when somebody waves, and no music when a musician comes', () => {
    const sounds = (text: string) =>
      planOf(text)
        .shots.flatMap(({ sounds: own }) => own)
        .join();
    assert.ok(!/sea|wave/u.test(sounds('Hall. A dancer raises a hand and waves. A lamp falls.')));
    assert.ok(!/music/u.test(sounds('Кухня. Музыкант кладёт скрипку на стол. Входит полицейский.')));
  });
  it('is sure of a subject that is a number or a common thing', () => {
    isCards('Hall. A nurse pushes a wheelchair. The wheelchair rolls away. It hits the door.', [
      'inside: A nurse pushes a wheelchair',
      'inside: The wheelchair rolls away',
      'inside: It hits the door',
    ]);
    isCards('Подвал. Двое грабителей сверлят сейф. Родственники стучат в дверь.', [
      'inside: Двое грабителей сверлят сейф',
      'inside: Родственники стучат в дверь',
    ]);
  });
});

describe('what the last new prompts showed', () => {
  const speaker = (text: string) => planOf(text).shots.find(({ line }) => line)?.line?.speaker;
  it('does not go into a box, and finds nobody to do "inside is a photo"', () => {
    isCards('Beach. A man digs up a metal box. Inside is a photo of him. He runs.', [
      'outside: A man digs up a metal box',
      'outside: Inside is a photo of him',
      'outside: He runs',
    ]);
    assert.ok(
      planOf('Пляж. Мужчина выкапывает ящик. Внутри лежит кольцо. Он бежит.').shots.every(
        ({ at }) => sideOf(at) === 'outside',
      ),
    );
  });
  it('gives the words to the one who says them, not to the one who hears them', () => {
    assert.equal(
      speaker('Ночь. Артур сидит в машине. «Разворачивай», — говорит он водителю. Машина тормозит.'),
      'Артур',
    );
    assert.equal(speaker('Street. A black car stops. A man inside says: "Get in." She runs.'), 'The man');
    assert.equal(
      speaker('Кухня. Рядом сидит незнакомый мужчина. «Привет», — говорит он. Она кричит.'),
      'Мужчина',
    );
    assert.equal(speaker('Суд. Судья зачитывает приговор: «Виновен». Вдова плачет.'), 'Судья');
    assert.equal(speaker('Courtroom. The judge reads the verdict: "Guilty." The widow cries.'), 'The judge');
  });
  it('puts whoever knocks behind the glass, not on the back seat', () => {
    const shot = (text: string) =>
      composed(planOf(text))
        .split('\n')
        .find((line) => /^Shot.*(?:knocks|taps|стучит)/u.test(line))!;
    assert.ok(
      shot(
        'Night, rain. Anna sits in a black car. She reads a letter. Mark knocks on the window. She screams.',
      ).includes('the camera is inside the car, turned to the window; Mark is outside, behind it.'),
    );
    assert.ok(
      shot(
        'Ночь, дождь. Анна сидит в чёрной машине. Она читает письмо. Марк стучит в окно. Она кричит.',
      ).includes('turned to the window; Марк is outside, behind it.'),
    );
    assert.ok(
      shot('Hotel room. Anna packs a bag. A waiter knocks on the door. She freezes.').includes(
        'turned to the door; the waiter is outside, behind it.',
      ),
    );
    // they sit in it themselves
    for (const text of [
      'Ночь. В машине сидят Анна и Марк. Анна плачет. Марк стучит по окну. Она кричит.',
      'Night. Anna sits in a car. Mark drives. Anna knocks on the window. She cries.',
    ])
      assert.ok(!shot(text).includes('behind it'), text);
  });
  it('calls somebody by the nominative who was first named in another case', () => {
    const smiles = (text: string) => shotOf(planOf(text), 'улыбается');
    for (const [form, name] of [
      ['на Лену', 'Лена'],
      ['на Марию', 'Мария'],
      ['на Софью', 'Софья'],
      ['вслед Наташе', 'Наташа'],
      ['на Веронику', 'Вероника'],
    ]) {
      const shot = smiles(`Офис. Директор кричит ${form}. Она улыбается. Гаснет свет.`);
      assert.deepEqual([shot.action, shot.person], [`${name} улыбается`, name]);
    }
    for (const [form, person] of [
      ['старушку', 'старушка'],
      ['официантку', 'официантка'],
      ['горничную', 'горничная'],
      ['няню', 'няня'],
      ['охранника', 'охранник'],
      ['отца', 'отец'],
      ['незнакомца', 'незнакомец'],
    ]) {
      const shot = smiles(
        `Кухня. ${/[ую]$/u.test(form!) ? 'Отец' : 'Мать'} обнимает ${form}. ${/[ую]$/u.test(form!) ? 'Она' : 'Он'} улыбается. Гаснет свет.`,
      );
      assert.equal(shot.person, person);
    }
  });
  it('takes the staff of a hotel for people, not for a place', () => {
    const plan = planOf(
      'A chauffeur opens the door of a white car. A beggar gets out. The hotel staff bow. He smiles.',
    );
    assert.deepEqual(plan.shared.place, []);
    assert.ok(shotOf(plan, 'The hotel staff bow'));
    assert.ok(plan.shots.every(({ at }) => sideOf(at) === 'outside'));
  });
  it('knows the dear cars of such stories, and none of them is a person', () => {
    const plan = planOf('Ночь. Чёрный Maybach стоит у клуба. Анна выходит. Она плачет.');
    assert.equal(plan.shots[0]!.action, 'Чёрный дорогой автомобиль стоит у клуба');
    assert.deepEqual([plan.shots[0]!.person, plan.shots[0]!.at], [null, 'car.outside']);
    assert.equal(plan.shots[2]!.action, 'Анна плачет');
    const ride = planOf('Ночь, дождь. Анна едет в чёрном гелендвагене. Она плачет. Она смеётся.');
    assert.equal(studioOf(ride)?.at, 'car.outside');
    assert.ok(shotOf(ride, 'в чёрном дорогом автомобиле'));
  });
  it('is inside in the lounge of a club', () => {
    const plan = planOf(
      'In the VIP lounge of a nightclub, a woman throws a glass. The music stops. He laughs.',
    );
    assert.ok(plan.shots.every(({ at }) => sideOf(at) === 'inside'));
  });
});

describe('one scene in many words', () => {
  const sidesOf = (plan: ClipPlan) =>
    plan.shots.map(({ at }) => (sideOf(at) === 'outside' ? 'o' : 'i')).join('');
  /** V, or 0, 1, 2 for the cases, becomes the vehicle. */
  const fill = (text: string, forms: readonly string[]) => {
    const own = text.replace(/V/gu, forms[0]!).replace(/[0-2](?=[ .,])/gu, (n) => forms[Number(n)]!);
    return own.replace(/(?:^|(?<=[.\n] ?))\p{Ll}/gu, (first) => first.toUpperCase());
  };
  const enRides = [
    'car',
    'black Mercedes',
    'taxi',
    'white SUV',
    'police car',
    'bus',
    'night train',
    'helicopter',
  ];
  /** Nominative, prepositional, genitive. */
  const ruRides = [
    ['машина', 'машине', 'машины'],
    ['чёрный мерседес', 'чёрном мерседесе', 'чёрного мерседеса'],
    ['такси', 'такси', 'такси'],
    ['белый внедорожник', 'белом внедорожнике', 'белого внедорожника'],
    ['тесла', 'тесле', 'теслы'],
    ['автобус', 'автобусе', 'автобуса'],
    ['поезд', 'поезде', 'поезда'],
    ['вертолёт', 'вертолёте', 'вертолёта'],
  ];
  const isRight = (text: string, sides: RegExp) => {
    const plan = planOf(text);
    assert.ok(sides.test(sidesOf(plan)), `${sidesOf(plan)}: ${text}`);
    assert.equal(plan.sure, true, text);
  };

  it('shows the car from outside, and then stays inside', () => {
    for (const text of [
      'Night, rain. Inside a V, Anna opens a letter. She tears it up.',
      'Night, rain in the city. In the back seat of a V, Anna opens a letter. She tears it up.',
      'Night. Rain pours over the city. Anna rides in a V. She opens a letter. She tears it up.',
      'A V drives through the night city in the rain. Inside, Anna opens a letter. She tears it up.',
      'Night, rain. The camera is inside a V. Anna opens a letter. She tears it up.',
      'Setting: inside a V, night, heavy rain.\nAnna opens a letter. She tears it up.',
      'V interior, night, rain. Anna opens a letter. She tears it up.',
    ])
      for (const ride of enRides) isRight(fill(text, [ride]), /^oi+$/u);
    for (const text of [
      'Ночь, дождь. В 1 Анна открывает письмо. Она рвёт его.',
      'Ночь, дождь над городом. На заднем сиденье 2 Анна открывает письмо. Она рвёт его.',
      'Ночь, дождь. Анна едет в 1. Она открывает письмо. Она рвёт его.',
      '0 едет по ночному городу под дождём. Внутри Анна открывает письмо. Она рвёт его.',
      'Ночь, дождь. Камера внутри 2. Анна открывает письмо. Она рвёт его.',
      'Место: салон 2, ночь, сильный дождь.\nАнна открывает письмо. Она рвёт его.',
      'Салон 2, ночь, дождь. Анна открывает письмо. Она рвёт его.',
    ])
      for (const ride of ruRides) isRight(fill(text, ride), /^oi+$/u);
  });

  it('gets in and out with the person', () => {
    const ways: [text: string, sides: RegExp][] = [
      [
        'Night, a wet street. Anna runs along the pavement. She gets into a V. She wipes her face.',
        /^o[oi]i$/u,
      ],
      [
        'Night street, rain. A guard waits under a lamp. He opens the door of a V and gets in. He loads a gun.',
        /^o[oi]i$/u,
      ],
      ['Night. A V stops at a hotel. Anna gets out. She opens an umbrella.', /^ooo$/u],
      ['Night, rain. A V stops at a red light. Inside, Anna counts money.', /^oi$/u],
      [
        'Ночь, мокрая улица. Анна бежит по тротуару. Она открывает дверь 2 и садится внутрь. Она вытирает лицо.',
        /^o[oi]i$/u,
      ],
      ['Ночь. 0 останавливается у отеля. Анна выходит. Она открывает зонт.', /^ooo$/u],
      ['Ночь, дождь. 0 стоит на светофоре. Внутри Анна считает деньги.', /^oi$/u],
    ];
    for (const [text, sides] of ways)
      for (const ride of /[а-я]/u.test(text) ? ruRides : enRides.map((own) => [own]))
        // no helicopter stops at a red light
        if (!/вертол|helicopter/u.test(ride[0]!)) isRight(fill(text, ride), sides);
  });

  it('gives the line to Zelda, however he writes it', () => {
    const en = [
      '“Q?” Zelda asks.',
      '“Q?” asks Zelda.',
      '“Q,” Zelda says.',
      '“Q,” says Zelda.',
      '“Q!” Zelda shouts.',
      'Zelda asks: “Q?”',
      'Zelda asks, “Q?”',
      'Zelda: “Q?”',
      'ZELDA: “Q?”',
      'ZELDA\n“Q?”',
      'Zelda (whispering): “Q.”',
      'Zelda, crying: “Q!”',
      'Zelda looks at the ring. “Q,” she says.',
      'Zelda looks at the ring and says: “Q.”',
      'Zelda says without looking up: “Q.”',
      'Zelda smiles: “Q.”',
      '“Q?” Zelda says and closes the door.',
      'Suddenly Zelda shouts: “Q!”',
      'Zelda says to Otto: “Q.”',
    ];
    const ru = [
      '«Q?» — спрашивает Инга.',
      '«Q», — говорит Инга.',
      '«Q!» — кричит Инга.',
      '«Q», — шепчет Инга и закрывает дверь.',
      'Инга спрашивает: «Q?»',
      'Инга говорит ему: «Q».',
      'Инга: «Q».',
      'ИНГА: «Q».',
      'Инга (шёпотом): «Q».',
      'Инга, не оборачиваясь: «Q».',
      'Инга смотрит на кольцо. «Q», — говорит она.',
      'Инга тихо говорит: «Q».',
      'Инга улыбается: «Q».',
      'Вдруг Инга кричит: «Q!»',
      '«Q», — сказала Инга.',
      'Инга шепчет ему на ухо: «Q».',
    ];
    const check = (text: string, speaker: string, words: string, last: string) => {
      const plan = planOf(text);
      const lines = plan.shots.flatMap(({ line }) => (line ? [line] : []));
      assert.equal(lines.length, 1, text);
      assert.equal(lines[0]!.speaker, speaker, text);
      assert.equal(lines[0]!.words.replace(/[.?!]$/u, ''), words, text);
      assert.equal(lines[0]!.offScreen, false, text);
      assert.ok(shotOf(plan, last), text);
      assert.ok(
        !plan.shots.some(({ action, line }) => !line && /(?:asks|says|спрашивает|говорит)\.?$/u.test(action)),
        text,
      );
    };
    for (const own of en)
      check(
        `Kitchen, night. Otto opens the box. ${own.replace('Q', 'Give it back')} Otto drops the plate.`,
        'Zelda',
        'Give it back',
        'drops the plate',
      );
    for (const own of ru)
      check(
        `Кухня, ночь. Отто открывает коробку. ${own.replace('Q', 'Верни его')} Отто роняет тарелку.`,
        'Инга',
        'Верни его',
        'роняет тарелку',
      );
  });
});

describe('a make in Russian', () => {
  it('takes case, gender and number of the word it stands for', () => {
    const cases: [text: string, action: string][] = [
      ['Ночь. Мерседес остановился у дома.', 'Дорогой тёмный автомобиль остановился у дома'],
      [
        'Ночь. Анна смотрит на тёмные окна мерседеса.',
        'Анна смотрит на тёмные окна дорогого тёмного автомобиля',
      ],
      ['Ночь. За чёрным лексусом бежит собака.', 'За чёрным дорогим автомобилем бежит собака'],
      ['Ночь. У ворот стоят мерседесы.', 'У ворот стоят дорогие тёмные машины'],
      ['Ночь. Анна видит BMW.', 'Анна видит дорогую тёмную машину'],
      ['Ночь. За рулём BMW сидит Марк.', 'За рулём дорогой тёмной машины сидит Марк'],
      ['Ночь. Рядом с теслой стоит собака.', 'Рядом с электрической машиной стоит собака'],
      ['Ночь. Анна смотрит в iPhone.', 'Анна смотрит в смартфон'],
      ['Ночь. На экране iPhone трещина.', 'На экране смартфона трещина'],
    ];
    for (const [text, action] of cases) {
      const plan = planOf(`${text} Гаснет свет. Лает собака.`);
      assert.equal(plan.shots.find(({ id }) => id !== 'studio')!.action, action);
    }
  });
});

/** A shot in short: place of the camera, action, line. */
const drawnOf = (text: string): string[] =>
  planOf(text).shots.map(({ at, action, line }) =>
    [at, action, line ? `${line.offScreen ? 'off-screen ' : ''}${line.speaker ?? '?'} «${line.words}»` : '']
      .filter(Boolean)
      .join(' | '),
  );
const storyOf = (text: string): string => composeClip(planOf(text), { how: 'story', known: [], sound: true });
const lostIn = (own: string, sent: string): string[] => {
  const words = new Set(wordsOf(clean(sent)));
  return wordsOf(clean(own)).filter((word) => word.length > 2 && !words.has(word));
};

describe('nothing of his text is lost in silence', () => {
  it('sends every word of a whole text, or shows what stands in its place', () => {
    const missing: string[] = [];
    for (const { id, prompt } of everyPrompt) {
      const division = divide(prompt);
      if (division.kind !== 'film') continue;
      const { plan } = division;
      // Russian in Latin letters is sent in Cyrillic
      if (plan.language === 'ru' && !/\p{Script=Cyrillic}/u.test(prompt)) continue;
      const replaced = changesIn(plan, 'story').map(({ from }) => from);
      const own = prompt
        .replace(/⟦[^⟧]*⟧/gu, ' ')
        .replace(
          /(?:\*\*)?(?:Negative(?: prompt)?|Негатив\p{L}*(?: промпт\p{L}*)?|Avoid|Избегать)(?:\*\*)?\s*[:：][\s\S]*$/iu,
          ' ',
        );
      const lost = lostIn(
        own,
        `${composeClip(plan, { how: 'story', known: [], sound: true })} ${replaced.join(' ')}`,
      );
      if (lost.length > 0) missing.push(`${id}: ${lost.join(' ')}`);
    }
    assert.deepEqual(missing, []);
  });
  it('keeps the request, because it tells how the film looks', () => {
    for (const text of [
      'Сделай чёрно-белый страшный ролик в котором Ольга готовит кофе на кухне утром. Входит Иван и целует её в щёку. Она молчит.',
      'Create a black and white horror clip. Anna opens the door. She sees the empty room. She drops the keys.',
      'Make a dark slow romantic video. Anna opens the door. She sees the empty room. She drops the keys.',
    ])
      assert.deepEqual(lostIn(text, storyOf(text)), [], text);
  });
  it('puts looks that stand before the role into the setup', () => {
    const looks = (text: string) =>
      planOf(text)
        .shared.people.map(({ name, look }) => `${name}: ${look}`)
        .join('; ');
    const boxer = looks(
      'Characters: A bald boxer, 40, black jacket. A redhead waitress, 30, white apron. The boxer sits in a bar. The waitress brings him a glass.',
    );
    assert.ok(/bald/u.test(boxer) && /redhead/u.test(boxer), boxer);
    assert.ok(
      /рыжая/u.test(
        looks(
          'Рыжая официантка Лена, 30 лет, белый фартук. Лена вытирает стол. Лена роняет поднос. Она плачет.',
        ),
      ),
    );
  });
  it('is not sure when words of his are in no shot, no setup and no list', () => {
    for (const { id, prompt } of everyPrompt) {
      const division = divide(prompt);
      if (division.kind === 'film' && division.plan.lost.length > 0)
        assert.equal(division.plan.sure, false, id);
    }
  });
});

describe('what he does not want to see', () => {
  const night = 'Anna stands on a bridge at night. She throws a letter into the river. She walks away.';
  it('says every word of a negative prompt that no rule knows', () => {
    const plan = planOf(`${night} Negative prompt: rain, cars, smiling, hands, people.`);
    const text = composed(plan);
    for (const line of ['No rain', 'No cars', 'No smiling']) assert.ok(text.includes(line), line);
    assert.ok(!text.includes('natural hands'), 'he does not want to see hands');
    assert.ok(!text.includes('real people'));
    // Anna is in the picture, so only strangers are forbidden.
    assert.ok(!text.includes('No people') && text.includes('No other people'));
    const own = composed(
      planOf(
        'Анна стоит на мосту ночью. Она бросает письмо в реку. Она уходит. Негативный промт: люди, дождь',
      ),
    );
    assert.ok(own.includes('другие люди, дождь'), own);
  });
  it('turns faults of hands into natural hands, and forbids bare hands', () => {
    assert.ok(
      composed(planOf(`${night} Negative prompt: deformed hands, extra fingers`)).includes('natural hands'),
    );
    const ring = singleText('A gold ring lies on a black table. Negative prompt: hands, people, faces', {
      noCuts: false,
    });
    assert.ok(!/natural hands|real people/iu.test(ring), ring);
    assert.ok(/No hands/u.test(ring) && /No faces/u.test(ring), ring);
  });
  it('forbids the music that he does not want, however he says it', () => {
    for (const words of ['Без музыки.', 'Музыки не надо.', 'Музыка не нужна.'])
      assert.ok(
        composed(planOf(`Анна идёт по лесу. Она падает. Она встаёт. ${words}`)).includes('No music'),
        words,
      );
  });
  it('knows the label in bold and in Russian', () => {
    const bold = singleText(
      'A gold ring lies on a black table.\n\n**Negative prompt:** smiling, second person',
      {
        noCuts: false,
      },
    );
    assert.ok(!/negative|\*\*/iu.test(bold), bold);
    assert.ok(/No smiling/u.test(bold), bold);
    const own = storyOf(
      'Анна стоит на мосту ночью. Она бросает письмо в реку. Она уходит. Негативный промт: дождь, улыбка',
    );
    assert.ok(!/Негативный/u.test(own) && /дождь/iu.test(own) && /улыбк/iu.test(own), own);
  });
});

describe('a length he wishes', () => {
  const run = 'A man runs through a forest at night. He falls. He gets up and runs again.';
  it('fits the shots to it', () => {
    assert.equal(totalSeconds(planOf(`${run} Total length 15 seconds.`), 'shots'), 15);
    assert.equal(
      totalSeconds(planOf('Анна идёт по лесу. Она падает. Она встаёт и бежит. Длина 12 секунд.'), 'shots'),
      12,
    );
    const seconds = totalSeconds(planOf(`${run} Duration: 15-18 seconds.`), 'shots');
    assert.ok(seconds >= 15 && seconds <= 18, String(seconds));
  });
  it('is not sure when the shots cannot take it, and films his whole text in that time', () => {
    const plan = planOf(`${run} Total length 40 seconds.`);
    assert.equal(plan.sure, false);
    assert.equal(totalSeconds(plan, 'story'), 40);
  });
  it('never sells more than 45 seconds of a whole text, with a view from outside as well', () => {
    const long = planOf(
      `Inside a car at night. ${Array.from({ length: 26 }, (_, k) => `Anna opens box number ${k + 1} and looks at the driver.`).join(' ')}`,
    );
    assert.ok(long.notes.includes('too-long'));
    const outside = changeShot(showOutside(long), 'studio', { seconds: 10 });
    assert.equal(totalSeconds(outside, 'story'), ONE_PROMPT.filmSec.max);
  });
});

describe('cars, planes and who sits where', () => {
  it('leaves the one on the back seat on the back seat, whoever drives', () => {
    const plan = planOf(
      'Cinematic night scene, heavy rain. Daniel Reed, 35, sits in the back seat of a black Mercedes S-Class driving through the city. He reads a message on his phone: "Your brother is not dead." His face goes pale. He tells the driver to stop the car. The car stops in the middle of the bridge, he gets out and stands in the rain. Shot on ARRI Alexa, 35mm, film grain.',
    );
    assert.deepEqual(
      plan.shots.map(({ at }) => at),
      ['car.outside', 'car.front_passenger', 'car.front_passenger', 'car.front_passenger', 'car.outside'],
    );
    assert.ok(!/S-Class|Mercedes/u.test(composed(plan)), 'the model goes with its make');
  });
  it('puts whoever has the wheel behind the wheel', () => {
    const places = (text: string) => planOf(text).shots.map(({ at }) => at);
    assert.ok(
      places('A woman drives a car at night. She looks in the mirror. She cries.').includes('car.driver'),
    );
    assert.ok(
      places(
        'Ночь. Девушка в такси смотрит в окно. Водитель смотрит на неё в зеркало. Он улыбается.',
      ).includes('car.driver'),
    );
  });
  it('films from outside what the car does and what stands in front of it', () => {
    const last = (text: string) => drawnOf(text).at(-1);
    assert.equal(
      last(
        'Мужчина за рулём Ferrari мчится по горной дороге. Он смотрит в зеркало и видит полицию. Он улыбается и нажимает на газ. Машина исчезает в туннеле.',
      ),
      'car.outside | Машина исчезает в туннеле',
    );
    assert.equal(
      last(
        'Ночь. На заднем сиденье машины сидит Александр. Он бледнеет и смотрит в окно. Машина резко тормозит, перед ней стоит девушка в белом платье.',
      ),
      'car.outside | Машина резко тормозит, перед ней стоит девушка в белом платье',
    );
  });
  it('sends the whole text when a plane and a car play in one film', () => {
    isUnsure(
      'Сцена 1: ночной аэропорт, самолёт садится под дождём. Сцена 2: мужчина в сером пальто выходит с одним чемоданом. Сцена 3: его встречает чёрная машина, водитель молча открывает дверь. Сцена 4: в машине сидит женщина, она говорит: «Добро пожаловать домой, босс». Сцена 5: он впервые улыбается.',
    );
  });
});

describe('who says a line', () => {
  it('is the one who says it, not the one who is seen', () => {
    const plan = planOf(
      'Maria Lopez sits in the back of a white Rolls-Royce parked outside a hotel in Dubai, sunset. She opens a small box, there is a ring inside. She looks through the window and sees her husband with another woman. She closes the box and says to the driver: "Drive." The car leaves.',
    );
    assert.deepEqual(shotOf(plan, 'Drive.').line, {
      speaker: 'Maria',
      offScreen: false,
      words: 'Drive.',
      manner: 'to the driver',
    });
  });
  it('is a voice when it comes out of a phone', () => {
    assert.ok(
      drawnOf(
        'Ночь. На заднем сиденье машины сидит Александр. Звонит телефон. Он отвечает и слышит голос жены: «Я всё знаю». Он бледнеет.',
      ).some((shot) => shot.includes('off-screen Голос жены «Я всё знаю»')),
    );
    const call = planOf(
      'A black car drives through Paris at night. A man in a tuxedo sits in the back seat. He calls his wife. She says: "Don\'t come home." He looks at the wedding ring and takes it off.',
    );
    assert.equal(shotOf(call, 'come home').line?.offScreen, true);
    assert.ok(composed(call).includes('Off-screen female voice, in English: "Don\'t come home."'));
  });
  it('is no couple when only she speaks', () => {
    const text = composed(
      planOf(
        'A young couple argues in a car at a gas station. She says: "You promised me." He looks at the road.',
      ),
    );
    assert.ok(
      text.includes('She speaks in English: "You promised me." Only the lips of this person move.'),
      text,
    );
  });
  it('reads «Имя: фраза» as a line of that person', () => {
    const talk =
      'Кухня, раннее утро. Аиша наливает чай. Входит Тимур в мятой рубашке.\nАиша: Где ты был всю ночь?\nТимур: На работе.\nТимур молчит и садится за стол.';
    assert.deepEqual(
      planOf(talk).shots.flatMap(({ line }) => (line ? [`${line.speaker}: ${line.words}`] : [])),
      ['Аиша: Где ты был всю ночь?', 'Тимур: На работе.'],
    );
    assert.ok(!composed(planOf(talk)).includes('Nobody speaks'));
  });
  it('never says that nobody speaks when he wrote words on a card', () => {
    const plan = planOf('Анна входит в комнату. Она садится на стул. Она плачет.');
    const his = changeShot(plan, plan.shots[1]!.id, { action: 'Анна: Я устала.' });
    assert.ok(!composed(his).includes('Nobody speaks'));
  });
});

describe('English of somebody who learns it', () => {
  it('reads bare verbs as events and films the whole text', () => {
    for (const text of [
      'make video where girl find old phone of her dead husband, phone suddenly ring, she scared, she pick up and hear his voice "dont trust my brother", behind her stand the brother. dark, scary',
      'man sit in bar, he drink, woman come and sit near him, she give him photo, he see and run away',
    ]) {
      const plan = planOf(text);
      assert.equal(plan.sure, false, text);
      assert.ok(totalSeconds(plan, 'story') >= 9, `${totalSeconds(plan, 'story')} s: ${text}`);
    }
  });
});

describe('sentences that stay sentences', () => {
  it('puts nobody in front of a sentence that has a subject', () => {
    assert.ok(
      drawnOf(
        'Женщина идёт по пустыне в чёрном платье. Она находит в песке флакон духов. Пустыня превращается в ночной город. Она идёт по красной дорожке.',
      ).includes('open.eye | Пустыня превращается в ночной город'),
    );
  });
  it('names one man in the first form of the word', () => {
    const plan = planOf(
      'Ресторан. Девушка в красном платье сидит напротив богатого мужчины. Она говорит: «Ты думал, я не узнаю?» Он улыбается и отвечает: «Я хотел, чтобы ты узнала.» Она встаёт.',
    );
    assert.equal(shotOf(plan, 'чтобы ты узнала').line?.speaker, 'Мужчина');
  });
  it('shows only what was changed in the text that is sent', () => {
    const plan = planOf('Парень стоит у окна. Он берёт телефон. Он уходит из комнаты.');
    assert.ok(plan.changed.some(({ why }) => why === 'age'));
    assert.deepEqual(changesIn(plan, 'story'), []);
    assert.deepEqual(changesIn(plan, 'shots'), plan.changed);
    assert.ok(composeClip(plan, { how: 'story', known: [], sound: true }).includes('All people are adults'));
    const brand = planOf('Anna sits in a black BMW at night. She reads a letter. She cries.');
    assert.ok(changesIn(brand, 'story').some(({ from }) => from.includes('BMW')));
  });
});

describe('who plays whom', () => {
  const cafe = planOf(
    'Anna sits in a cafe at night. She drinks coffee. Max walks in and says: "We need to talk." Anna stands up and leaves.',
  );
  const both = (plan: ClipPlan, actors: string[]) =>
    composeClip(castOf(plan, actors).plan, { how: 'story', known: [], sound: true });
  it('connects the only woman and the only man on each side', () => {
    assert.ok(
      both(cafe, ['Лена', 'Марк']).includes(
        'In this story Anna is Лена from the images, Max is Марк from the images.',
      ),
    );
    const taxi = planOf('Женщина сидит в такси ночью. Водитель смотрит на неё. Она плачет.');
    assert.deepEqual(castOf(taxi, ['Лена', 'Марк']).known, ['Лена', 'Марк']);
    assert.equal(castOf(taxi, ['Лена', 'Марк']).asked, null);
  });
  it('asks when it is not certain, and takes his answer', () => {
    const { asked, known } = castOf(cafe, ['Лена', 'Вера']);
    assert.deepEqual(known, []);
    assert.deepEqual(asked, { actor: 'Лена', people: ['Anna', 'Max'] });
    const told = playedBy(cafe, 'Вера', 'Anna');
    assert.ok(both(told, ['Лена', 'Вера']).includes('In this story Anna is Вера from the images.'));
    assert.deepEqual(castOf(told, ['Лена', 'Вера']).asked, { actor: 'Лена', people: ['Max'] });
    const nobody = castOf(playedBy(told, 'Лена', null), ['Лена', 'Вера']);
    assert.equal(nobody.asked, null);
    assert.deepEqual(nobody.idle, ['Лена']);
    // one role, one actor: the last answer counts
    assert.deepEqual(playedBy(told, 'Лена', 'Anna').cast, [{ actor: 'Лена', name: 'Anna' }]);
  });
  it('does not make a man of Anna by itself', () => {
    const alone = planOf('Anna sits in a cafe at night. She cries.');
    assert.deepEqual(castOf(alone, ['Марк']).asked, { actor: 'Марк', people: ['Anna'] });
    assert.deepEqual(castOf(alone, ['Лена']).known, ['Лена']);
  });
  it('knows who "he" is when nobody has a name', () => {
    const plan = planOf('He sits in a car at night. He sees a dog on the road. He stops.');
    assert.ok(both(plan, ['Алекс']).includes('In this story he is Алекс from the images.'));
  });
  it('names everybody once, also when his line begins with a capital letter', () => {
    const plan = planOf(
      'Кухня. Марина режет хлеб. Заходит муж. — Ты где был? — спрашивает она. — На работе, — врёт муж. Марина плачет.',
    );
    const people = peopleOf(plan).map((name) => name.toLowerCase());
    assert.deepEqual([...people].sort(), ['марина', 'муж']);
  });
  it('says who plays whom, and forgets it with the actor', () => {
    const two = planOf('Anna sits in a cafe. Kate walks in and says: "We need to talk." Anna leaves.');
    const people = castOf(two, ['Вера']).asked?.people ?? [];
    assert.equal(people.length, 2);
    const person = people[0]!;
    const told = playedBy(two, 'Вера', person);
    assert.deepEqual(castOf(told, ['Вера']).roles, [{ actor: 'Вера', name: person, isSaid: true }]);
    assert.deepEqual(castOf(playedBy(two, 'Вера', null), ['Вера']).roles, [
      { actor: 'Вера', name: null, isSaid: true },
    ]);
    assert.deepEqual(castWithin(told, ['Вера']), told);
    const again = castOf(castWithin(told, []), ['Вера']);
    assert.equal(again.asked?.actor, 'Вера');
    assert.deepEqual(again.roles, []);
  });
  it('names an actor for whom nobody is left', () => {
    assert.deepEqual(castOf(planOf(his), ['Алекс', 'София']).idle, ['София']);
  });
  it('keeps his answer while he goes on writing', () => {
    const told = playedBy(cafe, 'Вера', 'Anna');
    assert.deepEqual(keepChanges(told, cafe).cast, told.cast);
    assert.deepEqual(keepChanges(told, planOf('Max walks in. He sits down. He cries.')).cast, []);
  });
});

describe('a dialogue written with dashes', () => {
  /** Who says what, and what is seen while he says it. */
  const told = (text: string) =>
    planOf(text).shots.map(({ action, line }) => [line?.speaker ?? null, line?.words ?? null, action]);

  it('takes the words behind a mark and a dash for narration, whatever the verb is', () => {
    const kitchen = told(`Кухня, утро. Марина режет хлеб. Заходит муж в мятой рубашке.
— Ты где был? — спрашивает она.
— На работе, — врёт он и отводит глаза.
Она бросает нож на стол и показывает ему фотографию.
— Тогда кто это?`);
    assert.deepEqual(kitchen.slice(2, 4), [
      ['Марина', 'Ты где был?', ''],
      ['Муж', 'На работе.', 'Муж отводит глаза'],
    ]);
    const cases: [string, string, string, string][] = [
      [
        'Ночь. Полицейский светит фонарём в машину. — Документы, — требует он. Водитель давит на газ.',
        'Полицейский',
        'Документы.',
        '',
      ],
      [
        'Лена стоит у окна.\n— Я ухожу, — бросает она и хлопает дверью.\nИгорь бежит за ней.',
        'Лена',
        'Я ухожу.',
        'Лена хлопает дверью',
      ],
      [
        'Мама обнимает дочь в аэропорту. — Береги себя, — плачет она. Самолёт взлетает.',
        'Мама',
        'Береги себя.',
        'Она плачет',
      ],
      [
        'Свадьба. Жених ждёт у алтаря. — Стойте! — вбегает девушка в чёрном. Все оборачиваются.',
        'Девушка',
        'Стойте!',
        'Вбегает девушка в чёрном',
      ],
      [
        'Кабинет. — Подпишите здесь, — нотариус протягивает ручку. Рука старика дрожит.',
        'Нотариус',
        'Подпишите здесь.',
        'Нотариус протягивает ручку',
      ],
      [
        'Kitchen, night. Anna puts the knife down. — Where were you? — she asks. She throws a photo on the table.',
        'Anna',
        'Where were you?',
        '',
      ],
    ];
    for (const [text, who, words, action] of cases) {
      assert.ok(
        told(text).some((shot) => shot[0] === who && shot[1] === words && shot[2] === action),
        JSON.stringify(told(text)),
      );
    }
  });
  it('ends the speech at a new sentence, and opens it again only with a new dash', () => {
    const text =
      'Вечер, ресторан. Официант приносит счёт. — Привет, — говорит он тихо. — Ты меня не узнала? Девушка роняет бокал.';
    assert.deepEqual(told(text).slice(1), [
      ['Официант', 'Привет. Ты меня не узнала?', ''],
      [null, null, 'Девушка роняет бокал'],
    ]);
    assert.deepEqual(
      told(
        'Подъезд, ночь. — Открой, — Марк колотит в дверь кулаком. — Я знаю, что ты там! Вера сжимает нож.',
      ),
      [
        ['Марк', 'Открой. Я знаю, что ты там!', 'Марк колотит в дверь кулаком'],
        [null, null, 'Вера сжимает нож'],
      ],
    );
  });
  it('never lets a person say the narration, in either way of sending', () => {
    const texts = [
      '— Где ты был? — спрашивает она.\n— На работе, — врёт он и отводит глаза.',
      '— Стой, — шепчет Лена. Он замирает. — Там кто-то есть, — показывает она на дверь.',
      'Офис. Директор встаёт. — Вы уволены, — отрезает он. — Вещи заберёте завтра. Секретарша роняет чашку.',
      'Крыша, ночь. — Не подходи! — пятится она к краю. — Я прыгну! Он медленно протягивает руку.',
    ];
    for (const text of texts) {
      const division = divide(text);
      assert.equal(division.kind, 'film', text);
      if (division.kind !== 'film') continue;
      for (const { line } of division.plan.shots) assert.ok(!/ [—–-] /u.test(line?.words ?? ''), text);
      const sent = composeClip(division.plan, { how: 'shots', known: [], sound: true });
      const spoken = [...sent.matchAll(/speaks in Russian[^:]*: "([^"]*)"/gu)].map(([, words]) => words);
      assert.ok(!/врёт|шепчет|показывает|отрезает|роняет|пятится|протягивает/u.test(spoken.join(' ')), text);
    }
  });
  it('asks who speaks when somebody else only reacts behind the dash', () => {
    const cases: [string, string, string][] = [
      [
        'Анна сидит на кровати. — Я беременна, — Марк роняет стакан. Она плачет.',
        'Я беременна.',
        'Марк роняет стакан',
      ],
      ['Марк стоит у машины. — Садись в машину, — Анна не двигается.', 'Садись в машину.', 'Анна замирает'],
      [
        'Вера кладёт на стол тест. — Это твой ребёнок, — Олег бледнеет.',
        'Это твой ребёнок.',
        'Олег бледнеет',
      ],
      ['Олег ставит бокал на стол. — За нас, — Лена улыбается и пьёт.', 'За нас.', 'Лена улыбается и пьёт'],
      [
        'Anna sits on the bed. — I am pregnant, — Mark drops the glass. She cries.',
        'I am pregnant.',
        'Mark drops the glass',
      ],
    ];
    for (const [text, words, action] of cases) {
      const plan = planOf(text);
      const shot = plan.shots.find(({ line }) => line !== null)!;
      assert.deepEqual([shot.line!.speaker, shot.line!.words, shot.action], [null, words, action], text);
      assert.ok(plan.notes.includes('who-speaks') && !plan.sure, text);
      // his answer reaches the seller in both forms
      const [asked] = peopleOf(plan);
      const said = changeShot(plan, shot.id, { line: { ...shot.line!, speaker: asked! } });
      for (const how of ['shots', 'story'] as const) {
        const sent = composeClip(said, { how, known: [], sound: true });
        assert.ok(sent.includes(how === 'story' ? `${asked}: ` : `${asked} speaks`), sent);
      }
    }
    // the same person goes on, and with nobody else in the text it can only be him
    for (const [text, who] of [
      ['Марк входит. — Я дома, — Марк бросает ключи на стол. Анна плачет.', 'Марк'],
      ['Кабинет. — Подпишите здесь, — нотариус протягивает ручку. Рука старика дрожит.', 'Нотариус'],
      ['Анна садится. — Я беременна, — шепчет Марк. Она плачет.', 'Марк'],
    ] as const)
      assert.equal(planOf(text).shots.find(({ line }) => line)!.line!.speaker, who, text);
  });
  it('does not let anybody speak in the picture of his silence', () => {
    const { shots } = planOf(
      'Марк входит в комнату. — Где деньги? — спрашивает он. Анна молчит и смотрит в окно. — Я их потратила, — признаётся она.',
    );
    assert.deepEqual(
      shots.slice(2).map(({ action, line }) => [action, line?.words ?? null]),
      [
        ['Анна молчит и смотрит в окно', null],
        ['', 'Я их потратила.'],
      ],
    );
  });
  it('leaves a shout from behind to somebody who is not in the picture', () => {
    for (const word of ['крик', 'окрик', 'голос']) {
      const plan = planOf(
        `Ночь. Анна идёт по мосту. — Не прыгай! — раздаётся ${word} за спиной. Анна оборачивается.`,
      );
      const { line } = plan.shots.find((shot) => shot.line)!;
      assert.deepEqual([line!.speaker, line!.offScreen, line!.words], [null, true, 'Не прыгай!'], word);
      assert.ok(!plan.notes.includes('who-speaks'));
    }
  });
  it('is not sure when a dash is left in a line', () => {
    const [, plan] = [0, planOf('Анна входит. Он говорит: «Стой. — Тихо, — она здесь». Анна замирает.')];
    assert.ok(!plan.sure || plan.shots.every(({ line }) => !/[.,!?] [—–-] /u.test(line?.words ?? '')));
  });
});

describe('what he wants to see first', () => {
  const first = (text: string) => planOf(text).shots[0]!;
  it('becomes the first shot, wherever it stands in his text', () => {
    const rain =
      'Парень приходит к дому бывшей и звонит в дверь. Она открывает, а за её спиной стоит его брат. Парень молча уходит. Но сначала покажи пустую улицу и дождь, а в конце крупно кольцо у него в руке.';
    const plan = planOf(rain);
    assert.equal(plan.shots[0]!.action, 'Видим пустую улицу и дождь');
    assert.equal(plan.shots.at(-1)!.action, 'А в конце крупно кольцо у него в руке');
    assert.equal(plan.shots.length, 5);
    assert.deepEqual(checkPlan(plan, rain), []);
    const cases: [string, string][] = [
      ['Сначала покажи кровь на полу. Потом детектив входит в комнату. Он замирает.', 'Видим кровь на полу'],
      [
        'В начале покажи ночной город сверху. Мужчина идёт по улице. Он оглядывается.',
        'Видим ночной город сверху',
      ],
      ['Сначала видно море, потом корабль, потом капитан смотрит в бинокль.', 'Видно море'],
      [
        'Сначала покажи, как девушка бежит по мосту. Потом она прыгает в воду. Парень кричит.',
        'Девушка бежит по мосту',
      ],
      [
        'A man opens a letter. He turns pale. But first show a black car in front of the house.',
        'A black car in front of the house',
      ],
      [
        'First show an empty street at night. A woman runs around the corner. She drops her bag.',
        'An empty street at night',
      ],
    ];
    for (const [text, action] of cases) {
      assert.equal(first(text).action, action);
      assert.deepEqual(checkPlan(planOf(text), text), [], text);
    }
  });
  it('becomes a shot in its place when it comes later', () => {
    const cases: [string, string[]][] = [
      [
        'Начни с крупного плана её глаз. Анна идёт через толпу. Потом покажи город сверху.',
        ['Видео начинается с крупного плана её глаз', 'Анна идёт через толпу', 'Видим город сверху'],
      ],
      [
        'Start with a close-up of her eyes. Anna walks through the crowd. Then show the city from above.',
        ['A close-up of her eyes', 'Anna walks through the crowd', 'The city from above'],
      ],
      [
        'Анна бежит по улице. Марк догоняет её. Потом покажи пустую улицу и дождь.',
        ['Анна бежит по улице', 'Марк догоняет её', 'Видим пустую улицу и дождь'],
      ],
      [
        'Анна идёт по мосту. Покажи город сверху. Марк ждёт её у машины.',
        ['Анна идёт по мосту', 'Видим город сверху', 'Марк ждёт её у машины'],
      ],
      [
        'Anna runs down the street. Mark catches her. Finally show an empty street and rain.',
        ['Anna runs down the street', 'Mark catches her', 'An empty street and rain'],
      ],
    ];
    for (const [text, actions] of cases) {
      const plan = planOf(text);
      assert.deepEqual(
        plan.shots.map(({ action }) => action),
        actions,
      );
      assert.deepEqual(plan.shared.place, [], text);
      assert.deepEqual(checkPlan(plan, text), [], text);
    }
  });
  it('is never sure when such a wish is left in the note about the place', () => {
    const plan = planOf('Покажи город сверху. Анна идёт по мосту. Марк ждёт её у машины.');
    assert.ok(!plan.sure || plan.shots.length === 3);
  });
  it('does not take an ordinary first event for such a wish', () => {
    assert.equal(first('Сначала девушка плачет, потом смеётся. Потом она уходит.').action, 'Девушка плачет');
  });
  it('keeps «бывшая» a woman', () => {
    const plan = planOf('Парень приходит к дому бывшей и звонит в дверь. Она открывает. Парень уходит.');
    assert.equal(plan.shots[1]!.person, 'бывшая');
  });
});

describe('his cards inside his whole text', () => {
  const kitchen = `Кухня, утро. Марина режет хлеб. Заходит муж в мятой рубашке.
— Ты где был? — спрашивает она.
— На работе, — врёт он и отводит глаза.
Она бросает нож на стол и показывает ему фотографию.
— Тогда кто это?`;
  const sent = (plan: ClipPlan) => composeClip(plan, { how: 'story', known: [], sound: true });

  it('leaves out what he removed', () => {
    const plan = planOf(kitchen);
    assert.ok(sent(plan).includes(kitchen));
    const without = sent(removeShot(removeShot(plan, 's4'), 's6'));
    assert.ok(!/врёт|отводит глаза|кто это/u.test(without), without);
    assert.ok(/режет хлеб[^]*Ты где был\?[^]*бросает нож/u.test(without), without);
  });
  it('says his new words instead of the old ones', () => {
    const plan = planOf(kitchen);
    const coat = sent(changeShot(plan, 's2', { action: 'Заходит муж в чёрном пальто' }));
    assert.ok(coat.includes('Заходит муж в чёрном пальто') && !coat.includes('мятой рубашке'), coat);
    const line = plan.shots[3]!.line!;
    const mother = sent(changeShot(plan, 's4', { line: { ...line, words: 'У мамы.' } }));
    assert.ok(mother.includes('У мамы.') && !mother.includes('На работе'), mother);
  });
  it('leaves the words of a card alone when only its seconds were changed', () => {
    const cases = [
      'Девушка (рыжая, в зелёном плаще) бежит по мосту. Мужчина помогает ей встать.',
      'Кухня, вечер. — Я устала, — говорит Анна, глядя в окно, и ставит чашку на стол. Марк молчит и уходит.',
    ];
    for (const text of cases) {
      const longer = changeShot(planOf(text), 's1', { seconds: 9 });
      assert.ok(sent(longer).includes(text), sent(longer));
      // the length he set is there as well
      assert.ok(longer.wholeSeconds >= 9);
      assert.ok(sent(longer).includes(`From 0:00 until 0:${longer.wholeSeconds}`));
      const [again] = [keepChanges(longer, planOf(text))];
      assert.equal(again.wholeSeconds, longer.wholeSeconds);
      assert.ok(sent(again).includes(text), sent(again));
    }
  });
  it('cuts only the removed part out of a sentence', () => {
    const text =
      'Анна (в красном платье) выходит из машины, а Марк курит у входа, и Олег считает деньги. Идёт снег.';
    const plan = planOf(text);
    const without = (id: string) => sent(removeShot(plan, id));
    assert.ok(
      without('s1').includes('\nМарк курит у входа, и Олег считает деньги. Идёт снег.'),
      without('s1'),
    );
    const second = 'Анна (в красном платье) выходит из машины. Олег считает деньги. Идёт снег.';
    assert.ok(without('s2').includes(second), without('s2'));
    const third = 'Анна (в красном платье) выходит из машины, а Марк курит у входа. Идёт снег.';
    assert.ok(without('s3').includes(third), without('s3'));
    // half a sentence that has no person of its own is told as the card tells it
    const hood = planOf('Анна выходит из машины, закуривает, потом садится на капот. Марк смеётся.');
    assert.ok(sent(removeShot(hood, 's1')).includes('\nАнна садится на капот. Марк смеётся.'));
  });
  it('says the name when the sentence that introduced him was removed', () => {
    const plan = planOf(
      'Анна входит в тёмную комнату. Она зажигает свечу. Марк сидит в кресле. Он встаёт и обнимает её. Свеча гаснет.',
    );
    const lines = (id: string) => sent(removeShot(plan, id));
    assert.ok(lines('s3').includes('Она зажигает свечу. Марк встаёт и обнимает её.'), lines('s3'));
    assert.ok(lines('s1').includes('\nАнна зажигает свечу. Марк сидит в кресле. Он встаёт'), lines('s1'));
    assert.ok(lines('s2').includes('Марк сидит в кресле. Он встаёт и обнимает её.'), lines('s2'));
    const asks = planOf('Марк входит. — Где деньги? — спрашивает он. Анна плачет.');
    assert.ok(sent(removeShot(asks, 's1')).includes('— Где деньги? — спрашивает Марк.'));
    const knife = planOf('The widow opens the door. She screams. A man stands outside. He holds a knife.');
    assert.ok(sent(removeShot(knife, 's3')).includes('She screams. The man holds a knife.'));
  });
  it('keeps a look in brackets when he writes the sentence anew', () => {
    const plan = planOf('Девушка (рыжая, в зелёном плаще) бежит по мосту. Мужчина помогает ей встать.');
    const fallen = sent(changeShot(plan, 's1', { action: 'Девушка падает на мосту' }));
    assert.ok(
      /Девушка падает на мосту\.[^]*People: Девушка: [^\n]*рыжая, в зелёном плаще/u.test(fallen),
      fallen,
    );
    assert.ok(!sent(removeShot(plan, 's1')).includes('рыжая'));
  });
  it('takes the seconds of a removed card off the length and the price', () => {
    const plan = planOf(
      'Крупно: руки разминают тесто. Пекарь ставит хлеб в печь. Пламя вспыхивает. Он вытирает пот со лба и улыбается. За окном светает.',
    );
    const one = ['s1', 's2', 's3', 's4'].reduce((own, id) => removeShot(own, id), plan);
    assert.deepEqual([totalSeconds(plan, 'story'), totalSeconds(plan, 'shots')], [16, 16]);
    assert.deepEqual([totalSeconds(one, 'story'), totalSeconds(one, 'shots')], [3, 3]);
    assert.ok(sent(one).includes('From 0:00 until 0:03'), sent(one));
    assert.equal(ClipPlanSchema.safeParse(one).success, true);
    // back in his text with the same cards gone
    assert.equal(keepChanges(one, plan).wholeSeconds, 3);
    // the length that he chose himself stays
    const own = removeShot(changeShot(plan, 'whole', { seconds: 20 }), 's1');
    assert.equal(totalSeconds(own, 'story'), 20);
    assert.equal(ClipPlanSchema.safeParse(own).success, true);
  });
  it('comes back to the first length after a longer card and a shorter one', () => {
    for (const text of ['Анна бежит по мосту. Марк догоняет её. Они целуются.', kitchen]) {
      const plan = planOf(text);
      const { seconds } = plan.shots[1]!;
      const there = changeShot(plan, plan.shots[1]!.id, { seconds: seconds + 4 });
      assert.ok(there.wholeSeconds > plan.wholeSeconds);
      assert.equal(changeShot(there, plan.shots[1]!.id, { seconds }).wholeSeconds, plan.wholeSeconds);
    }
  });
  it('holds with many events', () => {
    const text = Array.from({ length: 26 }, (_, k) => `Anna opens door ${k + 1} of the hotel.`).join(' ');
    const plan = ['s4', 's5', 's6', 's7'].reduce((own, id) => removeShot(own, id), planOf(text));
    const doors = [...sent(plan).matchAll(/door (\d+)/gu)].map(([, door]) => Number(door));
    assert.deepEqual(doors, [1, 2, 3, ...Array.from({ length: 19 }, (_, k) => k + 8)]);
  });
  it('takes the number of a shot out with its sentence', () => {
    const cases: [string, string][] = [
      [
        'Снять ролик: 1. Анна несёт ёлку. 2. Марк падает. 3. Анна смеётся.',
        '1. Анна несёт ёлку. 3. Анна смеётся.',
      ],
      ['1. Анна несёт ёлку 2. Марк падает на снег 3. Анна смеётся', '1. Анна несёт ёлку 3. Анна смеётся'],
      [
        'Кадр 1 (3 с): Анна несёт ёлку. Кадр 2 (4 с): Марк падает. Кадр 3 (3 с): Анна смеётся.',
        'Кадр 1 (3 с): Анна несёт ёлку. Кадр 3 (3 с): Анна смеётся.',
      ],
      [
        'Shot 1: Anna carries a tree. Shot 2: Mark falls. Shot 3: Anna laughs.',
        'Shot 1: Anna carries a tree. Shot 3: Anna laughs.',
      ],
      ['1. Anna carries a tree\n2. Mark falls\n3. Anna laughs', '1. Anna carries a tree\n3. Anna laughs'],
    ];
    for (const [text, left] of cases) {
      const story = sent(removeShot(planOf(text), 's2'));
      assert.ok(story.includes(left), story);
    }
  });
  it('keeps the camera on the driver when nobody else sits in the car', () => {
    const plan = planOf(
      'Ночь, дождь. Чёрная машина едет по пустому городу. За рулём красивая женщина, она смотрит в зеркало. Сзади загораются фары. Она резко жмёт на газ.',
    );
    assert.deepEqual(
      plan.shots.map(({ at }) => at),
      ['car.outside', 'car.driver', 'car.driver', 'car.driver'],
    );
    const seats = planOf('Night. Anna drives a car. A man on the back seat laughs. She looks at the phone.');
    assert.deepEqual(
      seats.shots.map(({ at }) => at),
      ['car.outside', 'car.front_passenger', 'car.driver'],
    );
  });
  it('does not take counted things for numbers of shots', () => {
    const text = Array.from({ length: 6 }, (_, k) => `Анна открывает дверь номер ${k + 1}.`).join(' ');
    const plan = planOf(text);
    assert.deepEqual(
      plan.shots.map(({ action }) => action),
      Array.from({ length: 6 }, (_, k) => `Анна открывает дверь номер ${k + 1}`),
    );
    const story = sent(removeShot(removeShot(plan, 's3'), 's4'));
    assert.deepEqual(
      [...story.matchAll(/номер (\d)/gu)].map(([, door]) => door),
      ['1', '2', '5', '6'],
    );
    assert.ok(!/\d\. \d/u.test(story), story);
  });
  it('takes the right one of two equal sentences', () => {
    const plan = planOf('Марк бежит по мосту. Анна падает на снег. Марк бежит по мосту. Анна плачет.');
    const [first, last] = ['s1', 's3'].map((id) => sent(removeShot(plan, id)));
    assert.ok(first!.includes('Анна падает на снег. Марк бежит по мосту. Анна плачет.'), first);
    assert.ok(last!.includes('Марк бежит по мосту. Анна падает на снег. Анна плачет.'), last);
  });
  it('holds on every prompt of the sets', () => {
    for (const { id, prompt } of [...corpus, ...unseen, ...third]) {
      const division = divide(prompt);
      if (division.kind !== 'film' || division.plan.shots.length < 2) continue;
      const { plan } = division;
      const own = plan.shots.filter((shot) => shot.id !== 'studio');
      for (const shot of own) {
        // An event of its own words, which no other card and no setup has as well.
        const isAlone = own.every((other) => other === shot || !clean(other.src).includes(clean(shot.src)));
        const words = clean(shot.src);
        const before = clean(sent(plan));
        if (!isAlone || words.split(' ').length < 4 || before.split(words).length !== 2) continue;
        assert.ok(!clean(sent(removeShot(plan, shot.id))).includes(words), `${id} ${shot.id}: ${shot.src}`);
      }
    }
  });
});

describe('makes and lengths in his own words', () => {
  it('puts the word for a make into the case of the sentence', () => {
    const text =
      'Парень в кроссовках Nike выходит из BMW X5, пьёт Coca-Cola и достаёт iPhone 15 Pro. Он убирает телефон и заходит в «Макдоналдс».';
    const plan = planOf(text);
    for (const how of ['shots', 'story'] as const) {
      const sent = composeClip(plan, { how, known: [], sound: true });
      assert.ok(sent.includes('пьёт газировку'), sent);
      assert.ok(!/15 Pro|Макдоналдс|Nike|BMW|Coca|iPhone/u.test(sent), sent);
      assert.ok(sent.includes('заходит в закусочную'), sent);
    }
  });
  it('takes away the number of a phone, and never a number that counts something', () => {
    const cases: [string, string][] = [
      ['Марк смотрит в iPhone 10 минут. Анна уходит.', 'смотрит в смартфон 10 минут.'],
      ['Марк держит iPhone 2 часа подряд. Анна уходит.', 'держит смартфон 2 часа подряд.'],
      ['Марк набирает на iPhone 3 цифры. Анна уходит.', 'набирает на смартфоне 3 цифры.'],
      ['Mark looks at his iPhone 10 minutes later. Anna leaves.', 'his smartphone 10 minutes later.'],
      ['Анна достаёт iPhone 15 и звонит Марку. Он бежит.', 'достаёт смартфон и звонит'],
      ['iPhone 15 лежит на столе. Анна берёт его.', 'Смартфон лежит на столе.'],
      ['Her iPhone 15 rings. Anna answers.', 'Her smartphone rings.'],
      ['Марк держит iPhone 15 Pro Max. Анна уходит.', 'держит смартфон.'],
    ];
    for (const [text, words] of cases) {
      const sent = composeClip(planOf(text), { how: 'story', known: [], sound: true });
      assert.ok(sent.includes(words), sent);
    }
  });
  it('leaves no hole where a make of clothes stood alone', () => {
    const cases: [string, string][] = [
      ['Девушка в Nike бежит по парку. Парень догоняет её.', 'Девушка в одежде без логотипа бежит'],
      ['Девушка надевает Nike и бежит. Марк смеётся.', 'надевает одежду без логотипа и бежит'],
      ['Анна идёт в кроссовках Nike. Марк встаёт.', 'в кроссовках без логотипа'],
      ['Анна покупает Coca-Cola. Марк смеётся.', 'покупает газировку'],
    ];
    for (const [text, words] of cases) {
      const sent = composeClip(planOf(text), { how: 'story', known: [], sound: true });
      assert.ok(sent.includes(words), sent);
    }
  });
  it('takes the seconds of the first words for the length and does not send them', () => {
    const cases: [string, number][] = [
      [
        'Снимите пожалуйста 15 секунд: повар режет лук, плачет. Повар вытирает слёзы фартуком и смеётся в камеру.',
        15,
      ],
      ['Видео 15 секунд. Повар режет лук. Он плачет. Он смеётся.', 15],
      ['Снимите, пожалуйста, 15 секунд, повар режет лук и плачет. Официант забирает тарелку.', 15],
      ['Make 15 seconds, a cook cuts an onion and cries. A waiter takes the plate.', 15],
      ['15 секунд, вертикально. Повар режет лук. Он плачет. Он смеётся.', 15],
      ['Make a 12 second video: a cook cuts an onion. He cries. He laughs.', 12],
    ];
    for (const [text, seconds] of cases) {
      const plan = planOf(text);
      assert.equal(plan.wholeSeconds, seconds, text);
      const sent = composeClip(plan, { how: 'story', known: [], sound: true });
      assert.ok(!/секунд|Снимите|second video/u.test(sent.split('hard cuts:')[1] ?? ''), sent);
    }
  });
  it('leaves seconds of the story alone', () => {
    const plan = planOf('Он ждёт 15 секунд. Потом открывает дверь. За дверью никого нет.');
    assert.notEqual(plan.wholeSeconds, 15);
  });
});

describe('a plan from the disk or from a model', () => {
  it('keeps the cards of a text that is still too long', () => {
    const text = Array.from({ length: 26 }, (_, k) => `Anna opens box number ${k + 1}.`).join(' ');
    const plan = removeShot(planOf(text), 's3');
    assert.ok(plan.shots.length > ONE_PROMPT.maxShots);
    assert.deepEqual(checkPlan(plan, text), []);
  });

  const plan = planOf(his);
  it('refuses what does not fit the text', () => {
    const faults = (change: (own: ClipPlan) => unknown, text = his) =>
      checkPlan(change(JSON.parse(JSON.stringify(plan)) as ClipPlan), text);
    assert.deepEqual(
      faults((own) => own),
      [],
    );
    assert.notEqual(faults(() => null).length, 0);
    assert.notEqual(faults((own) => ({ ...own, v: 2 })).length, 0);
    assert.notEqual(faults((own) => ({ ...own, shots: [] })).length, 0);
    assert.notEqual(faults((own) => own, 'Quite another text about a farm.').length, 0);
    assert.notEqual(faults((own) => ({ ...own, shots: [...own.shots].reverse() })).length, 0);
    assert.notEqual(
      faults((own) => ({ ...own, shots: own.shots.map((shot) => ({ ...shot, seconds: 60 })) })).length,
      0,
    );
    assert.notEqual(
      faults((own) => ({ ...own, shots: own.shots.map((shot) => ({ ...shot, id: 's1' })) })).length,
      0,
    );
  });
  it('stores nothing it does not know', () => {
    assert.equal(ClipPlanSchema.safeParse(plan).success, true);
    assert.equal(ClipPlanSchema.safeParse({ ...plan, extra: 1 }).success, false);
    assert.equal(
      ClipPlanSchema.safeParse({
        ...plan,
        shots: Array.from({ length: 23 }, (_, i) => ({ ...plan.shots[1]!, id: `s${i + 1}` })),
      }).success,
      false,
    );
    assert.equal(
      ClipPlanSchema.safeParse({ ...plan, shots: [{ ...plan.shots[0]!, at: 'moon' }] }).success,
      false,
    );
  });
});
