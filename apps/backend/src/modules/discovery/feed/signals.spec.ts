import { SETTINGS } from '@platform/contracts';
import { DAY, addMs } from '../../../kernel/util/time';
import {
  affinitySignal,
  freshnessSignal,
  languageSignal,
  meanCompletion,
  percentileRanks,
  qualitySignal,
  score,
  skipPenalty,
  topGenres,
  type Signals,
} from './signals';

const NONE: Signals = { cont: 0, aff: 0, qual: 0, lang: 0, pop: 0, fresh: 0, eng: 0, rewatch: 0 };
const ALL: Signals = { cont: 1, aff: 1, qual: 1, lang: 1, pop: 1, fresh: 1, eng: 1, rewatch: 1 };
const now = new Date('2026-12-17T10:00:00Z');

describe('the score (BR-903, BR-904)', () => {
  it('adds the weighted signals and multiplies the penalties', () => {
    const weights = SETTINGS['rec.weights'].default;
    expect(score(ALL, weights, [])).toBeCloseTo(1);
    expect(score({ ...NONE, cont: 1, lang: 0.5 }, weights, [])).toBeCloseTo(0.25 + 0.05);
    expect(score(ALL, weights, [0.5, 0.8])).toBeCloseTo(0.4);
  });

  it('halves a series that was swiped away once, and quarters it from the second time', () => {
    expect([0, 1, 2, 7].map(skipPenalty)).toEqual([1, 0.5, 0.25, 0.25]);
  });
});

describe('signals', () => {
  it('measures taste against the strongest genre and lowers refused genres', () => {
    const taste = affinitySignal(
      ['drama', 'comedy', 'action'],
      [
        { genreId: 'drama', watchSeconds: 540, adjustment: 0 },
        { genreId: 'comedy', watchSeconds: 240, adjustment: -0.1 },
      ],
    );
    expect(taste.get('drama')).toBe(1);
    expect(taste.get('comedy')).toBeCloseTo(300 / 600 - 0.1);
    expect(taste.get('action')).toBeCloseTo(0.1);
  });

  it('names the three most watched genres and nothing without watch time', () => {
    const watched = ['a', 'b', 'c', 'd'].map((genreId, index) => ({
      genreId,
      watchSeconds: index * 10,
      adjustment: 0,
    }));
    expect(topGenres(watched, 3)).toEqual(['d', 'c', 'b']);
    expect(topGenres([{ genreId: 'a', watchSeconds: 0, adjustment: -0.05 }], 3)).toEqual([]);
  });

  it('starts a new series at the platform mean', () => {
    const mean = meanCompletion([
      { starts: 100, completes: 60 },
      { starts: 100, completes: 40 },
    ]);
    expect(mean).toBe(0.5);
    expect(qualitySignal(0, 0, mean)).toBe(0.5);
    expect(qualitySignal(50, 50, mean)).toBe(0.75);
  });

  it('halves freshness every week', () => {
    expect(freshnessSignal(now, now)).toBe(1);
    expect(freshnessSignal(addMs(now, -7 * DAY), now)).toBeCloseTo(0.5);
    expect(freshnessSignal(addMs(now, DAY), now)).toBe(1);
  });

  it('prefers sound in the first language, then in another one, then subtitles', () => {
    expect(languageSignal(['ru', 'en-GB'], ['ru'], [])).toBe(1);
    expect(languageSignal(['ru', 'en-GB'], ['en-US'], [])).toBe(0.8);
    expect(languageSignal(['ru', 'en-GB'], ['hi'], ['ru'])).toBe(0.5);
    expect(languageSignal(['ru'], ['hi'], ['en-US'])).toBe(0);
  });

  it('ranks by the share of lower values, with one rank for equal ones', () => {
    expect([
      ...percentileRanks(
        new Map([
          ['a', 0],
          ['b', 5],
          ['c', 5],
          ['d', 9],
        ]),
      ).values(),
    ]).toEqual([0, 1 / 3, 1 / 3, 1]);
    expect([
      ...percentileRanks(
        new Map([
          ['a', 0],
          ['b', 0],
        ]),
      ).values(),
    ]).toEqual([0, 0]);
  });
});
