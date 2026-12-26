import type { Shot } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { json, stubApi } from '../../../test/network';
import { renderStudio, result, shot } from '@/features/video-studio/testing';
import { sceneLength, shotLength } from './logic';
import { ShotCard } from './ShotCard';

const show = (one: Shot, onOpen = vi.fn(), onDelete = vi.fn()) => {
  renderStudio(
    <ShotCard
      shot={one}
      chip={{ key: 'shot.status.draft', tone: 'neutral' }}
      lintCount={0}
      actions={[{ id: 'delete', label: 'Удалить', onSelect: onDelete }]}
      onOpen={onOpen}
    />,
    { segment: 'ru' },
  );
  return screen.getByRole('button', { name: /^Шот 1\.2/ });
};

afterEach(() => vi.restoreAllMocks());

describe('ShotCard', () => {
  it('asks for the words of an empty shot (ru)', () => {
    expect(show(shot({ description: null }))).toHaveTextContent('Опишите, что происходит');
  });

  it('keeps its picture under the clip, and gives neither of them the press', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    stubApi(() => json({ url: 'https://media.example.test/take', expiresAt: '2026-12-24T11:00:00.000Z' }));
    const taken = shot({ status: 'SELECTED', selectedTake: { result: result(), isSelected: true } as never });
    const onOpen = vi.fn();
    const button = show(taken, onOpen);
    const picture = button.querySelector('img');
    expect(picture).toHaveAttribute('src', 'https://media.example.test/thumb.jpg');
    // A press that begins on a picture and ends on the clip that took its place is no click for the browser.
    expect(button).toHaveClass('[&_img]:pointer-events-none', '[&_video]:pointer-events-none');
    fireEvent.pointerEnter(button);
    await waitFor(() => expect(button.querySelector('video')).not.toBeNull());
    expect(button.querySelector('img')).toBe(picture);
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('has the length of its chosen take, or of the cards of its text, not of the plan (ru)', () => {
    const cards = { onePrompt: { text: 'x', how: 'shots', plan: {} }, durationSec: 11 } as never;
    expect(shotLength(shot({ durationMs: 5000 }))).toBe(5000);
    expect(shotLength(shot({ durationMs: 5000, settings: { durationSec: 8 } as never }))).toBe(5000);
    expect(shotLength(shot({ durationMs: 5000, settings: cards }))).toBe(11_000);
    const long = result({ durationMs: 29_000 });
    const taken = shot({ durationMs: 5000, settings: cards, selectedTake: { result: long } as never });
    show(taken);
    expect(screen.getByText('29,0 с')).toBeInTheDocument();
    expect(sceneLength({ durationTargetMs: 10_000 }, [taken, shot({ durationMs: 5000 })]).totalMs).toBe(
      34_000,
    );
  });

  it('brings its open menu into the window (ru)', () => {
    const seen: [Element, unknown][] = [];
    Element.prototype.scrollIntoView = function (this: Element, how) {
      seen.push([this, how]);
    };
    show(shot());
    fireEvent.click(screen.getByRole('button', { name: 'Действия шота 1.2' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Удалить' })).toHaveFocus();
    expect(seen).toEqual([[menu, { block: 'nearest', inline: 'nearest' }]]);
  });
});
