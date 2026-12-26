import type {
  AdminEpisodeDetail,
  AdminHomeRails,
  AdminPublicationReview,
  AdminSeriesDetail,
  AdminSeriesListItem,
  PermissionName,
} from '@platform/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { Categories, slugOf } from './Categories';
import { EpisodeDetail } from './EpisodeDetail';
import { PublishingQueue } from './PublishingQueue';
import { SeriesDetail } from './SeriesDetail';
import { SeriesList } from './SeriesList';

let search = new URLSearchParams();
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/series',
  useSearchParams: () => search,
  useRouter: () => ({ replace: () => undefined, push: () => undefined }),
}));

const SERIES = '0192f0c1-0000-7000-8000-0000000000d1';
const EPISODE = '0192f0c1-0000-7000-8000-0000000000e1';
const STAFF: PermissionName[] = [
  'content.edit',
  'content.publish',
  'content.unpublish',
  'content.taxonomy.edit',
  'content.preview',
];
const staff = () => person({ roles: ['content_admin'], permissions: STAFF });

const item: AdminSeriesListItem = {
  id: SERIES,
  slug: 'rang-pepel',
  contentType: 'SERIES',
  title: 'Ранг: Пепел',
  poster: null,
  status: 'PUBLISHED',
  nextPublishAt: null,
  episodeCount: 12,
  publishedEpisodeCount: 10,
  languages: ['ru', 'en'],
  accessTier: 'STANDARD',
  freeEpisodeCount: 3,
  coinPriceDefault: null,
  rating: 'AGE_16',
  origin: 'AI_PRODUCED',
  owner: null,
  updatedAt: '2026-12-18T08:00:00.000Z',
};
const detail: AdminSeriesDetail = {
  ...item,
  version: 4,
  originalLanguageCode: 'ru',
  completion: 'ONGOING',
  isAiGenerated: true,
  aiDisclosure: { aiVideo: true, aiAudio: true, aiTranslation: false, labelText: null },
  cover: null,
  genres: [{ id: '0192f0c1-0000-7000-8000-0000000000f1', slug: 'drama', name: 'Drama' }],
  seasons: [{ id: '0192f0c1-0000-7000-8000-0000000000f2', seasonNumber: 1, title: null, episodeCount: 12 }],
  translations: [
    {
      languageCode: 'ru',
      reviewState: 'PUBLISHED',
      isMachineTranslated: false,
      title: 'Ранг: Пепел',
      synopsis: 'Скрытый ранг.',
      tagline: null,
      reviewedBy: null,
      reviewedAt: null,
    },
  ],
  access: {
    accessTier: 'STANDARD',
    freeEpisodeCount: 3,
    coinPriceDefault: null,
    platformDefaultPrice: 30,
    coinUnlockEnabled: true,
    adUnlockEnabled: true,
    adUnlockScope: 'EPISODE',
    premiumEligible: true,
  },
  geo: { mode: 'ALL', countryCodes: [] } as unknown as AdminSeriesDetail['geo'],
  countryRatings: [],
  projectId: null,
  publishedAt: '2026-12-01T08:00:00.000Z',
  firstPublishedAt: '2026-12-01T08:00:00.000Z',
  createdAt: '2026-11-20T08:00:00.000Z',
};

beforeEach(() => {
  search = new URLSearchParams();
});

