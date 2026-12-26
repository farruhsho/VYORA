import type { RenderJob } from '@platform/contracts';
import type { CaptionLine } from '@platform/contracts/dist/captions';
import type { EpisodeCaptions } from '@platform/contracts/dist/captions-schema';
import { HEADERS } from '@platform/contracts/dist/common';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, type Call } from '../../../test/network';
import {
  PROJECT_ID,
  STUDIO_PERMISSIONS,
  falOption,
  modelOptions,
  page,
  renderStudio,
  result,
  shot,
} from '@/features/video-studio/testing';
import { BoardPage } from './BoardPage';
import { useCaptions, useSaveCaptions } from './useCaptions';
import { EPISODE_ID, episode, filmJob, project, sceneSummary, script, stubStudio } from './testing';

const BASE = '/api/v1/studio';
const LOAD = `GET ${BASE}/episodes/${EPISODE_ID}/captions`;
const SAVE = `PUT ${BASE}/episodes/${EPISODE_ID}/captions`;
const RENDER_ID = '0192f0c1-0000-7000-8000-00000000f11a';
const EDITOR = [...STUDIO_PERMISSIONS, 'content.edit' as const];
const READER = ['studio.project.read' as const];

const line = (
  shotId: string,
  said: string,
  atMs: number,
  change: Partial<CaptionLine> = {},
): CaptionLine => ({ shotId, said, text: said, atMs, isRemoved: false, ...change });
const captions = (change: Partial<EpisodeCaptions> = {}): EpisodeCaptions => ({
  episodeId: EPISODE_ID,
  state: 'SUGGESTED',
  reason: null,
  languageCode: 'ru',
  renderId: RENDER_ID,
  filmAssetId: 'film-file',
  shots: [
    { shotId: 'a', startMs: 0, endMs: 5000 },
    { shotId: 'b', startMs: 5000, endMs: 10_000 },
  ],
  lines: [line('a', 'Ты сказала им, что я утонул?', 80), line('a', 'Да.', 3000), line('b', 'Уходи.', 80)],
  maxReadingCps: 20,
  savedAt: null,
  fileAssetId: null,
  forViewers: null,
  ...change,
});
const saved = (change: Partial<EpisodeCaptions> = {}) =>
  captions({
    state: 'SAVED',
    savedAt: '2026-12-24T10:00:00.000Z',
    fileAssetId: 'srt-1',
    forViewers: 'WITH_EPISODE',
    ...change,
  });

type Own = (call: Call) => Response | Promise<Response> | undefined;

/** An episode with a finished film and these subtitles, which a test can change. */
function world(first: EpisodeCaptions | Response, own?: Own) {
  const state = { answer: first, film: filmJob() as RenderJob };
  const taken = shot({
    id: 'a',
    status: 'SELECTED',
    durationMs: 5000,
    selectedTake: {
      result: result({ id: 'take-a', isSelected: true }),
      takeNo: 1,
      stage: null,
      modelId: null,
      modelKey: 'fal-ai.happywan@2026-12-07',
      actualCostMicrosUsd: 0,
      prompt: null,
      isSelected: true,
    },
  });
  const calls = stubStudio(((call: Call) => {
    const answer = own?.(call);
    if (answer) return answer;
    const { route } = call;
    if (route === LOAD) return state.answer instanceof Response ? state.answer.clone() : json(state.answer);
    if (route === `GET ${BASE}/projects/${PROJECT_ID}`) return json(project());
    if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/episodes`)) return json(page([episode()]));
    if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/characters`)) return json({ items: [] });
    if (route === `GET ${BASE}/episodes/${EPISODE_ID}/script`) return json(script());
    if (route === `GET ${BASE}/episodes/${EPISODE_ID}/scenes`) return json({ items: [sceneSummary()] });
    if (route.startsWith(`GET ${BASE}/episodes/${EPISODE_ID}/shots`)) return json({ items: [taken] });
    if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([falOption()]));
    if (route.startsWith(`GET ${BASE}/renders?`)) return json(page([state.film]));
    if (route === `GET /api/v1/media/episodes/${EPISODE_ID}`) return json({ videoAssets: [] });
    if (route.startsWith('POST /api/v1/media/assets/'))
      return json({ url: 'https://media.example.test/film', expiresAt: '2026-12-24T11:00:00.000Z' });
    return undefined;
  }) as Parameters<typeof stubStudio>[0]);
  return {
    state,
    calls,
    loads: () => calls.filter(({ route }) => route === LOAD).length,
    saves: () => calls.filter(({ route }) => route === SAVE),
  };
}
const show = (permissions: typeof EDITOR = EDITOR) =>
  renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru', permissions });
