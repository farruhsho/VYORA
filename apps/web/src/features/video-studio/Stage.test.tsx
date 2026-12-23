import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { json, stubApi } from '../../../test/network';
import { readReject } from './rejects';
import { Stage } from './Stage';
import { SHOT_ID, job, jobDetail, renderStudio, result, shot } from './testing';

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

describe('Stage', () => {
  it('«Выбрать этот дубль» explains that it voids G4 and selects only after the confirm (ru)', async () => {
    const current = take();
    const calls = stub(current);
    renderStudio(<Stage context={{ kind: 'shot', shot: shot() }} take={current} />, { segment: 'ru' });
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

    fireEvent.click(screen.getByRole('button', { name: '★ Выбрать этот дубль' }));
    const dialog = await screen.findByTestId('app-dialog-confirm');
    expect(dialog).toHaveTextContent('Одобрение G4 будет снято');
    expect(calls.some(({ route }) => route.endsWith('/select'))).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Выбрать' }));
    await waitFor(() => expect(calls.filter(({ route }) => route.endsWith('/select'))).toHaveLength(1));
    expect(await screen.findByText('Дубль выбран')).toBeInTheDocument();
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

  it('keeps a reject only in this tab and turns it into a positive reshoot instruction', async () => {
    const current = take();
    stub(current);
    const onReuse = vi.fn();
    renderStudio(<Stage context={{ kind: 'sandbox' }} take={current} onReuse={onReuse} />, { segment: 'ru' });
    expect(screen.queryByRole('button', { name: '★ Выбрать этот дубль' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Брак…' }));
    const dialog = await screen.findByTestId('studio-reject-dialog');
    expect(dialog).toHaveTextContent('не сохраняется на сервере');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Слёзы/жидкость как пятно' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отметить брак' }));
    expect(readReject(current.result.id)?.tags).toEqual(['tears']);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Переснять с учётом брака' })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Переснять с учётом брака' }));
    expect(onReuse).toHaveBeenCalledWith(
      expect.objectContaining({
        instruction: 'Her cheeks stay clean and dry; clear tears only brim on the lower lids.',
        frames: 73,
        seed: '2',
      }),
    );
    expect(screen.getByRole('button', { name: 'В липсинк' })).toBeDisabled();
    expect(screen.getByText('Локальный раннер не подключён')).toBeInTheDocument();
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
