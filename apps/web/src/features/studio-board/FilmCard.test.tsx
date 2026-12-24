import type { RenderJob, Shot } from '@platform/contracts';
import { HEADERS } from '@platform/contracts/dist/common';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, type Call } from '../../../test/network';
import { actor } from '@/features/studio-actors/testing';
import {
  PROJECT_ID,
  STUDIO_PERMISSIONS,
  falOption,
  job,
  jobDetail,
  modelOptions,
  page,
  renderStudio,
  result,
  shot,
} from '@/features/video-studio/testing';
import { StudioHome } from '@/features/studio/StudioHome';
import { BoardPage } from './BoardPage';
import { EPISODE_ID, episode, filmJob, project, sceneSummary, script, stubStudio } from './testing';

const BASE = '/api/v1/studio';
const RENDERS = `GET ${BASE}/renders?`;
const CREATE = `POST ${BASE}/episodes/${EPISODE_ID}/renders`;
const MEDIA = `/api/v1/media/episodes/${EPISODE_ID}`;
const EDITOR = [...STUDIO_PERMISSIONS, 'content.edit' as const];
const READER = ['studio.project.read' as const];

const taken = (id: string, shotNumber: number, width = 720): Shot =>
  shot({
    id,
    shotNumber,
    status: 'SELECTED',
    durationMs: 5000,
    selectedTake: {
      result: {
        ...result({ id: `take-${id}`, isSelected: true }),
        asset: { ...result().asset!, id: `file-${id}`, width },
      },
      takeNo: 1,
      stage: null,
      modelId: null,
      modelKey: 'fal-ai.happywan@2026-12-07',
      actualCostMicrosUsd: 0,
      prompt: null,
      isSelected: true,
    },
  });
const BOTH = [taken('a', 1), taken('b', 2)];
const HALF = [taken('a', 1), shot({ id: 'b', shotNumber: 2 })];

interface World {
  film?: RenderJob | null;
  shots?: Shot[];
  own?: (call: Call) => Response | undefined;
}

/** A server whose film and shots a test can change. */
function world({ film = null, shots = BOTH, own }: World = {}) {
  const state = { film, shots };
  const calls = stubStudio((call) => {
    const answer = own?.(call);
    if (answer) return answer;
    const { route } = call;
    if (route === `GET ${BASE}/projects/${PROJECT_ID}`) return json(project());
    if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/episodes`)) return json(page([episode()]));
    if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/characters`)) return json({ items: [actor()] });
    if (route === `GET ${BASE}/episodes/${EPISODE_ID}/script`) return json(script());
    if (route === `GET ${BASE}/episodes/${EPISODE_ID}/scenes`)
      return json({ items: [sceneSummary({ shotCount: state.shots.length })] });
    if (route.startsWith(`GET ${BASE}/episodes/${EPISODE_ID}/shots`)) return json({ items: state.shots });
    if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([falOption()]));
    if (route.startsWith(RENDERS)) return json(page(state.film ? [state.film] : []));
    if (route === `GET ${MEDIA}`) return json({ videoAssets: [] });
    if (route.startsWith('POST /api/v1/media/assets/'))
      return json({ url: 'https://media.example.test/film', expiresAt: '2026-12-24T11:00:00.000Z' });
    return undefined;
  });
  return {
    state,
    calls,
    count: (route: string) => calls.filter((call) => call.route.startsWith(route)).length,
  };
}
const open = (permissions: typeof EDITOR = STUDIO_PERMISSIONS) =>
  renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru', permissions });
/** The card of the wide window. The one of the phone is the same. */
const card = async () => within(await screen.findByTestId('studio-wide')).findByTestId('film-card');
const says = async (phase: RegExp | string) =>
  waitFor(async () => expect(within(await card()).getByRole('status')).toHaveTextContent(phase));
const press = async (name: string | RegExp) =>
  fireEvent.click(await within(await card()).findByRole('button', { name }));
/** The yellow button of the board. */
const isMain = async (name: string | RegExp, is = true) => {
  const button = await within(await card()).findByRole('button', { name });
  if (is) expect(button).toHaveClass('bg-(--vy-button-primary-bg)');
  else expect(button).not.toHaveClass('bg-(--vy-button-primary-bg)');
};
const refusal = (currentState: string) => apiError('INVALID_STATE', 409, { details: { currentState } });

beforeEach(() => void vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue());
afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.history.pushState({}, '', '/');
});

