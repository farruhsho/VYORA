import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Actor } from '@/features/studio-actors/api';
import { AREN_ID, actor } from '@/features/studio-actors/testing';
import { EPISODE_ID, episode, project, sceneSummary, stubStudio } from '@/features/studio-board/testing';
import { PROJECT_ID, page, renderStudio, result, shot } from '@/features/video-studio/testing';
import { json } from '../../../test/network';
import { SeriesPath } from './SeriesPath';

const BASE = '/api/v1/studio';
const PAGE = `/studio/p/${PROJECT_ID}`;
const SECOND_ID = '0192f0c1-0000-7000-8000-0000000000e8';

interface World {
  actors?: Actor[];
  episodes?: ReturnType<typeof episode>[];
  scenes?: ReturnType<typeof sceneSummary>[];
  shots?: ReturnType<typeof shot>[];
  title?: string;
  current?: number | null;
}
function world({
  actors = [],
  episodes = [],
  scenes = [sceneSummary()],
  shots = [],
  title,
  current = null,
}: World = {}) {
  return stubStudio(({ route }) => {
    if (route === `GET ${BASE}/projects/${PROJECT_ID}`)
      return json(project({ currentEpisodeNumber: current, ...(title ? { title } : {}) }));
    if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/episodes`)) return json(page(episodes));
    if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/characters`)) return json(page(actors));
    if (/^GET \/api\/v1\/studio\/episodes\/.+\/scenes/.test(route)) return json({ items: scenes });
    if (/^GET \/api\/v1\/studio\/episodes\/.+\/shots/.test(route)) return json({ items: shots });
    return undefined;
  });
}
const step = (id: 'actors' | 'script' | 'shoot') => screen.getByTestId(`path-${id}`);
const taken = {
  result: result({ isSelected: true }),
  takeNo: 1,
  stage: null,
  modelId: null,
  modelKey: null,
  actualCostMicrosUsd: 0,
  prompt: null,
  isSelected: true,
};

describe('SeriesPath', () => {
  it('starts a new series with its actors, and offers the script at once: no step waits (ru)', async () => {
    world();
    renderStudio(<SeriesPath projectId={PROJECT_ID} />, { segment: 'ru' });
    const nav = await screen.findByRole('navigation', { name: 'Шаги сериала' });
    expect(within(nav).getAllByRole('listitem')).toHaveLength(3);
    await waitFor(() => expect(step('actors')).toHaveTextContent('1Актёры Пока нет'));
    expect(step('actors')).toHaveAttribute('href', `${PAGE}/actors`);
    expect(step('script')).toHaveTextContent('Нет сценария');
    expect(step('script')).toHaveAttribute('href', `${PAGE}?script=1`);
    // There is no episode to shoot yet.
    expect(step('shoot')).toHaveTextContent('Шотов пока нет');
    expect(step('shoot').tagName).toBe('DIV');
  });

  it('shows how far each step is, for the episode in work (ru)', async () => {
    world({
      actors: [actor(), actor({ id: AREN_ID, name: 'Арен' })],
      episodes: [episode(), episode({ id: SECOND_ID, episodeNumber: 2, scriptStatus: 'IN_REVIEW' })],
      // What is left of an earlier script does not count.
      scenes: [
        sceneSummary(),
        sceneSummary({ id: 'old', staleReasons: ['SCRIPT_VERSION_SUPERSEDED:1'], status: 'STALE' }),
      ],
      shots: [
        shot({ id: 'a', selectedTake: taken }),
        shot({ id: 'b' }),
        shot({ id: 'c' }),
        shot({ id: 'x', sceneId: 'old', selectedTake: taken }),
      ],
      current: 2,
    });
    renderStudio(<SeriesPath projectId={PROJECT_ID} current="actors" />, { segment: 'ru' });
    await waitFor(() => expect(screen.queryByText('…')).toBeNull());
    await waitFor(() => expect(step('shoot')).toHaveTextContent('Эпизод 2: Снято 1 из 3'));
    expect(step('actors')).toHaveTextContent('2 актёра');
    expect(step('actors')).toHaveAttribute('aria-current', 'step');
    expect(step('script')).toHaveTextContent('Эпизод 2: Ждёт утверждения');
    expect(step('script')).not.toHaveAttribute('aria-current');
    expect(step('script')).toHaveAttribute('href', `${PAGE}/episodes/${SECOND_ID}?script=1`);
    expect(step('shoot')).toHaveAttribute('href', `${PAGE}/episodes/${SECOND_ID}`);
  });

  it('on the board it speaks of the open episode without its number, and says when photos are missing (ru)', async () => {
    world({
      actors: [actor({ mainReferences: [] })],
      episodes: [episode(), episode({ id: SECOND_ID, episodeNumber: 2 })],
      current: 2,
    });
    renderStudio(<SeriesPath projectId={PROJECT_ID} episode={episode()} current="shoot" />, {
      segment: 'ru',
    });
    await waitFor(() => expect(step('actors')).toHaveTextContent('Не у всех есть фото'));
    expect(step('script')).toHaveTextContent('Утверждён');
    expect(step('script')).not.toHaveTextContent('Эпизод');
    expect(step('shoot')).toHaveAttribute('href', `${PAGE}/episodes/${EPISODE_ID}`);
  });

  it('is not shown for the project of the generator', async () => {
    const calls = world({ title: 'sandbox-0192f0c1' });
    renderStudio(<SeriesPath projectId={PROJECT_ID} />);
    await waitFor(() => expect(calls.length).toBeGreaterThan(2));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByTestId('series-path')).toBeNull();
  });
});
