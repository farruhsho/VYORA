import { HEADERS } from '@platform/contracts/dist/common';
import { PROMPT_SUFFIX, SAFE_TEARS_VIDEO_TEXT } from '@platform/contracts/dist/video-studio';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { Composer } from './Composer';
import {
  PROJECT_ID,
  SHOT_ID,
  STUDIO_PERMISSIONS,
  WAN_ID,
  castMember,
  estimate,
  job,
  modelOptions,
  openMore,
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
/** The words that went out in the last call of a route. */
const sentPrompt = (calls: readonly Call[], route: string) =>
  (calls.filter((call) => call.route === route).at(-1)!.body as { items: { input: { prompt: string } }[] })
    .items[0]!.input.prompt;

beforeEach(() => localStorage.clear());

describe('Composer', () => {
  it('shows a few fields and keeps the rest under «Ещё настройки», which stays open once opened (ru)', async () => {
    api();
    const ui = <Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />;
    const { unmount } = renderStudio(ui, { segment: 'ru' });
    expect(screen.getByLabelText('Что происходит в кадре')).toBe(prompt());
    // An example to read, no words to delete.
    expect(prompt().value).toBe('');
    expect(prompt().placeholder).toContain('Например');
    expect(screen.getByRole('button', { name: 'Добавить фото' })).toBeInTheDocument();
    expect(await screen.findByRole('group', { name: 'Длина' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Качество' })).toBeInTheDocument();
    const more = screen.getByRole('button', { name: 'Ещё настройки' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Готовые приёмы')).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Картинка' })).toBeNull();

    fireEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(more.getAttribute('aria-controls')!)).toBeVisible();
    expect(screen.getByText('Готовые приёмы')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Картинка' })).toBeInTheDocument();
    unmount();

    const again = renderStudio(ui, { segment: 'ru' });
    expect(screen.getByRole('button', { name: 'Ещё настройки' })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Ещё настройки' }));
    again.unmount();
    renderStudio(ui, { segment: 'ru' });
    expect(screen.queryByText('Готовые приёмы')).toBeNull();
  });

  it('adds the film words for the free model without showing them, and they can be switched off (ru)', async () => {
    const calls = api();
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, { segment: 'ru' });
    fireEvent.change(prompt(), { target: { value: 'She turns.' } });
    const route = 'POST /api/v1/ai/estimates';
    await waitFor(() => expect(sentPrompt(calls, route)).toBe(`She turns. ${PROMPT_SUFFIX}`), {
      timeout: 3000,
    });
    expect(prompt().value).toBe('She turns.');

    openMore();
    fireEvent.click(screen.getByTestId('studio-film-words'));
    await waitFor(() => expect(sentPrompt(calls, route)).toBe('She turns.'), { timeout: 3000 });
  });

  it('shows one reason at a time, the most important first (ru)', async () => {
    api(
      () => undefined,
      modelOptions([
        option({ eligible: false, isRecommended: false, exclusionReasons: ['PROVIDER_NOT_CONFIGURED'] }),
      ]),
    );
    renderStudio(
      <Composer
        context={{ kind: 'shot', projectId: PROJECT_ID, shot: shot({ prompt: null }), cast: [castMember()] }}
      />,
      { segment: 'ru' },
    );
    // ComfyUI is off, the look is not locked and no text is written.
    await waitFor(() =>
      expect(screen.getByTestId('studio-generate-blockers').textContent).toBe(
        'Бесплатная модель выключена: запустите ComfyUI.',
      ),
    );
    expect(generate()).toBeDisabled();
    expect(generate()).toHaveAccessibleDescription('Бесплатная модель выключена: запустите ComfyUI.');
  });

  it('inserts a preset as an editable fragment, and another camera preset replaces only that fragment (ru)', async () => {
    api();
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, { segment: 'ru' });
    openMore();
    fireEvent.change(prompt(), { target: { value: 'Она поворачивается к окну.' } });

    fireEvent.click(screen.getByRole('button', { name: 'Медленный наезд' }));
    expect(prompt().value).toBe('Она поворачивается к окну. ⟦cam⟧The camera slowly pushes in.⟦/cam⟧');
    expect(screen.getByRole('button', { name: 'Медленный наезд' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Ночной неон' }));
    fireEvent.click(screen.getByRole('button', { name: 'Статика' }));
    expect(prompt().value).toContain('⟦cam⟧The camera holds still.⟦/cam⟧');
    expect(prompt().value).not.toContain('pushes in');
    expect(prompt().value).toContain('⟦light⟧Night, lit by neon signs');
    expect(prompt().value.startsWith('Она поворачивается к окну.')).toBe(true);

    // The fragment stays editable text; an edited fragment is marked as changed by hand.
    fireEvent.change(prompt(), {
      target: { value: prompt().value.replace('holds still', 'holds very still') },
    });
    expect(screen.getByRole('group', { name: 'Камера' })).toHaveTextContent('изменён вручную');
  });

  it('«Говорящий план» sets 97 frames and shows its hint', async () => {
    api();
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, { segment: 'ru' });
    openMore();
    await screen.findByRole('radio', { name: '4 с' });
    fireEvent.click(screen.getByRole('button', { name: 'Говорящий план' }));
    expect(screen.getByRole('radio', { name: '4 с' })).toBeChecked();
    expect(screen.getByText('Первый кадр — губы сомкнуты, лицо 280–320 px')).toBeInTheDocument();
    expect(screen.getByText('После 3 секунд могут появиться чужие лица')).toBeInTheDocument();
  });

  it('shows one hint for the text with its fix, the others under «Ещё настройки», and never blocks the take (ru)', async () => {
    api();
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, { segment: 'ru' });
    fireEvent.change(prompt(), { target: { value: 'Tears roll down her cheeks.' } });
    const lint = screen.getByTestId('studio-lint');
    expect(within(lint).getAllByRole('listitem')).toHaveLength(1);
    expect(within(lint).getByText('Слёзы станут белыми полосами')).toBeInTheDocument();
    openMore();
    expect(screen.getByTestId('studio-lint-more').querySelector('[data-rule="t2v-face"]')).toHaveTextContent(
      'Без фото лицо будет случайным',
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
    fireEvent.change(prompt(), { target: { value: 'Она оборачивается.' } });
    await waitFor(() => expect(generate()).toHaveTextContent('Создать 2 дубля · бесплатно · ~4 мин'), {
      timeout: 3000,
    });
    expect(generate()).toBeEnabled();
    unmount();

    api(() => undefined);
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />);
    fireEvent.change(prompt(), { target: { value: 'She turns.' } });
    await waitFor(() => expect(generate()).toHaveTextContent('Create 2 takes · free · ~4 min'), {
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
    fireEvent.change(prompt(), { target: { value: 'Она оборачивается.' } });
    await waitFor(() => expect(generate()).toHaveTextContent('время неизвестно'), { timeout: 3000 });
  });

  it('shows a paid model greyed out with its reason; it cannot be chosen (ru)', async () => {
    api();
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, { segment: 'ru' });
    await waitFor(() =>
      expect(screen.getByTestId('studio-model-picker')).toHaveTextContent('Wan 2.2 TI2V-5B'),
    );
    expect(screen.getByTestId('studio-model-picker')).toHaveTextContent('бесплатно');
    fireEvent.click(screen.getByTestId('studio-model-picker'));
    const sheet = await screen.findByTestId('studio-model-sheet');
    const paidGroup = within(sheet).getByTestId('studio-model-group-paid');
    expect(paidGroup).toHaveTextContent('Платные — ожидают настройки');
    const paid = within(paidGroup).getByTestId('studio-model-option');
    expect(paid).toBeDisabled();
    expect(paid).toHaveTextContent('Платная · не подключена');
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
    openMore();
    expect(screen.getByTestId('studio-cast')).toHaveTextContent('внешность не закреплена');
    await waitFor(() =>
      expect(screen.getByTestId('studio-generate-blockers')).toHaveTextContent(
        'Сначала закрепите внешность: Лена',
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
    fireEvent.change(prompt(), { target: { value: 'Она оборачивается.' } });
    await waitFor(() =>
      expect(screen.getByTestId('studio-generate-blockers')).toHaveTextContent(
        'Бесплатная модель выключена: запустите ComfyUI.',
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
    fireEvent.change(prompt(), { target: { value: 'She turns to the window.' } });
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
    fireEvent.change(prompt(), { target: { value: 'She turns.' } });
    await waitFor(() => expect(generate()).toBeEnabled());
    fireEvent.click(generate());
    const dialog = await screen.findByTestId('studio-cost-dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Cancel' }));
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
    fireEvent.change(prompt(), { target: { value: 'Она оборачивается к окну.' } });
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
    // The model that the form names, also when nobody chose it.
    expect(generateCalls[0]!.body).toEqual({ takes: 2, modelId: WAN_ID });
    const saved = calls.find(({ route }) => route.endsWith('/prompt'))!;
    expect(saved.body).toMatchObject({
      prompt: `Она оборачивается к окну. ${PROMPT_SUFFIX}`,
      settings: { resolution: '704x1280', durationSec: 3.04, fps: 24, aspectRatio: '9:16' },
      references: [],
    });
    expect(await screen.findByTestId('studio-saved')).toHaveTextContent('Сохранено');
  });

  it('saves the film words with the shot before the free model takes its text from there', async () => {
    const calls = api(({ route }) => {
      if (route === `PUT /api/v1/studio/shots/${SHOT_ID}/prompt`) return json(shot());
      if (route === `POST /api/v1/studio/shots/${SHOT_ID}/generate`)
        return json({ outcome: 'STARTED', jobs: [job()], result: null });
      return undefined;
    });
    // As a script fills it in: without the words.
    renderStudio(
      <Composer
        autosaveMs={40}
        context={{ kind: 'shot', projectId: PROJECT_ID, shot: shot({ prompt: 'A wet hand.' }) }}
      />,
    );
    await waitFor(() => expect(generate()).toBeEnabled());
    // Opening it changes nothing.
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(calls.some(({ route }) => route.startsWith('PUT'))).toBe(false);
    fireEvent.click(generate());
    await waitFor(() => expect(calls.some(({ route }) => route.endsWith('/generate'))).toBe(true));
    const saved = calls.find(({ route }) => route.startsWith('PUT'))!;
    expect(saved.body).toMatchObject({ prompt: `A wet hand. ${PROMPT_SUFFIX}` });
    expect(prompt().value).toBe('A wet hand.');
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
    fireEvent.change(prompt(), { target: { value: 'Она оборачивается.' } });
    await waitFor(() =>
      expect(screen.getByTestId('studio-generate-blockers')).toHaveTextContent(
        'На сегодня лимит дублей исчерпан.',
      ),
    );
    expect(generate()).toBeDisabled();
  });

  it('a failed start (INTEGRATION_AWAITING_CONFIGURATION) blocks only until the next edit', async () => {
    const calls = api(({ route }) =>
      route === 'POST /api/v1/ai/jobs' ? apiError('INTEGRATION_AWAITING_CONFIGURATION', 503) : undefined,
    );
    renderStudio(<Composer context={{ kind: 'sandbox', projectId: PROJECT_ID }} />, { segment: 'ru' });
    fireEvent.change(prompt(), { target: { value: 'Она оборачивается.' } });
    await waitFor(() => expect(generate()).toBeEnabled());
    fireEvent.click(generate());
    await waitFor(() =>
      expect(screen.getByTestId('studio-generate-blockers')).toHaveTextContent('запустите ComfyUI'),
    );
    expect(generate()).toBeDisabled();
    // The line says it already.
    expect(screen.queryByTestId('studio-generate-error')).toBeNull();

    // ComfyUI was started; any edit drops the stale answer, and Generate works again.
    fireEvent.change(prompt(), { target: { value: 'Она медленно оборачивается.' } });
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
      fireEvent.change(prompt(), { target: { value: 'Она оборачивается.' } });
      await waitFor(() => expect(generate()).toBeEnabled(), { timeout: 3000 });
      expect(screen.queryByTestId('studio-generate-blockers')).toBeNull();
    });

    it('offers «Проверить подключение» beside «запустите ComfyUI» and unblocks once ComfyUI answers', async () => {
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
      fireEvent.change(prompt(), { target: { value: 'Она оборачивается.' } });
      const recheck = await screen.findByTestId('studio-generate-recheck');
      expect(screen.getByTestId('studio-generate-blockers')).toHaveTextContent('запустите ComfyUI');
      expect(generate()).toBeDisabled();

      up = true;
      fireEvent.click(recheck);
      await waitFor(() => expect(generate()).toBeEnabled(), { timeout: 3000 });
      expect(calls.filter(({ route }) => route.endsWith('/test')).length).toBeGreaterThanOrEqual(2);
    });
  });
});
