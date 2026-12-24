// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { boardOfScript, boardShotOf, screenplayFromText } from '@platform/contracts/dist/script-text';
import { describe, expect, it } from 'vitest';
import { castOfShot } from './inPicture';

const people = (names: string) => names.split(' ').map((name) => ({ name }));
const cast = (shot: { description?: string; prompt?: string }, names: string) => {
  const { inPicture, maybe } = castOfShot({ description: '', prompt: '', ...shot }, people(names));
  const list = (some: { name: string }[]) => some.map(({ name }) => name).join(' ');
  return { inPicture: list(inPicture), maybe: list(maybe) };
};
const seen = (prompt: string, names = 'Инга Глеб Матвей') => cast({ prompt }, names).inPicture;

/** The shots as `useScriptRun` puts them on the board. */
const boardOf = (text: string) =>
  boardOfScript(screenplayFromText(text, (n) => `Сцена ${n}`)).scenes.flatMap(({ shots }) =>
    shots.map((shot) => {
      const { description } = boardShotOf(shot);
      return { description: description ?? '', prompt: shot.prompt ?? '' };
    }),
  );

describe('the first episode of «Завтра тебя хоронят»', () => {
  const shots = boardOf(
    readFileSync(
      fileURLToPath(
        new URL('../../../../../docs/series/zavtra-tebya-khoronyat/e01.studio.txt', import.meta.url),
      ),
      'utf8',
    ),
  );
  /** Read by hand from the texts of the shots. */
  const EXPECTED: readonly (readonly [shot: string, inPicture: string, why: string])[] = [
    ['01 · Рука из чёрной воды', '', 'two hands without a name or a face'],
    ['02 · Инга узнаёт его время', 'Инга', 'alone; her line speaks of him'],
    ['03 · Глеб поднимается из воды', 'Глеб', 'seen with the eyes of Инга'],
    ['04 · Портрет с чёрной лентой', 'Глеб', 'his portrait and his hand; Инга is only heard'],
    ['05 · Закрытый гроб в коридоре', '', 'an empty corridor; Глеб is only heard'],
    ['06 · Тайный звонок за спиной', '', 'a hand without a name; Инга is only heard'],
    ['07 · Матвей отвечает без гудка', 'Инга', 'Матвей is a voice on the phone'],
    ['08 · Инга трогает его щёку', 'Инга Глеб', 'both, silent'],
    ['09 · Глеб видит кольцо', 'Инга Глеб', 'both; the line names Матвей'],
    ['10 · Инга идёт в атаку', 'Инга Глеб', 'both'],
    ['11 · Глеб обвиняет в ответ', 'Глеб', 'she stands outside the frame'],
    ['12 · Красный свет гаснет сам', 'Инга', 'he stands outside the frame'],
    ['13 · Чужая рука в будке', '', 'a hand without a name'],
    ['14 · Свет над её головой', 'Инга', 'her line calls Матвей'],
    ['15 · Телефон жениха гудит здесь', 'Инга Глеб', 'both'],
    ['16 · Матвей гасит золото', 'Матвей', 'alone; Инга is below'],
  ];

  it('comes with its sixteen shots', () => {
    expect(shots).toHaveLength(EXPECTED.length);
  });
  it.each(EXPECTED.map((row, index) => [...row, index] as const))(
    '%s: «%s» (%s)',
    (title, inPicture, _why, index) => {
      const shot = shots[index]!;
      expect(shot.description.startsWith(title)).toBe(true);
      expect(cast(shot, 'Инга Глеб Матвей')).toEqual({ inPicture, maybe: '' });
      // The series may have its heroes in the other alphabet.
      const latin = new Map([
        ['Инга', 'Inga'],
        ['Глеб', 'Gleb'],
        ['Матвей', 'Matvei'],
      ]);
      expect(cast(shot, 'Inga Gleb Matvei').inPicture).toBe(
        inPicture.replace(/\p{L}+/gu, (name) => latin.get(name)!),
      );
    },
  );
});

