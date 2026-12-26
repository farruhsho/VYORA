/** The rules that divide a text are loaded when they are needed, and the form works without them when they cannot be. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { json, stubApi, type Call } from '../../../test/network';
import { loadClipTools, type ClipTools } from './clipPlan';
import { Composer, type ComposerContext } from './Composer';
import {
  BRIDGE,
  PROJECT_ID,
  SHOT_ID,
  falOption,
  job,
  modelOptions,
  paidEstimate,
  renderStudio,
  shot,
} from './testing';

const real = vi.hoisted(() => ({ load: null as (() => Promise<unknown>) | null }));
vi.mock('./clipPlan', async (original) => {
  const own = await original<typeof import('./clipPlan')>();
  real.load = own.loadClipTools;
  return { ...own, loadClipTools: vi.fn() };
});

const load = vi.mocked(loadClipTools);
const generate = () => screen.getByTestId('studio-generate');
const write = (text: string) =>
  fireEvent.change(screen.getByTestId('studio-prompt'), { target: { value: text } });
const JOBS = 'POST /api/v1/ai/jobs';
const sent = (calls: Call[]) =>
  calls
    .filter(({ route }) => route === JOBS)
    .map(({ body }) => (body as { items: { input: unknown }[] }).items[0]!.input);
const asBefore = { prompt: BRIDGE, settings: { durationSec: 5 } };

const SAVE = `PUT /api/v1/studio/shots/${SHOT_ID}/prompt`;

function open(context: ComposerContext = { kind: 'sandbox', projectId: PROJECT_ID }) {
  const calls = stubApi(({ route, body }) => {
    if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([falOption()]));
    if (route === 'POST /api/v1/ai/estimates') return json(paidEstimate());
    if (route === SAVE) return json(shot(body as object));
    if (route !== JOBS) return undefined;
    return (body as { estimateToken?: string }).estimateToken
      ? json({ outcome: 'STARTED', jobs: [job()], result: null })
      : json({ outcome: 'ESTIMATE', estimate: paidEstimate() });
  });
  const { unmount } = renderStudio(<Composer context={context} />, { segment: 'ru' });
  return Object.assign(calls, { unmount });
}
const question = async () => within(await screen.findByTestId('studio-cost-dialog'));
const isReady = () => waitFor(() => expect(generate()).toBeEnabled(), { timeout: 3000 });

beforeEach(() => {
  localStorage.clear();
  load.mockReset();
});

describe('the rules of one prompt', () => {
  it('are not loaded for a short sentence', async () => {
    open();
    write('She turns to the window.');
    await isReady();
    expect(load).not.toHaveBeenCalled();
  });

  it('that cannot be loaded leave the form as it was before them, and come with a press', async () => {
    load.mockRejectedValue(new Error('offline'));
    const calls = open();
    write(BRIDGE);
    await isReady();
    expect(load).toHaveBeenCalled();
    expect(generate()).toHaveTextContent('≈ 0,13 $');
    expect(screen.getByTestId('studio-seconds-5')).toBeInTheDocument();
    fireEvent.click(generate());
    const dialog = await question();
    expect(sent(calls)[0]).toMatchObject(asBefore);
    fireEvent.click(await dialog.findByRole('button', { name: 'Отмена' }));
    expect(screen.getByTestId('studio-shots-failed')).toHaveTextContent('Кадры не загрузились');
    load.mockImplementation(() => real.load!() as Promise<ClipTools>);
    fireEvent.click(screen.getByTestId('studio-shots-again'));
    await waitFor(() => expect(screen.getAllByTestId('studio-shot')).toHaveLength(2), { timeout: 5000 });
    expect(screen.queryByTestId('studio-shots-failed')).toBeNull();
  }, 15_000);

  /** A shot that was saved with its cards. */
  const withCards = (): ComposerContext => ({
    kind: 'shot',
    projectId: PROJECT_ID,
    shot: shot({
      prompt: 'A live-action film scene, 2 shots with hard cuts.',
      settings: {
        resolution: '480p',
        aspectRatio: '9:16',
        nativeAudio: true,
        durationSec: 7,
        onePrompt: { text: BRIDGE, how: 'shots', plan: null },
      },
    }),
  });
  const isShown = async () => {
    expect(await screen.findByTestId('studio-resolution-720p')).toBeInTheDocument();
    expect(screen.getByTestId('studio-prompt')).toHaveValue(BRIDGE);
  };

  /** The rules are on their way until `arrive` is called. */
  const slowly = () => {
    let done: (tools: ClipTools) => void = () => {};
    load.mockReturnValue(new Promise((resolve) => (done = resolve)));
    return async () => {
      const tools = (await real.load!()) as ClipTools;
      await act(async () => done(tools));
      await waitFor(() => expect(screen.getAllByTestId('studio-shot')).toHaveLength(2));
      expect(screen.getByTestId('studio-shots-sum')).toHaveTextContent('2 кадра · 7 с');
    };
  };

  it('are waited for: his text is not sold a moment before its cards are there', async () => {
    const arrive = slowly();
    const calls = open();
    expect(await screen.findByTestId('studio-resolution-720p')).toBeInTheDocument();
    write(BRIDGE);
    expect(generate()).toBeDisabled();
    expect(generate().textContent).toBe('Создать');
    fireEvent.click(generate());
    await arrive();
    await isReady();
    expect(generate()).toHaveTextContent('≈');
    fireEvent.click(generate());
    await question();
    expect(sent(calls)).toHaveLength(1);
    expect(sent(calls)[0]).toMatchObject({ settings: { durationSec: 7, onePrompt: { text: BRIDGE } } });
  });

  it('are waited for before a shot with cards is saved: it would lose them', async () => {
    const arrive = slowly();
    const early = open(withCards());
    await isShown();
    expect(generate()).toBeDisabled();
    fireEvent.click(within(screen.getByTestId('studio-resolution-720p')).getByRole('radio'));
    early.unmount();
    expect(early.filter(({ route }) => route === SAVE)).toEqual([]);

    const calls = open(withCards());
    await isShown();
    fireEvent.click(within(screen.getByTestId('studio-resolution-720p')).getByRole('radio'));
    await arrive();
    await isReady();
    calls.unmount();
    await waitFor(() => expect(calls.filter(({ route }) => route === SAVE)).toHaveLength(1));
    expect(calls.find(({ route }) => route === SAVE)!.body).toMatchObject({
      prompt: expect.stringMatching(/^A live-action film scene, 2 shots/),
      settings: { resolution: '720p', durationSec: 7, onePrompt: { text: BRIDGE, how: 'shots' } },
    });
  });

  it('that cannot be loaded never cost a shot its cards: nothing is saved or sold until they are there', async () => {
    load.mockRejectedValue(new Error('offline'));
    const calls = open(withCards());
    await isShown();
    fireEvent.click(within(screen.getByTestId('studio-resolution-720p')).getByRole('radio'));
    expect(await screen.findByTestId('studio-shots-again', {}, { timeout: 5000 })).toBeVisible();
    expect(generate()).toBeDisabled();
    expect(generate().textContent).toBe('Создать');
    calls.unmount();
    expect(calls.filter(({ route }) => route === SAVE)).toEqual([]);

    const later = open(withCards());
    await isShown();
    fireEvent.click(within(screen.getByTestId('studio-resolution-720p')).getByRole('radio'));
    await screen.findByTestId('studio-shots-again', {}, { timeout: 5000 });
    load.mockImplementation(() => real.load!() as Promise<ClipTools>);
    fireEvent.click(screen.getByTestId('studio-shots-again'));
    await waitFor(() => expect(screen.getAllByTestId('studio-shot')).toHaveLength(2), { timeout: 5000 });
    await isReady();
    later.unmount();
    await waitFor(() => expect(later.filter(({ route }) => route === SAVE)).toHaveLength(1));
    expect(later.find(({ route }) => route === SAVE)!.body).toMatchObject({
      settings: { resolution: '720p', onePrompt: { text: BRIDGE, how: 'shots' } },
    });
  }, 20_000);
});
