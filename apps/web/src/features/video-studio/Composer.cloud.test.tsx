import { HEADERS } from '@platform/contracts/dist/common';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { Composer } from './Composer';
import { memoryDrafts, raiseQuality } from './draft';
import type { AiModelOption } from './logic';
import {
  ALIBABA_ID,
  FAL_ID,
  PROJECT_ID,
  SCENE_ID,
  SHOT_ID,
  alibabaOption,
  falOption,
  job,
  modelOptions,
  modelLine,
  openMore,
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
const write = (text: string) => fireEvent.change(prompt(), { target: { value: text } });

/** Opens the list of models and chooses one of the paid rows by its position there. */
async function choose(row = 0) {
  fireEvent.click(modelLine());
  const group = await screen.findByTestId('studio-model-group-cloud');
  fireEvent.click(within(group).getAllByTestId('studio-model-option')[row]!);
  await screen.findByTestId('studio-cloud-pictures');
}
const picker = modelLine;
const expectQuality = (name: string) => expect(screen.getByRole('radio', { name })).toBeChecked();
const settingsIn = (call: Call) =>
  (
    call.body as {
      items: { modelId: string; input: { prompt: string; settings: unknown; references: unknown } }[];
    }
  ).items[0]!;

beforeEach(() => localStorage.clear());

describe('Composer with HappyWan', () => {
  it('opens on the cheapest ready HappyWan, with length and quality in sight and the rest behind one press (ru)', async () => {
    api();
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await waitFor(() => expect(picker()).toHaveTextContent('HappyWan · fal.ai'));
    expect(picker()).toHaveTextContent('Сменить');
    expect(screen.getByRole('radio', { name: '5 с' })).toBeChecked();
    // What each quality is good for is said before the payment, not on the finished film.
    expectQuality('480p: проба');
    expect(screen.getByRole('radio', { name: '720p: для зрителей' })).toBeInTheDocument();
    // Nothing to sell yet, so there is no price.
    expect(generate()).toHaveTextContent(/^Создать$/);
    // Nothing of the local recipe, and only one next step.
    expect(screen.queryByRole('radio', { name: 'Чистовое' })).toBeNull();
    // The field with its example says that a text is missing.
    expect(generate()).toBeDisabled();
    expect(screen.queryByTestId('studio-generate-blockers')).toBeNull();

    openMore();
    const seconds = screen.getByTestId('studio-seconds');
    expect(seconds).toHaveAttribute('min', '2');
    expect(seconds).toHaveAttribute('max', '45');
    expect(screen.getByTestId('studio-seconds-value')).toHaveTextContent('5 секунд');
    expect(screen.getByTestId('studio-sound')).toBeChecked();
    // One paid take.
    expect(screen.getByRole('radio', { name: '1' })).toBeChecked();
    expect(screen.queryByText('Для бесплатной модели')).toBeNull();
    expect(screen.queryByTestId('studio-film-words')).toBeNull();
    expect(screen.queryByTestId('studio-gpu-chip')).toBeNull();
    // One line about the language, at the text, and no helper that cannot be pressed.
    expect(screen.queryByText(/на английском или китайском/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Улучшить/ })).toBeNull();
  });

  it('changes to the free model and back, each with its own controls and its usual number of takes (ru)', async () => {
    api();
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await waitFor(() => expect(picker()).toHaveTextContent('HappyWan'));
    openMore();
    fireEvent.click(picker());
    const free = await screen.findByTestId('studio-model-group-recommended');
    fireEvent.click(within(free).getByTestId('studio-model-option'));
    await waitFor(() => expect(picker()).toHaveTextContent('Wan 2.2 TI2V-5B · бесплатно'));
    expect(screen.queryByTestId('studio-cloud-pictures')).toBeNull();
    expect(screen.getByRole('radio', { name: 'Чистовое' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '2' })).toBeChecked();
    expect(screen.getByText('Для бесплатной модели')).toBeInTheDocument();
    expect(screen.getByTestId('studio-film-words')).toBeChecked();
    await choose();
    expect(screen.getByRole('radio', { name: '1' })).toBeChecked();
    expect(screen.queryByText('Для бесплатной модели')).toBeNull();
  });

  it('remembers the model of this person on this computer, also for a shot opened after a reload (K-051)', async () => {
    api(undefined, [falOption(), alibabaOption({ eligible: true, exclusionReasons: [] })]);
    const { unmount } = renderStudio(<Composer context={sandbox} />);
    await waitFor(() => expect(picker()).toHaveTextContent('HappyWan · fal.ai'));
    await choose(1);
    expect(picker()).toHaveTextContent('HappyWan · Alibaba Model Studio');
    expect(Object.values({ ...localStorage })).toContain(ALIBABA_ID);
    unmount();

    renderStudio(
      <Composer context={{ kind: 'shot', projectId: PROJECT_ID, shot: shot({ prompt: 'She turns.' }) }} />,
    );
    await waitFor(() => expect(picker()).toHaveTextContent('HappyWan · Alibaba Model Studio'));
    await waitFor(() => expect(generate()).toBeEnabled());
    expect(screen.queryByTestId('studio-choose-model')).toBeNull();
  });

  it('without anything to shoot with it says one thing: connect HappyWan, with a button to the key (ru)', async () => {
    const deleted = option({ eligible: false, isRecommended: false, exclusionReasons: ['MODEL_DISABLED'] });
    const mock = option({
      modelId: SCENE_ID,
      key: 'dev-mock.testsrc@video',
      providerName: 'Dev mock',
      modelFamily: 'testsrc',
      isRecommended: true,
    });
    const noKey = falOption({ eligible: false, exclusionReasons: ['PROVIDER_NOT_CONFIGURED'] });
    const calls = api(({ route }) =>
      route.startsWith('GET /api/v1/ai/models')
        ? json(modelOptions([paidOption(), mock, deleted, alibabaOption(), noKey]))
        : undefined,
    );
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await waitFor(() => expect(picker()).toHaveTextContent('HappyWan · fal.ai'));
    const line = screen.getByTestId('studio-generate-blockers');
    expect(line).toHaveTextContent('Подключите HappyWan: нужен ключ fal.ai.');
    expect(line).not.toHaveTextContent('ComfyUI');
    // The empty text is the next line, not a second one.
    expect(line).not.toHaveTextContent('Напишите');
    const link = within(line).getByRole('link', { name: /^Подключить/ });
    expect(link).toHaveAttribute('href', '/admin/settings?tab=integrations');
    expect(within(line).queryByRole('button')).toBeNull();
    expect(generate()).toBeDisabled();
    expect(generate()).not.toHaveTextContent('бесплатно');
    write('A woman turns.');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls.some(({ route }) => route === 'POST /api/v1/ai/estimates')).toBe(false);
  });

  it('a repeated take of a free model that is gone comes back as one paid take, not as two (ru)', async () => {
    const calls = api();
    renderStudio(
      <Composer
        context={sandbox}
        apply={{ nonce: 1, values: { modelId: SCENE_ID, prompt: 'She turns.', takes: 2 } }}
      />,
      { segment: 'ru' },
    );
    await waitFor(() => expect(generate()).toHaveTextContent('Создать · ≈ 0,13 $'));
    await waitFor(() => expect(calls.some(({ route }) => route === 'POST /api/v1/ai/estimates')).toBe(true));
    expect(settingsIn(calls.find(({ route }) => route === 'POST /api/v1/ai/estimates')!)).toMatchObject({
      modelId: FAL_ID,
      input: { settings: { count: 1 } },
    });
    // Two are still possible, when somebody asks for them.
    openMore();
    fireEvent.click(screen.getByRole('radio', { name: '2' }));
    expect(generate()).toHaveTextContent('Создать 2 дубля · ≈ 0,25 $');
  });

  it('names the price on the button and follows every change of it (ru)', async () => {
    api(({ route }) =>
      route === 'POST /api/v1/ai/estimates' ? apiError('SERVICE_UNAVAILABLE', 503) : undefined,
    );
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    // An empty form has nothing to sell yet.
    await screen.findByTestId('studio-resolution-480p');
    expect(generate()).toHaveTextContent(/^Создать$/);
    write('A woman turns.');
    // Half a cent is rounded up: the dialog never asks for more than the button said.
    await waitFor(() => expect(generate()).toHaveTextContent('Создать · ≈ 0,13 $'));
    fireEvent.click(screen.getByRole('radio', { name: '10 с' }));
    fireEvent.click(within(screen.getByTestId('studio-resolution-720p')).getByRole('radio'));
    expect(generate()).toHaveTextContent('Создать · ≈ 0,50 $');
    openMore();
    // A length of its own gets a chip too.
    fireEvent.change(screen.getByTestId('studio-seconds'), { target: { value: '12' } });
    expect(screen.getByRole('radio', { name: '12 с' })).toBeChecked();
    expect(generate()).toHaveTextContent('Создать · ≈ 0,60 $');
    fireEvent.click(screen.getByRole('radio', { name: '2' }));
    expect(generate()).toHaveTextContent('Создать 2 дубля · ≈ 1,20 $');
  });

  it('starts a new or a smaller shot of the series with the quality of the last take, and changes no other (ru)', async () => {
    const start = `POST /api/v1/studio/shots/${SHOT_ID}/generate`;
    const calls = api(({ route, body }) => {
      if (route === `PUT /api/v1/studio/shots/${SHOT_ID}/prompt`) return json(shot());
      if (route !== start) return undefined;
      return (body as { estimateToken?: string }).estimateToken
        ? json({ outcome: 'STARTED', jobs: [job()], result: null })
        : json({ outcome: 'ESTIMATE', estimate: paidEstimate() });
    });
    /** As the script writes a new shot: in the cheapest quality. */
    const ofScript = {
      resolution: '480p',
      durationSec: 5,
      aspectRatio: '9:16' as const,
      fps: 24,
      nativeAudio: true,
    };
    const open = async (change: Parameters<typeof shot>[0] = {}, projectId = PROJECT_ID) => {
      const view = renderStudio(
        <Composer
          autosaveMs={40}
          context={{
            kind: 'shot',
            projectId,
            shot: shot({ prompt: 'She turns.', settings: ofScript, ...change }),
          }}
        />,
        { segment: 'ru' },
      );
      await waitFor(() => expect(picker()).toHaveTextContent('HappyWan · fal.ai'));
      return view;
    };
    const first = await open();
    expectQuality('480p: проба');
    fireEvent.click(screen.getByRole('radio', { name: '720p: для зрителей' }));
    await waitFor(() => expect(generate()).toBeEnabled());
    fireEvent.click(generate());
    fireEvent.click(await screen.findByRole('button', { name: /^Создать за/ }));
    await waitFor(() => expect(calls.filter(({ route }) => route === start)).toHaveLength(2));
    first.unmount();
    sessionStorage.clear();

    const second = await open();
    expectQuality('720p: для зрителей');
    expect(generate()).toHaveTextContent('Создать · ≈ 0,25 $');
    second.unmount();
    // A series is shot again for viewers: 720p is chosen once, not in every shot. The price stands on the button.
    const again = await open({ status: 'GENERATED' });
    expectQuality('720p: для зрителей');
    expect(generate()).toHaveTextContent('Создать · ≈ 0,25 $');
    again.unmount();
    // A larger shot stays large, and another series knows nothing of this one.
    const large = await open({ status: 'GENERATED', settings: { ...ofScript, resolution: '1080p' } });
    expectQuality('1080p');
    large.unmount();
    await open({}, SCENE_ID);
    expectQuality('480p: проба');
  });

  it('opens a kept form with the larger quality that a button of the board has named (ru)', async () => {
    api();
    const draft = memoryDrafts()('shot');
    const context = { kind: 'shot' as const, projectId: PROJECT_ID, shot: shot({ prompt: 'She turns.' }) };
    const open = () => renderStudio(<Composer context={context} draft={draft} />, { segment: 'ru' });
    const first = open();
    fireEvent.change(await screen.findByTestId('studio-prompt'), { target: { value: 'She turns away.' } });
    await waitFor(() => expect(picker()).toHaveTextContent('HappyWan · fal.ai'));
    expectQuality('480p: проба');
    first.unmount();
    raiseQuality(draft, '720p');
    const second = open();
    await waitFor(() => expect(picker()).toHaveTextContent('HappyWan · fal.ai'));
    expectQuality('720p: для зрителей');
    expect(screen.getByTestId('studio-prompt')).toHaveValue('She turns away.');
    second.unmount();
    raiseQuality(draft, '480p');
    expect(draft.read()!.values.resolution).toBe('720p');
  });

  it('takes the total of the server only for exactly the request that it was asked for (ru)', async () => {
    api(({ route, body }) => {
      if (route !== 'POST /api/v1/ai/estimates') return undefined;
      const { durationSec } = (body as { items: { input: { settings: { durationSec: number } } }[] })
        .items[0]!.input.settings;
      return durationSec === 5
        ? json(paidEstimate({ totalMicrosUsd: 900_000 }))
        : apiError('SERVICE_UNAVAILABLE', 503);
    });
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await screen.findByTestId('studio-resolution-480p');
    write('A woman turns.');
    expect(generate()).toHaveTextContent('≈ 0,13 $');
    await waitFor(() => expect(generate()).toHaveTextContent('≈ 0,90 $'), { timeout: 3000 });
    fireEvent.click(screen.getByRole('radio', { name: '10 с' }));
    expect(generate()).toHaveTextContent('≈ 0,25 $');
  });

  it('keeps what stopped a take in sight while he types, and forgets it with the text (ru)', async () => {
    const calls = api(({ route }) =>
      route === 'POST /api/v1/ai/estimates'
        ? json(
            paidEstimate({
              estimateToken: null,
              blockers: [{ code: 'BUDGET_NOT_SET', message: 'server text', itemIndex: null }],
            }),
          )
        : undefined,
    );
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await screen.findByTestId('studio-resolution-480p');
    write('A woman turns.');
    const reason = () => screen.getByTestId('studio-generate-blockers');
    await waitFor(() => expect(reason()).toHaveTextContent('Лимит расходов не задан'), { timeout: 3000 });
    write('A woman turns away.');
    expect(reason()).toHaveTextContent('Лимит расходов не задан');
    await waitFor(() => expect(calls.filter(({ route }) => route.endsWith('/estimates'))).toHaveLength(2), {
      timeout: 3000,
    });
    expect(reason()).toHaveTextContent('Лимит расходов не задан');
    write('');
    await waitFor(() => expect(screen.queryByTestId('studio-generate-blockers')).toBeNull(), {
      timeout: 3000,
    });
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
    openMore();
    expect(await screen.findByTestId('studio-limit-left')).toHaveTextContent(
      'Останется в лимите: 4,85 $ на сегодня, 19,85 $ на месяц.',
    );
    fireEvent.click(generate());

    const dialog = await screen.findByTestId('studio-cost-dialog');
    expect(dialog).toHaveTextContent('Создать за 0,125 $?');
    // In sight: the price, the length and until when it can be taken back. The rest opens with a press.
    await waitFor(() =>
      expect(within(dialog).getByText('Отменить можно, пока продавец не начал снимать.')).toBeVisible(),
    );
    expect(within(dialog).getByText('5 секунд')).toBeVisible();
    const details = within(dialog).getByTestId('studio-cost-details');
    expect(within(details).getByText(/^Останется в лимите:/)).not.toBeVisible();
    expect(within(details).getByText('fal.ai')).not.toBeVisible();
    fireEvent.click(within(details).getByText('Подробнее'));
    expect(details).toHaveTextContent('Продавецfal.ai');
    expect(details).toHaveTextContent('5 секунд, 480p, со звуком');
    expect(details).toHaveTextContent('Цена без налогов');
    expect(details).toHaveTextContent('Если fal.ai не примет текст или фото, деньги могут всё равно списать');
    expect(details).toHaveTextContent('в лимите отложено 0,15 $');
    expect(dialog).not.toHaveTextContent('422');
    // A clip on its own needs nobody.
    expect(dialog).not.toHaveTextContent('Актёры');
    // Nothing is bought before the answer.
    expect(calls.filter(({ route }) => route === 'POST /api/v1/ai/jobs')).toHaveLength(1);
    fireEvent.click(await within(dialog).findByRole('button', { name: /^Создать за 0,125/ }));

    await waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    const [first, second] = calls.filter(({ route }) => route === 'POST /api/v1/ai/jobs') as [Call, Call];
    expect(settingsIn(first)).toMatchObject({
      modelId: FAL_ID,
      input: {
        // Exactly the words of the form: the English ones belong to the free model.
        prompt: 'A woman turns to the window.',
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
    expect(dialog).toHaveTextContent('0.56');
    expect(dialog).toHaveTextContent('Alibaba does not charge for a failed video.');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByTestId('studio-cost-dialog')).toBeNull());
  });

  it('without a key it can be chosen, and says so with a link to the keys (ru)', async () => {
    const calls = api();
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await waitFor(() => expect(generate()).toBeInTheDocument());
    write('A woman turns.');
    await choose(1);
    const blockers = screen.getByTestId('studio-generate-blockers');
    expect(blockers).toHaveTextContent('Подключите HappyWan: нужен ключ Alibaba Model Studio.');
    expect(within(blockers).getByTestId('studio-fix-link')).toHaveAttribute(
      'href',
      '/admin/settings?tab=integrations',
    );
    expect(generate()).toBeDisabled();
    // The price is still there: 5 seconds at 0.05 and 12 percent VAT.
    expect(generate()).toHaveTextContent('Создать · ≈ 0,28 $');
    await new Promise((resolve) => setTimeout(resolve, 50));
    const paid = calls.filter(
      (call) => call.route === 'POST /api/v1/ai/estimates' && settingsIn(call).modelId === ALIBABA_ID,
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
    fireEvent.click(await within(dialog).findByRole('button', { name: /^Создать за/ }));
    expect(await screen.findByTestId('studio-generate-error')).toHaveTextContent(
      'Цена изменилась, или подтверждение устарело. Ничего не отправлено',
    );
    expect(generate()).toBeEnabled();
  });

  it('says that a pasted negative prompt is read as a wish (ru)', async () => {
    api();
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await waitFor(() => expect(generate()).toBeInTheDocument());
    // Over 4,000 characters nothing in the text is changed, so he has to take them out himself.
    write(`${'She turns. '.repeat(400)}\n\nNegative prompt: cartoon, plastic skin`);
    await choose();
    expect(screen.getByTestId('studio-lint')).toHaveTextContent(
      'Уберите «Negative prompt»: модель прочтёт эти слова как пожелание',
    );
    await waitFor(() => expect(generate()).toBeEnabled());
    write('She turns.');
    expect(screen.queryByTestId('studio-lint')).toBeNull();
  });

  it.each([
    ['REAL_PERSON', 'Илон Маск', 'Это имя настоящего человека: Илон Маск. Замените его'],
    ['PROTECTED_WORK', 'Batman', 'Это чужой фильм или герой: Batman. Замените его'],
    ['MINORS', '16-летний', 'Студия снимает только взрослых: 16-летний'],
  ])('says in Russian which words the server does not take: %s (ru)', async (rule, word, line) => {
    api(({ route }) =>
      route === 'POST /api/v1/ai/estimates'
        ? json(
            paidEstimate({
              estimateToken: null,
              blockers: [
                {
                  code: 'PROMPT_BLOCKED',
                  message: `Prompt blocked: ${rule}`,
                  itemIndex: 0,
                  found: { rule, word },
                },
              ],
            }),
          )
        : undefined,
    );
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await screen.findByTestId('studio-resolution-480p');
    write('Somebody turns.');
    const reason = () => screen.getByTestId('studio-generate-blockers');
    await waitFor(() => expect(reason()).toHaveTextContent(line), { timeout: 3000 });
    expect(reason()).not.toHaveTextContent('Prompt blocked');
    expect(generate()).toBeDisabled();
  });

  it('keeps the chosen model through a visit to the frame mode', async () => {
    api();
    renderStudio(<Composer context={sandbox} />);
    await waitFor(() => expect(generate()).toBeInTheDocument());
    await choose();
    openMore();
    fireEvent.click(screen.getByRole('tab', { name: 'Picture' }));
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
            prompt: 'She turns.',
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
    await waitFor(() => expect(picker()).toHaveTextContent('HappyWan · fal.ai'));
    expect(screen.getByRole('radio', { name: '9 s' })).toBeChecked();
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