describe('the same episode before anybody wrote texts for the model', () => {
  const text = readFileSync(
    fileURLToPath(
      new URL('../../../../../docs/series/zavtra-tebya-khoronyat/e01.studio.txt', import.meta.url),
    ),
    'utf8',
  );
  const shots = boardOf(text).map(({ description }) => ({ description }));

  /** «Глеб кладёт руки на плитку» is written «Кладёт руки на плитку. Смотрит на Ингу», so only the title says who it is. */
  it.each([
    [3, '', 'Инга Глеб'],
    [5, '', 'Инга'],
    [8, 'Инга Глеб', ''],
    [9, '', 'Инга Глеб'],
    [13, '', 'Инга'],
    [15, 'Глеб', ''],
    [16, '', 'Инга Матвей'],
  ])('shot %i does not take the one who is looked at for the hero', (number, inPicture, maybe) => {
    expect(cast(shots[number - 1]!, 'Инга Глеб Матвей')).toEqual({ inPicture, maybe });
  });
});

describe('an ordinary screenplay without texts for the model', () => {
  const shots = boardOf(`ИНТ. ВАГОН МЕТРО — НОЧЬ

Пустой вагон качается. Марина сидит у окна и держит в руке чужой билет.

МАРИНА
(тихо)
Я не должна была ехать. Денис меня убьёт.

Напротив неё садится Артём, снимает мокрый капюшон.

АРТЁМ
Марина? Это место занято?

Крупно: рука Марины прячет билет в карман.

Марина подносит телефон к уху и закрывает глаза.

ДЕНИС
(голос в трубке)
Марина, выйди на следующей. Артёму не верь.

ИНТ. КВАРТИРА ДЕНИСА — НОЧЬ

На столе лежит фотография Марины. Рядом остывает чай.

МАРИНА (за кадром)
Денис, где ты?

Денис смотрит в тёмное окно и медленно кладёт трубку.

НАТ. ПЕРРОН — НОЧЬ

Двери открываются. Марина бежит по перрону, Артём хватает её за рукав.

АРТЁМ
Стой! Денис мёртв.

Поезд уходит. На пустом перроне остаётся билет.
`);
  /** Read by hand from the screenplay above. */
  const EXPECTED = [
    ['Марина', '', 'she speaks of Денис'],
    ['Артём', '', 'he speaks to her'],
    ['Марина', '', 'her hand'],
    ['Марина', '', 'Денис is a voice on the phone'],
    ['', 'Марина', 'a photograph of her, and her voice off screen'],
    ['Денис', '', 'alone'],
    ['Марина Артём', '', 'his line names Денис'],
    ['', '', 'nobody'],
  ] as const;

  it.each(EXPECTED.map(([inPicture, maybe, why], index) => ({ number: index + 1, inPicture, maybe, why })))(
    'shot $number shows «$inPicture»: $why',
    ({ number, inPicture, maybe }) => {
      expect(shots).toHaveLength(EXPECTED.length);
      const shot = shots[number - 1]!;
      expect(cast(shot, 'Марина Артём Денис')).toEqual({ inPicture, maybe });
      // The same when nobody wrote a text for the model.
      expect(cast({ description: shot.description }, 'Марина Артём Денис')).toEqual({ inPicture, maybe });
    },
  );
});

