import type { ShootBoard, ShootRun, ShootScene } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { json, type Call } from '../../../test/network';
import { EPISODE_ID, script, scriptVersion, stubStudio } from '@/features/studio-board/testing';
import {
  FAL_ID,
  PROJECT_ID,
  falOption,
  modelOptions,
  page,
  paidEstimate,
  renderStudio,
} from '@/features/video-studio/testing';
import { ShootPage } from './ShootPage';

const id = (n: number) => `0192f0c1-0000-7000-8000-00000000010${n}`;
const NOW = '2026-12-24T10:00:00.000Z';
const asset = (n: number, kind = 'VIDEO') => ({
  id: id(n),
  kind,
  status: 'READY',
  mimeType: kind === 'VIDEO' ? 'video/mp4' : 'image/jpeg',
  originalFilename: null,
  sizeBytes: 1,
  durationMs: null,
  width: 480,
  height: 854,
  projectId: PROJECT_ID,
  rightsType: 'ORIGINAL_AI',
  scanStatus: 'SKIPPED',
  isTest: false,
  thumbnailUrl: `http://files.test/${n}.webp`,
  createdAt: NOW,
});
const scene = (n: number, change: Partial<ShootScene> = {}): ShootScene =>
  ({
    shotId: id(n),
    sceneId: id(9),
    sceneNumber: 1,
    shotNumber: n,
    heading: 'Кухня',
    description: null,
    startsAtMs: (n - 1) * 5000,
    durationMs: 5000,
    prompt: `Инга открывает дверь ${n}.`,
    state: 'READY',
    take: null,
    firstFrame: null,
    shootingSince: null,
    error: null,
    ...change,
  }) as ShootScene;
const done = (n: number, change: Partial<ShootScene> = {}) =>
  scene(n, { state: 'DONE', take: { resultId: id(n), asset: asset(n) } as ShootScene['take'], ...change });
const run = (change: Partial<ShootRun> = {}): ShootRun => ({
  id: id(8),
  state: 'RUNNING',
  fault: null,
  shotIds: [id(1), id(2), id(3)],
  done: 0,
  left: [],
  agreedMicrosUsd: 375_000,
  spentMicrosUsd: 0,
  startedAt: NOW,
  finishedAt: null,
  ...change,
});
const THREE = [scene(1), scene(2), scene(3)];
const boardOf = (scenes: ShootScene[], own: ShootRun | null = null): ShootBoard => ({
  episodeId: EPISODE_ID,
  scenes,
  run: own,
});

const ROUTE = `/api/v1/studio/episodes/${EPISODE_ID}/shoot`;
const SCRIPT_ROUTE = `GET /api/v1/studio/episodes/${EPISODE_ID}/script`;
/** The approved script, and newer words that nobody has approved. */
const changedScript = () =>
  script({
    draft: {
      revision: 1,
      updatedBy: null,
      updatedAt: NOW,
      content: {
        scenes: [
          {
            id: 's1',
            heading: { setting: 'EXT', locationId: null, locationName: 'КРЫША', timeOfDay: 'НОЧЬ' },
            blocks: [{ id: 'b1', type: 'ACTION', text: 'Она отходит от края.' }],
          },
        ],
      },
    },
  });

function show(
  board: ShootBoard,
  own: (call: Call) => Response | undefined = () => undefined,
  models = [falOption()],
) {
  const calls = stubStudio((call) => {
    const answer = own(call);
    if (answer) return answer;
    if (call.route === `GET ${ROUTE}`) return json(board);
    if (call.route.startsWith('GET /api/v1/ai/models')) return json(modelOptions(models));
    if (call.route.startsWith(`GET /api/v1/studio/projects/${PROJECT_ID}/characters`)) return json(page([]));
    if (call.route === SCRIPT_ROUTE) return json(script());
    return undefined;
  });
  renderStudio(<ShootPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, { segment: 'ru' });
  return calls;
}
const posts = (calls: Call[]) => calls.filter(({ route }) => route === `POST ${ROUTE}`);
const cards = () => screen.findAllByTestId('shoot-scene');

beforeEach(() => localStorage.clear());

