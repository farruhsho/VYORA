import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../../../test/render';
import { SentText } from './SentText';

const part = (testId: string) => screen.getByTestId(testId);
const isOpen = (testId: string) => part(testId).hasAttribute('open');

describe('SentText', () => {
  it('keeps both parts closed until they are pressed', () => {
    renderApp(
      <SentText
        changed={[
          { from: 'Netflix', to: 'premium streaming', why: 'brand' },
          { from: 'Netflix', to: 'premium streaming', why: 'brand' },
          { from: 'The end', to: '', why: 'screen-text' },
        ]}
        sent={'Line one\n\nLine two'}
      />,
      'ru',
    );
    expect([isOpen('studio-changed'), isOpen('studio-sent')]).toEqual([false, false]);
    fireEvent.click(screen.getByText('Что изменила студия'));
    fireEvent.click(screen.getByText('Что получит модель'));
    expect([isOpen('studio-changed'), isOpen('studio-sent')]).toEqual([true, true]);
    const pairs = within(part('studio-changed')).getAllByRole('listitem');
    expect(pairs.map((pair) => pair.textContent)).toEqual(['Netflix → premium streaming', 'The end → —']);
    expect(part('studio-sent').querySelector('p')!.textContent).toBe('Line one\n\nLine two');
  });

  it('shows only what there is', () => {
    const { container } = renderApp(<SentText changed={[]} sent="Text" />);
    expect(screen.queryByTestId('studio-changed')).toBeNull();
    expect(screen.getByText('What the model receives')).toBeVisible();
    renderApp(<SentText changed={[]} sent="" />);
    expect(container.parentElement!.querySelectorAll('details')).toHaveLength(1);
  });
});