describe('the card «Фильм»', () => {
  it('is not there before the first take, and joins what there is after it (ru)', async () => {
    const first = world({ shots: [shot({ id: 'a' })] });
    const view = open();
    await screen.findAllByTestId('board-shot-card');
    expect(screen.queryByTestId('film-card')).not.toBeInTheDocument();
    expect(first.count(RENDERS)).toBe(0);
    view.unmount();

    const { calls } = world({
      shots: HALF,
      own: ({ route }) =>
        route === CREATE ? json(filmJob({ status: 'QUEUED', outputs: [], progressPct: 0 }), 202) : undefined,
    });
    open();
    await says('Снято 1 из 2');
    // The next shot is the yellow button here, not the film.
    const join = within(await card()).getByRole('button', { name: 'Собрать что есть' });
    expect(join).not.toHaveClass('bg-(--vy-button-primary-bg)');
    expect(await card()).toHaveTextContent('Бесплатно · около 1 минуты');
    fireEvent.click(join);
    fireEvent.click(join);
    await says('В очереди');
    const created = calls.filter(({ route }) => route === CREATE);
    expect(created).toHaveLength(1);
    expect(created[0]!.body).toEqual({ kind: 'EPISODE_ASSEMBLY', quality: 'PREVIEW' });
    expect(created[0]!.headers.get(HEADERS.idempotencyKey)).toBeTruthy();
  });

  it('asks every 2 seconds while the film is on its way, and no more when it is ready (ru)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = world({ film: filmJob({ status: 'RUNNING', progressPct: 40, outputs: [] }) });
    open();
    await says('Собираем серию');
    expect(within(await card()).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    expect(within(await card()).queryByTestId('film-main')).not.toBeInTheDocument();
    const before = server.count(RENDERS);
    await act(() => vi.advanceTimersByTimeAsync(4100));
    expect(server.count(RENDERS)).toBeGreaterThanOrEqual(before + 2);

    server.state.film = filmJob();
    await act(() => vi.advanceTimersByTimeAsync(2100));
    await says('Готов · 1:12');
    const after = server.count(RENDERS);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(server.count(RENDERS)).toBe(after);
  });

  it('finds the first film that the server starts by itself after the last take (ru)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = world();
    open();
    await says('Всё снято');
    await act(() => vi.advanceTimersByTimeAsync(4100));
    server.state.film = filmJob({ status: 'QUEUED', outputs: [] });
    await act(() => vi.advanceTimersByTimeAsync(2100));
    await says('В очереди');
  });

  it('looks again when a take of the episode ends, and stops looking after half a minute (ru)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let status: 'RUNNING' | 'SUCCEEDED' = 'RUNNING';
    const server = world({
      shots: HALF,
      own: ({ route }) => {
        const own = job({ id: 'job-b', status, shotId: 'b' });
        if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([own]));
        return route === `GET /api/v1/ai/jobs/${own.id}` ? json(jobDetail(own, [])) : undefined;
      },
    });
    open();
    await says('Снято 1 из 2');
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(server.count(RENDERS)).toBe(1);
    status = 'SUCCEEDED';
    await act(() => vi.advanceTimersByTimeAsync(9000));
    expect(server.count(RENDERS)).toBeGreaterThan(2);
    await act(() => vi.advanceTimersByTimeAsync(40_000));
    const after = server.count(RENDERS);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(server.count(RENDERS)).toBe(after);
  });

  it('stops a film, and takes its end as the answer when it was ready first (ru)', async () => {
    const running = filmJob({ status: 'RUNNING', progressPct: 10, outputs: [] });
    let isLate = false;
    const server = world({
      film: running,
      own: ({ route }) => {
        if (route !== `POST ${BASE}/renders/film-1/cancel`) return undefined;
        if (isLate) {
          server.state.film = filmJob();
          return refusal('SUCCEEDED');
        }
        return json({ ...running, cancelRequestedAt: '2026-12-20T10:01:00.000Z' });
      },
    });
    const first = open();
    await press('Отменить');
    await says('Останавливаем…');
    expect(within(await card()).queryByRole('button', { name: 'Отменить' })).not.toBeInTheDocument();
    first.unmount();

    isLate = true;
    open();
    await press('Отменить');
    await says('Готов · 1:12');
    expect(within(await card()).queryByTestId('app-banner-danger')).not.toBeInTheDocument();
  });

  it('names what the film lacks (ru)', async () => {
    world({
      shots: HALF,
      film: filmJob(
        {},
        {
          canBeEpisodeVideo: false,
          width: 480,
          skippedShotIds: ['b'],
          missing: [
            { sceneNumber: 2, shotNumber: null },
            { sceneNumber: 4, shotNumber: 1 },
          ],
          notes: [{ code: 'QUIET', shotId: 'a' }],
        },
      ),
    });
    open(EDITOR);
    await says('Готов · 1:12');
    expect(await card()).toHaveTextContent('Нет сцены 2');
    expect(await card()).toHaveTextContent('Без шотов 1.2 и 4.1');
    // The film is not whole, so nothing is said about viewers, and it cannot be the video.
    expect(await card()).not.toHaveTextContent('Для зрителей');
    expect(within(await card()).queryByTestId('film-publish')).not.toBeInTheDocument();
    const notes = within(await card()).getByText('Тихо: шот 1.1');
    expect(notes).not.toBeVisible();
    // The yellow button leads to the first of them.
    expect(screen.getByRole('button', { name: 'Снять шот 1.2' })).toBeInTheDocument();
    expect(within(await card()).queryByTestId('film-open-shot')).not.toBeInTheDocument();
  });

  it('opens a shot that the film lacks while the next step is another one (ru)', async () => {
    world({
      shots: [
        shot({ id: 'c', shotNumber: 1 }),
        ...HALF.map((one) => ({ ...one, shotNumber: one.shotNumber + 1 })),
      ],
      film: filmJob({}, { canBeEpisodeVideo: false, skippedShotIds: ['b'] }),
    });
    open();
    await says('Готов · 1:12');
    expect(screen.getByRole('button', { name: 'Снять шот 1.1' })).toBeInTheDocument();
    expect(await card()).toHaveTextContent('Без шота 1.3');
    expect(
      within(screen.getByTestId('studio-narrow')).getByRole('link', { name: 'Открыть шот 1.3' }),
    ).toHaveAttribute('href', '/studio/generate?shot=b');
    await press('Открыть шот 1.3');
    expect(await screen.findByTestId('board-shot-panel')).toHaveTextContent('Шот 1.3');
  });

  it('offers to join again after another take was chosen, and still shows the old film (ru)', async () => {
    world({
      film: filmJob({}, { isOutdated: true, takes: [{ shotId: 'a', resultId: 'older-take' }] }),
    });
    open(EDITOR);
    await says('Готов · 1:12');
    expect(await card()).toHaveTextContent('Вы выбрали другие дубли');
    expect(within(await card()).getByRole('button', { name: 'Собрать заново' })).toHaveClass(
      'bg-(--vy-button-primary-bg)',
    );
    expect(within(await card()).getByRole('button', { name: 'Смотреть фильм' })).toBeInTheDocument();
    expect(within(await card()).queryByTestId('film-publish')).not.toBeInTheDocument();
  });

  it('joins again when the file is gone (ru)', async () => {
    world({ film: filmJob({ outputs: [] }) });
    open();
    await says('Файла этого фильма больше нет');
    expect(within(await card()).getByRole('button', { name: 'Собрать заново' })).toBeInTheDocument();
    expect(within(await card()).queryByTestId('studio-download')).not.toBeInTheDocument();
  });

  it('keeps the finished film in reach after a newer one was cancelled, also for somebody who only reads (ru)', async () => {
    const earlier = filmJob({ outputs: [{ assetId: 'earlier-file', role: 'episode-video' }] });
    const server = world({
      film: filmJob({ id: 'film-2', status: 'CANCELLED', outputs: [] }),
      own: ({ route }) => {
        if (route === `GET ${MEDIA}`)
          return json({ videoAssets: [{ id: 'video', status: 'READY', sourceAssetId: 'earlier-file' }] });
        return route.startsWith(RENDERS) && route.includes('status=SUCCEEDED')
          ? json(page([earlier]))
          : undefined;
      },
    });
    const view = open(EDITOR);
    // «Отменено» beside «Смотреть фильм» left open which film that is.
    await says('Прежний фильм · 1:12');
    expect(await within(await card()).findByText('Это видео серии')).toBeInTheDocument();
    await press('Смотреть фильм');
    expect(await screen.findByTestId('film-player')).toBeInTheDocument();
    await waitFor(() =>
      expect(server.calls.some(({ route }) => route.includes('/earlier-file/access-url'))).toBe(true),
    );
    expect(within(await card()).getByTestId('studio-download')).toBeInTheDocument();
    // It is joined again with the yellow button, and the old film is not offered as the video of the episode.
    await isMain('Собрать серию');
    expect(within(await card()).queryByTestId('film-publish')).not.toBeInTheDocument();
    view.unmount();

    open(READER);
    await says('Прежний фильм · 1:12');
    const buttons = within(await card()).getAllByRole('button');
    expect(buttons.map((one) => one.textContent)).toEqual(['Смотреть фильм', 'Скачать']);
  });

  it('asks for no earlier film while the newest one can be watched (ru)', async () => {
    const { calls } = world({ film: filmJob() });
    open();
    await says('Готов · 1:12');
    expect(calls.filter(({ route }) => route.includes('status=SUCCEEDED'))).toEqual([]);
  });

  it('counts for the time only the shots that go into the film (ru)', async () => {
    const minute = (one: Shot) => ({ ...one, durationMs: 60_000 });
    const empty = Array.from({ length: 5 }, (_, at) => shot({ id: `empty-${at}`, shotNumber: at + 2 }));
    world({ shots: [taken('a', 1), ...empty.map(minute)] });
    open();
    await says('Снято 1 из 6');
    expect(await card()).toHaveTextContent('Бесплатно · около 1 минуты');
  });

  it('says why it failed, opens the shot, and joins again when it cannot be repeated (ru)', async () => {
    world({
      film: filmJob({
        status: 'FAILED',
        outputs: [],
        errorCode: 'TAKE_NOT_READABLE',
        errorMessage: 'Shot 1.2 cannot be read',
      }),
      own: ({ route }) =>
        route === `POST ${BASE}/renders/film-1/retry` ? refusal('SHOTS_NOT_READY:1.1') : undefined,
    });
    open();
    await says('Шот 1.2 не открывается. Снимите его ещё раз.');
    // The same take would fail again, so the shot is the next step.
    await isMain('Открыть шот 1.2');
    await isMain('Повторить', false);
    await press('Повторить');
    expect(await within(await card()).findByText('Нет годного дубля: шот 1.1.')).toBeInTheDocument();
    await isMain('Открыть шот 1.1');
    await isMain('Собрать заново', false);
  });

  it('says that new shots have come, and names only what is still missing (ru)', async () => {
    const [a, b] = BOTH as [Shot, Shot];
    const before = filmJob(
      {},
      {
        isOutdated: true,
        canBeEpisodeVideo: false,
        skippedShotIds: ['b'],
        missing: [{ sceneNumber: 2, shotNumber: 1 }],
      },
    );
    world({ film: before });
    const view = open();
    await says('Готов · 1:12');
    expect(await card()).toHaveTextContent('Есть новые шоты');
    expect(await card()).not.toHaveTextContent('Вы выбрали другие дубли');
    expect(await card()).toHaveTextContent('Без шота 2.1');
    expect(within(await card()).queryByTestId('film-open-shot')).not.toBeInTheDocument();
    await isMain('Собрать заново');
    view.unmount();

    // Removed on purpose: nobody misses it.
    const approved = script();
    world({
      film: before,
      shots: [a, b],
      own: ({ route }) =>
        route === `GET ${BASE}/episodes/${EPISODE_ID}/script`
          ? json({ ...approved, current: { ...approved.current, removedFromBoard: ['2'] } })
          : undefined,
    });
    open();
    await says('Готов · 1:12');
    expect(await card()).not.toHaveTextContent('Без шота');
  });

  it('forgets a refusal once another take is chosen (ru)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Shot 1.1 is being shot once more, so the board asks for its shots every few seconds.
    const first: Shot = { ...taken('a', 1), status: 'GENERATING' };
    const server = world({
      shots: [first, taken('b', 2)],
      own: ({ route }) => (route === CREATE ? refusal('RIGHTS_DIFFER:1.2') : undefined),
    });
    open();
    await press('Собрать серию');
    await isMain('Открыть шот 1.2');
    server.state.shots = [first, { ...taken('b', 2), selectedTake: taken('other', 2).selectedTake }];
    await act(() => vi.advanceTimersByTimeAsync(4000));
    await isMain('Собрать серию');
    expect(within(await card()).queryByTestId('app-banner-danger')).not.toBeInTheDocument();
  });

  it('keeps the place of the keyboard when its button goes away (ru)', async () => {
    world({
      own: ({ route }) =>
        route === CREATE ? json(filmJob({ status: 'QUEUED', outputs: [], progressPct: 0 }), 202) : undefined,
    });
    open();
    const main = await within(await card()).findByRole('button', { name: 'Собрать серию' });
    main.focus();
    fireEvent.click(main);
    await says('В очереди');
    expect(within(await card()).getByRole('status')).toHaveFocus();
  });

  it('is large enough for a finger on a phone (ru)', async () => {
    world({ film: filmJob({}, { notes: [{ code: 'QUIET', shotId: 'a' }] }) });
    open(EDITOR);
    await says('Готов · 1:12');
    const narrow = within(await within(screen.getByTestId('studio-narrow')).findByTestId('film-card'));
    await narrow.findByRole('button', { name: 'Сделать видео серии' });
    // The small size of the computer is 44 px high on a phone.
    const small = narrow
      .getAllByRole('button')
      .filter((one) => /height-sm/.test(one.className) && !one.className.includes('max-md:min-h-('));
    expect(small).toEqual([]);
    expect(narrow.getByText('Подробнее').closest('summary')).toHaveClass('min-h-11');
  });

  it.each([
    ['NO_TAKES', 'Пока нет ни одного дубля.'],
    ['RIGHTS_DIFFER:1.2', 'Шот 1.2 нельзя взять в фильм: у видео другие права. Возьмите другой дубль.'],
    ['TOO_MANY_SHOTS:60', 'Слишком много шотов: можно до 60.'],
    ['FILM_TOO_LONG:10', 'Слишком длинно: можно до 10 минут.'],
    ['SANDBOX', 'Пробные клипы в серию не собираются.'],
    ['SOMETHING_NEW:7', 'Сейчас это недоступно.'],
  ])('has short words for a refusal: %s (ru)', async (state, words) => {
    world({ own: ({ route }) => (route === CREATE ? refusal(state) : undefined) });
    open();
    await press('Собрать серию');
    expect(await within(await card()).findByText(words)).toBeInTheDocument();
  });

  it('says that the state could not be loaded, and asks again (ru)', async () => {
    let isDown = true;
    world({
      film: filmJob(),
      own: ({ route }) => (isDown && route.startsWith(RENDERS) ? apiError('INTERNAL', 500) : undefined),
    });
    open();
    const wide = within(await screen.findByTestId('studio-wide'));
    const again = await wide.findByRole('button', { name: 'Повторить' });
    isDown = false;
    fireEvent.click(again);
    await says('Готов · 1:12');
  });

  it('shows the film to somebody who only reads, without a button that would be refused (ru)', async () => {
    const ready = world({ film: filmJob({}, { isOutdated: true }) });
    const view = open(READER);
    await says('Готов · 1:12');
    const buttons = within(await card()).getAllByRole('button');
    expect(buttons.map((one) => one.textContent)).toEqual(['Смотреть фильм', 'Скачать']);
    expect(ready.calls.some(({ route }) => route === `GET ${MEDIA}`)).toBe(false);
    view.unmount();

    world({ film: filmJob({ status: 'FAILED', outputs: [] }) });
    open(READER);
    await screen.findAllByTestId('board-shot-card');
    expect(screen.queryByTestId('film-card')).not.toBeInTheDocument();
  });
});

