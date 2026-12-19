import type { AdminEpisodeDetail, AdminSeriesDetail, ContentRating } from '@platform/contracts';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { renderApp } from '../../../test/render';
import {
  useEpisodeDetail,
  useEpisodeEdit,
  useSeriesDetail,
  useSeriesEdit,
  VersionConflict,
} from './versioned';

const SERIES_ID = '0192f0c1-0000-7000-8000-000000000100';
const EPISODE_ID = '0192f0c1-0000-7000-8000-000000000200';

/** Only the fields these hooks read; the rest of the detail does not matter here. */
const series = (rating: ContentRating, version: number) =>
  ({ id: SERIES_ID, rating, version }) as AdminSeriesDetail;
const episode = (version: number) => ({ id: EPISODE_ID, version }) as AdminEpisodeDetail;

/** The smallest form that uses the hooks as the series form of the panel does. */
function SeriesForm() {
  const detail = useSeriesDetail(SERIES_ID);
  const edit = useSeriesEdit(SERIES_ID, detail.data);
  const [rating, setRating] = useState<ContentRating>('ALL');
  if (!detail.data) return null;
  return (
    <div>
      <p data-testid="loaded">{`${detail.data.rating} v${detail.data.version}`}</p>
      <input
        aria-label="Rating"
        value={rating}
        onChange={(event) => setRating(event.target.value as ContentRating)}
      />
      <button type="button" onClick={() => edit.save({ rating })}>
        Save
      </button>
      <VersionConflict edit={edit} />
    </div>
  );
}

function EpisodeForm() {
  const detail = useEpisodeDetail(EPISODE_ID);
  const edit = useEpisodeEdit(EPISODE_ID, detail.data);
  if (!detail.data) return null;
  return (
    <button type="button" onClick={() => edit.save({ isAiGenerated: true })}>
      Save episode
    </button>
  );
}

const patches = (calls: Call[]) => calls.filter(({ route }) => route.startsWith('PATCH'));
const gets = (calls: Call[]) => calls.filter(({ route }) => route.startsWith('GET'));

describe('editing a series or an episode with its version (K-011)', () => {
  it('sends the version it loaded, then the version of the saved answer', async () => {
    let current = series('ALL', 3);
    const calls = stubApi(({ route, body }) => {
      if (route.startsWith('GET') && route.endsWith(`/admin/series/${SERIES_ID}`)) return json(current);
      if (route.startsWith('PATCH')) {
        const { rating } = body as { rating: ContentRating };
        current = series(rating, current.version + 1);
        return json(current);
      }
      return apiError('NOT_FOUND', 404);
    });
    renderApp(<SeriesForm />);
    expect(await screen.findByTestId('loaded')).toHaveTextContent('ALL v3');
    fireEvent.change(screen.getByLabelText('Rating'), { target: { value: 'AGE_16' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByTestId('loaded')).toHaveTextContent('AGE_16 v4'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patches(calls)).toHaveLength(2));
    expect(patches(calls).map(({ body }) => body)).toEqual([
      { rating: 'AGE_16', expectedVersion: 3 },
      { rating: 'AGE_16', expectedVersion: 4 },
    ]);
    expect(screen.queryByTestId('app-version-conflict')).toBeNull();
  });

  it('says that somebody else saved meanwhile, and loads their version instead of overwriting it', async () => {
    // Another editor saved version 6 after this form loaded version 5.
    let stored = series('ALL', 5);
    const calls = stubApi(({ route, body }) => {
      if (route.startsWith('GET') && route.endsWith(`/admin/series/${SERIES_ID}`)) return json(stored);
      if (route.startsWith('PATCH')) {
        const { expectedVersion, rating } = body as { expectedVersion: number; rating: ContentRating };
        if (expectedVersion !== stored.version) {
          return apiError('VERSION_CONFLICT', 409, { details: { currentVersion: stored.version } });
        }
        stored = series(rating, stored.version + 1);
        return json(stored);
      }
      return apiError('NOT_FOUND', 404);
    });
    renderApp(<SeriesForm />);
    expect(await screen.findByTestId('loaded')).toHaveTextContent('ALL v5');
    stored = series('AGE_13', 6);

    fireEvent.change(screen.getByLabelText('Rating'), { target: { value: 'AGE_18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const conflict = await screen.findByTestId('app-version-conflict');
    expect(conflict).toHaveTextContent('Someone else changed this since you opened it.');
    // Nothing is sent again by itself.
    expect(patches(calls)).toHaveLength(1);

    fireEvent.click(screen.getByTestId('app-version-reload'));
    await waitFor(() => expect(screen.getByTestId('loaded')).toHaveTextContent('AGE_13 v6'));
    await waitFor(() => expect(screen.queryByTestId('app-version-conflict')).toBeNull());
    expect(gets(calls)).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByTestId('loaded')).toHaveTextContent('AGE_18 v7'));
    expect(patches(calls).map(({ body }) => (body as { expectedVersion: number }).expectedVersion)).toEqual([
      5, 6,
    ]);
  });

  it('sends the version of an episode too', async () => {
    const calls = stubApi(({ route }) => {
      if (route.startsWith('GET') && route.endsWith(`/admin/episodes/${EPISODE_ID}`)) return json(episode(2));
      if (route.startsWith('PATCH')) return json(episode(3));
      return apiError('NOT_FOUND', 404);
    });
    renderApp(<EpisodeForm />);
    fireEvent.click(await screen.findByRole('button', { name: 'Save episode' }));
    await waitFor(() => expect(patches(calls)).toHaveLength(1));
    expect(patches(calls)[0]!.route).toMatch(new RegExp(`/admin/episodes/${EPISODE_ID}$`));
    expect(patches(calls)[0]!.body).toEqual({ isAiGenerated: true, expectedVersion: 2 });
  });
});
