import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { json, stubApi } from '../../../test/network';
import { renderAs } from '@/features/account/testing';
import { PlayerMenu, type MenuGrant, type PlayerMenuProps } from './PlayerMenu';

const GRANT: MenuGrant = {
  maxHeight: 720,
  qualities: [
    { height: 720, requiresPremium: false },
    { height: 1080, requiresPremium: true },
  ],
  audioTracks: [
    { id: 'a-ru', languageCode: 'ru', kind: 'ORIGINAL', label: 'Russian', isDefault: true, isAiVoice: false },
    { id: 'a-en', languageCode: 'en', kind: 'DUB', label: 'English', isDefault: false, isAiVoice: true },
  ],
  subtitleTracks: [
    {
      id: 's-ky',
      languageCode: 'ky',
      kind: 'SUBTITLES',
      label: 'Kyrgyz',
      isMachineTranslated: true,
      url: 'https://cdn.example/s.vtt',
    },
  ],
};

function menu(change: Partial<PlayerMenuProps> = {}) {
  const props: PlayerMenuProps = {
    open: true,
    onClose: vi.fn(),
    grant: GRANT,
    episodeId: '0192f0c1-0000-7000-8000-0000000000e1',
    shareTitle: 'Ash',
    shareUrl: '/en/series/ash/ep/1',
    rate: 1,
    onRateChange: vi.fn(),
    audioTrackId: 'a-ru',
    onAudioChange: vi.fn(),
    subtitleTrackId: null,
    onSubtitleChange: vi.fn(),
    maxHeight: null,
    onMaxHeightChange: vi.fn(),
    autoplay: true,
    onAutoplayChange: vi.fn(),
    ...change,
  };
  renderAs(null, <PlayerMenu {...props} />);
  return { props, sheet: screen.getByTestId('app-player-menu') };
}

describe('PlayerMenu', () => {
  it('lists every setting with its current value', () => {
    const { sheet } = menu({ rate: 1.5, onPictureInPicture: vi.fn() });
    expect(within(sheet).getByTestId('app-menu-speed')).toHaveTextContent('Speed1.5×');
    expect(within(sheet).getByTestId('app-menu-audio')).toHaveTextContent('AudioРусский');
    expect(within(sheet).getByTestId('app-menu-subtitles')).toHaveTextContent('SubtitlesOff');
    expect(within(sheet).getByTestId('app-menu-quality')).toHaveTextContent('QualityAuto');
    expect(within(sheet).getByTestId('app-menu-download')).toHaveTextContent('DownloadVIP');
    expect(within(sheet).getByTestId('app-menu-share')).toBeInTheDocument();
    expect(within(sheet).getByTestId('app-menu-pip')).toBeInTheDocument();
    expect(within(sheet).getByTestId('app-menu-feedback')).toBeInTheDocument();
  });

  it('turns autoplay on and off with a switch', () => {
    const { props, sheet } = menu({ autoplay: true });
    const autoplay = within(sheet).getByRole('switch', { name: 'Next episode by itself' });
    expect(autoplay).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(autoplay);
    expect(props.onAutoplayChange).toHaveBeenCalledWith(false);
  });

  it('hides the dub with one audio track and the small window without the browser support', () => {
    const { sheet } = menu({ grant: { ...GRANT, audioTracks: GRANT.audioTracks.slice(0, 1) } });
    expect(within(sheet).queryByTestId('app-menu-audio')).toBeNull();
    expect(within(sheet).queryByTestId('app-menu-pip')).toBeNull();
  });

  it('changes the speed in a radio list, and says when 2x is locked by the gesture', () => {
    const { props, sheet } = menu({ rateLocked: true });
    expect(within(sheet).getByTestId('app-menu-speed')).toHaveTextContent('2× locked');
    fireEvent.click(within(sheet).getByTestId('app-menu-speed'));
    const speeds = within(sheet).getByRole('radiogroup', { name: 'Speed' });
    expect(within(speeds).getAllByRole('radio')).toHaveLength(6);
    expect(within(speeds).queryByRole('radio', { checked: true })).toBeNull();
    fireEvent.click(within(speeds).getByRole('radio', { name: '0.75×' }));
    expect(props.onRateChange).toHaveBeenCalledWith(0.75);
    expect(within(sheet).getByTestId('app-player-menu-rows')).toBeInTheDocument();
  });

  it('switches the dub and the subtitles', () => {
    const { props, sheet } = menu();
    fireEvent.click(within(sheet).getByTestId('app-menu-audio'));
    fireEvent.click(within(sheet).getByRole('radio', { name: 'English AI voice' }));
    expect(props.onAudioChange).toHaveBeenCalledWith('a-en');
    fireEvent.click(within(sheet).getByTestId('app-menu-subtitles'));
    fireEvent.click(within(sheet).getByRole('radio', { name: /Кыргыз/ }));
    expect(props.onSubtitleChange).toHaveBeenCalledWith('s-ky');
  });

  it('offers 1080p with VIP and never switches to a rendition above the plan', () => {
    const { props, sheet } = menu();
    fireEvent.click(within(sheet).getByTestId('app-menu-quality'));
    fireEvent.click(within(sheet).getByRole('radio', { name: '720p' }));
    expect(props.onMaxHeightChange).toHaveBeenCalledWith(720);
    fireEvent.click(within(sheet).getByTestId('app-menu-quality'));
    fireEvent.click(within(sheet).getByRole('radio', { name: '1080p VIP' }));
    expect(props.onMaxHeightChange).toHaveBeenCalledTimes(1);
    expect(within(sheet).getByTestId('app-menu-vip')).toHaveTextContent('Your plan plays up to 720p');
    expect(within(sheet).getByRole('link', { name: 'See VIP plans' })).toHaveAttribute('href', '/en/premium');
  });

  it('tells a guest that downloads come with VIP, and downloads nothing', async () => {
    const onDownload = vi.fn();
    const { sheet } = menu({ onDownload });
    fireEvent.click(within(sheet).getByTestId('app-menu-download'));
    await waitFor(() => expect(within(sheet).getByTestId('app-menu-vip')).toHaveTextContent('VIP'));
    expect(onDownload).not.toHaveBeenCalled();
  });

  it('shows the link to copy where the page may neither share nor copy (plain http)', async () => {
    const { sheet } = menu();
    fireEvent.click(within(sheet).getByTestId('app-menu-share'));
    await waitFor(() =>
      expect(within(sheet).getByTestId('app-menu-link')).toHaveValue(
        `${window.location.origin}/en/series/ash/ep/1`,
      ),
    );
  });

  it('sends feedback about the episode as a report', async () => {
    const calls = stubApi(({ route }) => (route.includes('/reports') ? json({ id: 'r-1' }, 201) : undefined));
    const { props, sheet } = menu();
    fireEvent.click(within(sheet).getByTestId('app-menu-feedback'));
    const send = within(sheet).getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Poor video or sound' }));
    fireEvent.change(within(sheet).getByLabelText('Tell us more (optional)'), {
      target: { value: 'No sound' },
    });
    fireEvent.click(send);
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
    const report = calls.find(({ route }) => route.includes('/reports'))!;
    expect(report.route).toBe('POST /api/v1/reports');
    expect(report.body).toEqual({
      targetType: 'EPISODE',
      targetId: props.episodeId,
      category: 'QUALITY',
      description: 'No sound',
    });
  });
});
