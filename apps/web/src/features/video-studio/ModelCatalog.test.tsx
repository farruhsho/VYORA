import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, stubApi } from '../../../test/network';
import { ModelCatalog, shortNames } from './ModelCatalog';
import {
  KLEIN_ID,
  LTX_ID,
  SEEDANCE_ID,
  STUDIO_PERMISSIONS,
  falOption,
  modelOptions,
  option,
  page,
  paidOption,
  provider,
  registryModel,
  renderStudio,
} from './testing';

const ADMIN = [...STUDIO_PERMISSIONS, 'ai.registry.read' as const, 'ai.registry.edit' as const];

function registryApi() {
  return stubApi(({ route }) => {
    if (route.startsWith('GET /api/v1/ai/models')) {
      return json(
        modelOptions([
          option(),
          option({
            modelId: KLEIN_ID,
            key: 'wan22.a14b',
            modelFamily: 'wan',
            version: '2.2-i2v-a14b-gguf-q5_k_m+lightx2v-4step',
            eligible: false,
            isRecommended: false,
            exclusionReasons: ['MODEL_DISABLED'],
          }),
          paidOption(),
        ]),
      );
    }
    if (route.startsWith('GET /api/v1/admin/ai/models')) {
      return json(
        page([
          registryModel(),
          registryModel({
            id: SEEDANCE_ID,
            providerName: 'ByteDance',
            key: 'bytedance.seedance',
            modelFamily: 'Seedance 1.0 Pro',
            isEnabled: false,
            capabilities: { supports9x16: true },
            commercialUseAllowed: false,
            currentPrices: [
              {
                priceVersion: 1,
                unit: 'PER_OUTPUT_SECOND',
                amountMicrosUsd: 50_000,
                conditions: {},
                effectiveFrom: '2026-12-01T00:00:00.000Z',
                effectiveTo: null,
                sourceUrl: null,
                verifiedAt: null,
              },
            ],
          }),
          registryModel({
            id: LTX_ID,
            providerName: 'Lightricks',
            key: 'lightricks.ltx',
            modelFamily: 'LTX-Video',
            isEnabled: false,
            capabilities: {},
          }),
        ]),
      );
    }
    if (route.startsWith('GET /api/v1/admin/ai/providers?')) {
      return json(
        page([
          provider(),
          provider({
            id: 'p-bd',
            key: 'bytedance',
            displayName: 'ByteDance',
            adapterKey: 'none',
            status: 'AWAITING_CONFIGURATION',
          }),
        ]),
      );
    }
    if (route === 'POST /api/v1/admin/ai/providers/p-local/test') {
      return json({
        ok: false,
        checkedAt: '2026-12-20T10:00:00.000Z',
        latencyMs: null,
        errorClass: 'TRANSIENT',
        message: 'ComfyUI not running at http://127.0.0.1:8188',
      });
    }
    return undefined;
  });
}

describe('shortNames', () => {
  it('drops the build of a file, and names it only where two builds of one model stand together', () => {
    expect(
      shortNames([
        'Wan 2.2-i2v-a14b-gguf-q5_k_m+lightx2v-4step',
        'Wan 2.2-i2v-a14b-lightx2v-4step-w4a8',
        'Wan 2.2-i2v-a14b-fp8_scaled-comfy',
        'Wan 2.2-ti2v-5b-fp16+longlive-4step',
        'Wan 2.2-animate-14b-int8_convrot-comfy',
        'Qwen4 35b-a3b-gguf-q4_k_m-ggml-org',
        'Qwen4 35b-a3b-gguf-ud-iq2_xxs-unsloth',
        'Qwen-image edit-2511-bf16',
        'Whisper large-v3-turbo-hf',
        'Qwen3-tts 1.7b-voicedesign-12hz-resharded',
        'Musetalk 1.5-v15',
        'Wan 2.2 TI2V-5B',
      ]),
    ).toEqual([
      'Wan 2.2-i2v-a14b (q5)',
      'Wan 2.2-i2v-a14b (w4a8)',
      'Wan 2.2-i2v-a14b (fp8)',
      'Wan 2.2-ti2v-5b',
      'Wan 2.2-animate-14b',
      'Qwen4 35b-a3b (q4)',
      'Qwen4 35b-a3b (iq2)',
      'Qwen-image edit-2511',
      'Whisper large-v3-turbo',
      'Qwen3-tts 1.7b-voicedesign',
      'Musetalk 1.5-v15',
      'Wan 2.2 TI2V-5B',
    ]);
  });
});

