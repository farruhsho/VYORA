import { HEADERS } from '@platform/contracts/dist/common';
import { PROMPT_SUFFIX } from '@platform/contracts/dist/video-studio';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { Composer } from './Composer';
import type { AiModelOption } from './logic';
import {
  FAL_ID,
  PROJECT_ID,
  SCENE_ID,
  SHOT_ID,
  alibabaOption,
  falOption,
  job,
  modelOptions,
  option,
  paidEstimate,
  paidOption,
  primeOption,
  renderStudio,
  shot,
} from './testing';

type Answer = (call: Call) => Response | undefined;

/** A working local model beside the three rows of HappyWan; `extra` answers first. */
function api(
  extra: Answer = () => undefined,
  cloud: AiModelOption[] = [falOption(), alibabaOption(), primeOption()],
) {
  return stubApi((call) => {
    const own = extra(call);
    if (own) return own;
    if (call.route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([option(), ...cloud]));
    if (call.route === 'POST /api/v1/ai/estimates') return json(paidEstimate());
    return undefined;
  });
}
const sandbox = { kind: 'sandbox' as const, projectId: PROJECT_ID };
const prompt = () => screen.getByTestId('studio-prompt');
const generate = () => screen.getByTestId('studio-generate');
const write = (text: string) => fireEvent.change(prompt(), { target: { value: `${text} ${PROMPT_SUFFIX}` } });

/** Opens the list of models and chooses one of the paid rows by its position there. */
async function choose(row = 0) {
  fireEvent.click(screen.getByTestId('studio-model-picker'));
  const group = await screen.findByTestId('studio-model-group-cloud');
  fireEvent.click(within(group).getAllByTestId('studio-model-option')[row]!);
  await screen.findByTestId('studio-cloud-pictures');
}
const settingsIn = (call: Call) =>
  (call.body as { items: { modelId: string; input: { settings: unknown; references: unknown } }[] })
    .items[0]!;

