import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '../../../test/render';
import { Button } from './Button';
import { ConfirmDialog, Dialog, ReasonDialog } from './Dialog';
import { Sheet } from './Sheet';
import { useToast, type ToastOptions } from './Toast';

/** What the browser sends to a modal dialog when somebody presses Escape. */
const pressEscape = (dialog: HTMLElement) => fireEvent(dialog, new Event('cancel', { cancelable: true }));

function Example({ kind, dismissible }: { kind: 'dialog' | 'sheet'; dismissible?: boolean }) {
  const [open, setOpen] = useState(false);
  const Overlay = kind === 'dialog' ? Dialog : Sheet;
  return (
    <>
      <Button label="Open" onClick={() => setOpen(true)} />
      <Overlay open={open} onClose={() => setOpen(false)} title="Leave?" dismissible={dismissible}>
        <p>Your place is saved.</p>
      </Overlay>
    </>
  );
}

describe.each(['dialog', 'sheet'] as const)('%s', (kind) => {
  it('takes the focus, closes with Escape and gives the focus back', () => {
    renderApp(<Example kind={kind} />);
    const trigger = screen.getByRole('button', { name: 'Open' });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Leave?' });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    pressEscape(dialog);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveFocus();
  });
  it('gives the focus back without scrolling: the page may have been moved to its next step', () => {
    renderApp(<Example kind={kind} />);
    const trigger = screen.getByRole('button', { name: 'Open' });
    trigger.focus();
    fireEvent.click(trigger);
    const focus = vi.spyOn(trigger, 'focus');
    pressEscape(screen.getByRole('dialog'));
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  });
  it('closes by its button and by the backdrop, but not when a press started inside', () => {
    renderApp(<Example kind={kind} />);
    const open = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Open' }));
      return screen.getByRole('dialog');
    };
    fireEvent.click(within(open()).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    const dialog = open();
    fireEvent.pointerDown(screen.getByText('Your place is saved.'));
    fireEvent.click(dialog);
    expect(dialog).toBeVisible();
    fireEvent.pointerDown(dialog);
    fireEvent.click(dialog);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('stays when a choice has to be made', () => {
    renderApp(<Example kind={kind} dismissible={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    pressEscape(dialog);
    expect(dialog).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: 'Close' })).toBeNull();
  });
});

describe('the title of a sheet', () => {
  it('takes two lines at most, with room above and below, and is read out in full', () => {
    const title = 'Shot 4.2 · A woman in the same dress sits at the table with her back to them and turns';
    renderApp(
      <Sheet open onClose={() => {}} title={title}>
        <p>Text</p>
      </Sheet>,
    );
    const heading = screen.getByRole('heading', { name: title });
    expect(heading).toHaveClass('line-clamp-2', 'min-w-0');
    expect(heading).toHaveAttribute('title', title);
    expect(heading.closest('header')).toHaveClass('min-h-14', 'py-1.5');
  });
  it('gives no room when it only names the dialog', () => {
    renderApp(
      <Sheet open onClose={() => {}} title="Comments" hideTitle>
        <p>Text</p>
      </Sheet>,
    );
    const header = screen.getByRole('heading', { name: 'Comments' }).closest('header');
    expect(header).toHaveClass('h-0');
    expect(header).not.toHaveClass('py-1.5');
  });
});

describe('the buttons of a dialog', () => {
  it('stand with the main one first when a phone has no room for both in one row', () => {
    renderApp(
      <Dialog
        open
        onClose={() => {}}
        title="Keys"
        primaryAction={{ label: 'Save' }}
        secondaryAction={{ label: 'Cancel' }}
      >
        <p>Text</p>
      </Dialog>,
    );
    expect(screen.getByRole('button', { name: 'Save' }).closest('footer')).toHaveClass(
      'flex-wrap-reverse',
      'max-sm:*:grow',
    );
  });
});

describe('ConfirmDialog', () => {
  it('waits for the typed name', () => {
    const onConfirm = vi.fn();
    const props = { onClose: () => {}, onConfirm, title: 'Delete?', body: 'Gone.', confirmLabel: 'Delete' };
    renderApp(<ConfirmDialog open danger typeToConfirm="Ash" {...props} />);
    const confirm = screen.getByRole('button', { name: 'Delete' });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Type Ash to confirm'), { target: { value: 'Ash ' } });
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('ReasonDialog', () => {
  it('needs a code and ten characters', () => {
    const onConfirm = vi.fn();
    renderApp(
      <ReasonDialog
        open
        onClose={() => {}}
        onConfirm={onConfirm}
        title="Why?"
        confirmLabel="Continue"
        reasons={[{ value: 'FRAUD', label: 'Fraud' }]}
      />,
    );
    const confirm = screen.getByRole('button', { name: 'Continue' });
    fireEvent.change(screen.getByLabelText('Explain why'), { target: { value: 'Chargeback 4711' } });
    expect(confirm).toBeDisabled();
    const select = screen.getByRole('combobox', { name: 'Reason' });
    fireEvent.keyDown(select, { key: 'ArrowDown' });
    fireEvent.keyDown(select, { key: 'Enter' });
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith({ code: 'FRAUD', text: 'Chargeback 4711' });
  });
});

describe('toast', () => {
  afterEach(() => vi.useRealTimers());
  function Trigger({ toasts }: { toasts: ToastOptions[] }) {
    const toast = useToast();
    return <Button label="Go" onClick={() => toasts.forEach(toast.show)} />;
  }

  it('shows one at a time, without repeating one, in a polite live region', () => {
    vi.useFakeTimers();
    renderApp(<Trigger toasts={[{ message: 'Saved' }, { message: 'Saved' }, { message: 'Synced' }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(screen.getByText('Saved').closest('[aria-live=polite]')).not.toBeNull();
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.queryByText('Saved')).toBeNull();
    expect(screen.getByText('Synced')).toBeVisible();
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.queryByTestId('app-toast')).toBeNull();
  });
  it('can be taken away before its time, alone', () => {
    let closeFirst = () => {};
    function Own() {
      const toast = useToast();
      return (
        <Button
          label="Go"
          onClick={() => {
            closeFirst = toast.show({ message: 'Ready' });
            toast.show({ message: 'Synced' });
          }}
        />
      );
    }
    renderApp(<Own />);
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(screen.getByText('Ready')).toBeVisible();
    act(() => closeFirst());
    expect(screen.queryByText('Ready')).toBeNull();
    expect(screen.getByText('Synced')).toBeVisible();
    // Once more does nothing to the one that came after it.
    act(() => closeFirst());
    expect(screen.getByText('Synced')).toBeVisible();
  });
  it('waits while a person uses it', () => {
    vi.useFakeTimers();
    const onClick = vi.fn();
    renderApp(<Trigger toasts={[{ message: 'Removed', action: { label: 'Undo', onClick } }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    const undo = screen.getByRole('button', { name: 'Undo' });
    act(() => undo.focus());
    act(() => vi.advanceTimersByTime(60_000));
    fireEvent.click(undo);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('app-toast')).toBeNull();
  });
});

it('keeps the focus on a loading button and ignores its clicks', async () => {
  const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
  renderApp(
    <form onSubmit={onSubmit}>
      <Button type="submit" label="Pay" loading />
    </form>,
  );
  const button = screen.getByRole('button', { name: /Pay/ });
  button.focus();
  fireEvent.click(button);
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute('aria-busy', 'true');
  await waitFor(() => expect(onSubmit).not.toHaveBeenCalled());
});
