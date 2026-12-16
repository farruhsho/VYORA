// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { LOCALES, localeFromSegment, localizePath, matchAcceptLanguage, splitLocale } from './locales';

const ru = localeFromSegment('ru')!;

describe('locales', () => {
  it('covers 15 languages, Arabic from right to left', () => {
    expect(new Set(LOCALES.map(({ code }) => code.split('-')[0])).size).toBe(15);
    expect(LOCALES.filter(({ dir }) => dir === 'rtl').map(({ code }) => code)).toEqual(['ar']);
  });
  it('splits and builds paths', () => {
    expect(splitLocale('/ru/discover')).toEqual({ locale: ru, path: '/discover' });
    expect(splitLocale('/ru')).toEqual({ locale: ru, path: '/' });
    expect(splitLocale('/russia')).toEqual({ locale: undefined, path: '/russia' });
    expect(localizePath('/discover', ru)).toBe('/ru/discover');
    expect(localizePath('/en/discover', ru)).toBe('/ru/discover');
    expect(localizePath('/', ru)).toBe('/ru');
    expect(localizePath('/admin/audit', ru)).toBe('/admin/audit');
  });
  it.each([
    ['ru-RU,ru;q=0.9,en;q=0.8', 'ru'],
    ['fr;q=0.2, es-MX;q=0.9', 'es'],
    ['zh-CN', 'zh-Hans'],
    ['uz', 'uz-Latn'],
    ['xx, *;q=0.1', undefined],
    ['en;q=0', undefined],
    [null, undefined],
  ])('reads Accept-Language %s as %s', (header, code) => {
    expect(matchAcceptLanguage(header)?.code).toBe(code);
  });
});
