import { ShownEpisodes, decodeFeedCursor, encodeFeedCursor, markOf, type FeedCursor } from './feed-cursor';
import { FIRST_PAGE, arrange, type FeedTail, type RankedItem } from './rerank';

const item = (
  seriesId: string,
  sequence: number,
  score: number,
  rest: Partial<RankedItem> = {},
): RankedItem => ({
  seriesId,
  sequence,
  score,
  genreId: 'drama',
  quality: 0.5,
  isContinuation: false,
  isLocked: false,
  isNovel: false,
  ...rest,
});
const PLAIN = { tail: FIRST_PAGE, limit: 10, explorationEvery: Infinity, seed: 'seed', isVaried: true };
const names = (items: readonly { item: RankedItem }[]) =>
  items.map(({ item: { seriesId, sequence } }) => `${seriesId}e${sequence}`);

/** Many series of many genres, so that only the rule under test decides. */
const many = (count: number, rest: (index: number) => Partial<RankedItem> = () => ({})): RankedItem[] =>
  Array.from({ length: count }, (_, index) =>
    item(`S${String(index).padStart(3, '0')}`, 1, 1 - index / 1000, { genreId: `g${index}`, ...rest(index) }),
  );

describe('diversity (BR-906)', () => {
  it('gives exactly the order of TV-25', () => {
    const candidates = [
      item('S1', 1, 0.9),
      item('S1', 2, 0.8),
      item('S2', 1, 0.7),
      item('S1', 3, 0.6),
      item('S3', 1, 0.5),
      item('S4', 1, 0.4, { genreId: 'comedy' }),
    ];
    const { items, hasMore } = arrange(candidates, PLAIN);
    expect(names(items)).toEqual(['S1e1', 'S2e1', 'S1e2', 'S4e1', 'S3e1', 'S1e3']);
    expect(hasMore).toBe(false);
  });

  it('never puts a series twice in a row or three times in five, also across two pages', () => {
    const candidates = ['A', 'B', 'C', 'D', 'E'].flatMap((id, place) =>
      Array.from({ length: 6 }, (_, index) =>
        item(id, index + 1, 1 - place / 10 - index / 1000, { genreId: `genre ${id}` }),
      ),
    );
    const first = arrange(candidates, { ...PLAIN, limit: 10 });
    const shown = first.items.map(({ item: shownItem }) => shownItem);
    const tail: FeedTail = { shown: 10, recent: shown.slice(-4), lastLocked: 0 };
    const second = arrange(
      candidates.filter((candidate) => !shown.includes(candidate)),
      { ...PLAIN, tail },
    );
    const order = [...first.items, ...second.items].map(({ item: { seriesId } }) => seriesId);
    expect(order).toHaveLength(20);
    for (let start = 0; start < order.length; start++) {
      expect(order[start]).not.toBe(order[start + 1]);
      const window = order.slice(start, start + 5);
      for (const id of window) expect(window.filter((other) => other === id).length).toBeLessThanOrEqual(2);
    }
  });

  it('breaks equal scores by the id of the series and then by the episode', () => {
    const candidates = [item('S2', 1, 0.5, { genreId: 'b' }), item('S1', 2, 0.5), item('S1', 1, 0.5)];
    expect(names(arrange(candidates, PLAIN).items)).toEqual(['S1e1', 'S2e1', 'S1e2']);
    expect(names(arrange([...candidates].reverse(), PLAIN).items)).toEqual(['S1e1', 'S2e1', 'S1e2']);
  });

  it('keeps a plain ranking as it is', () => {
    const candidates = [item('S1', 1, 3), item('S1', 2, 2), item('S2', 1, 1)];
    expect(names(arrange(candidates, { ...PLAIN, isVaried: false }).items)).toEqual(['S1e1', 'S1e2', 'S2e1']);
  });
});

