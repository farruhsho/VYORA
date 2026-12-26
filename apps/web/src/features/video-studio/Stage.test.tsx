import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { actorPrompt } from '@/features/studio-actors/prompt';
import { actor } from '@/features/studio-actors/testing';
import { json, stubApi } from '../../../test/network';
import { DownloadButton } from './DownloadButton';
import { readReject, writeReject } from './rejects';
import { putShot, saveInTurn } from './shotSaves';
import { Stage } from './Stage';
import { PICTURE_ID, SHOT_ID, job, jobDetail, picture, renderStudio, result, shot } from './testing';

/** `stage.usableHint` */
const HINT = /Берите 1,5/;

const take = () => {
  const summary = job({ status: 'SUCCEEDED' });
  return { job: summary, result: result({ jobId: summary.id }), takeNo: 3 };
};

function stub(summary: ReturnType<typeof take>) {
  return stubApi(({ route }) => {
    if (route === `GET /api/v1/ai/jobs/${summary.job.id}`)
      return json(jobDetail(summary.job, [summary.result]));
    if (route.startsWith('POST /api/v1/media/assets/')) {
      return json({
        url: 'https://media.example.test/take.mp4?sig=1',
        expiresAt: '2026-12-20T11:00:00.000Z',
      });
    }
    if (route === `POST /api/v1/studio/shots/${SHOT_ID}/takes/${summary.result.id}/select`) {
      return json(shot({ status: 'SELECTED' }));
    }
    return undefined;
  });
}

afterEach(() => {
  vi.useRealTimers();
  sessionStorage.clear();
  localStorage.clear();
});

