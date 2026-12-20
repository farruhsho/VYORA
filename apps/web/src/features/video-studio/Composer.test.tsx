import { HEADERS } from '@platform/contracts/dist/common';
import { PROMPT_SUFFIX, SAFE_TEARS_VIDEO_TEXT } from '@platform/contracts/dist/video-studio';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { Composer } from './Composer';
import {
  PROJECT_ID,
  SHOT_ID,
  STUDIO_PERMISSIONS,
  castMember,
  estimate,
  job,
  modelOptions,
  option,
  page,
  paidOption,
  provider,
  registryModel,
  renderStudio,
  shot,
} from './testing';

type Answer = (call: Call) => Response | undefined;

/** The API of a working free local setup; `extra` answers first. */
function api(extra: Answer = () => undefined, options = modelOptions([option(), paidOption()])) {
  return stubApi((call) => {
    const own = extra(call);
    if (own) return own;
    if (call.route.startsWith('GET /api/v1/ai/models')) return json(options);
    if (call.route === 'POST /api/v1/ai/estimates') return json(estimate({ etaSec: 200 }));
    return undefined;
  });
}

const prompt = () => screen.getByTestId('studio-prompt') as HTMLTextAreaElement;
const generate = () => screen.getByTestId('studio-generate');

describe('Composer', () => {
  it('inserts a preset as an editable fragment, and another camera preset replaces only that fragment (ru)', async () => {
    api();
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, { segment: 'ru' });
    fireEvent.change(prompt(), { target: { value: `Она поворачивается к окну. ${PROMPT_SUFFIX}` } });

    fireEvent.click(screen.getByRole('button', { name: 'Медленный наезд' }));
    expect(prompt().value).toBe(
      `Она поворачивается к окну. ⟦cam⟧The camera slowly pushes in.⟦/cam⟧ ${PROMPT_SUFFIX}`,
    );
    expect(screen.getByRole('button', { name: 'Медленный наезд' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Ночной неон' }));
    fireEvent.click(screen.getByRole('button', { name: 'Статика' }));
    expect(prompt().value).toContain('⟦cam⟧The camera holds still.⟦/cam⟧');
    expect(prompt().value).not.toContain('pushes in');
    expect(prompt().value).toContain('⟦light⟧Night, lit by neon signs');
    expect(prompt().value.startsWith('Она поворачивается к окну.')).toBe(true);
    expect(prompt().value.endsWith(PROMPT_SUFFIX)).toBe(true);

    // The fragment stays editable text; an edited fragment is marked as changed by hand.
    fireEvent.change(prompt(), {
      target: { value: prompt().value.replace('holds still', 'holds very still') },
    });
    expect(screen.getByRole('group', { name: 'Камера' })).toHaveTextContent('изменён вручную');
  });

  it('«Говорящий план» sets 97 frames and shows its hint', async () => {
    api();
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, { segment: 'ru' });
    fireEvent.click(screen.getByRole('button', { name: 'Говорящий план' }));
    expect(screen.getByRole('radio', { name: '97 · 4 с (говорящий)' })).toBeChecked();
    expect(screen.getByText('Первый кадр — губы сомкнуты, лицо 280–320 px')).toBeInTheDocument();
    expect(screen.getAllByText('После ~80 кадра появляются чужие лица').length).toBeGreaterThan(0);
  });

  it('shows lint chips as warnings with a fix action, and never blocks the take (ru)', async () => {
    api();
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, { segment: 'ru' });
    fireEvent.change(prompt(), { target: { value: `Tears roll down her cheeks. ${PROMPT_SUFFIX}` } });
    const lint = screen.getByTestId('studio-lint');
    expect(within(lint).getByText('Слёзы станут белыми полосами')).toBeInTheDocument();
    expect(lint.querySelector('[data-rule="t2v-face"]')).toHaveTextContent(
      'Без первого кадра лицо будет другим',
    );

    fireEvent.click(within(lint).getByRole('button', { name: 'Исправить: Слёзы-вода' }));
    expect(prompt().value).toContain(SAFE_TEARS_VIDEO_TEXT);
    await waitFor(() => expect(generate()).toBeEnabled());
  });

  it('labels the button «бесплатно» with the ETA of the estimate (ru and en)', async () => {
    api();
    const { unmount } = renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, {
      segment: 'ru',
    });
    fireEvent.change(prompt(), { target: { value: `Она оборачивается. ${PROMPT_SUFFIX}` } });
    await waitFor(() => expect(generate()).toHaveTextContent('Снять 2 дубля · бесплатно · ~4 мин'), {
      timeout: 3000,
    });
    expect(generate()).toBeEnabled();
    unmount();

    api(() => undefined);
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />);
    fireEvent.change(prompt(), { target: { value: `She turns. ${PROMPT_SUFFIX}` } });
    await waitFor(() => expect(generate()).toHaveTextContent('Shoot 2 takes · free · ~4 min'), {
      timeout: 3000,
    });
  });

  it('says «время неизвестно» without timings', async () => {
    stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([option()]));
      if (route === 'POST /api/v1/ai/estimates') return json(estimate({ etaSec: null }));
      return undefined;
    });
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, { segment: 'ru' });
    fireEvent.change(prompt(), { target: { value: `Она оборачивается. ${PROMPT_SUFFIX}` } });
    await waitFor(() => expect(generate()).toHaveTextContent('время неизвестно'), { timeout: 3000 });
  });

  it('shows a paid model greyed out with its reason; it cannot be chosen (ru)', async () => {
    api();
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, { segment: 'ru' });
    await waitFor(() =>
      expect(screen.getByTestId('studio-model-picker')).toHaveTextContent('Wan 2.2 TI2V-5B'),
    );
    expect(screen.getByTestId('studio-model-picker')).toHaveTextContent('Бесплатно · локально');
    fireEvent.click(screen.getByTestId('studio-model-picker'));
    const sheet = await screen.findByTestId('studio-model-sheet');
    const paidGroup = within(sheet).getByTestId('studio-model-group-paid');
    expect(paidGroup).toHaveTextContent('Платные — ожидают настройки');
    const paid = within(paidGroup).getByTestId('studio-model-option');
    expect(paid).toBeDisabled();
    expect(paid).toHaveTextContent('Ожидает настройки · нет разрешения владельца (D-032)');
    expect(within(sheet).getByTestId('studio-model-group-recommended')).toHaveTextContent('Wan 2.2 TI2V-5B');
  });

  it('a locked-out cast member (G2) blocks Generate with the name', async () => {
    api();
    renderStudio(
      <Composer
        context={{
          kind: 'shot',
          projectId: PROJECT_ID,
          shot: shot({ prompt: `Она оборачивается. ${PROMPT_SUFFIX}` }),
          cast: [
            castMember({ characterName: 'Лена' }),
            castMember({ characterId: 'c2', characterName: 'Марат', identityVersionId: 'iv1' }),
          ],
        }}
      />,
      { segment: 'ru' },
    );
    expect(screen.getByTestId('studio-cast')).toHaveTextContent('Личность не закреплена (G2)');
    await waitFor(() =>
      expect(screen.getByTestId('studio-generate-blockers')).toHaveTextContent(
        'Сначала закрепите личность: Лена (G2)',
      ),
    );
    expect(generate()).toBeDisabled();
  });

  it('disables Generate when ComfyUI is down, and prices nothing', async () => {
    const calls = api(
      () => undefined,
      modelOptions([
        option({ eligible: false, isRecommended: false, exclusionReasons: ['PROVIDER_NOT_CONFIGURED'] }),
        paidOption(),
      ]),
    );
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, { segment: 'ru' });
    fireEvent.change(prompt(), { target: { value: `Она оборачивается. ${PROMPT_SUFFIX}` } });
    await waitFor(() =>
      expect(screen.getByTestId('studio-generate-blockers')).toHaveTextContent(
        'ComfyUI не запущен — запустите локальный сервер',
      ),
    );
    expect(generate()).toBeDisabled();
    expect(calls.some(({ route }) => route === 'POST /api/v1/ai/estimates')).toBe(false);
  });

  it('starts in two steps at $0: the estimate, then the token with a NEW idempotency key, without a dialog', async () => {
    const started = job({ status: 'QUEUED', shotId: null });
    const calls = api(({ route, body }) => {
      if (route !== 'POST /api/v1/ai/jobs') return undefined;
      return (body as { estimateToken?: string }).estimateToken
        ? json({ outcome: 'STARTED', jobs: [started, job({ shotId: null })], result: null })
        : json({ outcome: 'ESTIMATE', estimate: estimate({ estimateToken: 'token-step-1-abcdefghijk' }) });
    });
    const onSubmitted = vi.fn();
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} onSubmitted={onSubmitted} />);
    fireEvent.change(prompt(), { target: { value: `She turns to the window. ${PROMPT_SUFFIX}` } });
    await waitFor(() => expect(generate()).toBeEnabled());
    fireEvent.click(generate());

    await waitFor(() => expect(onSubmitted).toHaveBeenCalledOnce());
    const starts = calls.filter(({ route }) => route === 'POST /api/v1/ai/jobs');
    expect(starts).toHaveLength(2);
    const [first, second] = starts as [Call, Call];
    expect(first.body).not.toHaveProperty('estimateToken');
    expect(second.body).toMatchObject({ estimateToken: 'token-step-1-abcdefghijk' });
    const keyOf = (call: Call) => call.headers.get(HEADERS.idempotencyKey);
    expect(keyOf(first)).toBeTruthy();
    expect(keyOf(second)).toBeTruthy();
    expect(keyOf(second)).not.toBe(keyOf(first));
    expect(
      (second.body as { items: { input: { settings: unknown }; target: unknown }[] }).items[0],
    ).toMatchObject({
      taskType: 'VIDEO_GENERATION',
      target: { projectId: PROJECT_ID },
      input: { settings: { resolution: '704x1280', durationSec: 3.04, fps: 24, count: 2 } },
    });
    expect(screen.queryByTestId('studio-cost-dialog')).toBeNull();
    expect(onSubmitted.mock.calls[0]![0]).toMatchObject({ outcome: 'STARTED', etaSec: 200 });
    expect(await screen.findByText('2 jobs queued')).toBeInTheDocument();
  });

  it('asks before a priced action and starts nothing when declined', async () => {
    const calls = api(({ route }) =>
      route === 'POST /api/v1/ai/jobs'
        ? json({
            outcome: 'ESTIMATE',
            estimate: estimate({
              totalMicrosUsd: 250_000,
              approval: { required: false, reasons: [], thresholdMicrosUsd: 0 },
            }),
          })
        : undefined,
    );
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />);
    fireEvent.change(prompt(), { target: { value: `She turns. ${PROMPT_SUFFIX}` } });
    await waitFor(() => expect(generate()).toBeEnabled());
    fireEvent.click(generate());
    const dialog = await screen.findByTestId('studio-cost-dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByTestId('studio-cost-dialog')).toBeNull());
    expect(calls.filter(({ route }) => route === 'POST /api/v1/ai/jobs')).toHaveLength(1);
  });

  it('a shot video saves the prompt, then goes through studio.generateShot twice', async () => {
    const calls = api(({ route, body }) => {
      if (route === `PUT /api/v1/studio/shots/${SHOT_ID}/prompt`) return json(shot());
      if (route === `POST /api/v1/studio/shots/${SHOT_ID}/generate`) {
        return (body as { estimateToken?: string }).estimateToken
          ? json({ outcome: 'STARTED', jobs: [job()], result: null })
          : json({ outcome: 'ESTIMATE', estimate: estimate() });
      }
      return undefined;
    });
    renderStudio(
      <Composer
        context={{
          kind: 'shot',
          projectId: PROJECT_ID,
          shot: shot({ prompt: `Она оборачивается. ${PROMPT_SUFFIX}` }),
        }}
      />,
      { segment: 'ru' },
    );
    fireEvent.change(prompt(), { target: { value: `Она оборачивается к окну. ${PROMPT_SUFFIX}` } });
    await waitFor(() => expect(generate()).toBeEnabled());
    fireEvent.keyDown(prompt(), { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(calls.filter(({ route }) => route.endsWith('/generate'))).toHaveLength(2));
    const routes = calls
      .map(({ route }) => route)
      .filter((route) => !route.startsWith('GET') && !route.includes('estimates'));
    expect(routes).toEqual([
      `PUT /api/v1/studio/shots/${SHOT_ID}/prompt`,
      `POST /api/v1/studio/shots/${SHOT_ID}/generate`,
      `POST /api/v1/studio/shots/${SHOT_ID}/generate`,
    ]);
    const generateCalls = calls.filter(({ route }) => route.endsWith('/generate'));
    expect(generateCalls[0]!.body).toEqual({ takes: 2 });
    const saved = calls.find(({ route }) => route.endsWith('/prompt'))!;
    expect(saved.body).toMatchObject({
      prompt: `Она оборачивается к окну. ${PROMPT_SUFFIX}`,
      settings: { resolution: '704x1280', durationSec: 3.04, fps: 24, aspectRatio: '9:16' },
      references: [],
    });
    expect(await screen.findByTestId('studio-saved')).toHaveTextContent('Сохранено');
  });

  it('shows the server blocker of the kill switch and of the daily limit', async () => {
    api(({ route }) =>
      route === 'POST /api/v1/ai/estimates'
        ? json(
            estimate({
              estimateToken: null,
              blockers: [{ code: 'GENERATION_LIMIT_REACHED', message: 'limit', itemIndex: null }],
            }),
          )
        : undefined,
    );
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, { segment: 'ru' });
    fireEvent.change(prompt(), { target: { value: `Она оборачивается. ${PROMPT_SUFFIX}` } });
    await waitFor(() =>
      expect(screen.getByTestId('studio-generate-blockers')).toHaveTextContent(
        'Лимит задач на сегодня исчерпан',
      ),
    );
    expect(generate()).toBeDisabled();
  });

  it('a failed start (INTEGRATION_AWAITING_CONFIGURATION) blocks only until the next edit', async () => {
    const calls = api(({ route }) =>
      route === 'POST /api/v1/ai/jobs' ? apiError('INTEGRATION_AWAITING_CONFIGURATION', 503) : undefined,
    );
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, { segment: 'ru' });
    fireEvent.change(prompt(), { target: { value: `Она оборачивается. ${PROMPT_SUFFIX}` } });
    await waitFor(() => expect(generate()).toBeEnabled());
    fireEvent.click(generate());
    await waitFor(() =>
      expect(screen.getByTestId('studio-generate-blockers')).toHaveTextContent('ComfyUI не запущен'),
    );
    expect(generate()).toBeDisabled();
    expect(screen.getByTestId('studio-generate-error')).toBeInTheDocument();

    // ComfyUI was started; any edit drops the stale answer, and Generate works again.
    fireEvent.change(prompt(), { target: { value: `Она медленно оборачивается. ${PROMPT_SUFFIX}` } });
    await waitFor(() => expect(generate()).toBeEnabled());
    expect(screen.queryByTestId('studio-generate-blockers')).toBeNull();
    expect(screen.queryByTestId('studio-generate-error')).toBeNull();
    fireEvent.keyDown(prompt(), { key: 'Enter', ctrlKey: true });
    await waitFor(() =>
      expect(calls.filter(({ route }) => route === 'POST /api/v1/ai/jobs')).toHaveLength(2),
    );
  });

  describe('with ai.registry.edit (the provider test decides the GPU state)', () => {
    const ADMIN = [...STUDIO_PERMISSIONS, 'ai.registry.read' as const, 'ai.registry.edit' as const];
    const adminApi = (test: () => { ok: boolean; message: string | null }) =>
      api(({ route }) => {
        if (route.startsWith('GET /api/v1/admin/ai/models')) return json(page([registryModel()]));
        if (route.startsWith('GET /api/v1/admin/ai/providers?')) return json(page([provider()]));
        if (route === 'POST /api/v1/admin/ai/providers/p-local/test') {
          return json({
            checkedAt: '2026-12-20T10:00:00.000Z',
            latencyMs: null,
            errorClass: null,
            ...test(),
          });
        }
        return undefined;
      });

    it('missing files of OTHER models do not block an installed local model', async () => {
      adminApi(() => ({ ok: false, message: 'missing model files: flux2-klein.safetensors' }));
      renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, {
        segment: 'ru',
        permissions: ADMIN,
      });
      fireEvent.change(prompt(), { target: { value: `Она оборачивается. ${PROMPT_SUFFIX}` } });
      await waitFor(() => expect(generate()).toBeEnabled(), { timeout: 3000 });
      expect(screen.queryByText('Нет файлов модели')).toBeNull();
    });

    it('offers «Проверить подключение» beside «ComfyUI не запущен» and unblocks once ComfyUI answers', async () => {
      let up = false;
      const calls = adminApi(() =>
        up
          ? { ok: true, message: null }
          : { ok: false, message: 'ComfyUI not running at http://127.0.0.1:8188' },
      );
      renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, {
        segment: 'ru',
        permissions: ADMIN,
      });
      fireEvent.change(prompt(), { target: { value: `Она оборачивается. ${PROMPT_SUFFIX}` } });
      const recheck = await screen.findByTestId('studio-generate-recheck');
      expect(screen.getByTestId('studio-generate-blockers')).toHaveTextContent('ComfyUI не запущен');
      expect(generate()).toBeDisabled();

      up = true;
      fireEvent.click(recheck);
      await waitFor(() => expect(generate()).toBeEnabled(), { timeout: 3000 });
      expect(calls.filter(({ route }) => route.endsWith('/test')).length).toBeGreaterThanOrEqual(2);
    });
  });
});
