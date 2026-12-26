import { HEADERS } from '@platform/contracts/dist/common';
import { screenplayFromText, textFromScreenplay } from '@platform/contracts/dist/script-text';
import type { PermissionName } from '@platform/contracts/dist/permissions';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, json, type Call } from '../../../test/network';
import { PROJECT_ID, STUDIO_PERMISSIONS, page, renderStudio } from '@/features/video-studio/testing';
import {
  EPISODE_ID,
  episode,
  project,
  script,
  scriptVersion,
  stubStudio,
} from '@/features/studio-board/testing';
import { SeriesFromScript } from './SeriesFromScript';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
}));

const BASE = '/api/v1/studio';
const PROJECT = `POST ${BASE}/projects`;
const EPISODES = `POST ${BASE}/projects/${PROJECT_ID}/episodes`;
const DRAFT = `PUT ${BASE}/episodes/${EPISODE_ID}/script/draft`;
const VERSION = `POST ${BASE}/episodes/${EPISODE_ID}/script/versions`;
const SCRIPT = `GET ${BASE}/episodes/${EPISODE_ID}/script`;

const FILM = `Сценарий «Прорубь»

Логлайн: Лена ждёт того, кто не придёт.

1. ИНТ. КУХНЯ. НОЧЬ

Лена сидит за столом.

ЛЕНА
Ты опоздал.

Марат ставит сумку на пол.`;

function answers(own: (call: Call) => Response | undefined = () => undefined) {
  push.mockClear();
  return stubStudio((call) => {
    const answer = own(call);
    if (answer) return answer;
    if (call.route === PROJECT) return json(project(), 201);
    if (call.route === EPISODES) return json(page([episode({ scriptStatus: null })]), 201);
    if (call.route === DRAFT)
      return json({
        ...(call.body as object),
        revision: 77,
        updatedBy: null,
        updatedAt: '2026-12-23T10:00:00.000Z',
        runtimeEstimateSec: 10,
        checks: [],
      });
    if (call.route === VERSION) return json(scriptVersion({ status: 'IN_REVIEW' }), 201);
    return undefined;
  });
}
const show = (props: Partial<Parameters<typeof SeriesFromScript>[0]> = {}) => {
  const onClose = vi.fn();
  const permissions: PermissionName[] = [...STUDIO_PERMISSIONS, 'studio.project.create'];
  renderStudio(<SeriesFromScript onClose={onClose} {...props} />, { segment: 'ru', permissions });
  return onClose;
};
const write = async (text: string) => {
  fireEvent.change(await screen.findByTestId('import-text'), { target: { value: text } });
  await screen.findByTestId('import-found');
};
/** Like the browser: the paste is told first, then the field has its new text. */
const paste = (text: string) => {
  const field = screen.getByTestId('import-text');
  fireEvent.paste(field);
  fireEvent.change(field, { target: { value: text } });
};
const choose = (file: File) => {
  const input = screen.getByTestId('import-file').querySelector('input')!;
  fireEvent.change(input, { target: { files: [file] } });
};
const create = () => fireEvent.click(screen.getByTestId('import-create'));
const sent = (calls: Call[], route: string) => calls.filter((call) => call.route === route);
const keyOf = (call: Call | undefined) => call?.headers.get(HEADERS.idempotencyKey);

