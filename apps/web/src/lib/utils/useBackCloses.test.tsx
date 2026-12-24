import { act, cleanup, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { useBackCloses } from './useBackCloses';

function Layers() {
  const [open, setOpen] = useState<readonly string[]>([]);
  const isOpen = (name: string) => open.includes(name);
  const close = (name: string) => setOpen((now) => now.filter((own) => own !== name));
  useBackCloses(isOpen('pane'), () => close('pane'));
  useBackCloses(isOpen('window'), () => close('window'));
  return (
    <>
      <p data-testid="open">{open.join(' ')}</p>
      <button onClick={() => setOpen(['pane'])}>pane</button>
      <button onClick={() => setOpen(['pane', 'window'])}>both</button>
      <button onClick={() => setOpen(['window'])}>window</button>
      <button onClick={() => setOpen([])}>none</button>
    </>
  );
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));
const press = async (name: string) => {
  act(() => screen.getByRole('button', { name }).click());
  await settle();
};
const back = async () => {
  window.history.back();
  await settle();
};
const open = () => screen.getByTestId('open').textContent;

describe('Back closes what lies on top', () => {
  afterEach(async () => {
    cleanup();
    await settle();
  });

  it('closes one layer after the other and stays on the page', async () => {
    window.history.replaceState({ router: 'kept' }, '', '/studio/generate');
    const before = window.history.length;
    render(<Layers />);
    await press('both');
    expect(window.history.length).toBe(before + 2);
    expect(window.history.state).toMatchObject({ router: 'kept' });
    await back();
    expect(open()).toBe('pane');
    await back();
    expect(open()).toBe('');
    expect(window.location.pathname).toBe('/studio/generate');
  });

  it('takes the step back when a button closes it, so that the next Back leaves the page', async () => {
    window.history.pushState({ page: 'home' }, '', '/studio');
    window.history.pushState({ page: 'form' }, '', '/studio/generate');
    render(<Layers />);
    await press('window');
    await press('none');
    expect(window.history.state).toMatchObject({ page: 'form' });
    // One layer for another is one step.
    await press('window');
    await press('pane');
    await back();
    expect(open()).toBe('');
    expect(window.location.pathname).toBe('/studio/generate');
    await back();
    expect(window.location.pathname).toBe('/studio');
  });

  it('does not undo a link that was pressed inside the layer', async () => {
    window.history.replaceState({ page: 'form' }, '', '/studio/generate');
    const { unmount } = render(<Layers />);
    await press('pane');
    window.history.pushState({ page: 'keys' }, '', '/studio/integrations');
    unmount();
    await settle();
    expect(window.location.pathname).toBe('/studio/integrations');
  });
});