describe('injections', () => {
  it('opens a session with the best continuation, and only the session (BR-905)', () => {
    const candidates = many(5, (index) => ({ isContinuation: index === 2 || index === 4 }));
    expect(names(arrange(candidates, PLAIN).items)[0]).toBe('S002e1');
    const later = arrange(candidates, { ...PLAIN, tail: { ...FIRST_PAGE, shown: 10 } });
    expect(names(later.items)[0]).toBe('S000e1');
  });

  it('explores at positions 5, 15 and 25, and draws the same item for the same seed (BR-907)', () => {
    const candidates = many(100, (index) => ({ isNovel: index >= 60, quality: index / 100 }));
    const run = (seed: string) =>
      arrange(candidates, { ...PLAIN, limit: 30, explorationEvery: 10, seed }).items;
    const explored = run('a').filter(({ isExploration }) => isExploration);
    expect(explored.map(({ position }) => position)).toEqual([5, 15, 25]);
    for (const { item: picked } of explored) expect(picked.isNovel).toBe(true);
    expect(names(run('a'))).toEqual(names(run('a')));
    const others = ['b', 'c', 'd', 'e'].map((seed) => names(run(seed)).join());
    expect(new Set(others).size).toBeGreaterThan(1);
  });

  it('shows at most one locked card in ten items, also across pages (BR-912)', () => {
    const candidates = many(40, (index) => ({ isLocked: index < 10 }));
    const first = arrange(candidates, PLAIN);
    expect(first.items.filter(({ item: { isLocked } }) => isLocked)).toHaveLength(1);
    expect(first.items[0]!.item.isLocked).toBe(true);
    const left = candidates.filter(
      (candidate) => !first.items.some(({ item: shown }) => shown === candidate),
    );
    const second = arrange(left, { ...PLAIN, tail: { shown: 10, recent: [], lastLocked: 4 } });
    expect(second.items.find(({ item: { isLocked } }) => isLocked)?.position).toBe(14);
  });

  it('ends when only locked cards are left', () => {
    const { items, hasMore } = arrange(
      many(5, () => ({ isLocked: true })),
      PLAIN,
    );
    expect(items).toHaveLength(1);
    expect(hasMore).toBe(false);
  });
});

describe('the cursor', () => {
  const feedSessionId = '01890000-0000-7000-8000-00000000abcd';
  const episodeIds = (count: number, from = 0) =>
    Array.from({ length: count }, (_, index) => `episode ${from + index}`);
  const cursor: FeedCursor = {
    mode: 'FOR_YOU',
    feedSessionId,
    shown: 30,
    lastLocked: 12,
    recentSeries: ['a', 'b', 'c', 'd'].map(markOf),
    episodes: ShownEpisodes.none(feedSessionId).with(episodeIds(30)),
  };

  it('comes back as it was sent', () => {
    const back = decodeFeedCursor(encodeFeedCursor(cursor), 'FOR_YOU');
    expect({ ...back, episodes: back.episodes.encode() }).toEqual({
      ...cursor,
      episodes: cursor.episodes.encode(),
    });
    expect(episodeIds(30).every((id) => back.episodes.has(id))).toBe(true);
  });

  it('stays below the 512 characters of the contract and forgets nothing, however long somebody scrolls', () => {
    const ids = episodeIds(5000);
    const long = { ...cursor, shown: 5000, episodes: ShownEpisodes.none(feedSessionId).with(ids) };
    const value = encodeFeedCursor(long);
    expect(value.length).toBeLessThanOrEqual(512);
    const { episodes } = decodeFeedCursor(value, 'FOR_YOU');
    expect(ids.every((id) => episodes.has(id))).toBe(true);
  });

  it('rarely takes an episode for shown that was not', () => {
    const shown = ShownEpisodes.none(feedSessionId).with(episodeIds(300));
    const wrong = episodeIds(10_000, 300).filter((id) => shown.has(id)).length;
    expect(wrong / 10_000).toBeLessThan(0.03);
    // Another session takes other episodes for shown.
    const other = ShownEpisodes.none('01890000-0000-7000-8000-00000000ffff').with(episodeIds(300));
    const wrongThere = episodeIds(10_000, 300).filter((id) => other.has(id));
    expect(wrongThere).not.toEqual(episodeIds(10_000, 300).filter((id) => shown.has(id)));
  });

  it('is refused when it was changed or belongs to another feed', () => {
    const value = encodeFeedCursor(cursor);
    for (const [changed, mode] of [
      ['nonsense', 'FOR_YOU'],
      [value, 'TRENDING'],
      [value.slice(0, -1), 'FOR_YOU'],
    ] as const) {
      expect(() => decodeFeedCursor(changed, mode)).toThrow(
        expect.objectContaining({ code: 'VALIDATION_FAILED' }) as Error,
      );
    }
  });
});
