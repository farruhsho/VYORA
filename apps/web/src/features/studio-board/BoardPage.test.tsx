import { HEADERS } from '@platform/contracts/dist/common';
import { screenplayFromText } from '@platform/contracts/dist/script-text';
import type { Script, Shot } from '@platform/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, type Call } from '../../../test/network';
import {
  PROJECT_ID,
  SCENE_ID,
  SHOT_ID,
  STUDIO_PERMISSIONS,
  falOption,
  job,
  jobDetail,
  modelLine,
  modelOptions,
  option,
  page,
  paidEstimate,
  provider,
  renderStudio,
  result,
  shot,
} from '@/features/video-studio/testing';
import { actor } from '@/features/studio-actors/testing';
import { writeReject } from '@/features/video-studio/rejects';
import { BoardPage } from './BoardPage';
import {
  EPISODE_ID,
  SCENE_2_ID,
  episode,
  gate,
  project,
  scene,
  sceneSummary,
  script,
  scriptVersion,
  stubStudio,
} from './testing';

const BASE = '/api/v1/studio';

interface World {
  scenes?: ReturnType<typeof sceneSummary>[];
  shots?: Shot[];
  script?: ReturnType<typeof script>;
  extra?: (call: Call) => Response | undefined;
}

function world({ scenes = [], shots = [], script: own = script(), extra }: World = {}) {
  return stubStudio((call) => {
    const fromExtra = extra?.(call);
    if (fromExtra) return fromExtra;
    const { route } = call;
    if (route === `GET ${BASE}/projects/${PROJECT_ID}`) return json(project());
    if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/episodes`)) return json(page([episode()]));
    if (route === `GET ${BASE}/episodes/${EPISODE_ID}/script`) return json(own);
    if (route === `GET ${BASE}/episodes/${EPISODE_ID}/scenes`) return json({ items: scenes });
    if (route.startsWith(`GET ${BASE}/episodes/${EPISODE_ID}/shots`)) return json({ items: shots });
    if (route === `GET ${BASE}/scenes/${SCENE_ID}`)
      return json(scene({ ...scenes[0], gate: scenes[0]?.gate ?? gate() }));
    return undefined;
  });
}

const take = (takeNo: number) => ({
  result: result({ isSelected: true }),
  takeNo,
  stage: null,
  modelId: null,
  modelKey: 'wan22.ti2v5b',
  actualCostMicrosUsd: 0,
  prompt: null,
  isSelected: true,
});

/** HappyWan is the only one that makes takes. */
const happywan =
  (actors: unknown[] = [], own: World['extra'] = () => undefined) =>
  (call: Call) => {
    const answer = own(call);
    if (answer) return answer;
    if (call.route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([falOption()]));
    if (call.route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/characters`))
      return json({ items: actors });
    return undefined;
  };