describe('«Снять по очереди»', () => {
  it('shows every scene with its time, its prompt and its state, and one button with the price', async () => {
    show(boardOf([done(1), scene(2), scene(3, { state: 'NO_PROMPT', prompt: null })]));
    const [first, second, third] = await cards();
    expect(first).toHaveTextContent('Сцена 1');
    expect(first).toHaveTextContent('0:00–0:05');
    expect(first).toHaveTextContent('Готово');
    expect(second).toHaveTextContent('0:05–0:10');
    expect(second).toHaveTextContent('Инга открывает дверь 2.');
    await waitFor(() => expect(second).toHaveTextContent('С последнего кадра сцены 1'));
    expect(third).toHaveTextContent('Нет промпта');
    expect(screen.getByTestId('shoot-progress')).toHaveTextContent('Снято 1 из 3');
    await waitFor(() => expect(screen.getByTestId('shoot-start')).toBeEnabled());
    expect(screen.getByTestId('shoot-start')).toHaveTextContent(/Снять 1 сцену\s*≈ 0,125\s\$/);
  });

  it('asks once for the whole list and starts it', async () => {
    const started = boardOf(
      [scene(1, { state: 'PREPARING' }), scene(2, { state: 'WAITING' }), scene(3, { state: 'WAITING' })],
      run(),
    );
    const calls = show(boardOf(THREE), ({ route, body }) => {
      if (route !== `POST ${ROUTE}`) return undefined;
      return (body as { estimateToken?: string }).estimateToken
        ? json({ outcome: 'STARTED', jobs: [], result: started })
        : json({ outcome: 'ESTIMATE', estimate: paidEstimate({ totalMicrosUsd: 375_000 }) });
    });
    await waitFor(() => expect(screen.getByTestId('shoot-start')).toBeEnabled());
    fireEvent.click(screen.getByTestId('shoot-start'));
    const ask = await screen.findByTestId('shoot-ask');
    expect(ask).toHaveTextContent(/Снять 3 сцены за 0,375\s\$\?/);
    expect(ask).toHaveTextContent('Снятую сцену нельзя вернуть');
    expect(posts(calls)).toHaveLength(1);
    fireEvent.click(within(ask).getByTestId('shoot-ask-yes'));
    await waitFor(() => expect(screen.getByTestId('shoot-progress')).toHaveTextContent('Готовлю сцену 1'));
    expect(posts(calls)).toHaveLength(2);
    expect(posts(calls)[1]!.body).toMatchObject({
      modelId: FAL_ID,
      resolution: '480p',
      scenes: [
        { shotId: id(1), continues: false },
        { shotId: id(2), continues: true },
        { shotId: id(3), continues: true },
      ],
    });
    expect(screen.getByTestId('shoot-stop')).toBeEnabled();
    expect(screen.queryByTestId('shoot-pick')).not.toBeInTheDocument();
  });

  it('buys nothing when the person says no', async () => {
    const calls = show(boardOf(THREE), ({ route }) =>
      route === `POST ${ROUTE}`
        ? json({ outcome: 'ESTIMATE', estimate: paidEstimate({ totalMicrosUsd: 375_000 }) })
        : undefined,
    );
    await waitFor(() => expect(screen.getByTestId('shoot-start')).toBeEnabled());
    fireEvent.click(screen.getByTestId('shoot-start'));
    fireEvent.click(within(await screen.findByTestId('shoot-ask')).getByRole('button', { name: 'Отмена' }));
    await waitFor(() => expect(screen.getByTestId('shoot-start')).toBeEnabled());
    expect(posts(calls)).toHaveLength(1);
  });

  it('shows which scene is being shot, from which frame, and stops on a press', async () => {
    const frame = asset(7, 'IMAGE') as ShootScene['firstFrame'];
    const now = new Date(Date.now() - 65_000).toISOString();
    const scenes = [
      done(1),
      scene(2, { state: 'SHOOTING', shootingSince: now, firstFrame: frame }),
      scene(3, { state: 'WAITING' }),
    ];
    const calls = show(boardOf(scenes, run({ done: 1, spentMicrosUsd: 125_000 })), ({ route }) =>
      route === `POST ${ROUTE}/stop` ? json(boardOf(scenes, run({ state: 'STOPPING', done: 1 }))) : undefined,
    );
    const [, second, third] = await cards();
    expect(second).toHaveAttribute('aria-current', 'step');
    expect(second).toHaveTextContent(/Снимается 1:0[5-9]/);
    expect(third).toHaveTextContent('Ждёт очереди');
    expect(screen.getByTestId('shoot-progress')).toHaveTextContent('Снято 1 из 3. Снимается сцена 2');
    expect(screen.queryByTestId('shoot-start')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('shoot-stop'));
    await waitFor(() =>
      expect(screen.getByTestId('shoot-progress')).toHaveTextContent(
        'Сцена 2 уже оплачена, поэтому доснимется',
      ),
    );
    expect(calls.some(({ route }) => route === `POST ${ROUTE}/stop`)).toBe(true);
    expect(screen.getByTestId('shoot-stop')).toBeDisabled();
  });

  it('says where and why it stopped, and offers the rest', async () => {
    const fault = { code: 'TAKE_FAILED', shotId: id(2), message: 'Деньги не списаны' } as const;
    show(
      boardOf(
        [done(1), scene(2, { state: 'FAILED', error: 'Деньги не списаны' }), scene(3)],
        run({ state: 'FAILED', done: 1, fault }),
      ),
    );
    expect(await screen.findByText('Съёмка остановилась на сцене 2')).toBeInTheDocument();
    expect(screen.getByTestId('shoot-fault')).toHaveTextContent('Деньги не списаны');
    await waitFor(() => expect(screen.getByTestId('shoot-start')).toHaveTextContent('Снять 2 сцены'));
  });

  it('forgets a tick for a second video once that is bought', async () => {
    const calls = show(boardOf([done(1), done(2)]), ({ route, body }) => {
      if (route !== `POST ${ROUTE}`) return undefined;
      return (body as { estimateToken?: string }).estimateToken
        ? json({
            outcome: 'STARTED',
            jobs: [],
            result: boardOf([done(1), done(2)], run({ state: 'FINISHED' })),
          })
        : json({ outcome: 'ESTIMATE', estimate: paidEstimate() });
    });
    expect(await screen.findByRole('link', { name: 'К фильму' })).toBeInTheDocument();
    expect(screen.queryByTestId('shoot-start')).not.toBeInTheDocument();
    fireEvent.click((await screen.findAllByTestId('shoot-pick'))[1]!);
    await waitFor(() => expect(screen.getByTestId('shoot-start')).toBeEnabled());
    fireEvent.click(screen.getByTestId('shoot-start'));
    fireEvent.click(within(await screen.findByTestId('shoot-ask')).getByTestId('shoot-ask-yes'));
    await waitFor(() => expect(screen.queryByTestId('shoot-start')).not.toBeInTheDocument());
    expect(posts(calls)[1]!.body).toMatchObject({ scenes: [{ shotId: id(2), continues: true }] });
    for (const box of screen.getAllByTestId('shoot-pick')) expect(box).not.toBeChecked();
  });

  it('names what is missing before anything can be bought', async () => {
    show(boardOf(THREE), undefined, [
      falOption({ eligible: false, exclusionReasons: ['PROVIDER_NOT_CONFIGURED'] }),
    ]);
    const blocked = await screen.findByTestId('shoot-blocked');
    expect(within(blocked).getByTestId('studio-fix-link')).toBeInTheDocument();
    expect(screen.getByTestId('shoot-start')).toBeDisabled();
  });

  it('changes a prompt in its place', async () => {
    const calls = show(boardOf(THREE), ({ route }) =>
      route === `PUT /api/v1/studio/shots/${id(2)}/prompt` ? json({}) : undefined,
    );
    const [, second] = await cards();
    fireEvent.click(within(second!).getByTestId('shoot-edit'));
    const field = within(second!).getByTestId('shoot-prompt-field');
    expect(field).toHaveValue('Инга открывает дверь 2.');
    expect(within(second!).getByTestId('shoot-prompt-save')).toBeDisabled();
    fireEvent.change(field, { target: { value: 'Инга закрывает дверь.' } });
    fireEvent.click(within(second!).getByTestId('shoot-prompt-save'));
    await waitFor(() =>
      expect(calls.find(({ route }) => route.includes('/prompt'))?.body).toEqual({
        prompt: 'Инга закрывает дверь.',
      }),
    );
  });

  it('sells nothing while the script has newer words than the approved ones', async () => {
    show(boardOf(THREE), ({ route }) => (route === SCRIPT_ROUTE ? json(changedScript()) : undefined));
    const card = await screen.findByTestId('shoot-script-changed');
    expect(card).toHaveTextContent('Сценарий изменён');
    expect(within(card).getByRole('link')).toHaveAttribute(
      'href',
      `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?script=1`,
    );
    expect(screen.queryByTestId('shoot-start')).not.toBeInTheDocument();
    expect(screen.queryByTestId('shoot-pick')).not.toBeInTheDocument();
  });

  it('asks for no price when the script was changed while the page was open', async () => {
    let words = script();
    const calls = show(boardOf(THREE), ({ route }) => (route === SCRIPT_ROUTE ? json(words) : undefined));
    await waitFor(() => expect(screen.getByTestId('shoot-start')).toBeEnabled());
    words = changedScript();
    fireEvent.click(screen.getByTestId('shoot-start'));
    expect(await screen.findByTestId('shoot-script-changed')).toBeInTheDocument();
    expect(posts(calls)).toHaveLength(0);
  });

  it('does not start without the actors, and reads them again on a press', async () => {
    let isDown = true;
    show(boardOf(THREE), ({ route }) =>
      isDown && route.includes('/characters')
        ? json({ error: { code: 'FORBIDDEN', message: 'x', requestId: 'r' } }, 403)
        : undefined,
    );
    const note = await screen.findByTestId('shoot-not-loaded');
    expect(note).toHaveTextContent('Не удалось загрузить актёров');
    expect(screen.queryByTestId('shoot-start')).not.toBeInTheDocument();
    isDown = false;
    fireEvent.click(within(note).getByRole('button', { name: 'Попробовать ещё раз' }));
    await waitFor(() => expect(screen.getByTestId('shoot-start')).toBeEnabled());
  });

  it('does not buy the old words while a new prompt is typed and not saved', async () => {
    show(boardOf(THREE));
    const [, second] = await cards();
    await waitFor(() => expect(screen.getByTestId('shoot-start')).toBeEnabled());
    fireEvent.click(within(second!).getByTestId('shoot-edit'));
    fireEvent.change(within(second!).getByTestId('shoot-prompt-field'), { target: { value: 'Другое.' } });
    expect(screen.getByTestId('shoot-unsaved')).toHaveTextContent('Промпт сцены 2 не сохранён');
    expect(screen.getByTestId('shoot-start')).toBeDisabled();
    // Leaving the page asks first.
    fireEvent.click(screen.getByRole('link', { name: 'К съёмочной доске' }));
    const question = await screen.findByRole('dialog');
    fireEvent.click(within(question).getByRole('button', { name: 'Отмена' }));
    fireEvent.change(within(second!).getByTestId('shoot-prompt-field'), {
      target: { value: 'Инга открывает дверь 2.' },
    });
    expect(screen.queryByTestId('shoot-unsaved')).not.toBeInTheDocument();
    expect(screen.getByTestId('shoot-start')).toBeEnabled();
  });

  it('says that a typed prompt comes too late for the take that is being made', async () => {
    let board = boardOf([done(1), scene(2, { state: 'WAITING' }), scene(3, { state: 'WAITING' })], run());
    show(board, ({ route }) => (route === `GET ${ROUTE}` ? json(board) : undefined));
    const [, second] = await cards();
    fireEvent.click(within(second!).getByTestId('shoot-edit'));
    expect(screen.queryByText(/уже снимается с прежним промптом/)).not.toBeInTheDocument();
    board = boardOf([done(1), scene(2, { state: 'SHOOTING' }), scene(3, { state: 'WAITING' })], run());
    expect(await screen.findByText(/уже снимается с прежним промптом/, {}, { timeout: 6000 })).toBeVisible();
    expect(within(second!).getByTestId('shoot-prompt-field')).toBeInTheDocument();
  }, 10_000);

  it('offers the rest of a list that failed, also scenes that have an older video', async () => {
    const fault = { code: 'TAKE_FAILED', shotId: id(2), message: null } as const;
    const failed = run({ state: 'FAILED', shotIds: [id(1), id(2)], done: 1, left: [id(2)], fault });
    show(boardOf([done(1), done(2), done(3)], failed));
    await waitFor(() => expect(screen.getByTestId('shoot-start')).toHaveTextContent('Снять 1 сцену'));
    expect(
      (await screen.findAllByTestId('shoot-pick')).map((box) => (box as HTMLInputElement).checked),
    ).toEqual([false, true, false]);
  });

  it('names the scene without a prompt when nothing else is left', async () => {
    show(boardOf([done(1), scene(2, { state: 'NO_PROMPT', prompt: null })]));
    expect(await screen.findByRole('link', { name: 'У сцены 2 нет промпта' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^#/),
    );
  });

  it('leads to the board while there is nothing to shoot', async () => {
    show(boardOf([]));
    expect(await screen.findByText('Снимать пока нечего')).toBeInTheDocument();
  });
});