describe('Composer with HappyWan', () => {
  it('starts with the local model and changes to seconds, quality and sound when HappyWan is chosen (ru)', async () => {
    api();
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await waitFor(() =>
      expect(screen.getByTestId('studio-model-picker')).toHaveTextContent('Wan 2.2 TI2V-5B'),
    );
    expect(screen.queryByTestId('studio-cloud-pictures')).toBeNull();

    await choose();
    const picker = screen.getByTestId('studio-model-picker');
    expect(picker).toHaveTextContent('HappyWan');
    expect(picker).toHaveTextContent('Платно');
    expect(picker).toHaveTextContent('Продавец: fal.ai');
    const seconds = screen.getByTestId('studio-seconds');
    expect(seconds).toHaveAttribute('min', '2');
    expect(seconds).toHaveAttribute('max', '45');
    expect(screen.getByTestId('studio-seconds-value')).toHaveTextContent('5 секунд');
    expect(screen.getByTestId('studio-resolution-480p')).toHaveTextContent('0,025 $/с');
    expect(screen.getByTestId('studio-resolution-1080p')).toHaveTextContent('0,10 $/с');
    expect(screen.getByTestId('studio-sound')).toBeChecked();
    // One paid take, and nothing of the local recipe.
    expect(screen.getByRole('radio', { name: '1' })).toBeChecked();
    expect(screen.queryByText('704×1280 (финал)')).toBeNull();
    expect(screen.queryByText('Сид')).toBeNull();
    expect(screen.getByTestId('studio-cloud-prompt-note')).toHaveTextContent('на английском или китайском');
  });

  it('without a free video model it opens on no model, leads to HappyWan and never names ComfyUI first (ru)', async () => {
    const deleted = option({ eligible: false, isRecommended: false, exclusionReasons: ['MODEL_DISABLED'] });
    const mock = option({
      modelId: SCENE_ID,
      key: 'dev-mock.testsrc@video',
      providerName: 'Dev mock',
      modelFamily: 'testsrc',
      isRecommended: true,
    });
    api(({ route }) =>
      route.startsWith('GET /api/v1/ai/models')
        ? json(modelOptions([paidOption(), mock, deleted, falOption()]))
        : undefined,
    );
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    const blockers = await screen.findByTestId('studio-generate-blockers');
    await waitFor(() => expect(blockers).toHaveTextContent('HappyWan снимает через интернет, платно'));
    expect(blockers).not.toHaveTextContent('ComfyUI');
    expect(blockers).not.toHaveTextContent('нет разрешения владельца');
    const picker = screen.getByTestId('studio-model-picker');
    expect(picker).toHaveTextContent('Выберите модель');
    expect(picker).not.toHaveTextContent('testsrc');
    expect(generate()).toBeDisabled();
    expect(generate()).not.toHaveTextContent('бесплатно');

    fireEvent.click(screen.getByTestId('studio-choose-model'));
    const group = await screen.findByTestId('studio-model-group-cloud');
    fireEvent.click(within(group).getAllByTestId('studio-model-option')[0]!);
    await screen.findByTestId('studio-cloud-pictures');
    expect(generate()).toHaveTextContent('Создать, 0,125 $');
  });

  it('names the exact price on the button and follows every change of it (ru)', async () => {
    api(({ route }) =>
      route === 'POST /api/v1/ai/estimates' ? apiError('SERVICE_UNAVAILABLE', 503) : undefined,
    );
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await waitFor(() => expect(generate()).toBeInTheDocument());
    await choose();
    expect(generate()).toHaveTextContent('Создать, 0,125 $');
    fireEvent.change(screen.getByTestId('studio-seconds'), { target: { value: '10' } });
    fireEvent.click(within(screen.getByTestId('studio-resolution-720p')).getByRole('radio'));
    expect(generate()).toHaveTextContent('Создать, 0,50 $');
    fireEvent.click(screen.getByRole('radio', { name: '2' }));
    expect(generate()).toHaveTextContent('Создать 2 дубля, 1,00 $');
  });

  it('asks with the price of the server and sends exactly what was confirmed (ru)', async () => {
    const calls = api(({ route, body }) => {
      if (route !== 'POST /api/v1/ai/jobs') return undefined;
      return (body as { estimateToken?: string }).estimateToken
        ? json({ outcome: 'STARTED', jobs: [job({ modelKey: 'fal-ai.happywan@2026-12-07' })], result: null })
        : json({ outcome: 'ESTIMATE', estimate: paidEstimate({ estimateToken: 'token-of-the-price-0001' }) });
    });
    const onSubmitted = vi.fn();
    renderStudio(<Composer context={sandbox} onSubmitted={onSubmitted} />, { segment: 'ru' });
    await waitFor(() => expect(generate()).toBeInTheDocument());
    write('A woman turns to the window.');
    await choose();
    await waitFor(() => expect(generate()).toBeEnabled());
    expect(await screen.findByTestId('studio-limit-left')).toHaveTextContent(
      'Останется в лимите: 4,85 $ на сегодня, 19,85 $ на месяц.',
    );
    fireEvent.click(generate());

    const dialog = await screen.findByTestId('studio-cost-dialog');
    expect(dialog).toHaveTextContent('Создать за 0,125 $?');
    const rows = within(dialog).getByTestId('studio-cost-rows');
    expect(rows).toHaveTextContent('Продавецfal.ai');
    expect(rows).toHaveTextContent('5 секунд, 480p, со звуком');
    expect(rows).toHaveTextContent('Всего0,125 $');
    expect(dialog).toHaveTextContent('Цена без налогов');
    expect(dialog).toHaveTextContent('с кодом 422');
    expect(dialog).toHaveTextContent('в лимите отложено 0,15 $');
    // Nothing is bought before the answer.
    expect(calls.filter(({ route }) => route === 'POST /api/v1/ai/jobs')).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole('button', { name: /^Создать за 0,125/ }));

    await waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    const [first, second] = calls.filter(({ route }) => route === 'POST /api/v1/ai/jobs') as [Call, Call];
    expect(settingsIn(first)).toMatchObject({
      modelId: FAL_ID,
      input: {
        references: [],
        settings: {
          resolution: '480p',
          durationSec: 5,
          aspectRatio: '9:16',
          fps: 24,
          nativeAudio: true,
          count: 1,
        },
      },
    });
    expect((second.body as { estimateToken: string }).estimateToken).toBe('token-of-the-price-0001');
    expect((second.body as { items: unknown }).items).toEqual((first.body as { items: unknown }).items);
    expect(second.headers.get(HEADERS.idempotencyKey)).not.toBe(first.headers.get(HEADERS.idempotencyKey));
  });

  it('shows the VAT of Alibaba in the question', async () => {
    api(
      ({ route }) =>
        route === 'POST /api/v1/ai/jobs'
          ? json({
              outcome: 'ESTIMATE',
              estimate: paidEstimate(
                { totalMicrosUsd: 560_000 },
                {
                  seller: 'Alibaba Model Studio',
                  perSecondMicrosUsd: 100_000,
                  netMicrosUsd: 500_000,
                  taxMicrosUsd: 60_000,
                  tax: { percent: 12, note: 'VAT', sourceUrl: null },
                  validUntil: null,
                },
              ),
            })
          : undefined,
      [falOption(), alibabaOption({ eligible: true, exclusionReasons: [] })],
    );
    renderStudio(<Composer context={sandbox} />);
    await waitFor(() => expect(generate()).toBeInTheDocument());
    write('A woman turns.');
    await choose(1);
    await waitFor(() => expect(generate()).toBeEnabled());
    fireEvent.click(generate());
    const dialog = await screen.findByTestId('studio-cost-dialog');
    expect(dialog).toHaveTextContent('12% VAT$0.06');
    expect(dialog).toHaveTextContent('Total$0.56');
    expect(dialog).toHaveTextContent('Alibaba does not charge for a failed video.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByTestId('studio-cost-dialog')).toBeNull());
  });

  it('without a key it can be chosen, and says so with a link to the keys (ru)', async () => {
    const calls = api();
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await waitFor(() => expect(generate()).toBeInTheDocument());
    write('A woman turns.');
    await choose(1);
    const blockers = screen.getByTestId('studio-generate-blockers');
    expect(blockers).toHaveTextContent('Нет ключа Alibaba Model Studio');
    expect(within(blockers).getByTestId('studio-fix-link')).toHaveAttribute(
      'href',
      '/admin/settings?tab=integrations',
    );
    expect(generate()).toBeDisabled();
    // The price is still there: 5 seconds at 0.05 and 12 percent VAT.
    expect(generate()).toHaveTextContent('Создать, 0,28 $');
    await new Promise((resolve) => setTimeout(resolve, 50));
    const paid = calls.filter(
      (call) => call.route === 'POST /api/v1/ai/estimates' && settingsIn(call).modelId !== undefined,
    );
    expect(paid).toEqual([]);
  });

  it.each([
    ['BUDGET_NOT_SET', 'Лимит расходов не задан'],
    [
      'BUDGET_EXCEEDED',
      'Не хватает лимита на сегодня: нужно 0,125 $ (цена и запас на секунду), осталось 0,04 $.',
    ],
  ] as const)('%s links to the limits (ru)', async (code, text) => {
    const estimate = paidEstimate({
      estimateToken: null,
      blockers: [{ code, message: 'server text', itemIndex: null }],
    });
    estimate.budgets[0] = {
      ...estimate.budgets[0]!,
      remainingMicrosUsd: 40_000,
      remainingAfterMicrosUsd: -85_000,
    };
    api(({ route }) => (route === 'POST /api/v1/ai/estimates' ? json(estimate) : undefined));
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await waitFor(() => expect(generate()).toBeInTheDocument());
    write('A woman turns.');
    await choose();
    await waitFor(() => expect(screen.getByTestId('studio-generate-blockers')).toHaveTextContent(text));
    expect(screen.getByTestId('studio-fix-link')).toHaveAttribute('href', '/admin/ai/settings');
    expect(generate()).toBeDisabled();
  });

  it('a price that changed after the question is explained and can be tried again (ru)', async () => {
    api(({ route, body }) => {
      if (route !== 'POST /api/v1/ai/jobs') return undefined;
      return (body as { estimateToken?: string }).estimateToken
        ? apiError('GONE', 410)
        : json({ outcome: 'ESTIMATE', estimate: paidEstimate() });
    });
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await waitFor(() => expect(generate()).toBeInTheDocument());
    write('A woman turns.');
    await choose();
    await waitFor(() => expect(generate()).toBeEnabled());
    fireEvent.click(generate());
    const dialog = await screen.findByTestId('studio-cost-dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Создать за/ }));
    expect(await screen.findByTestId('studio-generate-error')).toHaveTextContent(
      'Цена изменилась, или подтверждение устарело. Ничего не отправлено',
    );
    expect(generate()).toBeEnabled();
  });

  it('warns about Russian text in the prompt and does not stop it (ru)', async () => {
    api();
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await waitFor(() => expect(generate()).toBeInTheDocument());
    write('Она оборачивается.');
    await choose();
    expect(screen.getByTestId('studio-cloud-cyrillic')).toHaveTextContent('В промпте есть русский текст');
    await waitFor(() => expect(generate()).toBeEnabled());
    write('She turns.');
    expect(screen.queryByTestId('studio-cloud-cyrillic')).toBeNull();
  });

  it('keeps the chosen model through a visit to the frame mode', async () => {
    api();
    renderStudio(<Composer context={sandbox} />);
    await waitFor(() => expect(generate()).toBeInTheDocument());
    await choose();
    fireEvent.click(screen.getByRole('tab', { name: 'Frame' }));
    await waitFor(() => expect(screen.queryByTestId('studio-cloud-pictures')).toBeNull());
    fireEvent.click(screen.getByRole('tab', { name: 'Video' }));
    expect(await screen.findByTestId('studio-cloud-pictures')).toBeInTheDocument();
  });

  it('numbers the reference pictures as the prompt names them, and sends their kinds', async () => {
    const calls = api();
    renderStudio(
      <Composer
        context={sandbox}
        apply={{
          nonce: 1,
          values: {
            modelId: FAL_ID,
            prompt: 'Image 1 walks to Image 2.',
            source: 'pictures',
            pictures: [
              { assetId: SHOT_ID, thumbnailUrl: null, name: 'face.png', kind: 'FACE_FRONT' },
              { assetId: PROJECT_ID, thumbnailUrl: null, name: 'street.png', kind: 'STYLE' },
            ],
          },
        }}
      />,
    );
    const list = await screen.findByTestId('studio-pictures');
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((entry) => entry.textContent),
    ).toEqual([expect.stringContaining('Image 1'), expect.stringContaining('Image 2')]);
    await waitFor(() => expect(calls.some(({ route }) => route === 'POST /api/v1/ai/estimates')).toBe(true));
    const last = calls.filter(({ route }) => route === 'POST /api/v1/ai/estimates').at(-1)!;
    expect(settingsIn(last).input.references).toEqual([
      { assetId: SHOT_ID, kind: 'FACE_FRONT' },
      { assetId: PROJECT_ID, kind: 'STYLE' },
    ]);
    fireEvent.click(within(list).getByRole('button', { name: 'Remove Image 1' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(list).toHaveTextContent('Image 1');
  });

  it('a shot made with HappyWan is not changed by opening it, and keeps its seconds while its text is edited', async () => {
    const calls = api(({ route }) =>
      route === `PUT /api/v1/studio/shots/${SHOT_ID}/prompt` ? json(shot()) : undefined,
    );
    renderStudio(
      <Composer
        autosaveMs={40}
        context={{
          kind: 'shot',
          projectId: PROJECT_ID,
          shot: shot({
            prompt: `She turns. ${PROMPT_SUFFIX}`,
            settings: {
              resolution: '720p',
              durationSec: 9,
              aspectRatio: '9:16',
              fps: 24,
              nativeAudio: false,
            },
          }),
        }}
      />,
    );
    await waitFor(() =>
      expect(screen.getByTestId('studio-model-picker')).toHaveTextContent('Wan 2.2 TI2V-5B'),
    );
    await new Promise((resolve) => setTimeout(resolve, 150));
    const saves = () => calls.filter(({ route }) => route.startsWith('PUT'));
    expect(saves()).toEqual([]);
    write('She turns slowly.');
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0]!.body).toMatchObject({
      settings: { resolution: '720p', durationSec: 9, nativeAudio: false },
    });
  });
});