describe('SeriesFromScript', () => {
  it('shows what was found, makes everything with one press and opens the board (ru)', async () => {
    const calls = answers();
    const onClose = show();
    expect(screen.getByTestId('import-create')).toBeDisabled();
    expect(screen.getByText(/До кнопки «Создать» он никуда не уйдёт/)).toBeInTheDocument();
    await write(FILM);
    expect(screen.getByTestId('import-found')).toHaveTextContent('1 сцена · 2 шота · 10 с');
    // Who wrote the texts for the shooting is said where they are approved, not here too.
    expect(screen.queryByText(/программа составила сама/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /01 · 5 с · Лена сидит за столом/ })).toBeInTheDocument();
    expect(screen.getByTestId('import-left-out')).toHaveTextContent('Не вошли 2 строки');
    expect(screen.getByTestId('import-title')).toHaveValue('Прорубь');
    // Nothing leaves the browser before the button.
    expect(calls.filter(({ route }) => !route.startsWith('GET '))).toEqual([]);

    create();
    create();
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}`));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(calls.map(({ route }) => route).filter((route) => !route.startsWith('GET '))).toEqual([
      PROJECT,
      EPISODES,
      DRAFT,
      VERSION,
    ]);
    expect(sent(calls, PROJECT)[0]!.body).toEqual({
      title: 'Прорубь',
      logline: 'Лена ждёт того, кто не придёт.',
      originalLanguageCode: 'ru',
      targetEpisodeDurationSec: 10,
    });
    expect(sent(calls, EPISODES)[0]!.body).toEqual({ episodes: [{ episodeNumber: 1 }] });
    const { content, revision } = sent(calls, DRAFT)[0]!.body as {
      content: Parameters<typeof textFromScreenplay>[0];
      revision: number;
    };
    expect(revision).toBe(0);
    expect(textFromScreenplay(content, 'ru')).toContain('ШОТ 01 · 5 с · Лена сидит за столом');
    expect(sent(calls, VERSION)[0]!.body).toEqual({ revision: 77 });
  });

  it('folds a pasted text like a file, so the title and what it waits for stay in sight (ru)', async () => {
    answers();
    show();
    paste('ИНТ. КРЫША — НОЧЬ');
    expect(await screen.findByText('В тексте не видно ни сцен, ни действия.')).toBeInTheDocument();
    // What is written by hand stays open, also when it makes the text whole.
    await write('ИНТ. КРЫША — НОЧЬ\n\nОна ждёт.');
    expect(screen.getByTestId('import-text')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('import-text'), { target: { value: '' } });

    const untitled = 'ИНТ. КРЫША — НОЧЬ\n\nОна ждёт.\n\nОн входит.';
    paste(untitled);
    const found = await screen.findByTestId('import-found');
    expect(found).toHaveTextContent('1 сцена · 2 шота · 10 с');
    expect(screen.queryByTestId('import-text')).not.toBeInTheDocument();
    expect(screen.getByTestId('import-create')).toBeDisabled();
    const title = screen.getByTestId('import-title');
    expect(title).toHaveAccessibleDescription('Напишите название, и можно создавать.');
    const firstShot = screen.getByRole('button', { name: /01 · 5 с · Она ждёт/ });
    expect(title.compareDocumentPosition(firstShot)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    fireEvent.click(screen.getByRole('button', { name: 'Исправить текст' }));
    expect(screen.getByTestId('import-text')).toHaveValue(untitled);
    // A line pasted into it does not close it again.
    paste(`${untitled}\n\nОна уходит.`);
    await waitFor(() => expect(screen.getByTestId('import-found')).toHaveTextContent('3 шота'));
    expect(screen.getByTestId('import-text')).toBeInTheDocument();
    // Only this window has the pasted words.
    fireEvent.click(screen.getByRole('button', { name: 'Другой файл или текст' }));
    expect(await screen.findByRole('dialog', { name: 'Убрать этот текст?' })).toBeInTheDocument();
  });

  it('asks before it closes with a text in it, and keeps the text (ru)', async () => {
    answers();
    const onClose = show();
    const dialog = screen.getByRole('dialog');
    const pressEscape = () => fireEvent(dialog, new Event('cancel', { cancelable: true }));
    await write(FILM);
    pressEscape();
    const question = await screen.findByRole('dialog', { name: 'Закрыть без сохранения?' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole('button', { name: 'Отмена' }));
    expect(screen.getByTestId('import-text')).toHaveValue(FILM);
    // Without a text there is nothing to ask about.
    fireEvent.change(screen.getByTestId('import-text'), { target: { value: '' } });
    pressEscape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks before another text takes the place of what was typed, not of an untouched file (ru)', async () => {
    answers();
    show();
    const other = () => fireEvent.click(screen.getByRole('button', { name: 'Другой файл или текст' }));
    await write(FILM);
    other();
    const question = await screen.findByRole('dialog', { name: 'Убрать этот текст?' });
    fireEvent.click(within(question).getByRole('button', { name: 'Отмена' }));
    expect(screen.getByTestId('import-text')).toHaveValue(FILM);
    other();
    fireEvent.click(await screen.findByRole('button', { name: 'Убрать' }));
    expect(screen.getByTestId('import-text')).toHaveValue('');

    // The words of a file are still in the file; a corrected line is only here.
    choose(new File([FILM], 'film.txt'));
    await screen.findByTestId('import-found');
    other();
    expect(screen.getByTestId('import-text')).toHaveValue('');
    choose(new File([FILM], 'film.txt'));
    fireEvent.click(await screen.findByRole('button', { name: 'Исправить текст' }));
    fireEvent.change(screen.getByTestId('import-text'), { target: { value: `${FILM}\nОн уходит.` } });
    await screen.findByTestId('import-found');
    other();
    expect(await screen.findByRole('dialog', { name: 'Убрать этот текст?' })).toBeInTheDocument();
  });

  it('asks again with the same key after a lost answer, and never makes a second series (ru)', async () => {
    let tries = 0;
    const calls = answers(({ route }) =>
      route === PROJECT && (tries += 1) === 1 ? apiError('INTERNAL', 503) : undefined,
    );
    show();
    await write(FILM);
    create();
    expect(await screen.findByText(/второго сериала не будет/)).toBeInTheDocument();
    // The series may exist under this name already.
    expect(screen.getByTestId('import-title')).toHaveAttribute('readonly');
    fireEvent.change(screen.getByTestId('import-text'), { target: { value: `${FILM}\n\nОна уходит.` } });
    await waitFor(() => expect(screen.getByTestId('import-found')).toHaveTextContent('3 шота'));
    create();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const [first, second] = sent(calls, PROJECT);
    expect(keyOf(second)).toBe(keyOf(first));
    expect(second!.body).toEqual(first!.body);
  });

  it('goes on after an error without making the parts again (ru)', async () => {
    let tries = 0;
    let stored: unknown = null;
    const calls = answers(({ route, body }) => {
      // The draft was stored, only its answer was lost.
      if (route === DRAFT && (tries += 1) === 1) {
        stored = (body as { content: unknown }).content;
        return apiError('INTERNAL', 503);
      }
      if (route === DRAFT) return apiError('VERSION_CONFLICT', 409);
      if (route === SCRIPT)
        return json(
          script({
            current: null,
            approvedVersion: null,
            draft: { content: stored, revision: 55, updatedBy: null, updatedAt: 'x' } as never,
          }),
        );
      return undefined;
    });
    show();
    await write(FILM);
    create();
    await screen.findByTestId('app-banner-danger');
    create();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(sent(calls, PROJECT)).toHaveLength(1);
    expect(sent(calls, EPISODES)).toHaveLength(1);
    expect(sent(calls, VERSION)[0]!.body).toEqual({ revision: 55 });
  });

  it('never writes over the script of somebody else (ru)', async () => {
    const theirs = screenplayFromText('ИНТ. ЧУЖОЕ — НОЧЬ\nЧужой текст.', (n) => `Сцена ${n}`);
    const calls = answers(({ route }) => {
      if (route === DRAFT) return apiError('VERSION_CONFLICT', 409);
      if (route === SCRIPT)
        return json(
          script({ draft: { content: theirs, revision: 5, updatedBy: null, updatedAt: 'x' } as never }),
        );
      return undefined;
    });
    show();
    await write(FILM);
    create();
    expect(await screen.findByText('В этой серии уже есть другой сценарий.')).toBeInTheDocument();
    expect(sent(calls, VERSION)).toHaveLength(0);
  });

  it('reads a file, also one without a type, and names what is wrong with another (ru)', async () => {
    answers();
    show();
    choose(new File(['%PDF-1.7'], 'a.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText('PDF не подходит. Нужен .docx, или вставьте текст.')).toBeInTheDocument();
    choose(new File(['ИНТ. КРЫША — НОЧЬ\n\nОна ждёт.'], 'Крыша_1.md'));
    expect(await screen.findByTestId('import-found')).toHaveTextContent('1 сцена · 1 шот · 5 с');
    expect(screen.queryByText(/PDF не подходит/)).not.toBeInTheDocument();
    // The name of a file is no title: the field waits for one, and so does the button.
    expect(screen.getByTestId('import-title')).toHaveValue('');
    expect(screen.getByTestId('import-create')).toBeDisabled();
    expect(screen.getByTestId('import-title')).toHaveAccessibleDescription(
      'Напишите название, и можно создавать.',
    );
    fireEvent.change(screen.getByTestId('import-title'), { target: { value: 'Крыша' } });
    expect(screen.getByTestId('import-create')).toBeEnabled();
    expect(screen.queryByText('Напишите название, и можно создавать.')).not.toBeInTheDocument();
    // The words of a file open with a press.
    expect(screen.queryByTestId('import-text')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Исправить текст' }));
    expect(screen.getByTestId('import-text')).toHaveValue('ИНТ. КРЫША — НОЧЬ\n\nОна ждёт.');
    fireEvent.click(screen.getByRole('button', { name: 'Другой файл или текст' }));
    expect(await screen.findByTestId('import-file')).toBeInTheDocument();
    expect(screen.getByTestId('import-create')).toBeDisabled();
  });

  it('says when a text has nothing to film, and explains the forms behind «?» (ru)', async () => {
    answers();
    show();
    fireEvent.change(screen.getByTestId('import-text'), { target: { value: 'ИНТ. КРЫША — НОЧЬ' } });
    expect(await screen.findByText('В тексте не видно ни сцен, ни действия.')).toBeInTheDocument();
    const help = screen.getByTestId('app-help');
    fireEvent.click(help);
    expect(screen.getByTestId('app-help-text')).toBeVisible();
    expect(screen.getByTestId('import-create')).toBeDisabled();
  });

  it('adds an episode to a series that exists (ru)', async () => {
    const calls = answers();
    show({ series: { id: PROJECT_ID, nextEpisodeNumber: 4 } });
    expect(screen.getByRole('dialog', { name: 'Серия 4 из сценария' })).toBeInTheDocument();
    await write(FILM);
    expect(within(screen.getByRole('dialog')).getByTestId('import-create')).toHaveTextContent(
      'Создать серию',
    );
    create();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(sent(calls, PROJECT)).toHaveLength(0);
    expect(sent(calls, EPISODES)[0]!.body).toEqual({ episodes: [{ episodeNumber: 4, title: 'Прорубь' }] });
  });
});
