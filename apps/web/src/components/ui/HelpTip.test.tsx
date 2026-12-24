import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../../../test/render';
import { PageHeader } from '../shell/StaffShell';
import { BESIDE_HELP, HelpTip } from './HelpTip';

describe('HelpTip', () => {
  it('opens the text in place and closes it again, and says so to a screen reader', () => {
    renderApp(
      <div className="flex flex-wrap items-center">
        <h2>Возвраты</h2>
        <HelpTip about="Возвраты">Возвраты всех магазинов.</HelpTip>
      </div>,
      'ru',
    );
    const button = screen.getByRole('button', { name: 'Пояснение: Возвраты' });
    const text = screen.getByText('Возвраты всех магазинов.');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-controls', text.id);
    expect(text).not.toBeVisible();
    // The browser turns Enter, Space and a tap on a button into a click.
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(text).toBeVisible();
    fireEvent.click(button);
    expect(text).not.toBeVisible();
    // The name of the title stays the title alone.
    expect(screen.getByRole('heading', { name: 'Возвраты' })).toBeVisible();
  });
});

describe('PageHeader', () => {
  it('keeps the explanation behind the «?»', () => {
    renderApp(<PageHeader title="Payments" body="Payments of every store." />);
    expect(screen.getByText('Payments of every store.')).not.toBeVisible();
    // The heading leaves room for the «?», so it does not fall onto a line of its own on a narrow phone.
    expect(screen.getByRole('heading', { name: 'Payments' })).toHaveClass(BESIDE_HELP);
    fireEvent.click(screen.getByRole('button', { name: 'Explain: Payments' }));
    expect(screen.getByText('Payments of every store.')).toBeVisible();
  });
  it('leaves a text that protects money or data in sight', () => {
    renderApp(<PageHeader title="Refunds" body="Approving runs the refund." bodyVisible />);
    expect(screen.getByText('Approving runs the refund.')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('shows no button without an explanation', () => {
    renderApp(<PageHeader title="Queue" />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
