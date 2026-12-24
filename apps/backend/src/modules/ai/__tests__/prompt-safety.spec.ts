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
