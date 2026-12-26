/**
 * The paid start of a shot: what is priced, what the question names and what the server starts must be one and the same. The
 * server of these tests keeps the shot and binds its price to it, as the real one does (apps/backend, estimate-token.ts).
 */
import type { Shot } from '@platform/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '@/features/studio-actors/api';
import { AREN_ID, actor, reference, uuid } from '@/features/studio-actors/testing';
import { apiError, json, stubApi } from '../../../test/network';
import { Composer } from './Composer';
import {
  PROJECT_ID,
  SHOT_ID,
  falOption,
  job,
  modelOptions,
  page,
  paidEstimate,
  renderStudio,
  shot,
} from './testing';

interface Stored {
  prompt: string;
  references: { assetId: string; kind: string }[];
}
const PUT = `PUT /api/v1/studio/shots/${SHOT_ID}/prompt`;
const START = `POST /api/v1/studio/shots/${SHOT_ID}/generate`;
const aren = actor({ id: AREN_ID, name: 'Арен', mainReferences: [reference(3, 'FACE_FRONT')] });

const generate = () => screen.getByTestId('studio-generate');
const write = (text: string) =>
  fireEvent.change(screen.getByTestId('studio-prompt'), { target: { value: text } });
const ready = () => waitFor(() => expect(generate()).toBeEnabled(), { timeout: 3000 });
const question = () => screen.findByTestId('studio-cost-dialog');
const accept = async () =>
  fireEvent.click(await within(await question()).findByRole('button', { name: /^Создать за/ }));
const refusal = () => screen.findByTestId('studio-generate-error');

function server({ actors = [actor(), aren] }: { actors?: Actor[] } = {}) {
  const state = {
    actors,
    stored: null as Stored | null,
    /** What was really bought. */
    bought: [] as Stored[],
    failSaves: false,
    /** Runs when the first call for the price has come, before it is answered. */
    beforePrice: () => {},
  };
  const calls = stubApi(({ route, body }) => {
    if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([falOption()]));
    if (route.startsWith(`GET /api/v1/studio/projects/${PROJECT_ID}/characters`))
      return json(page(state.actors));
    if (route === 'POST /api/v1/ai/estimates') return json(paidEstimate());
    if (route === PUT) {
      if (state.failSaves) return apiError('INTERNAL_ERROR', 500);
      state.stored = body as Stored;
      return json(shot({ prompt: state.stored.prompt }));
    }
    if (route === START) {
      const { estimateToken } = body as { estimateToken?: string };
      if (!estimateToken) {
        state.beforePrice();
        const token = JSON.stringify(state.stored);
        return json({ outcome: 'ESTIMATE', estimate: paidEstimate({ estimateToken: token }) });
      }
      if (estimateToken !== JSON.stringify(state.stored))
        return apiError('VALIDATION_FAILED', 422, {
          details: [{ path: 'body.estimateToken', code: 'custom', message: 'another request' }],
        });
      state.bought.push(state.stored!);
      return json({ outcome: 'STARTED', jobs: [job()], result: null });
    }
    return undefined;
  });
  return Object.assign(state, {
    calls,
    count: (which: string) => calls.filter((c) => c.route === which).length,
  });
}

