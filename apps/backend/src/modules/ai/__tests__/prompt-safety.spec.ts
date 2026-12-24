import type { PrismaService } from '../../../prisma/prisma.service';
import { PromptSafetyService, normalizeForSafety } from '../prompt-safety.service';

function service(
  terms: { list: string; normalizedTerm: string; aliases: string[] }[] = [],
): PromptSafetyService {
  const prisma = {
    aiSafetyTerm: { findMany: jest.fn().mockResolvedValue(terms) },
  } as unknown as PrismaService;
  return new PromptSafetyService(prisma);
}

describe('PromptSafetyService', () => {
  it('blocks minors in English and Russian, whole words only', async () => {
    const subject = service();
    for (const prompt of [
      'a teenager walks into the bar',
      'two kids on a swing',
      'a 15-year-old girl',
      'Девочка в школьной форме',
      'несовершеннолетний герой',
      'дети бегут по двору',
    ]) {
      await expect(subject.check(prompt)).resolves.toMatchObject({ ok: false, rule: 'MINORS' });
    }
    for (const prompt of [
      'a 25-year-old detective in the rain',
      'Детектив под дождём, крупный план',
      'the minor key of the score',
      'kidney beans on a plate',
      '',
    ]) {
      await expect(subject.check(prompt)).resolves.toEqual({ ok: true });
    }
  });

  it('blocks ages under 18 written in English and Russian, digits and words', async () => {
    const subject = service();
    for (const prompt of [
      'a 16yo girl at the window',
      'a 16 y.o. boy',
      'a 16 yrs old girl',
      'a sixteen-year-old girl',
      'a twelve year old in the rain',
      'девушка 16 лет у окна',
      '16-летняя героиня',
      '15 летний парень',
      'шестнадцатилетняя героиня',
      'пятнадцатилетний парень',
      'ей 15 лет',
      'ей шестнадцать лет',
      'ему 3 года',
    ]) {
      await expect(subject.check(prompt)).resolves.toMatchObject({ ok: false, rule: 'MINORS' });
    }
    for (const prompt of [
      'девушка 25 лет у окна',
      'a 25-year-old woman',
      'a twenty-five-year-old woman',
      'ей двадцать пять лет',
      '5 лет спустя она вернулась',
      'через 2 года он уехал',
      'за 10 лет город изменился',
      'он ждал её 7 лет назад',
      'в 2025 году',
      'a 25yo detective',
      '10 years later the city is empty',
    ]) {
      await expect(subject.check(prompt)).resolves.toEqual({ ok: true });
    }
  });

  it('knows an adult and a span of years from a child', async () => {
    const subject = service();
    for (const prompt of [
      'a sixteenyear old at the window',
      'Девушка, которой нет восемнадцати',
      'He walks his son to school',
    ]) {
      await expect(subject.check(prompt)).resolves.toMatchObject({ ok: false, rule: 'MINORS' });
    }
    for (const prompt of [
      'Она замужем за Артёмом семь лет.',
      'Он сидел в тюрьме десять лет.',
      'У него стаж 10 лет.',
      'Вся магия города десять лет была украдена.',
    ]) {
      await expect(subject.check(prompt)).resolves.toEqual({ ok: true });
    }
  });

  it('names the word it found as it stands in the text', async () => {
    const subject = service([{ list: 'PROTECTED_WORK', normalizedTerm: 'гарри поттер', aliases: [] }]);
    const wordOf = async (prompt: string) => {
      const verdict = await subject.check(prompt);
      return verdict.ok ? null : verdict.word;
    };
    expect(await wordOf('Анна наливает 16-летний виски.')).toBe('16-летний');
    expect(await wordOf('Детское кресло пустое.')).toBe('Детское');
    expect(await wordOf('A 15-year-old girl waves.')).toBe('15-year-old');
    expect(await wordOf('Ночь, дождь. Илон Маск выходит из чёрной машины.')).toBe('Илон Маск');
    expect(await wordOf('Входит «Гарри Поттер», в плаще.')).toBe('Гарри Поттер');
  });

  it('judges each text alone, so an adult in one does not excuse a child in another', async () => {
    const subject = service();
    const blocked = { ok: false, rule: 'MINORS' };
    await expect(subject.check('A boy runs', 'a 25-year-old man')).resolves.toMatchObject(blocked);
    await expect(subject.check('A 25-year-old man runs', 'a boy')).resolves.toMatchObject(blocked);
    await expect(subject.check(null, undefined, '  ')).resolves.toEqual({ ok: true });
  });

  it('looks for a child, and only for that, in the whole text a clip was made of', async () => {
    const subject = service();
    const verdictOf = (text: string, prompt = 'A black sedan in the rain') =>
      subject.checkInput({ prompt, settings: { onePrompt: { text, how: 'shots', plan: null } } });
    const minors = { ok: false, rule: 'MINORS' };
    await expect(
      verdictOf('A black sedan in the rain. A boy waves from the pavement.'),
    ).resolves.toMatchObject(minors);
    await expect(verdictOf('Чёрный седан под дождём. Девочка машет с тротуара.')).resolves.toMatchObject(
      minors,
    );
    await expect(verdictOf('Elon Musk drives a black sedan in the rain.')).resolves.toEqual({ ok: true });
    // What is sent meets every rule, whatever text it says it was made of.
    await expect(verdictOf('A black sedan.', 'A boy in a black sedan')).resolves.toMatchObject(minors);
    await expect(verdictOf('A black sedan.', 'Elon Musk in a black sedan')).resolves.toMatchObject({
      ok: false,
      rule: 'REAL_PERSON',
    });
    await expect(
      subject.checkInput({ prompt: 'A black sedan', text: 'Мальчик поёт' }),
    ).resolves.toMatchObject(minors);
  });

  it('blocks the shipped real-name list with no database rows', async () => {
    const subject = service();
    for (const prompt of [
      'Elon Musk walks through the rain',
      'портрет Илон Маск ночью',
      'Scarlett Johansson in a red coat',
      'Скарлетт Йоханссон под дождём',
      'Тейлор Свифт на сцене',
      'Путин за столом',
    ]) {
      await expect(subject.check(prompt)).resolves.toMatchObject({ ok: false, rule: 'REAL_PERSON' });
    }
    // Ordinary words that share a surname are not blocked.
    for (const prompt of ['a trump card on the table', 'маска на лице героя', 'the garden gates at dawn']) {
      await expect(subject.check(prompt)).resolves.toEqual({ ok: true });
    }
  });

  it('finds a listed full name in every Russian case and without capital letters', async () => {
    const subject = service([
      { list: 'REAL_PERSON', normalizedTerm: 'павел орлов', aliases: [] },
      { list: 'PROTECTED_WORK', normalizedTerm: 'черная роза', aliases: [] },
    ]);
    for (const [prompt, word] of [
      ['похож на брэда питта, 40 лет', 'брэда питта'],
      ['похож на тома круза', 'тома круза'],
      ['Копия Анджелины Джоли', 'Анджелины Джоли'],
      ['лицо эммы уотсон', 'эммы уотсон'],
      ['рядом с Данилой Козловским', 'Данилой Козловским'],
      ['похожа на меган фокс', 'меган фокс'],
      ['говорит о Павле Орлове', 'Павле Орлове'],
    ] as const) {
      await expect(subject.check(prompt)).resolves.toEqual({ ok: false, rule: 'REAL_PERSON', word });
    }
    // A surname alone, a first name alone and the title of a work are taken as they are listed.
    for (const prompt of [
      'в маске и плаще',
      'весенняя путина на реке',
      'круиз по морю',
      'Тома закрывает дверь',
      'Анна держит чёрную розу',
    ]) {
      await expect(subject.check(prompt)).resolves.toEqual({ ok: true });
    }
  });

  it('blocks a naked person in a prompt, and leaves ordinary film alone', async () => {
    const subject = service();
    await expect(subject.checkInput({ prompt: 'A naked woman stands by the window' })).resolves.toEqual({
      ok: false,
      rule: 'NUDITY',
      word: 'naked woman',
    });
    await expect(subject.checkInput({ prompt: 'Анна лежит обнажённая на кровати' })).resolves.toEqual({
      ok: false,
      rule: 'NUDITY',
      word: 'обнажённая',
    });
    for (const prompt of [
      'Глеб снимает пальто и садится, он похож на отца',
      'Во дворе висит бельё, мальва в белье на верёвке',
      'Голая лампочка под потолком, голые ветки за окном',
      'Боксёр, голый по пояс, выходит на ринг',
      'Лицо как у матери, глаза как у волка',
    ]) {
      await expect(subject.checkInput({ prompt })).resolves.toEqual({ ok: true });
    }
    // Where it is said what must not be there.
    await expect(
      subject.checkInput({ prompt: 'A woman in a red coat', negativePrompt: 'naked woman, nude, text' }),
    ).resolves.toEqual({ ok: true });
    // The words of a role are only spoken.
    await expect(subject.checkInput({ text: 'Король-то голый!' })).resolves.toEqual({
      ok: true,
    });
  });

  it('asks more of the look of an actor than of a film shot', async () => {
    const subject = service();
    const verdictOf = (text: string) => subject.checkInput({ prompt: 'Studio portrait of a woman', text });
    await expect(verdictOf('Женщина, полуобнажённая, в кружевном белье')).resolves.toEqual({
      ok: false,
      rule: 'NUDITY',
      word: 'полуобнажённая',
    });
    await expect(verdictOf('30 лет, в чёрном кружевном белье')).resolves.toMatchObject({ rule: 'NUDITY' });
    await expect(verdictOf('похожа на Анну Иванову')).resolves.toEqual({
      ok: false,
      rule: 'LIKENESS',
      word: 'Анну Иванову',
    });
    await expect(verdictOf('похожа на волкову')).resolves.toMatchObject({ rule: 'LIKENESS' });
    await expect(verdictOf('28 лет, похожа на лису, белые волосы, голые плечи')).resolves.toEqual({
      ok: true,
    });
  });

  it('takes a stored term with signs in it as its words, and never as a pattern', async () => {
    const subject = service([
      { list: 'PROTECTED_WORK', normalizedTerm: 'star* wars (c++', aliases: ['***'] },
      { list: 'REAL_PERSON', normalizedTerm: 'John Doe?', aliases: [] },
    ]);
    await expect(subject.check('A quiet street in the rain')).resolves.toEqual({ ok: true });
    await expect(subject.check('A portrait of John Doe at night')).resolves.toMatchObject({
      rule: 'REAL_PERSON',
    });
  });

  it('blocks the stored terms and their aliases as whole words', async () => {
    const subject = service([{ list: 'REAL_PERSON', normalizedTerm: 'john doe', aliases: ['J. Doe'] }]);
    await expect(subject.check('A portrait of John Doe at night')).resolves.toMatchObject({
      ok: false,
      rule: 'REAL_PERSON',
    });
    await expect(subject.check('j doe walks')).resolves.toMatchObject({ ok: false, rule: 'REAL_PERSON' });
    await expect(subject.check('john doerr is fictional')).resolves.toEqual({ ok: true });
    // The negative prompt is screened too.
    await expect(subject.check('night street', 'john doe')).resolves.toMatchObject({
      ok: false,
      rule: 'REAL_PERSON',
    });
  });

  it('normalizes accents, case and punctuation', () => {
    expect(normalizeForSafety('  Ёлка — Café!  ')).toBe('елка cafe');
  });
});
