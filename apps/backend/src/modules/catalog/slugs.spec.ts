import { latinSlug, publicSlug, shortId, shortIdNumber, shortIdNumberOf } from './slugs';
import { pickName, pickText } from './texts';

const ID = '0193d2a4-7b1c-7def-8a12-3f9c5e7b21d4';

describe('slugs', () => {
  it('write a title in Latin letters', () => {
    expect(latinSlug('Рассвет над городом')).toBe('rassvet-nad-gorodom');
    expect(latinSlug('Кыргыз көчү')).toBe('kyrgyz-kochu');
    expect(latinSlug("  L'Été à Paris!  ")).toBe('l-ete-a-paris');
    expect(latinSlug('夜明け')).toBe('');
  });

  it('keep the letters of the title in the public address', () => {
    expect(publicSlug('Рассвет над городом', ID)).toBe(`рассвет-над-городом-${shortId(ID)}`);
    expect(publicSlug('!!!', ID)).toBe(shortId(ID));
    expect(publicSlug('a'.repeat(400), ID).length).toBeLessThanOrEqual(160);
  });

  it('find the title again whatever stands before the short id', () => {
    expect(shortId(ID)).toMatch(/^[0-9a-hjkmnp-tv-z]{6}$/);
    for (const slug of [publicSlug('Old title', ID), publicSlug('Новое имя', ID), shortId(ID)])
      expect(shortIdNumberOf(slug)).toBe(shortIdNumber(ID));
    expect(shortIdNumberOf('no id')).toBeNull();
  });
});

describe('texts', () => {
  const text = (languageCode: string, reviewState: 'DRAFT' | 'APPROVED') => ({
    languageCode,
    reviewState,
    isMachineTranslated: false,
  });
  const texts = [text('ru', 'DRAFT'), text('en-US', 'APPROVED'), text('ky', 'DRAFT'), text('de', 'APPROVED')];

  it('show a translation only after a person approved it', () => {
    expect(pickText(texts, 'ru', 'de')?.languageCode).toBe('de');
    expect(pickText(texts, 'ru', 'ky')?.languageCode).toBe('ru');
    expect(pickText(texts, 'ru', undefined)?.languageCode).toBe('ru');
  });

  it('accept another variant of the language', () => {
    expect(pickText(texts, 'ru', 'en-GB')?.languageCode).toBe('en-US');
    expect(pickName([{ languageCode: 'ru' }, { languageCode: 'en-US' }], 'hi')?.languageCode).toBe('en-US');
    expect(pickName([], 'hi')).toBeNull();
  });
});