/** The line in the card of the wide window. The one of the phone is the same. */
const row = async () => within(await screen.findByTestId('studio-wide')).findByTestId('captions-line');
const openDialog = async () => {
  fireEvent.click(within(await row()).getByTestId('captions-open'));
  return within(await screen.findByTestId('captions-dialog'));
};
type View = Awaited<ReturnType<typeof openDialog>>;
const items = (dialog: View) => within(dialog.getByRole('list', { name: 'Строки' })).getAllByRole('listitem');
const button = (dialog: View, name: string | RegExp) => dialog.getByRole('button', { name });
/** The film stands at this second, and the next picture is drawn. */
async function filmAt(dialog: View, second: number): Promise<HTMLVideoElement> {
  const video = await dialog.findByLabelText<HTMLVideoElement>('Фильм с субтитрами');
  video.currentTime = second;
  await act(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
  return video;
}

beforeEach(() => void vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue());
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  window.history.pushState({}, '', '/');
});

describe('the subtitles below the film', () => {
  it('asks to look at them once, with a button that is not the yellow one', async () => {
    world(captions());
    show();
    expect(await row()).toHaveTextContent('Субтитры готовы. Посмотрите их один раз.');
    const look = within(await row()).getByRole('button', { name: 'Посмотреть субтитры' });
    expect(look).not.toHaveClass('bg-(--vy-button-primary-bg)');
  });

  it.each([
    ['WITH_EPISODE', 'Зрители увидят их вместе с серией'],
    ['ON', 'Зрители могут их включить'],
    ['NOT_EPISODE_VIDEO', 'когда этот фильм станет видео серии'],
    ['NOT_RELEASED', 'Серия уже вышла'],
    ['FAILED', 'не подключились'],
    [null, 'Субтитры готовы.'],
  ] as const)('says when viewers get the saved ones: %s', async (forViewers, text) => {
    world(saved({ forViewers }));
    show();
    expect(await row()).toHaveTextContent(text);
  });

  it('gives the file of the saved ones', async () => {
    const { calls } = world(saved());
    show();
    fireEvent.click(within(await row()).getByRole('button', { name: 'Скачать субтитры' }));
    await waitFor(() =>
      expect(calls.some(({ route }) => route.startsWith('POST /api/v1/media/assets/srt-1/'))).toBe(true),
    );
  });

  it('is one sentence when nobody speaks, and nothing without a script or beside shots to come', async () => {
    world(captions({ state: 'NONE', reason: 'NO_WORDS', lines: [], shots: [] }));
    const view = show();
    expect(await row()).toHaveTextContent('В сценарии нет реплик');
    expect(within(await row()).queryByRole('button')).not.toBeInTheDocument();
    view.unmount();

    for (const reason of ['NO_SCRIPT', 'NOT_WHOLE'] as const) {
      const { loads } = world(captions({ state: 'NONE', reason, lines: [], shots: [] }));
      const other = show();
      await screen.findAllByTestId('film-card');
      await waitFor(() => expect(loads()).toBeGreaterThan(0));
      await act(async () => {});
      expect(screen.queryByTestId('captions-line')).not.toBeInTheDocument();
      other.unmount();
    }
  });

  it('is not there for somebody who only reads, and asks nothing', async () => {
    const { loads } = world(captions());
    show(READER as unknown as typeof EDITOR);
    await screen.findAllByTestId('film-card');
    expect(screen.queryByTestId('captions-line')).not.toBeInTheDocument();
    expect(loads()).toBe(0);
  });

  it('offers another try when they did not load', async () => {
    const { state } = world(apiError('NOT_FOUND', 404));
    show();
    await waitFor(async () => expect(await row()).toHaveTextContent('Субтитры не загрузились'));
    state.answer = captions();
    fireEvent.click(within(await row()).getByRole('button', { name: 'Повторить' }));
    await waitFor(async () => expect(await row()).toHaveTextContent('Посмотрите их один раз'));
  });

  it('are old after a new film: one button leads to the new lines, which keep his words', async () => {
    const { state, saves } = world(
      captions({
        state: 'OUTDATED',
        lines: [line('a', 'Ты сказала им, что я утонул?', 80, { text: 'Ты им сказала, что я утонул?' })],
      }),
      ({ route }) => {
        if (route !== SAVE) return undefined;
        state.answer = saved();
        return json(state.answer);
      },
    );
    show();
    expect(await row()).toHaveTextContent('Субтитры остались от прежнего фильма.');
    fireEvent.click(within(await row()).getByRole('button', { name: 'Сделать субтитры заново' }));
    const dialog = within(await screen.findByTestId('captions-dialog'));
    expect(items(dialog)[0]).toHaveTextContent('Ты им сказала, что я утонул?');
    fireEvent.click(button(dialog, 'Готово'));
    await waitFor(async () => expect(await row()).toHaveTextContent('вместе с серией'));
    expect(saves()).toHaveLength(1);
  });
});

