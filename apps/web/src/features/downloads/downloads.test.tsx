import type { EpisodeDownload } from '@platform/contracts';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { saveFile, useEpisodeDownload } from './useEpisodeDownload';

const EPISODE = '0192f0c1-0000-7000-8000-0000000000e1';
const TRACK = '0192f0c1-0000-7000-8000-0000000000a2';
const LINK: EpisodeDownload = {
  episodeId: EPISODE,
  url: 'http://media.example.test/media/download?grant=abc.def',
  expiresAt: '2026-12-20T12:10:00.000Z',
  fileName: 'rang-pepel-e01-1080p-ru.mp4',
  height: 1080,
  audioLanguageCode: 'ru',
  sizeBytes: 52_000_000,
  remainingToday: 29,
};

function Probe({ save, audioTrackId }: { save: (link: EpisodeDownload) => void; audioTrackId?: string }) {
  const { onDownload, busy, needsPlan, error, last } = useEpisodeDownload({ save });
  return (
    <div>
      <button onClick={() => onDownload(EPISODE, audioTrackId ? { audioTrackId } : {})}>download</button>
      <output data-testid="state">
        {JSON.stringify({
          busy,
          needsPlan,
          code: (error as { code?: string } | null)?.code ?? null,
          left: last?.remainingToday ?? null,
        })}
      </output>
    </div>
  );
}

const state = () => JSON.parse(screen.getByTestId('state').textContent ?? '{}') as Record<string, unknown>;

describe('useEpisodeDownload', () => {
  it('asks for one link per tap and hands it to the browser', async () => {
    const calls = stubApi(({ route }) =>
      route.includes(`/episodes/${EPISODE}/download`) ? json(LINK) : apiError('NOT_FOUND', 404),
    );
    const save = vi.fn();
    renderAs(person(), <Probe save={save} audioTrackId={TRACK} />);
    const button = screen.getByRole('button', { name: 'download' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(save).toHaveBeenCalledWith(LINK));
    const posts = calls.filter(
      ({ route }) => route.startsWith('POST') && route.endsWith(`/episodes/${EPISODE}/download`),
    );
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body).toEqual({ audioTrackId: TRACK });
    expect(state()).toMatchObject({ busy: false, needsPlan: false, code: null, left: 29 });
  });

  it('says when the plan has no downloads, and keeps other refusals as they are', async () => {
    stubApi(() => apiError('DOWNLOADS_NOT_IN_PLAN', 403));
    const save = vi.fn();
    const { unmount } = renderAs(person(), <Probe save={save} />);
    fireEvent.click(screen.getByRole('button', { name: 'download' }));
    await waitFor(() => expect(state()).toMatchObject({ needsPlan: true, code: 'DOWNLOADS_NOT_IN_PLAN' }));
    expect(save).not.toHaveBeenCalled();
    unmount();

    stubApi(() =>
      apiError('DOWNLOAD_LIMIT_REACHED', 429, { details: { limit: 30, retryAfterSeconds: 600 } }),
    );
    renderAs(person(), <Probe save={save} />);
    fireEvent.click(screen.getByRole('button', { name: 'download' }));
    await waitFor(() => expect(state()).toMatchObject({ needsPlan: false, code: 'DOWNLOAD_LIMIT_REACHED' }));
    // After a refusal the next tap asks again.
    stubApi(() => json(LINK));
    fireEvent.click(screen.getByRole('button', { name: 'download' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  });
});

describe('saveFile', () => {
  it('clicks a hidden link with the name of the file and leaves nothing behind', () => {
    const clicked: { href: string; download: string }[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push({ href: this.href, download: this.download });
    });
    saveFile(LINK);
    expect(clicked).toEqual([{ href: LINK.url, download: LINK.fileName }]);
    expect(document.querySelector('a[download]')).toBeNull();
    click.mockRestore();
  });
});