describe('ModelCatalog', () => {
  it('admin: badges per model, the provider strip and «Проверить подключение» (ru)', async () => {
    const calls = registryApi();
    renderStudio(<ModelCatalog mode="admin" />, { segment: 'ru', permissions: ADMIN });
    const local = await screen.findByTestId('studio-model-group-recommended');
    expect(local).toHaveTextContent('Wan 2.2 TI2V-5B');
    expect(local).toHaveTextContent('wan22.ti2v5b@2.2-5b');
    expect(local).toHaveTextContent('Бесплатно · локально');
    expect(local).toHaveTextContent('Закреплена · 2.2-5b');
    expect(local).toHaveTextContent('9:16 · до 5 с');
    expect(local).toHaveTextContent('Лицензия: Apache-2.0');
    expect(local).toHaveTextContent('Коммерческое использование: да');
    // Codes and licences wait behind «Подробнее», also for the owner.
    expect(within(local).getByText('wan22.ti2v5b@2.2-5b')).not.toBeVisible();
    expect(within(local).getByText('Лицензия: Apache-2.0')).not.toBeVisible();

    const missing = screen.getByTestId('studio-model-group-notInstalled');
    expect(missing).toHaveTextContent('Нет файлов модели');
    expect(within(missing).getByText('Wan 2.2-i2v-a14b')).toBeVisible();
    expect(within(missing).getByText('wan22.a14b@2.2-i2v-a14b-gguf-q5_k_m+lightx2v-4step')).not.toBeVisible();
    const paid = screen.getByTestId('studio-model-group-paid');
    expect(paid).toHaveTextContent('Платно · ожидает настройки');
    expect(paid).toHaveTextContent(/0,05\s?USD\/с/);
    expect(paid).toHaveTextContent('Платная · не подключена');
    expect(paid).toHaveTextContent('Коммерческое использование: проверить');
    expect(screen.getByTestId('studio-model-group-noAdapter')).toHaveTextContent('Не подключена');
    expect(screen.getByTestId('studio-model-recommended')).toHaveTextContent(
      'Рекомендовано для задачи: Wan 2.2 TI2V-5B',
    );

    // No enable toggles and no key fields in the MVP.
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByLabelText(/ключ/i, { selector: 'input' })).toBeNull();

    const strip = screen.getByTestId('studio-provider-strip');
    await waitFor(() =>
      expect(within(strip).getByTestId('studio-gpu-chip')).toHaveTextContent('Бесплатные модели выключены'),
    );
    // One line for all sellers without a key.
    expect(strip).toHaveTextContent('Без ключа: ByteDance');
    expect(within(strip).getByTestId('studio-provider-message')).toHaveTextContent(
      'ComfyUI not running at http://127.0.0.1:8188',
    );
    const tests = () => calls.filter(({ route }) => route.endsWith('/test')).length;
    const before = tests();
    fireEvent.click(within(strip).getByRole('button', { name: 'Проверить подключение' }));
    await waitFor(() => expect(tests()).toBe(before + 1));
  });

  it('says in a sentence that the free models are not connected, without names of settings (ru)', async () => {
    stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([option()]));
      if (route.startsWith('GET /api/v1/admin/ai/models')) return json(page([registryModel()]));
      if (route.startsWith('GET /api/v1/admin/ai/providers?'))
        return json(page([provider({ status: 'AWAITING_CONFIGURATION' })]));
      if (route.endsWith('/p-local/test'))
        return json({
          ok: false,
          checkedAt: '2026-12-20T10:00:00.000Z',
          latencyMs: null,
          errorClass: 'AUTH_CONFIGURATION',
          message: 'set COMFYUI_URL',
        });
      return undefined;
    });
    renderStudio(<ModelCatalog mode="admin" />, { segment: 'ru', permissions: ADMIN });
    const strip = await screen.findByTestId('studio-provider-strip');
    await waitFor(() => expect(strip).toHaveTextContent(/Бесплатные модели .*не подключены/));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(strip).not.toHaveTextContent('COMFYUI_URL');
  });

  it('studio: the name and the price in sight, the registry data behind «Подробнее» (ru)', async () => {
    stubApi(({ route }) =>
      route.startsWith('GET /api/v1/ai/models') ? json(modelOptions([falOption()])) : undefined,
    );
    renderStudio(<ModelCatalog mode="studio-read" />, { segment: 'ru' });
    const more = await screen.findByTestId('studio-model-more');
    expect(more).not.toHaveAttribute('open');
    expect(within(more).getByText('Подробнее')).toBeInTheDocument();
    // The registry key with its version stands only in there.
    expect(more).toHaveTextContent('fal-ai.happywan@2026-12-07');
    expect(screen.getAllByText(/fal-ai\.happywan@/)).toHaveLength(1);
    const card = more.parentElement!;
    expect(card).toHaveTextContent('HappyWan');
    expect(card).toHaveTextContent('fal.ai');
  });

  it('never shows a model that only exists for tests, also when the server would recommend it', async () => {
    stubApi(({ route }) =>
      route.startsWith('GET /api/v1/ai/models')
        ? json(
            modelOptions([
              option({ modelId: KLEIN_ID, key: 'dev-mock.video', modelFamily: 'Dev mock' }),
              falOption({
                capabilities: {
                  supports9x16: true,
                  references: { imagesMax: 50, videosMax: 0, audioMax: 0, firstFrame: true, lastFrame: true },
                },
              }),
            ]),
          )
        : undefined,
    );
    renderStudio(<ModelCatalog mode="studio-read" />, { segment: 'ru' });
    const cards = await screen.findAllByTestId('studio-model-card');
    expect(cards).toHaveLength(1);
    expect(screen.queryByText(/dev mock/i)).toBeNull();
    // One job carries 30 pictures, also for a model that could take more.
    expect(cards[0]).toHaveTextContent('30 ');
  });

  it('filters: available now, paid, not installed, and search', async () => {
    registryApi();
    renderStudio(<ModelCatalog mode="studio-read" />, { permissions: ADMIN });
    await screen.findByTestId('studio-model-group-recommended');
    fireEvent.click(screen.getByRole('button', { name: 'Paid' }));
    expect(screen.queryByTestId('studio-model-group-recommended')).toBeNull();
    expect(screen.getByTestId('studio-model-group-paid')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Paid' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search models' }), { target: { value: 'ltx' } });
    expect(screen.getAllByTestId('studio-model-card')).toHaveLength(1);
    expect(screen.getByTestId('studio-model-card')).toHaveTextContent('Not connected');
  });

  it('in the form the models that are not installed stay folded: none of them can be chosen (ru)', async () => {
    registryApi();
    renderStudio(<ModelCatalog mode="picker" />, { segment: 'ru' });
    const missing = await screen.findByTestId('studio-model-group-notInstalled');
    expect(within(missing).getByText('Не установлены — нет файлов модели')).toBeVisible();
    expect(within(missing).getByText('Wan 2.2-i2v-a14b')).not.toBeVisible();
    const usable = screen.getByTestId('studio-model-group-recommended');
    expect(within(usable).getByText('Wan 2.2 TI2V-5B')).toBeVisible();
  });

  it('studio read view without registry access shows the options only, without the provider strip', async () => {
    const calls = registryApi();
    renderStudio(<ModelCatalog mode="studio-read" />);
    expect(await screen.findByTestId('studio-model-group-recommended')).toHaveTextContent('Free · local');
    expect(screen.queryByTestId('studio-provider-strip')).toBeNull();
    expect(calls.some(({ route }) => route.includes('/admin/'))).toBe(false);
  });
});