describe('content admin', () => {
  it('lists series with their state, episodes and languages, in Russian too', async () => {
    stubApi(({ route }) =>
      route.startsWith('GET /api/v1/admin/series')
        ? json({ items: [item], nextCursor: null })
        : apiError('NOT_FOUND', 404),
    );
    renderAs(staff(), <SeriesList />, 'ru');
    const table = await screen.findByRole('table');
    expect(table).toHaveTextContent('Ранг: Пепел');
    expect(table).toHaveTextContent('Опубликован');
    expect(table).toHaveTextContent('10 из 12');
    expect(table).toHaveTextContent('RU · EN');
    expect(table).toHaveTextContent('16+');
    // The phone gets cards with the same facts.
    expect(screen.getByTestId('app-series-card')).toHaveAttribute('href', `/admin/series/${SERIES}`);
  });

  it('unpublishes a series only with a reason for the audit log', async () => {
    const calls = stubApi(({ route }) => {
      if (route === `POST /api/v1/admin/series/${SERIES}/unpublish`) {
        return json({ ...detail, status: 'UNPUBLISHED' });
      }
      if (route === `GET /api/v1/admin/series/${SERIES}`) return json(detail);
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff(), <SeriesDetail seriesId={SERIES} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Unpublish' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Unpublish' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('textbox'), {
      target: { value: 'A rights question from the label' },
    });
    expect(calls.some(({ route }) => route.startsWith('POST'))).toBe(false);
    expect(screen.getByText('Access and price')).toBeInTheDocument();
    expect(screen.getByText('Drama')).toBeInTheDocument();
  });

  it('switches the Top 10 off and saves the rails with the version it read', async () => {
    search = new URLSearchParams('tab=rails');
    const rails: AdminHomeRails = {
      version: 7,
      rails: [
        { source: 'SYSTEM', key: 'CONTINUE_WATCHING', isEnabled: true, audience: 'ALL', countryCodes: [] },
        { source: 'SYSTEM', key: 'TOP_10', isEnabled: true, audience: 'ALL', countryCodes: [] },
      ],
    };
    const calls = stubApi(({ route }) => {
      if (route === 'GET /api/v1/admin/home-rails') return json(rails);
      if (route === 'PUT /api/v1/admin/home-rails') return json({ ...rails, version: 8 });
      if (route.startsWith('GET /api/v1/admin/genres')) return json({ items: [] });
      if (route.startsWith('GET /api/v1/admin/collections')) return json({ items: [], nextCursor: null });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff(), <Categories />);
    const list = await screen.findByTestId('app-home-rails');
    const top = within(list).getByText('Top 10').closest('li')!;
    fireEvent.click(within(top).getByRole('switch'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls.some(({ route }) => route === 'PUT /api/v1/admin/home-rails')).toBe(true),
    );
    const put = calls.find(({ route }) => route === 'PUT /api/v1/admin/home-rails')!;
    expect(put.body).toMatchObject({
      expectedVersion: 7,
      rails: [
        { key: 'CONTINUE_WATCHING', isEnabled: true },
        { key: 'TOP_10', isEnabled: false },
      ],
    });
  });

  it('does not let the producer of an episode publish it', async () => {
    search = new URLSearchParams(`review=${EPISODE}`);
    const review = {
      episode: {
        id: EPISODE,
        seriesId: SERIES,
        seriesTitle: 'Ранг: Пепел',
        seasonNumber: 1,
        episodeNumber: 3,
        title: 'Пепел',
        status: 'READY_FOR_REVIEW',
        qc: null,
      },
      media: { episodeId: EPISODE, videoAssets: [], audioTracks: [], subtitleTracks: [], files: [] },
      producer: null,
      contentHash: 'c'.repeat(64),
      gates: [],
      rightsChecklist: null,
      cost: null,
      blockers: [],
      selfApproval: 'FORBIDDEN',
    } as unknown as AdminPublicationReview;
    stubApi(({ route }) => {
      if (route === `GET /api/v1/admin/episodes/${EPISODE}/publication-review`) return json(review);
      if (route.startsWith('GET /api/v1/admin/publishing-queue'))
        return json({ items: [], nextCursor: null });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff(), <PublishingQueue />);
    const dialog = await screen.findByTestId('app-publication-review');
    await within(dialog).findByText('You produced this episode, so someone else has to approve it.');
    expect(within(dialog).getByRole('button', { name: 'Publish now' })).toBeDisabled();
  });

  it('leads a finished draft to the check, and rounds its length like the board (ru)', async () => {
    const episode: AdminEpisodeDetail = {
      id: EPISODE,
      seriesId: SERIES,
      seriesTitle: 'Ранг: Пепел',
      seasonNumber: 1,
      episodeNumber: 1,
      title: 'Пепел',
      kind: 'EPISODE',
      sequenceIndex: 1,
      status: 'DRAFT',
      // The board says 1:20 about this film.
      durationMs: 79_600,
      access: { effectiveAccess: 'FREE', effectivePrice: null } as AdminEpisodeDetail['access'],
      audioLanguages: ['ru'],
      subtitleLanguages: [],
      processing: 'READY',
      qcResult: null,
      publishAt: null,
      publishedAt: null,
      updatedAt: item.updatedAt,
      version: 1,
      originalLanguageCode: 'ru',
      origin: 'AI_PRODUCED',
      isAiGenerated: true,
      poster: null,
      translations: [],
      qc: null,
      creditsStartMs: null,
      ratingOverride: null,
      geo: null,
      rightsChecklistStatus: null,
      hasRightsRecord: false,
      unlockCount: 0,
      firstPublishedAt: null,
      unpublishedAt: null,
      removedAt: null,
      createdAt: item.updatedAt,
    };
    const server = (change: Partial<AdminEpisodeDetail>) =>
      stubApi(({ route }) =>
        route === `GET /api/v1/admin/episodes/${EPISODE}`
          ? json({ ...episode, ...change })
          : apiError('NOT_FOUND', 404),
      );
    const open = (change: Partial<AdminEpisodeDetail>) => {
      server(change);
      return renderAs(staff(), <EpisodeDetail episodeId={EPISODE} />, 'ru');
    };
    const view = open({});
    const submit = await screen.findByRole('button', { name: 'Отправить на проверку' });
    expect(submit).toHaveClass('bg-(--vy-button-primary-bg)');
    expect(screen.getByText('1:20')).toBeInTheDocument();
    view.unmount();
    // «К публикации» leads here while the video is still being prepared: the button turns yellow by itself.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const early = open({ processing: 'PROCESSING' });
    expect(await screen.findByRole('button', { name: 'Отправить на проверку' })).not.toHaveClass(
      'bg-(--vy-button-primary-bg)',
    );
    server({});
    await act(() => vi.advanceTimersByTimeAsync(5000));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Отправить на проверку' })).toHaveClass(
        'bg-(--vy-button-primary-bg)',
      ),
    );
    vi.useRealTimers();
    early.unmount();
    // Without a video the check would refuse it.
    open({ processing: null });
    expect(await screen.findByRole('button', { name: 'Отправить на проверку' })).not.toHaveClass(
      'bg-(--vy-button-primary-bg)',
    );
  });

  it('names the missing poster when publishing a series is refused', async () => {
    const draft = { ...detail, status: 'DRAFT' as const, publishedAt: null };
    stubApi(({ route }) => {
      if (route === `POST /api/v1/admin/series/${SERIES}/publish`)
        return apiError('VALIDATION_FAILED', 422, {
          details: [{ path: 'posterAssetId', message: 'A public title needs a poster', code: 'custom' }],
        });
      if (route === `GET /api/v1/admin/series/${SERIES}`) return json(draft);
      if (route.startsWith('GET /api/v1/admin/genres')) return json({ items: [] });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff(), <SeriesDetail seriesId={SERIES} />, 'ru');
    fireEvent.click(await screen.findByRole('button', { name: 'Опубликовать' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Опубликовать' }));
    expect(await screen.findByText(/не хватает постера/)).toBeInTheDocument();
  });

  it('offers no publish button for an archived series', async () => {
    stubApi(({ route }) =>
      route === `GET /api/v1/admin/series/${SERIES}`
        ? json({ ...detail, status: 'ARCHIVED' })
        : apiError('NOT_FOUND', 404),
    );
    renderAs(staff(), <SeriesDetail seriesId={SERIES} />);
    await screen.findByText('Access and price');
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Unpublish' })).toBeNull();
  });

  it('keeps the viewer AI label when an unrelated detail is saved', async () => {
    const labelled = {
      ...detail,
      aiDisclosure: {
        aiVideo: false,
        aiAudio: false,
        aiTranslation: false,
        labelText: 'Создано с помощью ИИ',
      },
    };
    const calls = stubApi(({ route }) => {
      if (route === `PATCH /api/v1/admin/series/${SERIES}`) return json(labelled);
      if (route === `GET /api/v1/admin/series/${SERIES}`) return json(labelled);
      if (route.startsWith('GET /api/v1/admin/genres')) return json({ items: [] });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff(), <SeriesDetail seriesId={SERIES} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some(({ route }) => route.startsWith('PATCH'))).toBe(true));
    expect(calls.find(({ route }) => route.startsWith('PATCH'))!.body).toMatchObject({
      aiDisclosure: { labelText: 'Создано с помощью ИИ' },
    });
  });

  it('explains blockers in Russian, never with the English server text', async () => {
    search = new URLSearchParams(`review=${EPISODE}`);
    const review = {
      episode: {
        id: EPISODE,
        seriesId: SERIES,
        seriesTitle: 'Ранг: Пепел',
        seasonNumber: 1,
        episodeNumber: 3,
        title: 'Пепел',
        status: 'READY_FOR_REVIEW',
        qc: null,
      },
      media: { episodeId: EPISODE, videoAssets: [], audioTracks: [], subtitleTracks: [], files: [] },
      producer: null,
      contentHash: 'c'.repeat(64),
      gates: [],
      rightsChecklist: null,
      cost: null,
      blockers: [
        { gate: 'G6_RIGHTS', message: 'The rights checklist is not submitted.' },
        { gate: 'G6_RIGHTS', message: 'The licence has expired' },
      ],
      selfApproval: 'NO',
    } as unknown as AdminPublicationReview;
    stubApi(({ route }) => {
      if (route === `GET /api/v1/admin/episodes/${EPISODE}/publication-review`) return json(review);
      if (route.startsWith('GET /api/v1/admin/publishing-queue'))
        return json({ items: [], nextCursor: null });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff(), <PublishingQueue />, 'ru');
    const dialog = await screen.findByTestId('app-publication-review');
    const lines = await within(dialog).findAllByText(/^Права: чек-лист прав/);
    expect(lines).toHaveLength(1);
    expect(dialog).not.toHaveTextContent('The rights checklist');
  });

  it('shows the stored English name of a genre and saves it under the same language', async () => {
    const genre = {
      id: '0192f0c1-0000-7000-8000-0000000000a9',
      slug: 'drama',
      isActive: true,
      sortOrder: 0,
      seriesCount: 0,
      names: [
        { languageCode: 'en-US', name: 'Drama' },
        { languageCode: 'kk', name: 'Драма (kk)' },
        { languageCode: 'ru', name: 'Драма' },
      ],
    };
    const calls = stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/admin/genres')) return json({ items: [genre], nextCursor: null });
      if (route === `PATCH /api/v1/admin/genres/${genre.id}`) return json(genre);
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff(), <Categories />, 'ru');
    fireEvent.click((await screen.findAllByRole('button', { name: /^Переименовать/ }))[0]!);
    const dialog = await screen.findByRole('dialog');
    const english = within(dialog).getByDisplayValue('Drama');
    fireEvent.change(english, { target: { value: 'Dramas' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить' }));
    const saved = () => calls.filter(({ route }) => route.startsWith('PATCH'));
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(saved()[0]!.body).toEqual({
      names: [
        { languageCode: 'ru', name: 'Драма' },
        { languageCode: 'en-US', name: 'Dramas' },
        { languageCode: 'kk', name: 'Драма (kk)' },
      ],
    });
  });

  it('turns a typed or Russian genre address into its final form only when done', () => {
    expect(slugOf('Sci-Fi ')).toBe('sci-fi');
    expect(slugOf('Боевик драма')).toBe('boevik-drama');
    expect(slugOf('sci-')).toBe('sci');
  });
});