describe('«Снято 1 из 2»', () => {
  it.each([
    ['nobody has chosen its take', shot({ id: 'a', status: 'GENERATED' }), 'SUCCEEDED'],
    ['it is being shot once more', shot({ id: 'a', status: 'GENERATING' }), 'SUCCEEDED'],
  ] as const)('is one number on the path, in the card and at home: %s (ru)', async (_, first, status) => {
    const summary = job({ id: 'job-a', status, shotId: 'a' });
    world({
      shots: [first, shot({ id: 'b', shotNumber: 2 })],
      own: ({ route }) => {
        if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([summary]));
        if (route === `GET /api/v1/ai/jobs/${summary.id}`) return json(jobDetail(summary, []));
        return route.startsWith(`GET ${BASE}/projects?`) ? json(page([project()])) : undefined;
      },
    });
    const board = open();
    await says('Снято 1 из 2');
    await waitFor(() => expect(screen.getByTestId('path-shoot')).toHaveTextContent('Снято 1 из 2'));
    board.unmount();
    renderStudio(<StudioHome />, { segment: 'ru' });
    expect(await screen.findByText('Снято 1 из 2')).toBeInTheDocument();
  });
});

describe('the film itself', () => {
  it('opens with its sound and controls, and says no more that a computer is needed (ru)', async () => {
    const { calls } = world({ film: filmJob() });
    open();
    await press('Смотреть фильм');
    const player = await screen.findByTestId('film-player');
    await waitFor(() => expect(player.querySelector('video')).not.toBeNull());
    const video = player.querySelector('video')!;
    expect(video).toHaveAttribute('src', 'https://media.example.test/film');
    expect(video.controls).toBe(true);
    expect(video.muted).toBe(false);
    expect(calls.find(({ route }) => route.includes('/film-file/access-url'))!.body).toEqual({
      disposition: 'INLINE',
    });
    expect(screen.queryByText(/на экране компьютера/)).not.toBeInTheDocument();
    // A broken address is asked for again.
    fireEvent.error(video);
    expect(await within(player).findByText('Фильм не открылся')).toBeInTheDocument();
    fireEvent.click(within(player).getByRole('button', { name: 'Повторить' }));
    await waitFor(() => expect(player.querySelector('video')).not.toBeNull());
    fireEvent.click(within(player).getAllByRole('button', { name: 'Закрыть' })[0]!);
    await waitFor(() => expect(screen.queryByTestId('film-player')).not.toBeInTheDocument());
  });

  it('opens from the address, which the home page of the studio links to (ru)', async () => {
    window.history.pushState({}, '', '/?film=1');
    world({ film: filmJob() });
    open();
    expect(await screen.findByTestId('film-player')).toBeInTheDocument();
  });
});