describe('who is in the picture', () => {
  it('is first what the text for the model says about people', () => {
    const inga = 'Inga is a 29-year-old woman with dark hair.';
    const action = 'Action: Inga opens the door, Gleb steps in.';
    expect(seen(`${inga}\n${action}`)).toBe('Инга Глеб');
    expect(cast({ prompt: `${inga}\n${action}\nNo other people.` }, 'Инга Глеб')).toEqual({
      inPicture: 'Инга',
      maybe: 'Глеб',
    });
    expect(seen('Инга, 29 лет, в алой куртке. Больше никого.')).toBe('Инга');
  });

  it('is never read from the title, the lines, the sound or the notes for the cut', () => {
    const description = [
      '07 · Матвей отвечает',
      'Начало: Инга у стены.',
      'Реплика: Глеб, тихо: «Матвей?»',
      'Звук: шаги Матвея',
      'Монтаж: потом лицо Матвея',
      'Конец: Матвей входит',
    ].join('\n');
    // Глеб speaks, and nobody says whether the picture shows him.
    expect(cast({ description }, 'Инга Глеб Матвей')).toEqual({ inPicture: 'Инга', maybe: 'Глеб' });
    expect(seen('Инга шепчет: «Матвей, возьми трубку»')).toBe('Инга');
    expect(seen('Gleb says: "Where is Matvey?"')).toBe('Глеб');
    expect(seen('Инга ждёт.\n— Матвей, это ты?')).toBe('Инга');
    expect(seen('Голос за кадром: Инга, вернись.\nПустой двор.')).toBe('');
  });

  it.each([
    ['Слышен голос Глеба. Инга замирает.', 'Инга'],
    ['Инга слышит голос Глеба.', 'Инга'],
    ['Инга слышит в трубке Матвея.', 'Инга'],
    ['Инга вздрагивает, из динамика отвечает Матвей.', 'Инга'],
    ['Инга стоит у стены. Глеб за кадром зовёт её.', 'Инга'],
    ['Инга стоит у стены, Глеб (за кадром) зовёт её.', 'Инга'],
    ['Инга и Глеб за кадром спорят.', ''],
    ['Смотрит на Глеба, он за правым краем кадра.', ''],
    ['Инга смотрит на Глеба, вправо за кадр.', 'Инга'],
    ['Глеба в кадре нет, Инга одна.', 'Инга'],
    ['Слышно, как Глеб уходит.', ''],
    ['Инга держит телефон. Глеб на громкой связи.', 'Инга'],
    ["Inga freezes at Gleb's voice.", 'Инга'],
    ['Inga freezes. Off-screen voice of Gleb.', 'Инга'],
    ['Inga looks at Gleb, who is just outside the frame.', 'Инга'],
    ['Inga listens, Matvey speaks from the phone.', 'Инга'],
    ['Inga cries. Gleb can be heard behind the wall.', 'Инга'],
  ])('leaves out who is only heard or stands outside the frame: %s', (text, inPicture) => {
    expect(cast({ prompt: text }, 'Инга Глеб Матвей')).toEqual({ inPicture, maybe: '' });
  });

  it.each([
    ['Инга думает о Глебе.', 'Инга', 'Глеб'],
    ['Инга звонит Матвею.', 'Инга', 'Матвей'],
    ['Инга говорит по телефону с Матвеем.', 'Инга', 'Матвей'],
    ['Инга держит фото Глеба.', 'Инга', 'Глеб'],
    ['Телефон Матвея гудит на столе.', '', 'Матвей'],
    ['Письмо от Глеба падает на пол.', '', 'Глеб'],
    ['Мать Инги накрывает на стол.', '', 'Инга'],
    ['Лицо Глеба на экране телефона.', '', 'Глеб'],
    ['Inga calls Matvey.', 'Инга', 'Матвей'],
    ['Inga holds a picture of Gleb.', 'Инга', 'Глеб'],
    ["Gleb's phone rings on the table.", '', 'Глеб'],
    ['Инга спорит с мужчиной за кадром.', '', 'Инга'],
  ])('chooses nobody when it is not clear: %s', (text, inPicture, maybe) => {
    expect(cast({ prompt: text }, 'Инга Глеб Матвей')).toEqual({ inPicture, maybe });
  });

  it.each([
    ['Мокрая рука Глеба ложится на плечо Инги.', 'Инга Глеб'],
    ['Инга обнимает Глеба.', 'Инга Глеб'],
    ['Инга подходит к Глебу. Голос Глеба дрожит.', 'Инга Глеб'],
    ['Инга видит, как Глеб падает.', 'Инга Глеб'],
    ['Инга, Глеб и Матвей сидят за столом.', 'Инга Глеб Матвей'],
    ['Инга смотрит за кадр.', 'Инга'],
    ['Инга слышит шаги за кадром.', 'Инга'],
    ['Инга оборачивается: кто-то за кадром зовёт её.', 'Инга'],
    ['Глеб уходит за кадр.', 'Глеб'],
    ['Инга едва слышно шепчет.', 'Инга'],
    ["Gleb's wet face rises, Inga steps back.", 'Инга Глеб'],
    ['Inga walks up to Gleb and takes his hand.', 'Инга Глеб'],
  ])('is everybody whom the picture shows: %s', (text, inPicture) => {
    expect(cast({ prompt: text }, 'Инга Глеб Матвей')).toEqual({ inPicture, maybe: '' });
  });

  it.each([
    ['Телефон Инги звонит. Звонит Глеб.', '', 'Инга Глеб'],
    ['На экране телефона — Глеб. Инга сбрасывает.', 'Инга', 'Глеб'],
    ['Глеб не пришёл. Инга сидит одна за столом.', 'Инга', 'Глеб'],
    ['Глеб ушёл. Инга одна.', 'Инга', 'Глеб'],
    ['Инга набирает номер. Глеб не отвечает.', 'Инга', 'Глеб'],
    ['Инга стоит у могилы. Глеб умер год назад.', 'Инга', 'Глеб'],
    ['Gleb is calling. Inga lets the phone ring.', 'Инга', 'Глеб'],
    ['Inga waits alone. Gleb never came.', 'Инга', 'Глеб'],
    ['Inga reads the message: Gleb is late.', 'Инга', 'Глеб'],
    ['Инга одна у окна. Глеб ждёт её в машине.', 'Инга', 'Глеб'],
  ])('leaves a doubt about who calls, has gone or did not come: %s', (text, inPicture, maybe) => {
    expect(cast({ prompt: text }, 'Инга Глеб Матвей')).toEqual({ inPicture, maybe });
    expect(cast({ description: text }, 'Инга Глеб Матвей')).toEqual({ inPicture, maybe });
  });

  it.each([
    ['На экране телефона: Роман. Вера не отвечает.', 'Вера', 'Роман'],
    ['Входящий вызов: Роман. Вера смотрит на экран.', 'Вера', 'Роман'],
    ['На стене висит фотография: Роман с незнакомой женщиной.', '', 'Роман'],
    ['На фотографии в рамке — Роман. Вера переворачивает её.', 'Вера', 'Роман'],
    ['Вера рвёт фотографию, на которой Роман и Надежда.', 'Вера', 'Роман Надежда'],
    ['Телевизор без звука: Роман даёт интервью.', '', 'Роман'],
    ['По телевизору Роман даёт интервью.', '', 'Роман'],
    ['На экране — Роман, Вера сбрасывает вызов.', 'Вера', 'Роман'],
    ['На экране Вера видит Романа.', 'Вера', 'Роман'],
    ['Экран гаснет — Вера вздрагивает.', 'Вера', ''],
    ['A photo shows Roman with a young woman. Vera tears it apart.', 'Вера', 'Роман'],
    ['On the TV screen Roman gives an interview.', '', 'Роман'],
  ])('leaves a doubt about a face on a screen or a photo: %s', (text, inPicture, maybe) => {
    expect(cast({ prompt: text }, 'Вера Роман Надежда Марк')).toEqual({ inPicture, maybe });
  });

  it.each([
    ['Роман ушёл. Вера сидит на полу.', 'Вера', 'Роман'],
    ['Вера уже ушла. Роман один сидит на кухне.', 'Роман', 'Вера'],
    ['Дверь за Романом закрывается. Вера одна.', 'Вера', 'Роман'],
    ['Роман смотрит на пустой стул, где сидела Вера.', 'Роман', 'Вера'],
    ['Вера плачет. Марк говорит ей, что Роман погиб.', 'Вера Марк', 'Роман'],
    ['Вера набирает номер. Роман не отвечает.', 'Вера', 'Роман'],
    ['Вера прижимает трубку к уху и слушает Романа.', 'Вера', 'Роман'],
    ['Вера зовёт Романа, но его нигде нет.', 'Вера', ''],
    ['Вера вспоминает: Роман смеётся на пляже.', 'Вера', 'Роман'],
    ['Roman is gone. Vera sits alone at the table.', 'Вера', 'Роман'],
    ['Vera tells Mark that Roman is dead.', 'Вера Марк', 'Роман'],
    ['Vera reads the message. It is from Roman.', 'Вера', 'Роман'],
    ["Vera hears Roman's footsteps.", 'Вера', 'Роман'],
    ['Vera looks at the chair where Roman used to sit.', 'Вера', 'Роман'],
  ])('leaves a doubt about somebody of whom the text only tells: %s', (text, inPicture, maybe) => {
    expect(cast({ prompt: text }, 'Вера Роман Надежда Марк')).toEqual({ inPicture, maybe });
  });

  it.each([
    ['Глеб уходит. Инга одна.', 'Инга Глеб'],
    ['Глеб выходит из кадра.', 'Глеб'],
    ['Инга одна в лифте. Входит Глеб.', 'Инга Глеб'],
    ['Инга одна у окна. Глеб обнимает её.', 'Инга Глеб'],
    ['Глеб ушёл под воду.', 'Глеб'],
    ['Инга кричит. Глеб не отвечает.', 'Инга Глеб'],
    ['Инга слушает Глеба.', 'Инга Глеб'],
    ['Инга замерла. Глеб обернулся.', 'Инга Глеб'],
    ['Инга на коленях, она закрыла лицо.', 'Инга'],
    ['Врач улыбается Инге.', 'Инга'],
    ['Камера следует за Ингой.', 'Инга'],
    ['Close-up of Inga.', 'Инга'],
    ['Глеба ведут в наручниках.', 'Глеб'],
    ['Глеба вталкивают в машину.', 'Глеб'],
    ['Ингу выводят из машины.', 'Инга'],
    ['Ингу зовёт голос за дверью.', 'Инга'],
  ])('keeps whoever is there: %s', (text, inPicture) => {
    expect(cast({ prompt: text }, 'Инга Глеб Матвей')).toEqual({ inPicture, maybe: '' });
  });

  it.each([
    ['Смотрит вверх, на Ингу.', '', 'Инга'],
    ['Он отворачивается от Инги.', '', 'Инга'],
    ['She looks at Gleb.', '', 'Глеб'],
    ['Он обнимает Ингу. Глеб смотрит.', 'Инга Глеб', ''],
    ['Глеба ждут внизу.', '', 'Глеб'],
    ['Глеба зовёт из коридора.', '', 'Глеб'],
    ['Глаза поверх бокала, на Глебе.', '', 'Глеб'],
    ['Опускает взгляд с лица Глеба на его руки.', '', 'Глеб'],
    ["Looks into Gleb's eyes.", '', 'Глеб'],
    ['Инга смотрит в глаза Глеба.', 'Инга Глеб', ''],
  ])('does not take the one who is looked at for the hero: %s', (text, inPicture, maybe) => {
    expect(cast({ prompt: text }, 'Инга Глеб Матвей')).toEqual({ inPicture, maybe });
  });

  it('is nobody whom somebody only speaks to or who speaks out of a phone', () => {
    expect(cast({ prompt: 'Голос Романа: Вера, вернись.' }, 'Вера Роман')).toEqual({
      inPicture: '',
      maybe: '',
    });
    expect(cast({ prompt: 'Голос Романа за кадром: Вера, я вернусь.' }, 'Вера Роман')).toEqual({
      inPicture: '',
      maybe: '',
    });
    expect(seen('Инга шепчет: Матвей, возьми трубку.')).toBe('Инга');
    const [shot] = boardOf(
      'ИНТ. КУХНЯ — НОЧЬ\n\nУ Веры звонит телефон. На экране — Роман.\n\nРОМАН (голос в телефоне)\nВера, не жди меня сегодня.\n',
    );
    expect(cast(shot!, 'Вера Роман')).toEqual({ inPicture: 'Вера', maybe: 'Роман' });
    expect(
      cast({ description: 'Вера ждёт. Роман улыбается.\nРОМАН (голос в телефоне): Вера?' }, 'Вера Роман'),
    ).toEqual({ inPicture: 'Вера', maybe: 'Роман' });
  });

  it.each([
    ['Слава богу, Вера жива. Она открывает глаза.', 'Вера', 'Слава'],
    ['Надежда умирает последней. Вера тушит свет.', 'Вера', 'Надежда'],
    ['Надежда есть. Врач улыбается Вере.', 'Вера', 'Надежда'],
    ['Слава богу, Вера жива. В дверях Слава.', 'Вера Слава', ''],
    ['Надежда улыбается. Вера тушит свет.', 'Вера Надежда', ''],
    ['Вера в красном платье. Слава рядом.', 'Вера Слава', ''],
  ])('does not take a word for a name: %s', (text, inPicture, maybe) => {
    expect(cast({ prompt: text }, 'Вера Надежда Слава')).toEqual({ inPicture, maybe });
  });

  it.each([
    ['Hope fades from her eyes.', '', 'Hope'],
    ['Will Vera forgive him?', 'Vera', 'Will'],
    ['A Roman statue stands in the hall.', '', ''],
    ['Will opens the door. Hope smiles.', 'Hope Will', ''],
  ])('does not take an English word for a name: %s', (text, inPicture, maybe) => {
    expect(cast({ prompt: text }, 'Hope Will Vera Roman')).toEqual({ inPicture, maybe });
  });

  it.each([
    ['An empty corridor at night. Inga walks to the lift.', 'Инга', ''],
    ['Opening state: An old lift, dark metal walls.\nAction: Inga presses a button.', 'Инга', ''],
    ['An old lift stops. Nobody is inside.', '', ''],
    ['In the hall Inga turns.', 'Инга', ''],
    ['Tea steams on the table. Inga turns.', 'Инга', 'Тея'],
    ['Yan walks to the lift.', 'Ян', ''],
    ['Inga looks at Tea. Tea smiles.', 'Инга Тея', ''],
  ])('does not take an English word for a short Russian name: %s', (text, inPicture, maybe) => {
    expect(cast({ prompt: text }, 'Ян Инга Инь Тея')).toEqual({ inPicture, maybe });
  });

  it('comes from the description when the text for the model names nobody', () => {
    const description = '01 · Окно\nНачало: Инга у окна.\nДействие: Глеб входит.';
    expect(cast({ description, prompt: 'She turns.' }, 'Инга Глеб').inPicture).toBe('Инга Глеб');
    expect(cast({ description, prompt: 'Action: she turns.' }, 'Инга Глеб').inPicture).toBe('Инга Глеб');
    // A picture without people, or with nameless hands, says it itself.
    expect(cast({ description, prompt: 'Action: a hand closes the window.' }, 'Инга Глеб')).toEqual({
      inPicture: '',
      maybe: '',
    });
    // Somebody is described whom the series does not have.
    expect(
      cast({ description, prompt: 'Anna is a 30-year-old woman.\nAction: she turns.' }, 'Инга Глеб')
        .inPicture,
    ).toBe('');
    // The text for the model says that he is only heard.
    expect(
      cast({ description, prompt: 'She turns. Gleb speaks in Russian, off screen: "Стой."' }, 'Инга Глеб'),
    ).toEqual({ inPicture: 'Инга', maybe: '' });
  });

  it('reads names that stand alone above their words', () => {
    const description = 'Дверь открывается.\n\nИНГА\n(тихо)\nГлеб, это ты?\n\nВходит Матвей.';
    expect(cast({ description }, 'Инга Глеб Матвей')).toEqual({ inPicture: 'Матвей', maybe: 'Инга' });
  });

  it('is nobody when the name fits two heroes', () => {
    const two = [{ name: 'Инга Соколова' }, { name: 'Инга Белова' }];
    const of = (prompt: string) => castOfShot({ description: '', prompt }, two);
    expect(of('Инга входит.')).toEqual({ inPicture: [], maybe: two });
    expect(of('Инга Белова входит.')).toEqual({ inPicture: [two[1]], maybe: [] });
  });
});
