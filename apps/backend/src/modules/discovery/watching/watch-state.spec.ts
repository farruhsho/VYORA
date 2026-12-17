import type { EpisodeView } from '../../catalog/catalog.types';
import type { WatchedEpisode } from './watch-records';
import { resumeOf, type SeriesWatchState } from './watch-state.service';

const episodes = [1, 2, 3].map((number) => ({ id: `e${number}`, number, durationMs: 60_000 }) as EpisodeView);
const row = (episodeId: string, positionMs: number, completed = false): WatchedEpisode => ({
  seriesId: 's',
  episodeId,
  positionMs,
  durationMs: 60_000,
  completed,
  watchedAt: new Date(),
  isPutAway: false,
});
const state = (...rows: WatchedEpisode[]): SeriesWatchState => ({
  lastWatchedAt: new Date(),
  episodes: rows,
});

describe('where a series goes on', () => {
  it.each([
    ['nothing watched', undefined, { number: 1, positionMs: 0, reason: 'START' }, false],
    ['in the middle', state(row('e2', 20_000)), { number: 2, positionMs: 20_000, reason: 'CONTINUE' }, false],
    [
      'finished one',
      state(row('e1', 60_000, true)),
      { number: 2, positionMs: 0, reason: 'NEXT_EPISODE' },
      false,
    ],
    [
      'finished one and looked into the next before',
      state(row('e1', 60_000, true), row('e2', 5000)),
      { number: 2, positionMs: 5000, reason: 'NEXT_EPISODE' },
      false,
    ],
    [
      'finished the first after the second',
      state(row('e1', 60_000, true), row('e2', 60_000, true)),
      { number: 3, positionMs: 0, reason: 'NEXT_EPISODE' },
      false,
    ],
    ['saw the end', state(row('e3', 60_000, true)), { number: 1, positionMs: 0, reason: 'START' }, true],
    [
      'an episode that is gone',
      state(row('e9', 20_000)),
      { number: 1, positionMs: 0, reason: 'START' },
      false,
    ],
  ])('%s', (_name, watched, resume, isFinished) => {
    expect(resumeOf(watched, episodes)).toMatchObject({ resume, isFinished });
  });

  it('has nowhere to go without a published episode', () => {
    expect(resumeOf(undefined, [])).toBeNull();
  });
});