describe('the step after watching', () => {
  const watch = async () => {
    await press('Смотреть фильм');
    const player = await screen.findByTestId('film-player');
    fireEvent.click(within(player).getAllByRole('button', { name: 'Закрыть' })[0]!);
    await waitFor(() => expect(screen.queryByTestId('film-player')).not.toBeInTheDocument());
  };
  const SMALL = filmJob({}, { width: 480, canBeEpisodeVideo: false });

  it('is the video of the episode for a film that viewers can get, also after a reload (ru)', async () => {
    world({ film: filmJob() });
    const first = open(EDITOR);
    await isMain('Смотреть фильм');
    await isMain('Сделать видео серии', false);
    await watch();
    await isMain('Сделать видео серии');
    await isMain('Смотреть фильм', false);
    first.unmount();
    const second = open(EDITOR);
    await isMain('Сделать видео серии');
    second.unmount();
    // Another film was not watched yet.
    world({ film: filmJob({ id: 'film-2', outputs: [{ assetId: 'newer-file', role: 'episode-video' }] }) });
    open(EDITOR);
    await isMain('Смотреть фильм');
  });

  it('is 720p for a small film: one button with the whole price, then shot after shot (ru)', async () => {
    const server = world({ film: SMALL, shots: [taken('a', 1, 480), taken('b', 2, 480)] });
    let view = open(EDITOR);
    // Two shots of 5 seconds for 0.05 $ a second. Nothing is bought here: the form of the shot has its own price.
    const name = /^Снять в 720p: 2 шота · ≈ 0,50\s\$$/;
    await isMain(name, false);
    expect(await card()).toHaveTextContent('Снято в 480p. Для зрителей нужно 720p');
    await watch();
    await isMain(name);
    await isMain('Смотреть фильм', false);
    await press(name);
    const panel = await screen.findByRole('dialog', { name: /^Шот 1\.1/ });
    expect(await within(panel).findByRole('radio', { name: '720p: для зрителей' })).toBeChecked();
    expect(server.calls.some(({ route }) => route.endsWith('/generate'))).toBe(false);
    view.unmount();

    // The first shot has its large take now: the rest is still the next step, the joining comes after it.
    server.state.film = { ...SMALL, film: { ...SMALL.film!, isOutdated: true } };
    server.state.shots = [taken('a', 1), taken('b', 2, 480)];
    view = open(EDITOR);
    await isMain(/^Снять в 720p: 1 шот · ≈ 0,25\s\$$/);
    await isMain('Собрать заново', false);
    server.state.shots = [taken('a', 1), taken('b', 2)];
    view.unmount();
    view = open(EDITOR);
    await isMain('Собрать заново');
    expect(screen.queryByTestId('film-reshoot')).not.toBeInTheDocument();
    expect(await card()).not.toHaveTextContent('Снято в 480p');
  });

  it('is the free joining after another small take, not the paid one (ru)', async () => {
    world({
      film: { ...SMALL, film: { ...SMALL.film!, isOutdated: true } },
      shots: [taken('a', 1, 480), taken('b', 2, 480)],
    });
    open(EDITOR);
    await isMain('Собрать заново');
    await isMain(/^Снять в 720p: 2 шота/, false);
  });

  it('has a link with the same quality on a phone (ru)', async () => {
    world({ film: SMALL, shots: [taken('a', 1, 480), taken('b', 2, 480)] });
    open(EDITOR);
    await card();
    const link = await within(await screen.findByTestId('studio-narrow')).findByTestId('film-reshoot');
    expect(link).toHaveAttribute('href', '/studio/generate?shot=a');
    fireEvent.click(link);
    expect(Object.entries({ ...localStorage }).find(([key]) => key.includes('quality'))?.[1]).toBe('720p');
  });

  it('names a small shot of a large film, with a way to it (ru)', async () => {
    world({ film: filmJob(), shots: [taken('a', 1, 480), taken('b', 2)] });
    const first = open(EDITOR);
    expect(await within(await card()).findByText('Шот 1.1 снят в 480p')).toBeInTheDocument();
    await watch();
    // The film can go to viewers as it is, so this is only an offer.
    await isMain('Сделать видео серии');
    await isMain(/^Снять в 720p: 1 шот · ≈ 0,25\s\$$/, false);
    first.unmount();

    // Who cannot shoot gets no price.
    open(READER);
    await says('Готов · 1:12');
    expect(await card()).toHaveTextContent('Шот 1.1 снят в 480p');
    expect(screen.queryByTestId('film-reshoot')).not.toBeInTheDocument();
  });
});

