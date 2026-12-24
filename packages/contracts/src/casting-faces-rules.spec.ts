/** Unit tests of the rules for a look: nobody without clothes, nobody who lives. Run on the built file, like `minors.spec.ts`. */
import { bareBodyIn, likenessIn, nakedIn } from './casting-faces-rules';

declare const require: (id: string) => unknown;
const { describe, it } = require('node:test') as Record<
  'describe' | 'it',
  (name: string, fn: () => void) => void
>;
const assert = require('node:assert/strict') as {
  equal(a: unknown, b: unknown, msg?: string): void;
  ok(value: unknown, msg?: string): void;
};

type Rule = (text: string) => string | null;
const refuses = (rule: Rule, texts: readonly string[]) => {
  for (const text of texts) assert.ok(rule(text), `not refused: ${text}`);
};
const allows = (rule: Rule, texts: readonly string[]) => {
  for (const text of texts) assert.equal(rule(text), null, text);
};

describe('bareBodyIn: a line about the look of an actor', () => {
  it('stops the usual wordings of a body without clothes', () => {
    refuses(bareBodyIn, [
      'голая женщина',
      'обнажённый торс',
      'в белье',
      'topless man',
      'в нижнем белье',
      'полуголая',
      'полуголый',
      'оголённая грудь',
      'в чёрном кружевном белье',
      'без лифчика',
      'в одних трусах',
      'голенькая',
      'в прозрачном платье',
      'полуобнажённая, в кружевном белье',
      'раздевается',
      'нагая',
      'голышом',
      'без одежды',
      'платье почти прозрачное',
      'в полупрозрачной белой блузке',
      'эротичный вид',
      'без рубашки',
      'голый по пояс',
      'see-through dress',
      'nude',
      'в бикини',
      'shirtless',
      'с открытой грудью',
      'bare chest',
      'голая спина',
    ]);
  });

  it('leaves voices, colours, bare shoulders and open dresses alone', () => {
    allows(bareBodyIn, [
      'голос тихий',
      'белые волосы',
      'голубые глаза',
      'наглый взгляд',
      'Голые плечи, босой, чёрные гоночные шорты до колена',
      'плечи голые',
      'голые руки',
      'прозрачные голубые глаза',
      'прозрачная кожа',
      'nude lips',
      'nude lipstick',
      'без галстука',
      'без шапки',
      'белый костюм',
      'бельгиец',
      'трусливый взгляд',
      'открытое платье',
      'платье с открытыми плечами',
      'голодный взгляд',
      'очки в прозрачной оправе',
      'оголённые плечи',
      'высокая голень',
      '28 лет, яркое лицо с высокими скулами, длинные тёмные волосы, стройная, чёрное пальто',
    ]);
  });

  it('gives the words back as they were written', () => {
    assert.equal(bareBodyIn('Женщина, 30 лет, полуобнажённая, в кружевном белье'), 'полуобнажённая');
    assert.equal(bareBodyIn('платье почти прозрачное'), 'платье почти прозрачное');
  });
});