describe('the window of the subtitles', () => {
  it('shows the line of the moment over the film and marks it in the list', async () => {
    world(captions());
    show();
    const dialog = await openDialog();
    expect(dialog.getByText(/Послушайте и поправьте/)).toBeInTheDocument();
    // Turning a phone hides this card and shows the other one. The window stays.
    expect(await row()).not.toContainElement(screen.getByTestId('captions-dialog'));
    expect(items(dialog).map((item) => item.textContent)).toEqual([
      '0:00Ты сказала им, что я утонул?',
      '0:03Да.',
      '0:05Уходи.',
    ]);

    await filmAt(dialog, 1);
    expect(dialog.getByTestId('captions-overlay')).toHaveTextContent('Ты сказала им, что я утонул?');
    expect(items(dialog).map((item) => item.getAttribute('aria-current'))).toEqual(['true', null, null]);
    await filmAt(dialog, 6);
    expect(dialog.getByTestId('captions-overlay')).toHaveTextContent('Уходи.');
    // Between two shots nothing stands on the picture.
    await filmAt(dialog, 5);
    expect(dialog.queryByTestId('captions-overlay')).not.toBeInTheDocument();
  });

  it('plays a line on a press, and saves words, place and removal with one «Готово»', async () => {
    let answer!: (response: Response) => void;
    const { saves } = world(captions(), ({ route }) =>
      route === SAVE ? new Promise<Response>((done) => (answer = done)) : undefined,
    );
    show();
    const dialog = await openDialog();
    const video = await filmAt(dialog, 0);
    fireEvent.click(button(dialog, /^Строка 0:03/));
    expect(video.currentTime).toBe(3);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();

    fireEvent.change(dialog.getByRole('textbox', { name: 'Слова' }), { target: { value: 'Да, сказала.' } });
    fireEvent.click(button(dialog, 'Позже'));
    expect(video.currentTime).toBe(3.5);
    expect(button(dialog, 'Строка 0:03,5: Да, сказала.')).toBeInTheDocument();
    fireEvent.click(button(dialog, 'Позже'));
    // A second has to be left before the cut.
    expect(button(dialog, 'Позже')).toBeDisabled();
    fireEvent.click(button(dialog, 'Раньше'));

    fireEvent.click(button(dialog, /^Строка 0:05/));
    fireEvent.click(button(dialog, 'Убрать'));
    expect(items(dialog)[2]).toHaveTextContent('Вернуть');

    const done = button(dialog, 'Готово');
    fireEvent.click(done);
    fireEvent.click(done);
    await waitFor(() => expect(saves()).toHaveLength(1));
    // It waits for the answer: a refusal has to find his corrections here.
    expect(dialog.queryByRole('button', { name: 'Закрыть' })).not.toBeInTheDocument();
    const [call] = saves();
    expect(call!.headers.get(HEADERS.idempotencyKey)).toBeTruthy();
    expect(call!.body).toEqual({
      renderId: RENDER_ID,
      savedAt: null,
      lines: [
        line('a', 'Ты сказала им, что я утонул?', 80),
        line('a', 'Да.', 3420, { text: 'Да, сказала.' }),
        line('b', 'Уходи.', 80, { isRemoved: true }),
      ],
    });
    await act(async () => answer(json(saved())));
    await waitFor(() => expect(screen.queryByTestId('captions-dialog')).not.toBeInTheDocument());
    expect(await row()).toHaveTextContent('вместе с серией');
  });

  it('marks what nobody can read in time, and wants at least one line', async () => {
    world(captions({ lines: [line('b', 'Да.', 80)] }));
    show();
    const dialog = await openDialog();
    fireEvent.click(button(dialog, /^Строка/));
    const words = dialog.getByRole('textbox', { name: 'Слова' });
    fireEvent.change(words, { target: { value: `${'слово '.repeat(20)}конец` } });
    expect(dialog.getByText(/Слишком (быстро|длинно)/)).toBeInTheDocument();
    fireEvent.change(words, { target: { value: 'Да.' } });
    expect(dialog.queryByText(/Слишком/)).not.toBeInTheDocument();
    fireEvent.click(button(dialog, 'Убрать'));
    expect(button(dialog, 'Готово')).toBeDisabled();
    expect(dialog.getByText('Оставьте хотя бы одну строку.')).toBeInTheDocument();
    fireEvent.click(button(dialog, 'Вернуть: Да.'));
    expect(button(dialog, 'Готово')).toBeEnabled();
  });

  it('closes at once without corrections, and asks before it throws any away', async () => {
    const { saves } = world(saved());
    show();
    let dialog = await openDialog();
    // Nothing is new, so nothing is sent.
    fireEvent.click(button(dialog, 'Готово'));
    await waitFor(() => expect(screen.queryByTestId('captions-dialog')).not.toBeInTheDocument());
    expect(saves()).toHaveLength(0);

    dialog = await openDialog();
    fireEvent.click(button(dialog, /^Строка 0:03/));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Слова' }), { target: { value: 'Нет.' } });
    fireEvent.click(button(dialog, 'Закрыть'));
    expect(await screen.findByText('Закрыть без сохранения?')).toBeVisible();
    expect(screen.getByTestId('captions-dialog')).toBeInTheDocument();
  });

  it.each(['FILM_CHANGED', 'LINES_CHANGED'])(
    'says in plain words that something is new on the server, and loads it: %s',
    async (currentState) => {
      const { state, loads, saves } = world(saved(), ({ route }) =>
        route === SAVE ? apiError('INVALID_STATE', 409, { details: { currentState } }) : undefined,
      );
      show();
      let dialog = await openDialog();
      const correct = (value: string) => {
        fireEvent.click(button(dialog, /^Строка 0:03/));
        fireEvent.change(dialog.getByRole('textbox', { name: 'Слова' }), { target: { value } });
      };
      correct('Нет.');
      const before = loads();
      const newer = saved({ savedAt: '2026-12-24T11:00:00.000Z', lines: [line('a', 'Да.', 3000)] });
      state.answer = newer;
      fireEvent.click(button(dialog, 'Готово'));
      expect(await dialog.findByText(/Закройте субтитры и откройте ещё раз/)).toBeInTheDocument();
      expect(saves()[0]!.body).toMatchObject({ savedAt: saved().savedAt });
      await waitFor(() => expect(loads()).toBeGreaterThan(before));
      expect(button(dialog, 'Готово')).toBeEnabled();

      // Opened again, it has the newer lines and their time.
      fireEvent.click(button(dialog, 'Закрыть'));
      fireEvent.click(await screen.findByRole('button', { name: 'Закрыть и не сохранять' }));
      await waitFor(() => expect(screen.queryByTestId('captions-dialog')).not.toBeInTheDocument());
      dialog = await openDialog();
      expect(items(dialog)).toHaveLength(1);
      correct('Нет.');
      fireEvent.click(button(dialog, 'Готово'));
      await waitFor(() => expect(saves()).toHaveLength(2));
      expect(saves()[1]!.body).toMatchObject({ savedAt: newer.savedAt });
    },
  );

  it('does not speak of another film when the server refuses for another reason', async () => {
    const { loads } = world(captions(), ({ route }) =>
      route === SAVE
        ? apiError('INVALID_STATE', 409, { details: { currentState: 'LINES_OUT_OF_PLACE' } })
        : undefined,
    );
    show();
    const dialog = await openDialog();
    const before = loads();
    fireEvent.click(button(dialog, 'Готово'));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Сейчас это действие недоступно');
    expect(dialog.queryByText(/откройте ещё раз/)).not.toBeInTheDocument();
    expect(loads()).toBe(before);
  });

  it('asks anew about an earlier film after a correction in another one', async () => {
    const { state, loads } = world(saved(), ({ route }) => (route === SAVE ? json(saved()) : undefined));
    function Films() {
      const [file, setFile] = useState('first');
      const { data } = useCaptions({ episodeId: EPISODE_ID, file, isEpisodeVideo: false, enabled: true });
      const { save } = useSaveCaptions(data ?? captions(), file, () => setFile('first'));
      return (
        <>
          <p data-testid="state">{data && `${file} ${data.state}`}</p>
          <button onClick={() => setFile('second')}>second</button>
          <button onClick={() => save(captions().lines)}>save</button>
        </>
      );
    }
    // As on the site: for half a minute nothing is asked again by itself.
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } });
    renderStudio(
      <QueryClientProvider client={client}>
        <Films />
      </QueryClientProvider>,
      { segment: 'ru', permissions: EDITOR },
    );
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('first SAVED'));
    fireEvent.click(screen.getByRole('button', { name: 'second' }));
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('second SAVED'));
    state.answer = captions({ state: 'OUTDATED' });
    fireEvent.click(screen.getByRole('button', { name: 'save' }));
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('first OUTDATED'));
    expect(loads()).toBe(3);
  });

  it('keeps the place of a line while its words are typed anew', async () => {
    const { saves } = world(
      captions({
        shots: [{ shotId: 'a', startMs: 0, endMs: 2000 }],
        lines: [line('a', 'Кто там?', 80), line('a', 'Открой.', 1000)],
      }),
      ({ route }) => (route === SAVE ? json(saved()) : undefined),
    );
    show();
    const dialog = await openDialog();
    const type = (value: string) =>
      fireEvent.change(dialog.getByRole('textbox', { name: 'Слова' }), { target: { value } });
    fireEvent.click(button(dialog, /^Строка 0:00/));
    type('');
    fireEvent.click(button(dialog, /^Строка 0:01/));
    // The empty line stands there still.
    expect(button(dialog, 'Раньше')).toBeDisabled();
    fireEvent.click(button(dialog, /^Строка 0:00/));
    type('Кто здесь?');
    fireEvent.click(button(dialog, 'Готово'));
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0]!.body).toMatchObject({
      lines: [
        { text: 'Кто здесь?', atMs: 80 },
        { text: 'Открой.', atMs: 1000 },
      ],
    });
  });
});
