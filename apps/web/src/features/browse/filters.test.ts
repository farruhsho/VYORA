import { describe, expect, it } from 'vitest';
import { isPlain, readFilters } from './filters';

const from = (query: string) => {
  const params = new URLSearchParams(query);
  return readFilters((name) => params.get(name));
};

describe('readFilters', () => {
  it('reads what the address says', () => {
    expect(
      from('sort=new&audio=ru&subtitles=zh-Hans&status=completed&type=film&genre=mystery&all=1&page=3'),
    ).toEqual({
      sort: '-publishedAt',
      audio: 'ru',
      subtitles: 'zh-Hans',
      status: 'COMPLETED',
      contentType: 'FILM',
      genre: 'mystery',
      allLanguages: true,
      page: 3,
    });
  });

  it('leaves out what it does not know, so an old or broken link still shows a list', () => {
    const filters = from('sort=coins&audio=<script>&status=?&type=x&genre=../etc&all=yes&page=-2');
    expect(isPlain(filters)).toBe(true);
    expect(filters.page).toBe(1);
  });

  it('takes a page alone for the plain list, and any filter for a version of it', () => {
    expect(isPlain(from('page=2'))).toBe(true);
    expect(isPlain(from('audio=ru'))).toBe(false);
  });
});
