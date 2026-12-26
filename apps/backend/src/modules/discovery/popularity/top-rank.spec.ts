import type { SeriesView } from '../../catalog/catalog.types';
import { topPlacesOf, topRankOf } from './top-rank';

type Title = Pick<SeriesView, 'id' | 'genres'>;

const genre = (slug: string, name = slug) => ({ id: `g-${slug}`, slug, name });
const title = (id: string, ...slugs: string[]): Title => ({ id, genres: slugs.map((slug) => genre(slug)) });
/** In the order of popularity; the score is given per id, 0 when missing. */
const places = (titles: readonly Title[], scores: Record<string, number>) =>
  topPlacesOf(titles as SeriesView[], ({ id }) => scores[id] ?? 0);

describe('the place of a title in a Top-10', () => {
  const many = Array.from({ length: 14 }, (_, index) => title(`t${index + 1}`, index < 12 ? 'drama' : 'fantasy'));
  const scoreAll = Object.fromEntries(many.map(({ id }, index) => [id, 100 - index]));

  it('gives the overall place to the first ten, with «Топ-10» once ten titles are ranked', () => {
    const top = places(many, scoreAll);
    expect(topRankOf(top, many[0]!, 'ru')).toEqual({ position: 1, scope: 'all', scopeLabel: 'Топ-10' });
    expect(topRankOf(top, many[9]!, 'en-US')).toEqual({ position: 10, scope: 'all', scopeLabel: 'Top 10' });
  });

  it('gives a title outside the overall ten its place in its primary genre, named in the language of the request', () => {
    const top = places(many, scoreAll);
    // t11 and t12 are the 11th and 12th drama: no place. t13 and t14 are the 1st and 2nd fantasy.
    expect(topRankOf(top, many[10]!, 'ru')).toBeNull();
    expect(topRankOf(top, many[11]!, 'ru')).toBeNull();
    const fantasy = { id: 't13', genres: [genre('fantasy', 'Фэнтези')] };
    expect(topRankOf(top, fantasy, 'ru')).toEqual({ position: 1, scope: 'fantasy', scopeLabel: 'Фэнтези' });
    expect(topRankOf(top, many[13]!, 'en')).toEqual({ position: 2, scope: 'fantasy', scopeLabel: 'fantasy' });
  });

  it('counts a title in a genre when it has the genre at all, and uses only the primary genre for its own place', () => {
    const titles = [
      ...Array.from({ length: 10 }, (_, index) => title(`top${index}`, 'drama')),
      ...Array.from({ length: 10 }, (_, index) => title(`mixed${index}`, 'action', 'romance')),
      title('love', 'romance'),
      title('fight', 'action'),
    ];
    const scores = Object.fromEntries(titles.map(({ id }, index) => [id, 100 - index]));
    const top = places(titles, scores);
    // Ten action-and-romance titles stand before both: neither is in a Top-10.
    expect(topRankOf(top, titles[20]!, 'en')).toBeNull();
    expect(topRankOf(top, titles[21]!, 'en')).toBeNull();
    expect(topRankOf(top, titles[19]!, 'en')).toEqual({ position: 10, scope: 'action', scopeLabel: 'action' });
  });

  it('says «Топ недели» while fewer than ten titles are ranked, and never ranks a title with a score of 0', () => {
    const few = [title('a', 'drama'), title('b', 'drama'), title('c', 'drama')];
    const top = places(few, { a: 5, b: 1 });
    expect(top.rankedCount).toBe(2);
    expect(topRankOf(top, few[1]!, 'ru-RU')).toEqual({ position: 2, scope: 'all', scopeLabel: 'Топ недели' });
    expect(topRankOf(top, few[0]!, 'en')).toEqual({ position: 1, scope: 'all', scopeLabel: 'Top of the week' });
    expect(topRankOf(top, few[2]!, 'ru')).toBeNull();
  });

  it('has no places without a ranking or for a title without a genre outside the overall ten', () => {
    expect(topRankOf(places([], {}), title('a', 'drama'), 'en')).toBeNull();
    const titles = [...many, title('bare')];
    const top = places(titles, { ...scoreAll, bare: 1 });
    expect(topRankOf(top, titles[14]!, 'en')).toBeNull();
  });
});