describe('«Сделать видео серии»', () => {
  const SOURCE = `PUT ${MEDIA}/source`;
  const video = (change: object = {}) => ({
    id: 'video',
    status: 'READY',
    sourceAssetId: 'older-file',
    isCurrent: true,
    ...change,
  });
  /** The media of the episode, which remembers the film that it was given. */
  function publishing(more: World & { videos?: object[] } = {}) {
    let videos = more.videos ?? [];
    return world({
      film: filmJob({}, { takes: [{ shotId: 'a', resultId: 'take-a' }] }),
      ...more,
      own: (call) => {
        const answer = more.own?.(call);
        if (answer) return answer;
        if (call.route === `GET ${MEDIA}`) return json({ videoAssets: videos });
        if (call.route === SOURCE) {
          videos = [video({ status: 'PENDING', sourceAssetId: (call.body as { assetId: string }).assetId })];
          return json(videos[0], 202);
        }
        return undefined;
      },
    });
  }

  it('gives an episode without a video its film at once, and then says so (ru)', async () => {
    const { calls } = publishing();
    open(EDITOR);
    await press('Сделать видео серии');
    expect(await within(await card()).findByText('Это видео серии')).toBeInTheDocument();
    expect(within(await card()).queryByTestId('film-publish')).not.toBeInTheDocument();
    const put = calls.filter(({ route }) => route === SOURCE);
    expect(put.map(({ body }) => body)).toEqual([{ assetId: 'film-file' }]);
    expect(put[0]!.headers.get(HEADERS.idempotencyKey)).toBeTruthy();
    expect(screen.queryByText(/опубликован/i)).not.toBeInTheDocument();
  });

  it('leads on to the page where the episode is published, with the yellow button (ru)', async () => {
    const own = { videos: [video({ sourceAssetId: 'film-file' })] };
    publishing(own);
    const first = open(EDITOR);
    const onward = within(await screen.findByTestId('studio-wide'));
    const link = await onward.findByRole('link', { name: 'К публикации' });
    expect(link).toHaveAttribute('href', `/admin/episodes/${EPISODE_ID}`);
    expect(link).toHaveClass('bg-(--vy-button-primary-bg)');
    await isMain('Смотреть фильм', false);
    first.unmount();

    // It is out already, or this person may not open that page: watching is the last step.
    publishing({
      ...own,
      own: ({ route }) =>
        route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/episodes`)
          ? json(page([episode({ status: 'PUBLISHED' })]))
          : undefined,
    });
    const second = open(EDITOR);
    expect(await within(await card()).findByText('Это видео серии')).toBeInTheDocument();
    await isMain('Смотреть фильм');
    expect(screen.queryByTestId('film-onward')).not.toBeInTheDocument();
    second.unmount();

    publishing(own);
    open();
    await says('Готов · 1:12');
    await isMain('Смотреть фильм');
    expect(screen.queryByTestId('film-onward')).not.toBeInTheDocument();
  });

  it('is still the video of the episode when the board has other takes, and another film can take its place (ru)', async () => {
    publishing({
      videos: [video({ sourceAssetId: 'film-file' })],
      film: filmJob({}, { isOutdated: true, takes: [{ shotId: 'a', resultId: 'older-take' }] }),
    });
    open(EDITOR);
    expect(await within(await card()).findByText('Это видео серии')).toBeInTheDocument();
    expect(await card()).toHaveTextContent('Вы выбрали другие дубли');
    await isMain('Собрать заново');
    expect(within(await card()).queryByTestId('film-publish')).not.toBeInTheDocument();
    // The new film is the next step, not the page of the old one.
    expect(screen.queryByTestId('film-onward')).not.toBeInTheDocument();
  });

  it('asks once before it replaces a video (ru)', async () => {
    const { count } = publishing({ videos: [video()] });
    open(EDITOR);
    await press('Сделать видео серии');
    expect(await screen.findByText('Заменить видео серии?')).toBeInTheDocument();
    expect(count(SOURCE)).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    await waitFor(() => expect(screen.queryByText('Заменить видео серии?')).not.toBeInTheDocument());
    expect(count(SOURCE)).toBe(0);
    await press('Сделать видео серии');
    fireEvent.click(await screen.findByRole('button', { name: 'Заменить' }));
    await waitFor(() => expect(count(SOURCE)).toBe(1));
  });

  it('replaces with the film of the question, not with a newer one (ru)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { state, calls } = publishing({ videos: [video()] });
    open(EDITOR);
    await press('Сделать видео серии');
    await screen.findByText('Заменить видео серии?');
    // Another tab joins the takes once more. The board hears of it with the next question to the server.
    state.film = filmJob({ id: 'film-2', outputs: [{ assetId: 'newer-file', role: 'episode-video' }] });
    fireEvent.click(await screen.findByRole('button', { name: 'Заменить' }));
    await waitFor(() => expect(calls.some(({ route }) => route === SOURCE)).toBe(true));
    expect(calls.find(({ route }) => route === SOURCE)!.body).toEqual({ assetId: 'film-file' });
  });

  const UNCHOSEN: World = {
    shots: [BOTH[0]!, shot({ id: 'b', shotNumber: 2, status: 'GENERATED' })],
    film: filmJob(
      {},
      {
        takes: [
          { shotId: 'a', resultId: 'take-a' },
          { shotId: 'b', resultId: 'take-b' },
        ],
      },
    ),
  };

  it('chooses the takes of the film first, after a yes (ru)', async () => {
    const { calls } = publishing({
      ...UNCHOSEN,
      own: ({ route }) => (route.endsWith('/select') ? json(taken('b', 2)) : undefined),
    });
    open(EDITOR);
    await press('Сделать видео серии');
    expect(await screen.findByText('Взять показанные дубли?')).toBeInTheDocument();
    expect(screen.getByText('Вы ещё не выбрали дубль: шот 1.2.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Взять' }));
    await waitFor(() => expect(calls.some(({ route }) => route === SOURCE)).toBe(true));
    const writes = calls.filter(({ route }) => route.endsWith('/select') || route === SOURCE);
    expect(writes.map(({ route }) => route)).toEqual([
      expect.stringMatching(/\/shots\/b\/.*take-b\/select$/),
      SOURCE,
    ]);
  });

  it('stops at a take that cannot be chosen, and names its shot (ru)', async () => {
    const { count } = publishing({
      ...UNCHOSEN,
      own: ({ route }) => (route.endsWith('/select') ? apiError('INTERNAL', 500) : undefined),
    });
    open(EDITOR);
    await press('Сделать видео серии');
    fireEvent.click(await screen.findByRole('button', { name: 'Взять' }));
    expect(await within(await card()).findByText(/^Шот 1\.2: /)).toBeInTheDocument();
    expect(count(SOURCE)).toBe(0);
  });

  it('is offered only with the right for it, and only for a film that viewers can get (ru)', async () => {
    publishing();
    const first = open();
    await says('Готов · 1:12');
    expect(within(await card()).queryByTestId('film-publish')).not.toBeInTheDocument();
    first.unmount();

    publishing({ film: filmJob({}, { width: 480, canBeEpisodeVideo: false }) });
    open(EDITOR);
    await says('Готов · 1:12');
    expect(await card()).toHaveTextContent('Снято в 480p. Для зрителей нужно 720p');
    expect(within(await card()).queryByTestId('film-publish')).not.toBeInTheDocument();
  });
});