describe('Stage', () => {
  it('«Выбрать этот дубль» in place of another take says what follows and selects only after the confirm (ru)', async () => {
    const current = take();
    const calls = stub(current);
    const selectedTake = { result: result({ isSelected: true }), takeNo: 1 } as never;
    renderStudio(<Stage context={{ kind: 'shot', shot: shot({ selectedTake }) }} take={current} />, {
      segment: 'ru',
    });
    expect(await screen.findByTestId('studio-stage-meta')).toHaveTextContent(
      'wan22.ti2v5b · сид 2 · 73 кадра · 704×1280 · 0:03',
    );
    // The video comes from the signed media URL, never from ComfyUI.
    await waitFor(() =>
      expect(screen.getByLabelText('Дубль 3', { selector: 'video' })).toHaveAttribute(
        'src',
        'https://media.example.test/take.mp4?sig=1',
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Выбрать этот дубль' }));
    const dialog = await screen.findByTestId('app-dialog-confirm');
    expect(dialog).toHaveTextContent(
      'Он станет основным. Если сцену уже одобрили, её нужно будет одобрить снова.',
    );
    expect(calls.some(({ route }) => route.endsWith('/select'))).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Выбрать' }));
    await waitFor(() => expect(calls.filter(({ route }) => route.endsWith('/select'))).toHaveLength(1));
    expect(await screen.findByText('Дубль выбран')).toBeInTheDocument();
  });

  it('chooses the first take of a shot at once: nothing is replaced (ru)', async () => {
    const current = take();
    const calls = stub(current);
    renderStudio(<Stage context={{ kind: 'shot', shot: shot() }} take={current} />, { segment: 'ru' });
    fireEvent.click(await screen.findByRole('button', { name: 'Выбрать этот дубль' }));
    expect(await screen.findByText('Дубль выбран')).toBeInTheDocument();
    expect(screen.queryByTestId('app-dialog-confirm')).toBeNull();
    expect(calls.filter(({ route }) => route.endsWith('/select'))).toHaveLength(1);
  });

  it('has no yellow button and leads nowhere while the script waits above it (ru)', async () => {
    const current = take();
    stub(current);
    const next = { label: 'К доске', onClick: () => {} };
    const context = { kind: 'shot' as const, shot: shot() };
    const chosen = { ...current, result: { ...current.result, isSelected: true } };
    const yellow = () => document.querySelectorAll('[class*="button-primary-bg"]').length;
    const view = renderStudio(<Stage context={context} take={current} next={next} locked />, {
      segment: 'ru',
    });
    // A take can still be chosen: that starts and costs nothing.
    expect(await screen.findByRole('button', { name: 'Выбрать этот дубль' })).toBeEnabled();
    expect(yellow()).toBe(0);
    view.unmount();
    const other = renderStudio(<Stage context={context} take={chosen} next={next} locked />, {
      segment: 'ru',
    });
    await screen.findByTestId('studio-stage-meta');
    expect(screen.queryByRole('button', { name: 'К доске' })).not.toBeInTheDocument();
    other.unmount();
    renderStudio(<Stage context={context} take={chosen} next={next} />, { segment: 'ru' });
    expect(await screen.findByRole('button', { name: 'К доске' })).toBeInTheDocument();
  });

  it('saves the file of a take through a link that is made for it (ru)', async () => {
    const current = take();
    const calls = stub(current);
    const opened: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      opened.push(this.href);
    });
    renderStudio(<Stage context={{ kind: 'sandbox' }} take={current} />, { segment: 'ru' });
    fireEvent.click(await screen.findByRole('button', { name: 'Скачать' }));
    await waitFor(() => expect(opened).toEqual(['https://media.example.test/take.mp4?sig=1']));
    click.mockRestore();
    expect(calls.filter(({ route }) => route.endsWith('/access-url')).map(({ body }) => body)).toContainEqual(
      {
        disposition: 'ATTACHMENT',
      },
    );
  });

  it('saves the film of an episode with the same button under another name', async () => {
    const calls = stubApi(({ route }) =>
      route === 'POST /api/v1/media/assets/film-1/access-url'
        ? json({ url: 'https://media.example.test/film.mp4?sig=1', expiresAt: '2026-12-20T11:00:00.000Z' })
        : undefined,
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderStudio(<DownloadButton assetId="film-1" label="Скачать серию" />, { segment: 'ru' });
    fireEvent.click(screen.getByRole('button', { name: 'Скачать серию' }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(calls).toHaveLength(1);
  });

  it('says that the settings of a take are in the form again (ru)', async () => {
    const current = take();
    stub(current);
    const onReuse = vi.fn();
    renderStudio(<Stage context={{ kind: 'sandbox' }} take={current} onReuse={onReuse} />, { segment: 'ru' });
    const repeat = await screen.findByRole('button', { name: 'Повторить настройки' });
    await waitFor(() => expect(repeat).toBeEnabled());
    fireEvent.click(repeat);
    expect(onReuse).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Настройки вставлены')).toBeInTheDocument();
  });

  it('starts and pauses the take with a press on the picture (ru)', async () => {
    const current = take();
    stub(current);
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    renderStudio(<Stage context={{ kind: 'sandbox' }} take={current} />, { segment: 'ru' });
    fireEvent.click(await screen.findByTestId('studio-preview-surface'));
    expect(play).toHaveBeenCalledTimes(1);
    play.mockRestore();
  });

  it('keeps a reject only in this tab and gives it to the form for the reshoot', async () => {
    const current = take();
    stub(current);
    const onReuse = vi.fn();
    renderStudio(<Stage context={{ kind: 'sandbox' }} take={current} onReuse={onReuse} />, { segment: 'ru' });
    expect(screen.queryByRole('button', { name: 'Выбрать этот дубль' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Брак…' }));
    const dialog = await screen.findByTestId('studio-reject-dialog');
    expect(dialog).toHaveTextContent('Отметьте, что не так, и мы переснимем с учётом этого.');
    expect(within(dialog).getByRole('button', { name: 'Отметить' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Слёзы/жидкость как пятно' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отметить' }));
    expect(readReject(current.result.id)?.tags).toEqual(['tears']);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Переснять' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Переснять' }));
    expect(onReuse).toHaveBeenCalledWith(
      expect.objectContaining({
        rejects: ['tears'],
        frames: 73,
        seed: '2',
      }),
    );
    // What does not exist yet is not offered: it would look like a fault of this video.
    expect(screen.queryByText(/липсинк|раннер/i)).toBeNull();
  });

  it('keeps the mark until the page is closed when the browser refuses to store it (ru)', async () => {
    const current = take();
    stub(current);
    const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    const onReuse = vi.fn();
    renderStudio(<Stage context={{ kind: 'sandbox' }} take={current} onReuse={onReuse} />, { segment: 'ru' });
    fireEvent.click(screen.getByRole('button', { name: 'Брак…' }));
    const dialog = await screen.findByTestId('studio-reject-dialog');
    fireEvent.change(within(dialog).getByLabelText('Своими словами'), { target: { value: 'Левая рука' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отметить' }));
    const again = await screen.findByTestId('studio-reshoot');
    await waitFor(() => expect(again).toBeEnabled());
    fireEvent.click(again);
    expect(onReuse).toHaveBeenCalledWith(expect.objectContaining({ rejectNote: 'Левая рука' }));
    refuse.mockRestore();
    writeReject(current.result.id, null);
    expect(readReject(current.result.id)).toBeNull();
  });

  it('takes a wish alone in his own words, makes the new take the next step, and gives the wish to the form', async () => {
    const current = take();
    stub(current);
    const onReuse = vi.fn();
    renderStudio(<Stage context={{ kind: 'shot', shot: shot() }} take={current} onReuse={onReuse} />, {
      segment: 'ru',
    });
    const choose = screen.getByRole('button', { name: 'Выбрать этот дубль' });
    expect(choose).toHaveClass('bg-(--vy-button-primary-bg)');
    expect(screen.queryByTestId('studio-reshoot')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Брак…' }));
    const dialog = await screen.findByTestId('studio-reject-dialog');
    // «Другое» alone does not say what to do better.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Другое' }));
    fireEvent.change(within(dialog).getByLabelText('Своими словами'), {
      target: { value: 'Марк должен стоять у окна' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Другое' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отметить' }));
    const again = await screen.findByTestId('studio-reshoot');
    expect(again).toHaveClass('bg-(--vy-button-primary-bg)');
    expect(choose).not.toHaveClass('bg-(--vy-button-primary-bg)');
    await waitFor(() => expect(again).toBeEnabled());
    // It stands above the picture: the focus brings it into sight.
    expect(again).toHaveFocus();
    fireEvent.click(again);
    expect(onReuse).toHaveBeenCalledWith(
      expect.objectContaining({ rejects: [], rejectNote: 'Марк должен стоять у окна' }),
    );
  });

  it('shows the clip that is being made in the place where it will play (ru)', () => {
    vi.useFakeTimers({ now: new Date('2026-12-20T10:00:18.000Z'), toFake: ['Date'] });
    const summary = job({
      status: 'RUNNING',
      modelKey: 'fal-ai.happywan@2026-12-07',
      startedAt: '2026-12-20T10:00:00.000Z',
    });
    const running = { job: summary, result: null, takeNo: 4 };
    renderStudio(<Stage context={{ kind: 'sandbox' }} take={take()} running={running} />, { segment: 'ru' });
    expect(screen.getByTestId('studio-stage-running')).toHaveTextContent('Дубль 4');
    expect(screen.getByTestId('studio-stage-running')).toHaveTextContent('Снимаем…');
    expect(screen.getByTestId('studio-stage-elapsed')).toHaveTextContent('0:18');
    // No older take and no yellow button in its place.
    expect(screen.queryByTestId('studio-stage')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('plays with sound, and remembers when he switches it off', async () => {
    const current = take();
    stub(current);
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    const ui = <Stage context={{ kind: 'sandbox' }} take={current} />;
    const first = renderStudio(ui, { segment: 'ru' });
    const video = () => screen.findByLabelText<HTMLVideoElement>('Дубль 3', { selector: 'video' });
    expect((await video()).muted).toBe(false);
    fireEvent.click(screen.getByTestId('studio-preview-surface'));
    expect(play.mock.contexts[0]).toHaveProperty('muted', false);
    fireEvent.click(screen.getByTestId('studio-preview-sound'));
    expect((await video()).muted).toBe(true);
    first.unmount();
    renderStudio(ui, { segment: 'ru' });
    expect((await video()).muted).toBe(true);
    play.mockRestore();
  });

  it('opens the video on the whole screen, also on an iPhone', async () => {
    const current = take();
    stub(current);
    renderStudio(<Stage context={{ kind: 'sandbox' }} take={current} />, { segment: 'ru' });
    const video: HTMLVideoElement & { webkitEnterFullscreen?: () => void } = await screen.findByLabelText(
      'Дубль 3',
      { selector: 'video' },
    );
    const button = screen.getByRole('button', { name: 'Во весь экран' });
    const onPhone = vi.fn();
    video.webkitEnterFullscreen = onPhone;
    fireEvent.click(button);
    expect(onPhone).toHaveBeenCalledTimes(1);
    const everywhere = vi.fn(() => Promise.resolve());
    video.requestFullscreen = everywhere;
    fireEvent.click(button);
    expect(everywhere).toHaveBeenCalledTimes(1);
    expect(onPhone).toHaveBeenCalledTimes(1);
  });

  it('speaks of cut edges only for the local model: the seconds of a paid take are all usable', async () => {
    const local = take();
    stub(local);
    const first = renderStudio(<Stage context={{ kind: 'sandbox' }} take={local} />, { segment: 'ru' });
    expect(await screen.findByText(HINT)).toBeInTheDocument();
    first.unmount();
    const summary = job({ status: 'SUCCEEDED', modelKey: 'fal-ai.happywan@2026-12-07' });
    const paid = { job: summary, result: result({ jobId: summary.id }), takeNo: 3 };
    stub(paid);
    renderStudio(<Stage context={{ kind: 'sandbox' }} take={paid} />, { segment: 'ru' });
    await screen.findByLabelText('Дубль 3', { selector: 'video' });
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it('a frame that becomes the first one of a shot replaces its actors: both at once are refused (ru)', async () => {
    const current = take();
    const image = { ...picture('READY'), id: PICTURE_ID, kind: 'IMAGE' } as never;
    const calls = stubApi(({ route }) => {
      if (route === `GET /api/v1/ai/jobs/${current.job.id}`)
        return json(jobDetail(current.job, [current.result]));
      if (route === `PUT /api/v1/studio/shots/${SHOT_ID}/prompt`) return json(shot());
      return undefined;
    });
    const { references, lines } = actorPrompt([actor()]);
    const own = shot({
      prompt: `${lines}\n\nShe turns.`,
      references: references.map(({ assetId, kind }) => ({ kind, asset: { id: assetId } })) as never,
    });
    const onReuse = vi.fn();
    renderStudio(
      <Stage
        context={{ kind: 'shot', shot: own }}
        take={{ ...current, result: { ...current.result, kind: 'IMAGE', asset: image } }}
        onReuse={onReuse}
      />,
      { segment: 'ru' },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Сделать первым кадром шота' }));
    await waitFor(() => expect(onReuse).toHaveBeenCalled());
    expect(calls.find(({ route }) => route.startsWith('PUT '))!.body).toMatchObject({
      prompt: 'She turns.',
      references: [{ assetId: PICTURE_ID, kind: 'FIRST_FRAME' }],
    });
  });

  it('a frame that becomes the first one keeps the words that the clip form is still saving (ru)', async () => {
    const current = take();
    const image = { ...picture('READY'), id: PICTURE_ID, kind: 'IMAGE' } as never;
    const calls = stubApi(({ route }) => {
      if (route === `GET /api/v1/ai/jobs/${current.job.id}`)
        return json(jobDetail(current.job, [current.result]));
      if (route === `PUT /api/v1/studio/shots/${SHOT_ID}/prompt`) return json(shot());
      return undefined;
    });
    const isSaved = () => calls.some(({ route }) => route.startsWith('PUT '));
    const client: { current: QueryClient | null } = { current: null };
    function Client() {
      const now = useQueryClient();
      useEffect(() => {
        client.current = now;
      });
      return null;
    }
    renderStudio(
      <>
        <Client />
        <Stage
          context={{ kind: 'shot', shot: shot({ prompt: 'Old words.' }) }}
          take={{ ...current, result: { ...current.result, kind: 'IMAGE', asset: image } }}
        />
      </>,
      { segment: 'ru' },
    );
    let finish = () => {};
    const answer = new Promise<void>((resolve) => {
      finish = resolve;
    });
    void saveInTurn(SHOT_ID, async () => {
      await answer;
      putShot(client.current!, shot({ prompt: 'New words.' }));
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Сделать первым кадром шота' }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(isSaved()).toBe(false);
    finish();
    await waitFor(() => expect(isSaved()).toBe(true));
    expect(calls.find(({ route }) => route.startsWith('PUT '))!.body).toMatchObject({ prompt: 'New words.' });
  });

  it('«Новый сид» repeats the settings with an automatic seed', async () => {
    const current = take();
    stub(current);
    const onReuse = vi.fn();
    renderStudio(<Stage context={{ kind: 'sandbox' }} take={current} onReuse={onReuse} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'New seed' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'New seed' }));
    expect(onReuse).toHaveBeenCalledWith(expect.objectContaining({ seed: '', mode: 'VIDEO', takes: 1 }));
  });
});
