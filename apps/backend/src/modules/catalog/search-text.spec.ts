import {
  MAX_FUZZY_TITLES,
  fold,
  fuzzyMatches,
  searchPhrase,
  startsAWord,
  typingErrors,
  wordsOf,
} from './search-text';

const TITLES = [
  { seriesId: 'rank', title: 'РАНГ: ПЕПЕЛ' },
  { seriesId: 'rank', title: 'RANK: ASH' },
  { seriesId: 'brand', title: 'Пепельная метка' },
  { seriesId: 'brand', title: 'The Ash Brand' },
  { seriesId: 'hall', title: 'Демо: Зал рангов' },
  { seriesId: 'exam', title: 'Ночной экзамен' },
  { seriesId: 'tree', title: 'Ёлка' },
];
const found = (text: string) => fuzzyMatches(text, TITLES).map(({ seriesId }) => seriesId);

describe('folding a search text', () => {
  it('ignores capital letters, «ё» and punctuation', () => {
    expect(fold('  ЁЛКА ')).toBe('елка');
    expect(wordsOf('РАНГ: ПЕПЕЛ — «Ёж»')).toEqual(['ранг', 'пепел', 'еж']);
    expect(searchPhrase('РАНГ:   пепел!')).toBe('ранг пепел');
    expect(searchPhrase('%_ ')).toBe('');
  });

  it('finds the beginning of a word', () => {
    expect(startsAWord('Демо: Зал рангов', 'ранг')).toBe(true);
    expect(startsAWord('Ёлка', 'елк')).toBe(true);
    expect(startsAWord('Ночной экзамен', 'замен')).toBe(false);
    expect(startsAWord('Ночной экзамен', '')).toBe(false);
  });
});

describe('typing errors', () => {
  it('counts a swap of neighbours, a missing letter, an extra key and a neighbouring key as one', () => {
    expect(typingErrors('ранг', 'ранг')).toBe(0);
    expect(typingErrors('рнаг', 'ранг')).toBe(1);
    expect(typingErrors('рнг', 'ранг')).toBe(1);
    expect(typingErrors('раанг', 'ранг')).toBe(1);
    expect(typingErrors('рпанг', 'ранг')).toBe(1);
    expect(typingErrors('ранш', 'ранг')).toBe(1);
    expect(typingErrors('crysral', 'crystal')).toBe(1);
  });

  it('counts letters that sound alike as one', () => {
    expect(typingErrors('ранк', 'ранг')).toBe(1);
    expect(typingErrors('наследнеца', 'наследница')).toBe(1);
  });

  it('does not take another real word for a typing error', () => {
    expect(typingErrors('печаль', 'печать')).toBeNull();
    expect(typingErrors('голод', 'голос')).toBeNull();
    expect(typingErrors('мелка', 'метка')).toBeNull();
    expect(typingErrors('брат', 'брак')).toBeNull();
    expect(typingErrors('брат', 'бра')).toBeNull();
    expect(typingErrors('кофеварка', 'ранг')).toBeNull();
  });
});

describe('titles with a typing error', () => {
  it.each([
    ['рнаг', 'ранг'],
    ['пепль', 'пепел'],
    ['ранк', 'ранг'],
    ['РНАГ ПЕПЛЕ', 'ранг пепел'],
  ])('"%s" finds РАНГ: ПЕПЕЛ first and suggests "%s"', (text, correction) => {
    const [first] = fuzzyMatches(text, TITLES);
    expect(first).toMatchObject({ seriesId: 'rank', correction });
  });

  it('puts a whole word before the beginning of a longer word', () => {
    expect(found('пепль')).toEqual(['rank', 'brand']);
    expect(found('рнаг')).toEqual(['rank', 'hall']);
  });

  it('finds a title in another language and folds «ё»', () => {
    expect(fuzzyMatches('rnak', TITLES)[0]).toMatchObject({ seriesId: 'rank', correction: 'rank' });
    expect(fuzzyMatches('елак', TITLES)[0]).toMatchObject({ seriesId: 'tree', correction: 'ёлка' });
  });

  it('does not match a word far from every title, or a short word with a mistake', () => {
    expect(found('кофеварка')).toEqual([]);
    expect(found('зебра')).toEqual([]);
    expect(found('зкл')).toEqual([]);
    expect(found('ранг кофеварка')).toEqual([]);
    expect(found('   ')).toEqual([]);
  });

  it('does not correct a right word into a title word one letter away', () => {
    const titles = [
      { seriesId: 'seal', title: 'Седьмая печать' },
      { seriesId: 'voice', title: 'Голос в тишине' },
      { seriesId: 'brand', title: 'Пепельная метка' },
      { seriesId: 'marriage', title: 'Брак по расчёту' },
      { seriesId: 'bracelet', title: 'Браслет' },
      { seriesId: 'any', title: 'Любой ценой' },
    ];
    for (const text of ['печаль', 'голод', 'мелка', 'брат', 'любовь'])
      expect(fuzzyMatches(text, titles)).toEqual([]);
    expect(fuzzyMatches('печтаь', titles)[0]).toMatchObject({ seriesId: 'seal', correction: 'печать' });
  });

  it('gives up on a long text, and compares a repeated word once', () => {
    expect(found('ранг пепел ранг пепел')).toEqual(['rank']);
    expect(found('ранг пепел метка зал ночной экзамен елка')).toEqual([]);
    expect(found(`ранг ${'а'.repeat(40)}`)).toEqual([]);
  });

  it('reads at most the cap of titles', () => {
    const many = Array.from({ length: MAX_FUZZY_TITLES + 1 }, (_, i) => ({
      seriesId: String(i),
      title: i === MAX_FUZZY_TITLES ? 'Ранг' : 'Другое',
    }));
    expect(fuzzyMatches('рнаг', many)).toEqual([]);
  });
});