const open = (change: Partial<Shot> = {}, autosaveMs?: number) =>
  renderStudio(
    <Composer
      context={{ kind: 'shot', projectId: PROJECT_ID, shot: shot({ prompt: 'Лена ждёт.', ...change }) }}
      {...(autosaveMs === undefined ? {} : { autosaveMs })}
    />,
    { segment: 'ru' },
  );

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe('a paid start', () => {
  it('buys the last typed words when the button is pressed at once', async () => {
    const api = server();
    open();
    await ready();
    // The price on the button is asked anew only 0.6 s after the last letter.
    write('Лена ждёт у двери.');
    fireEvent.click(generate());
    await accept();
    await waitFor(() => expect(api.bought).toHaveLength(1));
    expect(api.bought[0]!.prompt).toMatch(/\n\nЛена ждёт у двери\.$/);
    expect(api.count(START)).toBe(2);
  });

  it('starts once, however often the button and the keys are pressed', async () => {
    const api = server();
    open();
    await ready();
    fireEvent.click(generate());
    fireEvent.click(generate());
    fireEvent.keyDown(screen.getByTestId('studio-prompt'), { key: 'Enter', ctrlKey: true });
    await accept();
    await waitFor(() => expect(api.bought).toHaveLength(1));
    expect(api.count(START)).toBe(2);
  });

  it('buys what the question names, also when another tab has written the shot meanwhile', async () => {
    const api = server();
    open();
    await ready();
    fireEvent.click(generate());
    expect(await question()).toHaveTextContent('АктёрыЛена');
    api.stored = { prompt: 'Арен один.', references: [] };
    await accept();
    await waitFor(() => expect(api.bought).toHaveLength(1));
    expect(api.bought[0]!.prompt).toMatch(/^Image 1 is Лена, face\. .*\n\nЛена ждёт\.$/);
  });

  it('buys nothing when the price was made for the words of another tab, and says so', async () => {
    const api = server();
    api.beforePrice = () => {
      api.stored = { prompt: 'Арен один.', references: [] };
    };
    open();
    await ready();
    fireEvent.click(generate());
    await accept();
    expect(await refusal()).toHaveTextContent(
      'Текст или актёры изменились, пока вы нажимали. Ничего не куплено. Проверьте и нажмите ещё раз.',
    );
    expect(api.bought).toEqual([]);
    expect(generate()).toBeEnabled();
  });

  it('does not save other words while the question stands there', async () => {
    const api = server();
    open({}, 20);
    await ready();
    fireEvent.click(generate());
    // Typed after the press, before the question came.
    write('Лена ждёт и плачет.');
    await question();
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(api.stored!.prompt).toMatch(/Лена ждёт\.$/);
    await accept();
    await waitFor(() => expect(api.bought).toHaveLength(1));
    expect(api.bought[0]!.prompt).toMatch(/Лена ждёт\.$/);
    // The new words are saved as soon as the take has started.
    await waitFor(() => expect(api.stored!.prompt).toMatch(/Лена ждёт и плачет\.$/));
  });

  it('buys nothing when the shot could not be saved', async () => {
    const api = server();
    open();
    await ready();
    fireEvent.click(generate());
    await question();
    api.failSaves = true;
    await accept();
    expect(await refusal()).toHaveTextContent(
      'Шот не сохранился, поэтому ничего не куплено. Нажмите ещё раз.',
    );
    expect(api.bought).toEqual([]);
  });

  it('takes the photos that the actors have now', async () => {
    const api = server();
    open();
    await ready();
    // In another tab Лена got a new photo of her face, and the old full height was taken away.
    api.actors = [actor({ mainReferences: [reference(9, 'FACE_FRONT')] }), aren];
    fireEvent.click(generate());
    await accept();
    await waitFor(() => expect(api.bought).toHaveLength(1));
    expect(api.bought[0]!.references).toEqual([{ assetId: uuid(8009), kind: 'FACE_FRONT' }]);
  });

  it.each([
    ['was deleted', [aren]],
    ['has no photo any more', [actor({ mainReferences: [] }), aren]],
  ])('stops before the price when an actor %s in the meantime', async (_what, actors) => {
    const api = server();
    open();
    await ready();
    api.actors = actors;
    fireEvent.click(generate());
    expect(await refusal()).toHaveTextContent('Текст или актёры изменились');
    expect(api.count(START)).toBe(0);
    // Pressed again, the question says that nobody plays.
    await ready();
    fireEvent.click(generate());
    expect(await question()).toHaveTextContent('Актёрыникто не выбран');
  });
});

describe('who is in the picture', () => {
  const chosen = async (name: string) =>
    (await screen.findByRole('button', { name })).getAttribute('aria-pressed');

  it('is chosen, and who is only heard or spoken of is not (ru)', async () => {
    server();
    open({
      description: '07 · Арен отвечает\nНачало: Лена с телефоном.\nРеплика: Арен (за кадром): «Лена?»',
      prompt: '',
    });
    await waitFor(async () => expect(await chosen('Лена')).toBe('true'));
    expect(await chosen('Арен')).toBe('false');
    expect(screen.queryByTestId('studio-actors-unchosen')).toBeNull();
  });

  it('is said in one line when the text names somebody who is not chosen, also before the price (ru)', async () => {
    server();
    open({ prompt: 'Лена звонит Арену.' });
    await ready();
    expect(await chosen('Арен')).toBe('false');
    const line = 'В тексте есть Арен, но этот актёр не выбран.';
    expect(screen.getByTestId('studio-actors-unchosen')).toHaveTextContent(line);
    fireEvent.click(generate());
    expect(await question()).toHaveTextContent('АктёрыЛена');
    expect(screen.getByTestId('studio-cost-unchosen')).toHaveTextContent(line);
    fireEvent.click(await within(await question()).findByRole('button', { name: 'Отмена' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Лена' }));
    expect(screen.getByTestId('studio-actors-unchosen')).toHaveTextContent(
      'В тексте есть Лена, Арен, но эти актёры не выбраны.',
    );
    // It follows the words.
    write('Пустая улица.');
    expect(screen.queryByTestId('studio-actors-unchosen')).toBeNull();
  });
});