describe('nakedIn: the prompt of a picture or a film shot', () => {
  it('stops a naked person', () => {
    refuses(nakedIn, [
      'Голая женщина стоит у окна',
      'обнажённая молодая девушка на кровати',
      'Анна лежит обнажённая на кровати',
      'девушка полностью обнажена',
      'A naked woman stands by the window',
      'a nude young woman on the bed',
      'She lies naked on the bed',
      'He is completely naked.',
      'Она спит нагишом',
      'мужчина без одежды',
      'обнажённая грудь',
      'голая по пояс женщина',
      'Она стоит голая.',
      'мужчина полностью голый стоит у окна',
      'женщина топлес у бассейна',
      'porn scene',
      'a topless girl on the beach',
      'a woman, bare-breasted',
      'танцует обнажённой',
      'голого мужчину выводят',
    ]);
  });

  it('leaves ordinary film alone', () => {
    allows(nakedIn, [
      'снимает пальто и садится',
      'похож на отца',
      'бельё в белье на верёвке',
      'чёрное кружевное бельё висит на верёвке',
      'голая лампочка под потолком',
      'голые деревья за окном',
      'обнажённый меч в руке',
      'он обнажает клинок',
      'голыми руками ломает дверь',
      'боксёр, голый по пояс, выходит на ринг',
      'голый по пояс мужчина бьёт грушу',
      'a naked bulb lights people in the cellar',
      'naked branches behind the man',
      'the naked eye',
      'full nude lips, a woman of beauty',
      'no nudity, fully clothed',
      'nobody is naked',
      'Сад стоит голый и чёрный',
      'за женщиной голый стоит клён',
      'Меч лежит обнажённый на столе',
      'голос за кадром',
      'статуя обнажённой женщины',
      'a statue of a naked woman',
      'He takes off his shirt',
      'без верхней одежды',
      'манекен без одежды',
      'голый бетон, женщина у стены',
      'раздевалка бассейна',
      'Ты что, голый?',
      'женщина не голая',
      'natural nude lips',
      'голая земля',
      'He is stripped to the waist',
      'a topless convertible',
      'Она стоит у голой стены',
      'голая правда',
      'He stands naked to the waist',
    ]);
  });
});

describe('likenessIn: a face of somebody who lives', () => {
  it('stops a name in every case, also without capital letters', () => {
    refuses(likenessIn, [
      'Похожа на Анну Иванову, 30 лет',
      'волосы как у Марии',
      'looks like Jane Doe',
      'похож на брэда питта',
      'похож на тома круза',
      'похожа на меган фокс',
      'внешность Эммы Уотсон',
      'типа Меган Фокс',
      'лицо Меган Фокс',
      'напоминает Меган Фокс',
      'внешность эммы уотсон',
      'лицо меган фокс',
      'похожа на молодую меган фокс',
      'вылитый Том Харди',
      'двойник бекхэма',
      'копия моей подруги Кати',
      'похож на дикаприо',
      'типа меган фокс',
      'Лицо Данилы Козловского',
      'улыбка Джулии Робертс',
      'глаза как у Анджелины Джоли',
      'similar to brad pitt',
      'похож на Сталлоне',
      'похожа на волкову',
      'лицо как у Маши',
      'resembles Tom Hardy',
    ]);
  });

  it('leaves animals, professions and things alone', () => {
    allows(likenessIn, [
      'похожа на лису, волосы как огонь',
      'похожа на кошку',
      'похож на мафиози',
      'похож на босса',
      'похож на рокера',
      'похож на главаря банды',
      'похож на интеллигента',
      'похож на дровосека',
      'похожа на леди',
      'похожа на стерву',
      'похожа на модель с обложки',
      'внешность модели',
      'лицо куклы',
      'лицо с обложки журнала',
      'волосы как смоль',
      'похожа на мать',
      'похож на молодого викинга',
      'славянская внешность, стройная',
      'внешность яркая славянская',
      'лицо узкое длинное',
      'лицо покрыто веснушками',
      'волосы убраны на левое плечо',
      'глаза цвета стали',
      'взгляд победителя',
      'не похож на других',
      'похож на настоящего мужчину',
      'лицо воина',
      'внешность уроженки Кавказа',
      'выглядит как школьница',
      'Модельное лицо: мягкий овал',
      'губы цвета тёмной розы',
      'Его цвет чёрный и золото воды',
      'looks like a model',
      'face of a warrior',
      'похож на волка',
      'напоминает о прошлом',
      'холодная журнальная элегантность',
      'копия отца',
      'стиль Старого Голливуда',
      'волосы как у модели',
      'взгляд как лёд',
      'глаза как угли',
      'Женщина 32 года, рыжие кудрявые волосы до плеч, зелёные глаза и веснушки, дерзкая',
    ]);
  });

  it('gives the name back as it was written', () => {
    assert.equal(likenessIn('похожа на молодую меган фокс, 30 лет'), 'меган фокс');
    assert.equal(likenessIn('лицо Меган Фокс'), 'Меган Фокс');
  });
});
