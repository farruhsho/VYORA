// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { nameFinder } from './names';

const found = (text: string, ...names: string[]): string[] =>
  nameFinder(names.map((name) => ({ name })))(text).map(({ people }) =>
    people.map(({ name }) => name).join(' | '),
  );

describe('a name in a text', () => {
  it('is found in every case', () => {
    expect(found('Глебом и Матвея зовут, Ингой тоже. ИНГА: Поздно.', 'Инга', 'Глеб', 'Матвей')).toEqual([
      'Глеб',
      'Матвей',
      'Инга',
      'Инга',
    ]);
    expect(found('Артём смотрит на Игоря.', 'Артем', 'Игорь')).toEqual(['Артем', 'Игорь']);
    expect(found('Павла ждёт Лев, а Льву всё равно. С Юрием Анна.', 'Павел', 'Лев', 'Юрий')).toEqual([
      'Павел',
      'Лев',
      'Лев',
      'Юрий',
    ]);
    expect(found('Перед Соколовой и Орловым', 'Инга Соколова', 'Глеб Орлов')).toEqual([
      'Инга Соколова',
      'Глеб Орлов',
    ]);
  });

  it.each([
    ['Инга', 'Inga'],
    ['Матвей', 'Matvey Matvei Matvej'],
    ['Глеб', 'Gleb'],
    ['Артём', 'Artem Artyom Artiom'],
    ['Александр', 'Alexander Aleksandr Alexandr'],
    ['Евгений', 'Evgeny Yevgeniy Evgenii Evgeni'],
    ['Юлия', 'Julia Yulia Yuliya Iuliia'],
    ['Мария', 'Maria Mariya'],
    ['Дмитрий', 'Dmitry Dmitriy Dmitri'],
    ['Михаил', 'Mikhail Mihail Michail'],
    ['Пётр', 'Petr Peter Pyotr'],
    ['Щукин', 'Shchukin Schukin'],
    ['Жанна', 'Zhanna Janna Zhana'],
    ['Цветана', 'Tsvetana'],
    ['Айгүл', 'Aigul Aygul'],
    ['Бакыт', 'Bakyt'],
    ['Азамат', 'Azamat'],
    ['Джамиля', 'Jamila Dzhamilya Djamilia'],
    ['София', 'Sofia Sophia Sofiya'],
    ['Филипп', 'Filipp Philipp Philip'],
    ['Виктория', 'Viktoria Victoria Viktoriya'],
  ])('is the same in both alphabets: %s', (russian, spellings) => {
    for (const latin of spellings.split(' ')) {
      expect(found(`Then ${latin} turns.`, russian), latin).toEqual([russian]);
      expect(found(`Потом ${russian} уходит.`, latin), latin).toEqual([latin]);
    }
  });

  it('is found in a Russian case when the series has it in Latin letters', () => {
    expect(found('Она смотрит на Глеба и Матвея.', 'Gleb', 'Matvey')).toEqual(['Gleb', 'Matvey']);
  });

  it('is one name in two Latin spellings', () => {
    expect(
      found('Matvey, Sofia, Alexandr, Julia, Yevgeny.', 'Matvei', 'Sophia', 'Aleksandr', 'Yuliya', 'Evgeni'),
    ).toEqual(['Matvei', 'Sophia', 'Aleksandr', 'Yuliya', 'Evgeni']);
    expect(found('Marina and Maria wait for Mark.', 'Mara', 'Marie', 'Marko')).toEqual([]);
  });

  it('is not guessed from other words', () => {
    expect(found('Лента рвётся. Верно. У неё есть вера и роман.', 'Лена', 'Вера', 'Роман')).toEqual([]);
    expect(found('', 'Лена')).toEqual([]);
    expect(found('Лена', '')).toEqual([]);
  });

  it('is not taken for a name that begins alike', () => {
    expect(found('Марина и Мария ждут Марка.', 'Марина', 'Мария', 'Марк')).toEqual([
      'Марина',
      'Мария',
      'Марк',
    ]);
    expect(found('Марина входит.', 'Мария', 'Марк', 'Мара')).toEqual([]);
    expect(found('Ольга видит Олега.', 'Олег')).toEqual(['Олег']);
    expect(found('Ingrid hears Ingas.', 'Инга')).toEqual([]);
    expect(found('Глебова смеётся.', 'Глеб')).toEqual([]);
  });

  it('counts as a whole, and one half fits everybody who has it', () => {
    expect(found('Инга Соколова входит.', 'Инга Соколова', 'Инга Белова')).toEqual(['Инга Соколова']);
    expect(found('Входит Инга Белова.', 'Инга Соколова', 'Инга Белова')).toEqual(['Инга Белова']);
    expect(found('Соколова Инга входит.', 'Инга Соколова')).toEqual(['Инга Соколова']);
    expect(found('Инга входит.', 'Инга Соколова', 'Инга Белова')).toEqual(['Инга Соколова | Инга Белова']);
    expect(found('Инга входит.', 'Инга Соколова', 'Глеб')).toEqual(['Инга Соколова']);
  });

  it('is the one who acts when a word could also be a case of another name', () => {
    expect(found('Александра открывает дверь.', 'Александр', 'Александра')).toEqual(['Александра']);
    expect(found('Он ждёт Александра.', 'Александр', 'Александра')).toEqual(['Александр | Александра']);
  });

  it('is no small English word at the start of a sentence', () => {
    for (const text of [
      'An empty hall.',
      'In the hall.',
      'Opening state: An old lift.',
      'It is on. No light.',
    ])
      expect(found(text, 'Ян', 'Инь', 'Ит', 'Но'), text).toEqual([]);
    expect(found('Then Yan and Ian turn.', 'Ян')).toEqual(['Ян', 'Ян']);
    expect(found('A Roman statue and the Mark on it.', 'Роман', 'Mark')).toEqual([]);
  });

  it('is in doubt at the start of a sentence when the word means something else there', () => {
    const doubts = (text: string, ...names: string[]) =>
      nameFinder(names.map((name) => ({ name })))(text).map(({ isDoubtful }) => isDoubtful);
    expect(doubts('Слава богу. Слава входит.', 'Слава')).toEqual([true, false]);
    expect(doubts('Надежда умирает последней, а Надежда спит.', 'Надежда')).toEqual([true, false]);
    expect(doubts('СЛАВА БОГУ', 'Слава')).toEqual([false]);
    expect(doubts('Will he come? Will comes.', 'Will')).toEqual([true, false]);
    expect(doubts('Tea steams. She hugs Tea.', 'Тея')).toEqual([true, false]);
    // The series writes the name that way itself.
    expect(doubts('Tea steams.', 'Tea')).toEqual([false]);
  });
});
