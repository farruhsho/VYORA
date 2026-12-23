import { HEADERS } from '@platform/contracts/dist/common';
import { screenplayFromText } from '@platform/contracts/dist/script-text';
import type { Shot } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { apiError, json, type Call } from '../../../test/network';
import {
  PROJECT_ID,
  SCENE_ID,
  SHOT_ID,
  STUDIO_PERMISSIONS,
  falOption,
  job,
  jobDetail,
  modelOptions,
  option,
  page,
  provider,
  renderStudio,
  result,
  shot,
} from '@/features/video-studio/testing';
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

afterEach(() => window.history.pushState({}, '', '/'));

describe('BoardPage', () => {
  it('shows the empty episode with «Добавить сцену» (ru)', async () => {
    world();
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    expect(await screen.findByText('В эпизоде пока нет сцен')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Добавить сцену' })).toBeInTheDocument();
    expect(screen.queryByText('Сначала утвердите сценарий (G1)')).not.toBeInTheDocument();
    expect(screen.getByText('Откройте на широком экране')).toBeInTheDocument();
  });

  it('asks to approve the script first (G1) and links to the series page (ru)', async () => {
    world({ script: script({ approvedVersion: null, current: null }) });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    expect(await screen.findByText('Сначала утвердите сценарий (G1)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Открыть сериал' })).toHaveAttribute(
      'href',
      `/studio/p/${PROJECT_ID}`,
    );
    expect(screen.getByRole('button', { name: 'Сцена' })).toBeDisabled();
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
    await screen.findByText('В эпизоде пока нет сцен');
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
    fireEvent.click(within(panel).getByTestId('studio-model-picker'));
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
    expect(screen.getByTestId('studio-model-picker')).toHaveTextContent('HappyWan');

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

  it('maps shot statuses onto the cards and outlines the gaps in red (ru)', async () => {
    const shots = [
      shot({ id: 'a', shotNumber: 1, status: 'DRAFT' }),
      shot({ id: 'b', shotNumber: 2, status: 'SELECTED', selectedTake: take(2) }),
      shot({ id: 'c', shotNumber: 3, status: 'STALE' }),
      shot({ id: 'd', shotNumber: 4, activeJob: job({ status: 'UNKNOWN_NEEDS_RECONCILE' }) }),
    ];
    world({ scenes: [sceneSummary({ shotCount: 4 })], shots });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    const cards = await screen.findAllByTestId('board-shot-card');
    expect(cards.map((card) => within(card).getByTestId('board-shot-status').textContent)).toEqual([
      'Черновик',
      'Выбран дубль 2',
      'Устарел',
      'Статус неизвестен',
    ]);
    expect(cards.map((card) => card.hasAttribute('data-gap'))).toEqual([true, false, true, true]);
    expect(screen.getByText(/10,0 с из 5,0/)).toBeInTheDocument();
    expect(screen.getByText(/Длинно: нужно 4–6 с/)).toBeInTheDocument();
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
    fireEvent.click(await screen.findByRole('button', { name: 'Авто-шоты (2 на сцену)' }));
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
    fireEvent.click(await screen.findByRole('button', { name: 'Сцены и шоты из сценария' }));
    const dialog = await screen.findByTestId('board-script-dialog');
    expect(dialog).toHaveTextContent('Будет создано: 1 сцена и 2 шота. Это бесплатно');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Создать на доске' }));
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
        { shotNumber: 2, durationMs: 7000, description: '02 · Без промпта' },
      ],
    ]);
    expect(calls.some(({ route }) => route.includes('/generate') || route.includes('/ai/jobs:'))).toBe(false);
  });

  it('names the shot at which making the board stopped (ru)', async () => {
    world({
      script: fromScript(POOL),
      extra: ({ route }) => {
        if (route === `POST ${BASE}/episodes/${EPISODE_ID}/scenes`) return json(scene(), 201);
        if (route === `POST ${BASE}/scenes/${SCENE_ID}/shots`) return json(shot(), 201);
        if (route === `PUT ${BASE}/shots/${SHOT_ID}/prompt`)
          return apiError('PROMPT_BLOCKED', 422, { details: { rule: 'REAL_PERSON' } });
        return undefined;
      },
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    fireEvent.click(await screen.findByRole('button', { name: 'Сцены и шоты из сценария' }));
    const dialog = await screen.findByTestId('board-script-dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Создать на доске' }));
    expect(await within(dialog).findByText(/Шот 1\.1:/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Создать на доске' })).not.toBeInTheDocument();
  });

  it('offers to delete a scene of an older script version, and never to shoot it (ru)', async () => {
    const calls = world({
      scenes: [sceneSummary({ staleReasons: ['SCRIPT_VERSION_SUPERSEDED:1'], scriptVersionId: 'old' })],
      shots: [shot()],
      extra: ({ route }) =>
        route === `DELETE ${BASE}/scenes/${SCENE_ID}` ? new Response(null, { status: 204 }) : undefined,
    });
    renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
    expect(await screen.findByText('Сцена из старой версии сценария')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Снять сцену' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить сцену' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Удалить сцену 1?' })).getByRole('button', {
        name: 'Удалить сцену',
      }),
    );
    await waitFor(() =>
      expect(calls.some(({ route }) => route === `DELETE ${BASE}/scenes/${SCENE_ID}`)).toBe(true),
    );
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
    expect(await screen.findByText('Сцена 1 одобрена (G4)')).toBeInTheDocument();
  });

  it('tells the owner where to allow approving own takes (ru)', async () => {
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
    expect(within(help).getByRole('link')).toHaveAttribute(
      'href',
      '/admin/settings?tab=general&find=studio.allow_self_approval',
    );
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
      await within(dialog).findByText(
        'Это действие не бесплатное. Нужны бюджет и разрешение владельца, поэтому здесь его не запустить.',
      ),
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
});
