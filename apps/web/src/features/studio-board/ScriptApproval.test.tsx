import { HEADERS } from '@platform/contracts/dist/common';
import { screenplayFromText } from '@platform/contracts/dist/script-text';
import type { SceneSummary, Script } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, json, type Call } from '../../../test/network';
import {
  PROJECT_ID,
  SCENE_ID,
  STUDIO_PERMISSIONS,
  page,
  renderStudio,
  shot,
} from '@/features/video-studio/testing';
import { BoardPage } from './BoardPage';
import { approvalNeed } from './ScriptApproval';
import {
  EPISODE_ID,
  VERSION_ID,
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
const DECIDE = `POST ${BASE}/gate-decisions`;
const SCENES = `POST ${BASE}/episodes/${EPISODE_ID}/scenes`;
const FILM = 'ИНТ. КУХНЯ — НОЧЬ\nЛена ждёт.\n\nЛЕНА: Ты опоздал.\n\nМарат молчит.';

const waiting = (change: Partial<Script> = {}): Script =>
  script({
    approvedVersion: null,
    current: scriptVersion({
      status: 'IN_REVIEW',
      gate: gate({ gate: 'G1_SCRIPT', state: 'IN_REVIEW' }),
      content: screenplayFromText(FILM, (n) => `Сцена ${n}`),
    }),
    ...change,
  });

/** A server that remembers the decision, the scenes and the shots. */
function world(own: (call: Call) => Response | undefined = () => undefined, first = waiting()) {
  let current = first;
  const scenes: SceneSummary[] = [];
  const shots: ReturnType<typeof shot>[] = [];
  const calls = stubStudio((call) => {
    const answer = own(call);
    if (answer) return answer;
    const { route, body } = call;
    if (route === `GET ${BASE}/projects/${PROJECT_ID}`) return json(project());
    if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/episodes`)) return json(page([episode()]));
    if (route === `GET ${BASE}/episodes/${EPISODE_ID}/script`) return json(current);
    if (route === `GET ${BASE}/episodes/${EPISODE_ID}/scenes`) return json({ items: [...scenes] });
    if (route.startsWith(`GET ${BASE}/episodes/${EPISODE_ID}/shots`)) return json({ items: [...shots] });
    if (route === DECIDE) {
      current = { ...current, approvedVersion: 1, current: { ...current.current!, status: 'APPROVED' } };
      return json({ id: 'decision' }, 201);
    }
    if (route === SCENES) {
      const { sceneNumber, heading } = body as { sceneNumber: number; heading: string };
      scenes.push(sceneSummary({ sceneNumber, heading }));
      return json(scene(), 201);
    }
    if (route === `POST ${BASE}/scenes/${SCENE_ID}/shots`) {
      const { shotNumber, description } = body as { shotNumber: number; description: string };
      const made = shot({ id: `shot-${shotNumber}`, shotNumber, description, prompt: null });
      shots.push(made);
      return json(made, 201);
    }
    const prompt = new RegExp(`^PUT ${BASE}/shots/(.+)/prompt$`).exec(route);
    if (prompt) {
      const index = shots.findIndex(({ id }) => id === prompt[1]);
      shots[index] = { ...shots[index]!, prompt: (body as { prompt: string }).prompt };
      return json(shots[index]);
    }
    return undefined;
  });
  return calls;
}
const open = (...more: ('studio.gate.decide' | 'platform.settings.edit')[]) =>
  renderStudio(<BoardPage projectId={PROJECT_ID} episodeId={EPISODE_ID} />, {
    segment: 'ru',
    permissions: [...STUDIO_PERMISSIONS, ...more],
  });
/** The button waits for the list of models, because the settings of the shots depend on it. */
const readyButton = async () => {
  await waitFor(() => expect(screen.getByTestId('approval-confirm')).toBeEnabled());
  return screen.getByTestId('approval-confirm');
};
const press = async () => fireEvent.click(await readyButton());

describe('«Проверьте сценарий»', () => {
  it('approves the script and makes its shots in one press (ru)', async () => {
    const calls = world();
    open('studio.gate.decide');
    const card = await screen.findByTestId('script-approval');
    expect(within(card).getByRole('heading', { name: 'Проверьте сценарий' })).toBeInTheDocument();
    expect(card).toHaveTextContent('1 сцена · 2 шота · 10 с');
    expect(card).toHaveTextContent('Описания для съёмки программа составила сама.');
    // The prompt opens with a press.
    const line = within(card).getByRole('button', { name: /Лена ждёт/ });
    expect(line).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(line);
    expect(within(card).getByText(/ЛЕНА speaks in Russian: "Ты опоздал\."/)).toBeVisible();

    const button = await readyButton();
    expect(button).toHaveTextContent('Утвердить и создать шоты');
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByText('Готово: 2 шота на доске')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('script-approval')).not.toBeInTheDocument());
    expect(await screen.findAllByTestId('board-shot-card')).toHaveLength(2);

    const decisions = calls.filter(({ route }) => route === DECIDE);
    expect(decisions).toHaveLength(1);
    expect(decisions[0]!.body).toEqual({
      gate: 'G1_SCRIPT',
      artifactId: VERSION_ID,
      artifactVersion: 1,
      decision: 'APPROVED',
    });
    expect(calls.filter(({ route }) => route === SCENES)).toHaveLength(1);
    expect(calls.some(({ route }) => route.includes('/generate'))).toBe(false);
  });

  it('asks for a lost answer again with the same key, and goes on where the board stopped (ru)', async () => {
    let decided = 0;
    let made = 0;
    const calls = world(({ route }) => {
      if (route === DECIDE && (decided += 1) === 1) return apiError('INTERNAL', 503);
      if (route.endsWith('/shots') && route.startsWith('POST') && (made += 1) === 2)
        return apiError('INVALID_STATE', 409);
      return undefined;
    });
    open('studio.gate.decide');
    await press();
    await screen.findByTestId('app-banner-danger');
    await press();
    expect(await screen.findByText(/Шот 1\.2:/)).toBeInTheDocument();
    const [first, second] = calls.filter(({ route }) => route === DECIDE);
    expect(second!.headers.get(HEADERS.idempotencyKey)).toBe(first!.headers.get(HEADERS.idempotencyKey));

    fireEvent.click(await screen.findByRole('button', { name: 'Продолжить' }));
    await waitFor(() => expect(screen.queryByTestId('script-approval')).not.toBeInTheDocument());
    expect(calls.filter(({ route }) => route === DECIDE)).toHaveLength(2);
    expect(calls.filter(({ route }) => route === SCENES)).toHaveLength(1);
    expect(await screen.findAllByTestId('board-shot-card')).toHaveLength(2);
  });

  it('lets the owner allow own approvals: a sentence, a yes, the version and a note (ru)', async () => {
    let allowed = false;
    const setting = { key: 'studio.allow_self_approval', value: false, version: 4, canEdit: true };
    const calls = world(({ route }) => {
      if (route === DECIDE && !allowed) return apiError('SELF_APPROVAL_FORBIDDEN', 403);
      if (route === 'GET /api/v1/admin/settings') return json({ items: [setting] });
      if (route === 'PATCH /api/v1/admin/settings') {
        allowed = true;
        return json({ outcome: 'EXECUTED', result: { changes: [] } });
      }
      return undefined;
    });
    open('studio.gate.decide', 'platform.settings.edit');
    await press();
    const help = await screen.findByTestId('studio-self-approval');
    expect(help).toHaveTextContent('Правило изменится для всей студии');
    fireEvent.click(within(help).getByRole('button', { name: 'Разрешить утверждать своё' }));
    const dialog = await screen.findByTestId('studio-allow-self');
    expect(dialog).toHaveTextContent('каждый, кто может утверждать, утвердит и свою работу');
    expect(calls.some(({ route }) => route.startsWith('PATCH '))).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Разрешить' }));
    await waitFor(() => expect(screen.queryByTestId('studio-self-approval')).not.toBeInTheDocument());
    expect(calls.find(({ route }) => route.startsWith('PATCH '))!.body).toEqual({
      changes: [{ key: 'studio.allow_self_approval', value: true, expectedVersion: 4 }],
      dryRun: false,
      note: 'Разрешено с экрана утверждения сценария',
    });
    await press();
    await waitFor(() => expect(screen.queryByTestId('script-approval')).not.toBeInTheDocument());
    const [refused, accepted] = calls.filter(({ route }) => route === DECIDE);
    // The refusal is an answer, so the next press is a new question.
    expect(accepted!.headers.get(HEADERS.idempotencyKey)).not.toBe(
      refused!.headers.get(HEADERS.idempotencyKey),
    );
  });

  it('tells everybody else whom to ask (ru)', async () => {
    world(({ route }) => (route === DECIDE ? apiError('SELF_APPROVAL_FORBIDDEN', 403) : undefined));
    open('studio.gate.decide');
    await press();
    const help = await screen.findByTestId('studio-self-approval');
    expect(help).toHaveTextContent('Попросите коллегу с правом утверждать.');
    expect(within(help).queryByRole('button')).not.toBeInTheDocument();
  });

  it('has no button for a person who may not decide (ru)', async () => {
    world();
    open();
    const card = await screen.findByTestId('script-approval');
    expect(card).toHaveTextContent('Попросите коллегу с правом утверждать.');
    expect(within(card).queryByTestId('approval-confirm')).not.toBeInTheDocument();
  });

  it('stands over a board with scenes when a new version waits, and says what it costs (ru)', async () => {
    const next = waiting({ approvedVersion: 1 });
    world(
      ({ route }) =>
        route === `GET ${BASE}/episodes/${EPISODE_ID}/scenes`
          ? json({ items: [sceneSummary({ scriptVersionId: 'v1' })] })
          : undefined,
      next,
    );
    open('studio.gate.decide');
    const card = await screen.findByTestId('script-approval');
    await waitFor(() =>
      expect(card).toHaveTextContent('Шоты с прежними словами останутся, вместе с дублями.'),
    );
    expect(within(card).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Проверьте новую версию сценария',
    );
    expect(await screen.findByTestId('board-scene-row')).toBeInTheDocument();
  });
});

describe('approvalNeed', () => {
  it('follows the newest version', () => {
    expect(approvalNeed(undefined)).toBeNull();
    expect(approvalNeed(script())).toBeNull();
    expect(approvalNeed(waiting())).toBe('check');
    expect(approvalNeed(script({ current: null, approvedVersion: null }))).toBe('write');
    expect(approvalNeed(script({ current: null, approvedVersion: null, draft: {} as never }))).toBe('finish');
    // A draft behind an approved version stops the shooting only when it says something else.
    const { content } = scriptVersion();
    expect(approvalNeed(script({ draft: { content } as never }))).toBeNull();
    const edited = screenplayFromText(FILM, (n) => `Сцена ${n}`);
    expect(approvalNeed(script({ draft: { content: edited } as never }))).toBe('changed');
  });
});