afterEach(() => {
  window.history.pushState({}, '', '/');
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('BoardPage', () => {
  const noShots = () => script({ current: scriptVersion({ content: { scenes: [] } as never }) });

  it('shows the empty episode with «Добавить сцену» (ru)', async () => {
    world({ script: noShots() });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    expect(await screen.findByText('Сцен пока нет')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Добавить сцену' })).toBeInTheDocument();
    expect(screen.queryByTestId('script-approval')).not.toBeInTheDocument();
    // One card for a computer and for a phone, and nobody is sent to another screen.
    expect(screen.queryByTestId('studio-narrow')).not.toBeInTheDocument();
    expect(screen.queryByText(/на экране компьютера/)).not.toBeInTheDocument();
    expect(screen.getByTestId('path-actors')).toHaveAttribute('href', `/studio/p/${PROJECT_ID}/actors`);
    expect(screen.getByTestId('path-shoot')).toHaveAttribute('aria-current', 'step');
  });

  it('opens the script from the path of the series, and closes it again (ru)', async () => {
    window.history.pushState({}, '', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?script=1`);
    world({ script: noShots() });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    expect(await screen.findByTestId('script-text')).toBeInTheDocument();
    expect(screen.getByTestId('path-script')).toHaveAttribute(
      'href',
      `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?script=1`,
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Закрыть' })[0]!);
    await waitFor(() => expect(screen.queryByTestId('script-text')).not.toBeInTheDocument());
  });

  it('keeps the counts of the episode behind «Ещё», also for somebody who only reads (ru)', async () => {
    world({ scenes: [sceneSummary({ shotCount: 2 })], shots: [shot({ id: 'a' }), shot({ id: 'b' })] });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, {
      segment: 'ru',
      permissions: ['studio.project.read'],
    });
    const more = await screen.findByTestId('board-more');
    expect(screen.getByTestId('board-counts')).not.toBeVisible();
    fireEvent.click(more);
    expect(screen.getByTestId('board-counts')).toBeVisible();
    expect(screen.getByTestId('board-counts')).toHaveTextContent('Выбрано0/2');
    expect(screen.queryByTestId('board-add-scene')).not.toBeInTheDocument();
  });

  it('asks for the script first, with one card and its editor (ru)', async () => {
    world({ script: script({ approvedVersion: null, current: null }) });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const card = await screen.findByTestId('script-approval');
    expect(within(card).getByRole('heading', { name: 'Сначала сценарий' })).toBeInTheDocument();
    expect(screen.queryByText('Сцен пока нет')).not.toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Открыть сценарий' }));
    expect(await screen.findByTestId('script-text')).toBeInTheDocument();
  });

  it('warns when ComfyUI is not running (ru)', async () => {
    world({
      extra: ({ route }) => {
        if (route.startsWith('GET /api/v1/admin/ai/providers')) return json(page([provider()]));
        if (route === 'POST /api/v1/admin/ai/providers/p-local/test')
          return json({
            ok: false,
            checkedAt: '2026-12-20T10:00:00.000Z',
            latencyMs: null,
            errorClass: 'TRANSIENT',
            message: 'ComfyUI is not running (ECONNREFUSED)',
          });
        if (route.startsWith('GET /api/v1/admin/ai/models')) return json(page([]));
        return undefined;
      },
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, {
      segment: 'ru',
      permissions: [...STUDIO_PERMISSIONS, 'ai.registry.read', 'ai.registry.edit'],
    });
    expect(await screen.findByText('Локальная GPU не подключена: запустите ComfyUI')).toBeInTheDocument();
  });

  it('says nothing about ComfyUI while a paid seller is ready for this project (ru)', async () => {
    const calls = world({
      extra: ({ route }) => {
        if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([falOption()]));
        if (route.startsWith('GET /api/v1/admin/ai/providers')) return json(page([provider()]));
        if (route === 'POST /api/v1/admin/ai/providers/p-local/test')
          return json({
            ok: false,
            checkedAt: '2026-12-20T10:00:00.000Z',
            latencyMs: null,
            errorClass: 'TRANSIENT',
            message: 'ComfyUI is not running (ECONNREFUSED)',
          });
        if (route.startsWith('GET /api/v1/admin/ai/models')) return json(page([]));
        return undefined;
      },
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, {
      segment: 'ru',
      permissions: [...STUDIO_PERMISSIONS, 'ai.registry.read', 'ai.registry.edit'],
    });
    await waitFor(() => expect(calls.some(({ route }) => route.endsWith('/p-local/test'))).toBe(true));
    await screen.findByText(
      'Сценарий утверждён. Создайте из него сцены и шоты: это бесплатно, съёмка не начнётся.',
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByText(/запустите ComfyUI/)).toBeNull();
  });

  it('keeps the text and the model of a shot through its tabs, «Развернуть» and «Свернуть» (ru)', async () => {
    window.history.pushState({}, '', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?shot=${SHOT_ID}`);
    const summary = job({ status: 'SUCCEEDED', shotId: SHOT_ID });
    world({
      scenes: [sceneSummary({ shotCount: 1 })],
      shots: [shot()],
      extra: ({ route }) => {
        if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([option(), falOption()]));
        if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([summary]));
        if (route === `GET /api/v1/ai/jobs/${summary.id}`)
          return json(jobDetail(summary, [result({ jobId: summary.id })], { prompt: 'The earlier take.' }));
        return undefined;
      },
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const panel = await screen.findByTestId('board-shot-panel');
    const prompt = () => screen.getByTestId('studio-prompt') as HTMLTextAreaElement;
    fireEvent.click(modelLine());
    const paid = await screen.findByTestId('studio-model-group-cloud');
    fireEvent.click(within(paid).getAllByTestId('studio-model-option')[0]!);
    await screen.findByTestId('studio-cloud-pictures');
    fireEvent.change(prompt(), { target: { value: 'My own words.' } });

    fireEvent.click(within(panel).getByRole('tab', { name: 'Детали' }));
    fireEvent.click(within(panel).getByRole('tab', { name: 'Съёмка' }));
    expect(prompt().value).toBe('My own words.');

    fireEvent.click(within(panel).getByRole('button', { name: 'Развернуть' }));
    await screen.findByTestId('board-shot-expanded');
    expect(prompt().value).toBe('My own words.');
    expect(modelLine()).toHaveTextContent('HappyWan');

    // «Повторить настройки» of a take works in the side sheet too, and later words win over it.
    fireEvent.click(screen.getByRole('button', { name: 'Свернуть' }));
    const again = await screen.findByTestId('board-shot-panel');
    fireEvent.click(within(again).getByRole('tab', { name: 'Дубли' }));
    const repeat = await within(again).findByRole('button', { name: 'Повторить настройки' });
    await waitFor(() => expect(repeat).toBeEnabled());
    fireEvent.click(repeat);
    await waitFor(() => expect(prompt().value).toContain('The earlier take.'));
    fireEvent.change(prompt(), { target: { value: 'Words after the repeat.' } });
    fireEvent.click(within(again).getByRole('button', { name: 'Развернуть' }));
    await screen.findByTestId('board-shot-expanded');
    expect(prompt().value).toBe('Words after the repeat.');
    fireEvent.click(screen.getByRole('button', { name: 'Свернуть' }));
    await screen.findByTestId('board-shot-panel');
    expect(prompt().value).toBe('Words after the repeat.');
  });

  it('shows a foreign GPU lock from a waiting job (ru)', async () => {
    world({
      extra: ({ route }) =>
        route.startsWith('GET /api/v1/ai/jobs')
          ? json(page([job({ status: 'QUEUED', errorMessage: 'GPU занята: vyora-lab pid 7' })]))
          : undefined,
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    expect(
      await screen.findByText('GPU занята: vyora-lab pid 7. Задания ждут в очереди'),
    ).toBeInTheDocument();
  });

  it('maps shot statuses onto the cards, and is red only where takes wait for a choice (ru)', async () => {
    const shots = [
      shot({ id: 'a', shotNumber: 1, status: 'DRAFT' }),
      shot({ id: 'b', shotNumber: 2, status: 'SELECTED', selectedTake: take(2) }),
      shot({ id: 'c', shotNumber: 3, status: 'STALE' }),
      shot({ id: 'd', shotNumber: 4, activeJob: job({ status: 'UNKNOWN_NEEDS_RECONCILE' }) }),
      shot({ id: 'e', shotNumber: 5, status: 'GENERATED' }),
    ];
    world({ scenes: [sceneSummary({ shotCount: 5 })], shots });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const cards = await screen.findAllByTestId('board-shot-card');
    expect(cards.map((card) => within(card).getByTestId('board-shot-status').textContent)).toEqual([
      'Черновик',
      'Выбран дубль 2',
      'Устарел',
      'Статус неизвестен',
      expect.stringContaining('Дубл'),
    ]);
    expect(cards.map((card) => card.hasAttribute('data-gap'))).toEqual([false, false, false, false, true]);
    expect(screen.getAllByText('⚠ нет выбранного дубля')).toHaveLength(1);
    // Four shots by their plan, and one by its chosen take.
    expect(screen.getByText(/13,0 с из 5,0/)).toBeInTheDocument();
    expect(screen.getByText(/Длинно: нужно 4–6 с/)).toBeInTheDocument();
  });

  it('does not lead to choosing a take that was marked as bad (ru)', async () => {
    const made = job({ status: 'SUCCEEDED', shotId: SHOT_ID });
    const bad = result({ jobId: made.id });
    world({
      scenes: [sceneSummary({ shotCount: 2 })],
      shots: [shot({ status: 'GENERATED' }), shot({ id: 'next', shotNumber: 3 })],
      extra: ({ route }) => {
        if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([made]));
        if (route === `GET /api/v1/ai/jobs/${made.id}`) return json(jobDetail(made, [bad]));
        return undefined;
      },
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    // The board of a phone has its own.
    const next = () => screen.getAllByTestId('board-next')[0];
    await waitFor(() => expect(next()).toHaveTextContent('Выбрать дубль: шот 1.2'));
    act(() => writeReject(bad.id, { tags: ['newPerson'], note: '', at: '2026-12-24T10:00:00.000Z' }));
    await waitFor(() => expect(next()).toHaveTextContent('Переснять шот 1.2'));
    act(() => writeReject(bad.id, null));
  });

  it('opens the shot panel from ?shot= and shows its tabs (ru)', async () => {
    window.history.pushState({}, '', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?shot=${SHOT_ID}`);
    world({ scenes: [sceneSummary({ shotCount: 1 })], shots: [shot()] });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const panel = await screen.findByTestId('board-shot-panel');
    expect(within(panel).getByText('Шот 1.2')).toBeInTheDocument();
    for (const name of ['Съёмка', 'Дубли', 'Детали']) {
      expect(within(panel).getByRole('tab', { name })).toBeInTheDocument();
    }
    expect(within(panel).getByRole('button', { name: 'Развернуть' })).toBeInTheDocument();
    expect(within(panel).getByTestId('studio-prompt')).toBeInTheDocument();
  });

  it('«Авто-шоты» creates 2 shots of 2.5 s for each scene without shots', async () => {
    const calls = world({
      scenes: [
        sceneSummary({ id: SCENE_ID, sceneNumber: 1, shotCount: 0 }),
        sceneSummary({ id: SCENE_2_ID, sceneNumber: 2, shotCount: 0 }),
        sceneSummary({ id: '0192f0c1-0000-7000-8000-0000000000c3', sceneNumber: 3, shotCount: 2 }),
      ],
      extra: ({ route }) =>
        /^POST \/api\/v1\/studio\/scenes\/.+\/shots$/.test(route) ? json(shot(), 201) : undefined,
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const more = await screen.findByRole('button', { name: 'Ещё' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Авто-шоты (2 на сцену)' }));
    const dialog = await screen.findByTestId('board-auto-shots');
    expect(dialog).toHaveTextContent('Без шотов: 2 сцены');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Создать 4 шота' }));
    await waitFor(() => expect(screen.getByText('Создано 4 шота')).toBeInTheDocument());
    const creates = calls.filter(({ route }) => route.startsWith('POST /api/v1/studio/scenes/'));
    expect(creates.map(({ route }) => route)).toEqual([
      `POST ${BASE}/scenes/${SCENE_ID}/shots`,
      `POST ${BASE}/scenes/${SCENE_ID}/shots`,
      `POST ${BASE}/scenes/${SCENE_2_ID}/shots`,
      `POST ${BASE}/scenes/${SCENE_2_ID}/shots`,
    ]);
    expect(creates.every(({ body }) => JSON.stringify(body) === JSON.stringify({ durationMs: 2500 }))).toBe(
      true,
    );
  });

  const fromScript = (text: string) =>
    script({ current: scriptVersion({ content: screenplayFromText(text, (n) => `Сцена ${n}`) }) });
  const POOL =
    'ИНТ. БАССЕЙН — НОЧЬ\nВода стоит.\n\nШОТ 01 · 5 с · крупный · Рука\nКапля падает.\nПРОМПТ: A wet hand.\n\nШОТ 02 · 7 с · Без промпта';

  /** The yellow button of the board. It waits for the list of models, because the settings of the shots depend on it. */
  const create = async () => {
    const button = () => screen.getAllByRole('button', { name: 'Создать шоты из сценария' })[0]!;
    await waitFor(() => expect(button()).toBeEnabled());
    fireEvent.click(button());
    return screen.findByTestId('script-approval');
  };

  it('makes the scenes and shots of the approved script in one press, with prompts and no job (ru)', async () => {
    const calls = world({
      script: fromScript(POOL),
      extra: ({ route }) => {
        if (route === `POST ${BASE}/episodes/${EPISODE_ID}/scenes`) return json(scene(), 201);
        if (route === `POST ${BASE}/scenes/${SCENE_ID}/shots`) return json(shot(), 201);
        if (route === `PUT ${BASE}/shots/${SHOT_ID}/prompt`) return json(shot());
        return undefined;
      },
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    await screen.findByText(/это бесплатно, съёмка не начнётся/);
    await create();
    await waitFor(() => expect(screen.getByText('Готово: 2 шота на доске')).toBeInTheDocument());
    const writes = calls.filter(({ route }) => /^(POST|PUT) /.test(route) && route.includes('/studio/'));
    expect(writes.map(({ route, body }) => [route, body])).toEqual([
      [
        `POST ${BASE}/episodes/${EPISODE_ID}/scenes`,
        {
          sceneNumber: 1,
          heading: 'БАССЕЙН — НОЧЬ',
          visualStyle: 'Вода стоит.',
          durationTargetMs: 12_000,
        },
      ],
      [
        `POST ${BASE}/scenes/${SCENE_ID}/shots`,
        {
          shotNumber: 1,
          durationMs: 5000,
          description: '01 · Рука\nКапля падает.',
          framing: 'CLOSE_UP',
        },
      ],
      [`PUT ${BASE}/shots/${SHOT_ID}/prompt`, { prompt: 'A wet hand.' }],
      [
        `POST ${BASE}/scenes/${SCENE_ID}/shots`,
        { shotNumber: 2, durationMs: 7000, description: '02 · Без промпта', framing: null },
      ],
    ]);
    expect(calls.some(({ route }) => route.includes('/generate') || route.includes('/ai/jobs:'))).toBe(false);
  });

  /** Every create answers; `own` answers first. */
  const making =
    (own: World['extra'] = () => undefined) =>
    (call: Call) => {
      const answer = own(call);
      if (answer) return answer;
      if (call.route === `POST ${BASE}/episodes/${EPISODE_ID}/scenes`) return json(scene(), 201);
      if (call.route === `POST ${BASE}/scenes/${SCENE_ID}/shots`) {
        const { shotNumber } = call.body as { shotNumber: number };
        return json(shot({ id: `shot-${shotNumber}`, shotNumber }), 201);
      }
      if (/^(PUT|PATCH) .+\/shots\//.test(call.route)) return json(shot());
      return undefined;
    };
  it('starts the shots with the settings of HappyWan when it is offered', async () => {
    const calls = world({
      script: fromScript(POOL),
      extra: making(({ route }) =>
        route.startsWith('GET /api/v1/ai/models') ? json(modelOptions([falOption()])) : undefined,
      ),
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    await create();
    await waitFor(() => expect(calls.some(({ route }) => route.endsWith('/prompt'))).toBe(true));
    expect(calls.find(({ route }) => route.endsWith('/prompt'))!.body).toEqual({
      prompt: 'A wet hand.',
      settings: { aspectRatio: '9:16', resolution: '480p', durationSec: 5, fps: 24, nativeAudio: true },
    });
  });

  it('names the shot at which making the board stopped, and goes on with the same button (ru)', async () => {
    let failing = true;
    const calls = world({
      script: fromScript(POOL),
      extra: making(({ route }) =>
        failing && route === `PUT ${BASE}/shots/shot-1/prompt` ? apiError('INVALID_STATE', 409) : undefined,
      ),
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const card = await create();
    expect(within(card).getByRole('heading', { name: 'Сценарий утверждён' })).toBeInTheDocument();
    expect(await within(card).findByText(/Шот 1\.1:/)).toBeInTheDocument();
    // While the card asks, nothing else on the board is the next step.
    expect(screen.queryByRole('button', { name: 'Создать шоты из сценария' })).not.toBeInTheDocument();
    failing = false;
    fireEvent.click(within(card).getByRole('button', { name: 'Продолжить' }));
    await waitFor(() => expect(screen.queryByTestId('script-approval')).not.toBeInTheDocument());
    // The script was approved long ago: that is not asked for again.
    expect(calls.some(({ route }) => route.endsWith('/gate-decisions'))).toBe(false);
  });

  it('goes on after a prompt that is not allowed, and does not offer that shot again (ru)', async () => {
    const shots: Shot[] = [];
    const calls = world({
      script: fromScript(POOL),
      extra: making((call) => {
        const { route } = call;
        if (route === `GET ${BASE}/episodes/${EPISODE_ID}/scenes` && shots.length > 0)
          return json({ items: [sceneSummary({ heading: 'БАССЕЙН — НОЧЬ', shotCount: 2 })] });
        if (route.startsWith(`GET ${BASE}/episodes/${EPISODE_ID}/shots`)) return json({ items: [...shots] });
        if (route === `POST ${BASE}/scenes/${SCENE_ID}/shots`) {
          const { shotNumber, description } = call.body as { shotNumber: number; description: string };
          const made = shot({ id: `shot-${shotNumber}`, shotNumber, description, prompt: null });
          shots.push(made);
          return json(made, 201);
        }
        if (route !== `PUT ${BASE}/shots/shot-1/prompt`) return undefined;
        shots[0] = { ...shots[0]!, promptState: 'BLOCKED' };
        return apiError('PROMPT_BLOCKED', 422, { details: { rule: 'REAL_PERSON' } });
      }),
    });
    const first = renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, {
      segment: 'ru',
    });
    const card = await create();
    expect(await within(card).findByText('Этот текст снимать нельзя: шот 1.1')).toBeInTheDocument();
    const posts = calls.filter(({ route }) => route === `POST ${BASE}/scenes/${SCENE_ID}/shots`);
    expect(posts.map(({ body }) => (body as { shotNumber: number }).shotNumber)).toEqual([1, 2]);
    fireEvent.click(within(card).getByRole('button', { name: 'Понятно' }));
    expect(await screen.findByRole('button', { name: 'Снять шот 1.1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Создать шоты из сценария' })).not.toBeInTheDocument();
    first.unmount();
    // Nor after the page was loaded again.
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    expect(await screen.findByRole('button', { name: 'Снять шот 1.1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Создать шоты из сценария' })).not.toBeInTheDocument();
  });

  it('lets a person delete a shot of the script for good, and bring it back (ru)', async () => {
    const own = fromScript(POOL);
    let removed: string[] = [];
    let shots = [
      shot({ id: 'a', shotNumber: 1, prompt: 'A hand.', status: 'SELECTED', selectedTake: take(1) }),
      shot({ id: 'b', shotNumber: 2, description: '02 · Без промпта' }),
    ];
    const calls = world({
      extra: happywan([actor()], ({ route, body }) => {
        if (route === `GET ${BASE}/episodes/${EPISODE_ID}/script`)
          return json({ ...own, current: { ...own.current, removedFromBoard: removed } });
        if (route === `GET ${BASE}/episodes/${EPISODE_ID}/scenes`)
          return json({ items: [sceneSummary({ heading: 'БАССЕЙН — НОЧЬ', shotCount: shots.length })] });
        if (route.startsWith(`GET ${BASE}/episodes/${EPISODE_ID}/shots`)) return json({ items: shots });
        if (route === `DELETE ${BASE}/shots/b`) {
          removed = ['1.2'];
          shots = shots.slice(0, 1);
          return new Response(null, { status: 204 });
        }
        if (route === `POST ${BASE}/scenes/${SCENE_ID}/shots`) {
          const { shotNumber, description } = body as { shotNumber: number; description: string };
          removed = [];
          const made = shot({ id: 'c', shotNumber, description });
          shots = [...shots, made];
          return json(made, 201);
        }
        return undefined;
      }),
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const cards = await screen.findAllByTestId('board-shot-card');
    expect(cards).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Действия шота 1.2' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Удалить' }));
    const question = await screen.findByRole('dialog', { name: 'Удалить шот 1.2?' });
    expect(question).toHaveTextContent('Вернуть шот можно в «Ещё».');
    fireEvent.click(within(question).getByRole('button', { name: 'Удалить' }));

    // The board goes on to the film, and does not ask for the shot again.
    await waitFor(() => expect(screen.getAllByTestId('board-shot-card')).toHaveLength(1));
    const film = within(await screen.findByTestId('studio-wide')).getByTestId('film-main');
    await waitFor(() => expect(film).toHaveClass('bg-(--vy-button-primary-bg)'));
    expect(screen.queryByRole('button', { name: 'Создать шоты из сценария' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('board-more'));
    const back = screen.getByRole('button', { name: 'Вернуть удалённые шоты' });
    await waitFor(() => expect(back).toBeEnabled());
    fireEvent.click(back);
    await waitFor(() => expect(screen.getAllByTestId('board-shot-card')).toHaveLength(2));
    const post = calls.find(({ route }) => route === `POST ${BASE}/scenes/${SCENE_ID}/shots`)!;
    expect(post.body).toMatchObject({ shotNumber: 2 });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Вернуть удалённые шоты' })).not.toBeInTheDocument(),
    );
  });

  it('has a next step for scenes without shots, on a phone too (ru)', async () => {
    world({
      script: noShots(),
      scenes: [sceneSummary({ heading: 'Моя сцена', shotCount: 0 })],
      extra: happywan([actor()]),
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const add = await screen.findAllByRole('button', { name: 'Добавить шоты' });
    expect(add).toHaveLength(2);
    for (const button of add) expect(button).toHaveClass('bg-(--vy-button-primary-bg)');
    fireEvent.click(
      within(screen.getByTestId('studio-narrow')).getByRole('button', { name: 'Добавить шоты' }),
    );
    expect(await screen.findByTestId('board-auto-shots')).toBeInTheDocument();
  });

  it('shows no board before the script is known, and asks for it again (ru)', async () => {
    window.history.pushState({}, '', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?shot=${SHOT_ID}`);
    let isDown = true;
    world({
      scenes: [sceneSummary({ shotCount: 1 })],
      shots: [shot()],
      extra: ({ route }) =>
        isDown && route === `GET ${BASE}/episodes/${EPISODE_ID}/script`
          ? apiError('INTERNAL', 500)
          : undefined,
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const again = await screen.findByRole('button', { name: 'Попробовать ещё раз' });
    expect(screen.queryByRole('button', { name: /^Снять шот/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('board-shot-panel')).not.toBeInTheDocument();
    isDown = false;
    fireEvent.click(again);
    expect(await screen.findByTestId('board-shot-panel')).toBeInTheDocument();
  });

  it('creates the missing shots from above the scenes, on a phone too, also behind a scene of a person (ru)', async () => {
    const board = {
      script: fromScript(POOL),
      scenes: [
        sceneSummary({ heading: 'БАССЕЙН — НОЧЬ', shotCount: 1 }),
        sceneSummary({ id: SCENE_2_ID, sceneNumber: 7, heading: 'Моя сцена' }),
      ],
      shots: [shot({ shotNumber: 1, description: '01 · Рука', prompt: 'A wet hand.' })],
    };
    const calls = world({ ...board, extra: making() });
    const first = renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, {
      segment: 'ru',
    });
    for (const part of ['studio-wide', 'studio-narrow']) {
      const next = await within(await screen.findByTestId(part)).findByTestId('board-next');
      const button = within(next).getByRole('button', { name: 'Создать шоты из сценария' });
      expect(button).toHaveClass('bg-(--vy-button-primary-bg)');
    }
    // Nobody is led to pay while a shot is missing.
    expect(screen.queryByRole('button', { name: /^Снять шот/ })).not.toBeInTheDocument();
    await create();
    await waitFor(() => expect(calls.some(({ route }) => route.startsWith('POST '))).toBe(true));
    const posts = calls.filter(({ route }) => route.startsWith(`POST ${BASE}`));
    expect(posts.map(({ route, body }) => [route, (body as { shotNumber: number }).shotNumber])).toEqual([
      [`POST ${BASE}/scenes/${SCENE_ID}/shots`, 2],
    ]);
    first.unmount();

    // Somebody who only reads has no such button.
    world(board);
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, {
      segment: 'ru',
      permissions: ['studio.project.read'],
    });
    await screen.findAllByTestId('board-shot-card');
    expect(screen.queryByTestId('board-next')).not.toBeInTheDocument();
  });

  it('gives an empty shot of a person the words of the script (ru)', async () => {
    const calls = world({
      script: fromScript(POOL),
      scenes: [sceneSummary({ heading: 'БАССЕЙН — НОЧЬ', shotCount: 1 })],
      shots: [shot({ shotNumber: 1, prompt: null, description: null, durationMs: 2500 })],
      extra: making(),
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    await create();
    await waitFor(() => expect(calls.some(({ route }) => route.startsWith('PATCH '))).toBe(true));
    expect(calls.find(({ route }) => route.startsWith('PATCH '))).toMatchObject({
      route: `PATCH ${BASE}/shots/${SHOT_ID}`,
      body: { durationMs: 5000, description: '01 · Рука\nКапля падает.', framing: 'CLOSE_UP' },
    });
  });

  it('puts an added shot behind the shots that the script still has for the scene (ru)', async () => {
    const calls = world({
      script: fromScript(POOL),
      scenes: [sceneSummary({ heading: 'БАССЕЙН — НОЧЬ' })],
      extra: making(),
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    fireEvent.click(await screen.findByRole('button', { name: '+ шот' }));
    await waitFor(() => expect(calls.some(({ route }) => route.startsWith('POST '))).toBe(true));
    expect(calls.find(({ route }) => route.startsWith('POST '))!.body).toEqual({
      shotNumber: 3,
      durationMs: 2500,
    });
  });

  it('shoots nothing, not even for free, while a changed script waits (ru)', async () => {
    const content = screenplayFromText('ИНТ. ЗАЛ — НОЧЬ\nДругие слова.', (n) => `Сцена ${n}`);
    const board = async (own: Script) => {
      world({ scenes: [sceneSummary({ shotCount: 1 })], shots: [shot()], script: own });
      const view = renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, {
        segment: 'ru',
      });
      const shoot = await screen.findByRole('button', { name: 'Снять сцену' });
      fireEvent.click(screen.getByRole('button', { name: 'Действия шота 1.2' }));
      const two = screen.getByText('Снять 2 дубля').closest('button')!;
      return { view, shoot, two };
    };
    const open = await board(script());
    await waitFor(() => expect(open.shoot).toBeEnabled());
    expect(open.two).toBeEnabled();
    open.view.unmount();
    const locked = await board(script({ draft: { content } as never }));
    expect(locked.shoot).toBeDisabled();
    expect(locked.two).toBeDisabled();
  });

  it('deletes all scenes of an older script with one button, and never shoots them (ru)', async () => {
    const old = {
      staleReasons: ['SCRIPT_VERSION_SUPERSEDED:1'],
      scriptVersionId: 'old',
      status: 'STALE' as const,
      shotCount: 1,
    };
    const calls = world({
      scenes: [sceneSummary(old), sceneSummary({ ...old, id: SCENE_2_ID, sceneNumber: 2 })],
      shots: [shot()],
      extra: ({ route }) =>
        route.startsWith(`DELETE ${BASE}/scenes/`) ? new Response(null, { status: 204 }) : undefined,
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    // Said once, not on every scene.
    expect(await screen.findAllByText('Осталось от прошлого сценария')).toHaveLength(1);
    for (const button of screen.getAllByRole('button', { name: 'Снять сцену' }))
      expect(button).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Переснять' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Действия шота 1.2' }));
    expect(screen.getByText('Снять 2 дубля').closest('button')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить старые сцены' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Удалить старые сцены: 2?' })).getByRole('button', {
        name: 'Удалить старые сцены',
      }),
    );
    expect(await screen.findByText('Старые сцены удалены')).toBeInTheDocument();
    expect(calls.map(({ route }) => route).filter((route) => route.startsWith('DELETE '))).toEqual([
      `DELETE ${BASE}/scenes/${SCENE_ID}`,
      `DELETE ${BASE}/scenes/${SCENE_2_ID}`,
    ]);
  });

  it('leads nobody to a paid take while a corrected script waits (ru)', async () => {
    const draftOf = (text: string) => ({
      content: screenplayFromText(text, (n) => `Сцена ${n}`),
      revision: 1,
      updatedAt: '2026-12-20T10:00:00.000Z',
      updatedBy: null,
    });
    const current = fromScript(POOL).current!;
    const summary = job({ status: 'SUCCEEDED', shotId: 'a' });
    const board = (text: string, takes: ReturnType<typeof job>[] = []) => {
      world({
        script: script({ current, draft: draftOf(text) as never }),
        scenes: [sceneSummary({ heading: 'БАССЕЙН — НОЧЬ', shotCount: 2 })],
        shots: [
          shot({ id: 'a', shotNumber: 1, description: '01 · Рука', prompt: 'A hand.' }),
          shot({ id: 'b', shotNumber: 2, description: '02 · Без промпта' }),
        ],
        extra: ({ route }) => {
          if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([falOption()]));
          if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page(takes));
          if (route === `GET /api/v1/ai/jobs/${summary.id}`)
            return json(jobDetail(summary, [result({ jobId: summary.id, isSelected: true })]));
          return undefined;
        },
      });
      return renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    };
    const first = board(POOL.replace('Капля падает.', 'Капля летит вверх.'));
    const card = await screen.findByTestId('script-approval');
    expect(card).toHaveTextContent('Сценарий изменён');
    await screen.findAllByTestId('board-shot-card');
    expect(screen.queryByRole('button', { name: /^Снять шот/ })).not.toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Открыть сценарий' }));
    expect(await screen.findByTestId('script-sheet')).toBeInTheDocument();
    first.unmount();

    // A shot that is open says why, leads to the text, and cannot be paid for.
    window.history.pushState({}, '', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?shot=a`);
    const opened = board(POOL.replace('Капля падает.', 'Капля летит вверх.'), [summary]);
    const panel = await screen.findByTestId('board-shot-panel');
    expect(await within(panel).findByText('Сценарий изменён')).toBeInTheDocument();
    expect(within(panel).getByTestId('studio-composer')).toBeDisabled();
    expect(within(panel).queryByTestId('studio-generate')).not.toBeInTheDocument();
    const text = within(panel).getByRole('link', { name: 'Открыть сценарий' });
    expect(text).toHaveClass('bg-(--vy-button-primary-bg)');
    expect(text).toHaveAttribute('href', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?script=1`);
    // Beside the takes too it is the only yellow button, and nothing else leads on.
    fireEvent.click(within(panel).getByRole('tab', { name: 'Дубли' }));
    await within(panel).findByTestId('studio-stage-meta');
    expect([...panel.querySelectorAll('[class*="button-primary-bg"]')]).toEqual([text]);
    expect(within(panel).queryByRole('button', { name: /^(К доске|К шоту|К фильму)/ })).toBeNull();
    opened.unmount();
    window.history.pushState({}, '', '/');

    // Saved again without another word: nothing waits.
    board(POOL);
    expect((await screen.findAllByRole('button', { name: 'Снять шот 1.1' })).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('script-approval')).not.toBeInTheDocument();
  });

  it('says in the opened shot that its scene is of an old script, and keeps the text (ru)', async () => {
    window.history.pushState({}, '', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?shot=${SHOT_ID}`);
    world({
      scenes: [
        sceneSummary({
          staleReasons: ['SCRIPT_VERSION_SUPERSEDED:1'],
          scriptVersionId: 'old',
          status: 'STALE',
          shotCount: 1,
        }),
      ],
      shots: [shot({ prompt: 'She turns.' })],
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const panel = await screen.findByTestId('board-shot-panel');
    expect(await within(panel).findByText('Осталось от прошлого сценария')).toBeInTheDocument();
    expect(within(panel).getByTestId('studio-prompt')).toHaveValue('She turns.');
    fireEvent.click(within(panel).getByRole('button', { name: 'Развернуть' }));
    const expanded = await screen.findByTestId('board-shot-expanded');
    expect(within(expanded).getByText('Осталось от прошлого сценария')).toBeInTheDocument();
    // The height belongs to the picture.
    expect(screen.queryByTestId('series-path')).not.toBeInTheDocument();
  });

  it('counts only the scenes of the approved version (ru)', async () => {
    const old = { staleReasons: ['SCRIPT_VERSION_SUPERSEDED:1'], scriptVersionId: 'old', shotCount: 1 };
    world({
      script: fromScript(POOL),
      scenes: [
        sceneSummary({ id: 'old-1', heading: 'СТАРАЯ', ...old }),
        sceneSummary({ heading: 'БАССЕЙН — НОЧЬ', shotCount: 2 }),
      ],
      shots: [
        shot({ id: 'o', sceneId: 'old-1', shotNumber: 1, sceneNumber: 1 }),
        shot({ id: 'a', shotNumber: 1, sceneNumber: 1, description: '01 · Рука', prompt: 'A hand.' }),
        shot({ id: 'b', shotNumber: 2, sceneNumber: 1, description: '02 · Без промпта' }),
      ],
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const rows = await screen.findAllByTestId('board-scene-row');
    expect(rows.map((row) => row.textContent?.includes('СТАРАЯ'))).toEqual([false, true]);
    expect(screen.getByText('Дубли целы, но снимать здесь уже нельзя.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Все/ })).toHaveTextContent('Все2');
    expect(within(rows[1]!).queryByRole('button', { name: '+ шот' })).not.toBeInTheDocument();
    expect(screen.getAllByText('0/2').length).toBeGreaterThan(0);
    // The same on a phone: the shots of the film, each with the way to its own page.
    const links = within(screen.getByTestId('board-narrow-shots')).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/studio/generate?shot=a',
      '/studio/generate?shot=b',
    ]);
    expect(links[0]).toHaveTextContent('Шот 1.1 · Рука');
  });

  it('approves the scene at G4 through studio.decideGate (ru)', async () => {
    window.history.pushState({}, '', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?shot=${SHOT_ID}`);
    const ready = sceneSummary({ shotCount: 1, version: 4, gate: gate({ state: 'READY' }) });
    const calls = world({
      scenes: [ready],
      shots: [shot({ status: 'SELECTED', selectedTake: take(1) })],
      extra: ({ route }) =>
        route === `POST ${BASE}/gate-decisions` ? json({ id: 'decision' }, 201) : undefined,
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, {
      segment: 'ru',
      permissions: [...STUDIO_PERMISSIONS, 'studio.gate.decide'],
    });
    const panel = await screen.findByTestId('board-shot-panel');
    fireEvent.click(within(panel).getByRole('tab', { name: 'Детали' }));
    const chips = await within(panel).findByTestId('board-gate-chips');
    expect(chips).toHaveTextContent('G4 сцена · готов');
    expect(chips).toHaveTextContent('G2 актёры · без актёров: пройден');
    await waitFor(() => expect(within(panel).getByTestId('board-g4-approve')).toBeEnabled());
    // The press is for the whole scene, not for this take.
    expect(within(panel).getByTestId('board-g4-approve')).toHaveTextContent('Одобрить сцену');
    fireEvent.click(within(panel).getByTestId('board-g4-approve'));
    await waitFor(() =>
      expect(calls.some(({ route }) => route === `POST ${BASE}/gate-decisions`)).toBe(true),
    );
    const decision = calls.find(({ route }) => route === `POST ${BASE}/gate-decisions`)!;
    expect(decision.body).toEqual({
      gate: 'G4_SCENE_OUTPUT',
      artifactId: SCENE_ID,
      artifactVersion: 4,
      decision: 'APPROVED',
    });
    expect(decision.headers.get(HEADERS.idempotencyKey)).toBeTruthy();
    expect(await screen.findByText('Сцена 1 одобрена')).toBeInTheDocument();
  });

  it('lets the owner allow approving own takes (ru)', async () => {
    window.history.pushState({}, '', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?shot=${SHOT_ID}`);
    world({
      scenes: [sceneSummary({ shotCount: 1, version: 4, gate: gate({ state: 'READY' }) })],
      shots: [shot({ status: 'SELECTED', selectedTake: take(1) })],
      extra: ({ route }) =>
        route === `POST ${BASE}/gate-decisions` ? apiError('SELF_APPROVAL_FORBIDDEN', 403) : undefined,
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, {
      segment: 'ru',
      permissions: [...STUDIO_PERMISSIONS, 'studio.gate.decide', 'platform.settings.edit'],
    });
    const panel = await screen.findByTestId('board-shot-panel');
    fireEvent.click(within(panel).getByRole('tab', { name: 'Детали' }));
    await waitFor(() => expect(within(panel).getByTestId('board-g4-approve')).toBeEnabled());
    fireEvent.click(within(panel).getByTestId('board-g4-approve'));
    const help = await within(panel).findByTestId('studio-self-approval');
    expect(within(help).getByRole('button', { name: 'Разрешить утверждать своё' })).toBeInTheDocument();
  });

  it('shoots a scene only after its free estimate, with the token and a new key (ru)', async () => {
    const calls = world({
      scenes: [sceneSummary({ shotCount: 2 })],
      shots: [shot({ id: 'a', shotNumber: 1 }), shot({ id: 'b', shotNumber: 2 })],
      extra: ({ route, body }) => {
        if (route !== `POST ${BASE}/scenes/${SCENE_ID}/generate`) return undefined;
        const token = (body as { estimateToken?: string }).estimateToken;
        return token
          ? json({ outcome: 'STARTED', jobs: [job(), job(), job(), job()], result: null })
          : json({
              outcome: 'ESTIMATE',
              estimate: {
                estimateToken: 'estimate-token-0123456789abcdef',
                expiresAt: '2026-12-20T10:10:00.000Z',
                items: [],
                totalMicrosUsd: 0,
                reserveMicrosUsd: 0,
                budgets: [],
                approval: { required: false, reasons: [], thresholdMicrosUsd: 0 },
                blockers: [],
                warnings: [],
                etaSec: 400,
              },
            });
      },
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    fireEvent.click(await screen.findByRole('button', { name: 'Снять сцену' }));
    const dialog = await screen.findByTestId('board-shoot-scene');
    await within(dialog).findByText('2 шота × 2 дубля · бесплатно · ≈ ~7 мин');
    const priced = calls.filter(({ route }) => route.endsWith('/generate'));
    expect(priced).toHaveLength(1);
    expect(priced[0]!.body).toEqual({});
    fireEvent.click(within(dialog).getByRole('button', { name: 'Снять' }));
    expect(await screen.findByText('В очереди 4 дубля')).toBeInTheDocument();
    const [first, second] = calls.filter(({ route }) => route.endsWith('/generate'));
    expect(second!.body).toEqual({ estimateToken: 'estimate-token-0123456789abcdef' });
    expect(second!.headers.get(HEADERS.idempotencyKey)).not.toBe(first!.headers.get(HEADERS.idempotencyKey));
  });
  it('re-checks a fresh estimate from the start step and never starts a paid scene (ru)', async () => {
    const estimate = (overrides: Record<string, unknown>) => ({
      estimateToken: 'estimate-token-0123456789abcdef',
      expiresAt: '2026-12-20T10:10:00.000Z',
      items: [],
      totalMicrosUsd: 0,
      reserveMicrosUsd: 0,
      budgets: [],
      approval: { required: false, reasons: [], thresholdMicrosUsd: 0 },
      blockers: [],
      warnings: [],
      etaSec: 400,
      ...overrides,
    });
    const calls = world({
      scenes: [sceneSummary({ shotCount: 2 })],
      shots: [shot({ id: 'a', shotNumber: 1 }), shot({ id: 'b', shotNumber: 2 })],
      extra: ({ route, body }) => {
        if (route !== `POST ${BASE}/scenes/${SCENE_ID}/generate`) return undefined;
        const token = (body as { estimateToken?: string }).estimateToken;
        // The first token expired: the server prices again, and now the scene costs money.
        return token
          ? json({
              outcome: 'ESTIMATE',
              estimate: estimate({
                estimateToken: 'paid-token-0123456789abcdef',
                totalMicrosUsd: 120_000,
                reserveMicrosUsd: 120_000,
              }),
            })
          : json({ outcome: 'ESTIMATE', estimate: estimate({}) });
      },
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    fireEvent.click(await screen.findByRole('button', { name: 'Снять сцену' }));
    const dialog = await screen.findByTestId('board-shoot-scene');
    await within(dialog).findByText('2 шота × 2 дубля · бесплатно · ≈ ~7 мин');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Снять' }));
    expect(
      await within(dialog).findByText('Платные шоты снимают по одному. Откройте шот: цена стоит на кнопке.'),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Снять' })).not.toBeInTheDocument();
    const generates = calls.filter(({ route }) => route.endsWith('/generate'));
    expect(generates).toHaveLength(2);
    expect(
      generates.some(
        ({ body }) => (body as { estimateToken?: string }).estimateToken === 'paid-token-0123456789abcdef',
      ),
    ).toBe(false);
  });

  it('keeps its main heading when the episode is chosen from a list (ru)', async () => {
    const second = episode({ id: SCENE_2_ID, episodeNumber: 2 });
    world({
      extra: ({ route }) =>
        route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/episodes`)
          ? json(page([episode(), second]))
          : undefined,
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    expect(await screen.findByRole('combobox', { name: 'Серия 1' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Серия 1' })).toBeInTheDocument();
  });

  it('says why a scene cannot be approved yet, beside the button (ru)', async () => {
    window.history.pushState({}, '', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?shot=${SHOT_ID}`);
    world({
      scenes: [sceneSummary({ shotCount: 1, gate: gate({ missing: ['NO_SELECTED_TAKE:1.2'] }) })],
      shots: [shot()],
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, {
      segment: 'ru',
      permissions: [...STUDIO_PERMISSIONS, 'studio.gate.decide'],
    });
    const panel = await screen.findByTestId('board-shot-panel');
    fireEvent.click(within(panel).getByRole('tab', { name: 'Детали' }));
    const approve = await within(panel).findByTestId('board-g4-approve');
    expect(approve).toBeDisabled();
    expect(approve).toHaveAccessibleDescription('Сначала выберите дубль в каждом шоте сцены.');
  });

  it('says what is wrong with a length, and gives advice for the free model only there (ru)', async () => {
    window.history.pushState({}, '', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?shot=${SHOT_ID}`);
    const cloud = { aspectRatio: '9:16', resolution: '480p', durationSec: 5, fps: 24, nativeAudio: true };
    world({ scenes: [sceneSummary({ shotCount: 1 })], shots: [shot({ settings: cloud as never })] });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const panel = await screen.findByTestId('board-shot-panel');
    fireEvent.click(within(panel).getByRole('tab', { name: 'Детали' }));
    const length = await within(panel).findByLabelText(/Длительность на экране/);
    expect(within(panel).queryByText(/1,5–2,5 с из дубля/)).not.toBeInTheDocument();
    fireEvent.change(length, { target: { value: '' } });
    expect(within(panel).getByText('Напишите число секунд от 0,5 до 600.')).toBeInTheDocument();
  });

  it.each([
    ['the first card: there is no room on the left', 148, 'start-0'],
    ['a card further on', 480, 'end-0'],
  ])('opens the menu of a card where it is not cut, at %s (ru)', async (_, right, side) => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(176);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return (this.getAttribute('aria-haspopup') ? { left: right - 28, right } : { left: 16 }) as DOMRect;
    });
    world({ scenes: [sceneSummary({ shotCount: 1 })], shots: [shot()] });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    fireEvent.click(await screen.findByRole('button', { name: 'Действия шота 1.2' }));
    expect(screen.getByRole('menu')).toHaveClass(side);
  });

  it('moves through the menu of a card with the keyboard and gives the focus back (ru)', async () => {
    world({ scenes: [sceneSummary({ shotCount: 1 })], shots: [shot()] });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const button = await screen.findByRole('button', { name: 'Действия шота 1.2' });
    fireEvent.click(button);
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual(['Снять 2 дубля', 'Дублировать шот', 'Удалить']);
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(items[0]!, { key: 'ArrowDown' });
    expect(items[1]).toHaveFocus();
    fireEvent.keyDown(items[1]!, { key: 'End' });
    fireEvent.keyDown(items[2]!, { key: 'ArrowDown' });
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(items[0]!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });
});

describe('BoardPage: the next step', () => {
  const PERMISSIONS = [...STUDIO_PERMISSIONS, 'ai.registry.read' as const];
  /** Only HappyWan is there. `actors` is the cast of the series. */
  const two = [
    shot({ id: 'a', shotNumber: 1, description: '01 · Рука\nКапля падает.' }),
    shot({ id: 'b', shotNumber: 2, description: '02 · Лицо' }),
  ];
  /** The board of a wide window and the list of a phone are both in the page: the phone has a link. */
  const wide = async (name: string) => screen.findByRole('button', { name });

  it('with HappyWan leads to the first shot, and to the actors while the series has none (ru)', async () => {
    const calls = world({
      scenes: [sceneSummary({ shotCount: 2 })],
      shots: two,
      extra: happywan(),
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const next = await wide('Снять шот 1.1');
    expect(screen.getByRole('link', { name: 'Снять шот 1.1' })).toHaveAttribute(
      'href',
      '/studio/generate?shot=a',
    );
    // Actors come first, so theirs is the button in front, on the board and on a phone.
    for (const link of await screen.findAllByRole('link', { name: 'Сначала создать актёров' })) {
      expect(link).toHaveAttribute('href', `/studio/p/${PROJECT_ID}/actors`);
      expect(link).toHaveClass('bg-(--vy-button-primary-bg)');
      expect(link.nextElementSibling).not.toHaveClass('bg-(--vy-button-primary-bg)');
    }
    // Nothing here starts a take that this board could not pay for.
    expect(screen.queryByRole('button', { name: 'Снять сцену' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Действия шота 1.1' }));
    expect(screen.queryByText('Снять 2 дубля')).not.toBeInTheDocument();
    // The words of the shot stand in its card, without the number twice and without a fault that is none.
    const cards = screen.getAllByTestId('board-shot-card');
    expect(cards[0]).toHaveTextContent('Рука');
    expect(cards[0]).not.toHaveTextContent('01 ·');
    expect(cards[0]).not.toHaveTextContent('Нет ключевого кадра');
    expect(screen.queryByRole('button', { name: /Без ключевого кадра/ })).not.toBeInTheDocument();
    fireEvent.click(next);
    const panel = await screen.findByTestId('board-shot-panel');
    expect(within(panel).getByText('Шот 1.1 · Рука')).toBeInTheDocument();
    expect(calls.some(({ route }) => route.endsWith('/generate'))).toBe(false);
  });

  it('goes on to the takes that wait for a choice, then to the next shot, and ends with the film (ru)', async () => {
    const summary = job({ status: 'SUCCEEDED', shotId: 'a' });
    let shots: Shot[] = [{ ...two[0]!, status: 'GENERATED' }, two[1]!];
    const own: World['extra'] = ({ route }) => {
      if (route.startsWith(`GET ${BASE}/episodes/${EPISODE_ID}/shots`)) return json({ items: shots });
      if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([summary]));
      if (route === `GET /api/v1/ai/jobs/${summary.id}`)
        return json(jobDetail(summary, [result({ jobId: summary.id })]));
      return undefined;
    };
    const board = () => {
      world({ scenes: [sceneSummary({ shotCount: 2 })], extra: happywan([actor()], own) });
      return renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    };
    const first = board();
    const choose = await wide('Выбрать дубль: шот 1.1');
    expect(screen.queryByRole('link', { name: 'Сначала создать актёров' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Выбрать дубль: шот 1.1' })).toHaveAttribute(
      'href',
      '/studio/generate?shot=a&show=takes',
    );
    fireEvent.click(choose);
    const panel = await screen.findByTestId('board-shot-panel');
    expect(within(panel).getByRole('tab', { name: 'Дубли' })).toHaveAttribute('aria-selected', 'true');
    first.unmount();
    window.history.pushState({}, '', '/');

    shots = [{ ...two[0]!, status: 'SELECTED', selectedTake: take(1) }, two[1]!];
    const second = board();
    expect(await wide('Снять шот 1.2')).toBeInTheDocument();
    second.unmount();

    shots = shots.map((own_) => ({ ...own_, status: 'SELECTED' as const, selectedTake: take(1) }));
    board();
    // On a computer and on a phone, and it is the only yellow button of either.
    for (const part of ['studio-wide', 'studio-narrow']) {
      const card = await within(await screen.findByTestId(part)).findByTestId('film-card');
      expect(within(card).getByRole('button', { name: 'Собрать серию' })).toHaveClass(
        'bg-(--vy-button-primary-bg)',
      );
      const yellow = screen.getByTestId(part).querySelectorAll('.bg-\\(--vy-button-primary-bg\\)');
      expect(yellow).toHaveLength(1);
    }
    expect(screen.queryByTestId('board-next')).not.toBeInTheDocument();
  });

  it('leads from a chosen take to the next shot without closing the panel (ru)', async () => {
    window.history.pushState({}, '', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?shot=a`);
    const summary = job({ status: 'SUCCEEDED', shotId: 'a' });
    const chosen = result({ jobId: summary.id, isSelected: true });
    world({
      scenes: [sceneSummary({ shotCount: 2 })],
      shots: [{ ...two[0]!, status: 'SELECTED', selectedTake: take(1) }, two[1]!],
      extra: happywan([actor()], ({ route }) => {
        if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([summary]));
        if (route === `GET /api/v1/ai/jobs/${summary.id}`) return json(jobDetail(summary, [chosen]));
        return undefined;
      }),
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const panel = await screen.findByTestId('board-shot-panel');
    fireEvent.click(within(panel).getByRole('tab', { name: 'Дубли' }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Дальше: шот 1.2' }));
    expect(await screen.findByRole('heading', { name: 'Шот 1.2 · Лицо' })).toBeInTheDocument();
    expect(
      within(screen.getByTestId('board-shot-panel')).getByRole('tab', { name: 'Съёмка' }),
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('leads from the last chosen take to the film, and to the board while a shot has no take (ru)', async () => {
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const summary = job({ status: 'SUCCEEDED', shotId: 'b' });
    const chosen = result({ jobId: summary.id, isSelected: true });
    const done = (own: Shot) => ({ ...own, status: 'SELECTED' as const, selectedTake: take(1) });
    const afterTake = async (shots: Shot[], permissions = STUDIO_PERMISSIONS) => {
      window.history.pushState({}, '', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?shot=b`);
      world({
        scenes: [sceneSummary({ shotCount: 2 })],
        shots,
        extra: happywan([actor()], ({ route }) => {
          if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([summary]));
          if (route === `GET /api/v1/ai/jobs/${summary.id}`) return json(jobDetail(summary, [chosen]));
          return undefined;
        }),
      });
      const view = renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, {
        segment: 'ru',
        permissions,
      });
      const panel = await screen.findByTestId('board-shot-panel');
      fireEvent.click(within(panel).getByRole('tab', { name: 'Дубли' }));
      return { view, panel };
    };
    const last = await afterTake(two.map(done));
    await within(screen.getByTestId('studio-wide')).findByTestId('film-main');
    fireEvent.click(await within(last.panel).findByRole('button', { name: 'К фильму' }));
    await waitFor(() => expect(screen.queryByTestId('board-shot-panel')).not.toBeInTheDocument());
    expect(scroll).toHaveBeenCalledWith({ top: 0 });
    // The keyboard goes on with the film, not with the shot below it. jsdom cannot tell which of the two boards is seen.
    expect(document.activeElement).toHaveAttribute('data-testid', 'film-main');
    last.view.unmount();

    // Somebody who cannot shoot the first shot is not sent there.
    const { panel } = await afterTake(
      [two[0]!, done(two[1]!)],
      STUDIO_PERMISSIONS.filter((one) => one !== 'studio.generate'),
    );
    expect(await within(panel).findByRole('button', { name: 'К доске' })).toBeInTheDocument();
  });

  it('stands at the film after «К фильму», also when the board was scrolled to the last shot (ru)', async () => {
    // As the browser does it: the focus brings its element into sight, unless it is told not to.
    let top = 0;
    vi.spyOn(window, 'scrollTo').mockImplementation(((to: ScrollToOptions) => {
      top = to.top!;
    }) as typeof window.scrollTo);
    const focus = HTMLElement.prototype.focus;
    vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options) {
      if (!options?.preventScroll) top = this.closest('[data-testid=board-shot-card]') ? 931 : 0;
      focus.call(this, options);
    });
    const summary = job({ status: 'SUCCEEDED', shotId: 'b' });
    world({
      scenes: [sceneSummary({ shotCount: 2 })],
      shots: two.map((own) => ({ ...own, status: 'SELECTED' as const, selectedTake: take(1) })),
      extra: happywan([actor()], ({ route }) => {
        if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([summary]));
        if (route === `GET /api/v1/ai/jobs/${summary.id}`)
          return json(jobDetail(summary, [result({ jobId: summary.id, isSelected: true })]));
        return undefined;
      }),
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const wide = within(await screen.findByTestId('studio-wide'));
    await wide.findByTestId('film-main');
    const card = (await wide.findAllByRole('button', { name: /^Шот 1\.2 ·/ }))[0]!;
    card.focus();
    fireEvent.click(card);
    const panel = await screen.findByTestId('board-shot-panel');
    top = 931;
    fireEvent.click(within(panel).getByRole('tab', { name: 'Дубли' }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'К фильму' }));
    await waitFor(() => expect(screen.queryByTestId('board-shot-panel')).not.toBeInTheDocument());
    expect(top).toBe(0);
    expect(document.activeElement).toHaveAttribute('data-testid', 'film-main');
  });

  it('plays the chosen takes one after another in a window over the page (ru)', async () => {
    const asset = { ...result().asset!, kind: 'VIDEO' as const };
    const shots = [1, 2].map((n) => ({
      ...two[n - 1]!,
      status: 'SELECTED' as const,
      selectedTake: {
        ...take(1),
        result: { ...result({ isSelected: true }), asset: { ...asset, id: `take-${n}` } },
      },
    }));
    world({
      scenes: [sceneSummary({ shotCount: 2 })],
      shots,
      extra: happywan([actor()], ({ route }) =>
        route.startsWith('POST /api/v1/media/assets/')
          ? json({
              url: `https://media.example.test/${route.split('/')[5]}`,
              expiresAt: '2026-12-24T11:00:00.000Z',
            })
          : undefined,
      ),
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    fireEvent.click(await screen.findByTestId('board-strip-play'));
    const player = await screen.findByTestId('board-strip-player');
    const video = async (id: string) =>
      waitFor(() => {
        const found = player.querySelector('video');
        expect(found).toHaveAttribute('src', `https://media.example.test/${id}`);
        return found!;
      });
    expect(player).toHaveTextContent('Играет шот 1.1');
    fireEvent.ended(await video('take-1'));
    fireEvent.ended(await video('take-2'));
    await waitFor(() => expect(screen.queryByTestId('board-strip-player')).not.toBeInTheDocument());
  });

  it('does not offer a shot before the script is approved, nor to somebody who only reads (ru)', async () => {
    world({
      scenes: [sceneSummary({ shotCount: 2 })],
      shots: two,
      script: script({ approvedVersion: null, current: null }),
      extra: happywan(),
    });
    const first = renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, {
      segment: 'ru',
    });
    await screen.findByTestId('script-approval');
    expect(screen.queryByTestId('board-next')).not.toBeInTheDocument();
    first.unmount();
    world({ scenes: [sceneSummary({ shotCount: 2 })], shots: two, extra: happywan() });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, {
      segment: 'ru',
      permissions: ['studio.project.read'],
    });
    await screen.findAllByTestId('board-shot-card');
    expect(screen.queryByTestId('board-next')).not.toBeInTheDocument();
  });

  it('opens the shot that has to be made again, and gives the other scenes a button of their own (ru)', async () => {
    const shots = [
      two[0]!,
      shot({ id: 'c', sceneId: SCENE_2_ID, sceneNumber: 2, shotNumber: 1, status: 'STALE' }),
    ];
    world({
      scenes: [
        sceneSummary({ shotCount: 1 }),
        sceneSummary({ id: SCENE_2_ID, sceneNumber: 2, status: 'STALE', shotCount: 1 }),
      ],
      shots,
      extra: happywan(),
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    fireEvent.click(await wide('Переснять шот 2.1'));
    const panel = await screen.findByTestId('board-shot-panel');
    expect(within(panel).getByText('Шот 2.1')).toBeInTheDocument();
    expect(screen.queryByTestId('board-shoot-scene')).not.toBeInTheDocument();
  });

  it('hides the state of the free models while HappyWan does the work (ru)', async () => {
    world({ scenes: [sceneSummary({ shotCount: 2 })], shots: two, extra: happywan() });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, {
      segment: 'ru',
      permissions: PERMISSIONS,
    });
    await wide('Снять шот 1.1');
    expect(screen.queryByTestId('studio-gpu-chip')).not.toBeInTheDocument();
  });

  it('brings the takes forward after a paid one was started from the side sheet (ru)', async () => {
    window.history.pushState({}, '', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?shot=a`);
    const running = job({ status: 'RUNNING', shotId: 'a', modelKey: 'fal-ai.happywan@2026-12-07' });
    let started = false;
    const calls = world({
      scenes: [sceneSummary({ shotCount: 2 })],
      shots: [{ ...two[0]!, prompt: 'A hand.' }, two[1]!],
      extra: happywan([], ({ route, body }) => {
        if (route === 'POST /api/v1/ai/estimates') return json(paidEstimate());
        if (route === `PUT ${BASE}/shots/a/prompt`)
          return json({ ...two[0]!, ...(body as { prompt: string }) });
        if (route === `POST ${BASE}/shots/a/generate`) {
          if (!(body as { estimateToken?: string }).estimateToken)
            return json({ outcome: 'ESTIMATE', estimate: paidEstimate() });
          started = true;
          return json({ outcome: 'STARTED', jobs: [running], result: null });
        }
        if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page(started ? [running] : []));
        if (route === `GET /api/v1/ai/jobs/${running.id}`) return json(jobDetail(running, []));
        return undefined;
      }),
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const panel = await screen.findByTestId('board-shot-panel');
    const create = await within(panel).findByTestId('studio-generate');
    await waitFor(() => expect(create).toBeEnabled());
    fireEvent.click(create);
    const question = await screen.findByTestId('studio-cost-dialog');
    // Nothing is started before the answer.
    expect(started).toBe(false);
    fireEvent.click(await within(question).findByRole('button', { name: /^Создать за/ }));
    await waitFor(() =>
      expect(within(panel).getByRole('tab', { name: 'Дубли' })).toHaveAttribute('aria-selected', 'true'),
    );
    expect(await within(panel).findByTestId('studio-take-card')).toBeInTheDocument();
    expect(calls.filter(({ route }) => route === `POST ${BASE}/shots/a/generate`)).toHaveLength(2);
  });
});
