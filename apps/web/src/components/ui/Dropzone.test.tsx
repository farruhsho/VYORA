import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Dropzone } from './Dropzone';

const png = (name = 'frame.png', size = 10) => new File([new Uint8Array(size)], name, { type: 'image/png' });

function setup(props: Partial<Parameters<typeof Dropzone>[0]> = {}) {
  const onFiles = vi.fn();
  const onReject = vi.fn();
  const view = render(
    <Dropzone
      label="Upload a first frame"
      hint="PNG up to 1 KB"
      accept={['image/png']}
      maxBytes={1024}
      onFiles={onFiles}
      onReject={onReject}
      testId="drop"
      {...props}
    />,
  );
  const input = view.container.querySelector('input[type=file]') as HTMLInputElement;
  return { onFiles, onReject, input };
}

describe('Dropzone', () => {
  it('is a named button in the tab order with its hint; the file input is out of the tab order', () => {
    const { input } = setup();
    const button = screen.getByRole('button', { name: 'Upload a first frame' });
    expect(button).toHaveAccessibleDescription('PNG up to 1 KB');
    expect(button.tabIndex).toBe(0);
    expect(input.tabIndex).toBe(-1);
    expect(input).toHaveAttribute('accept', 'image/png');
  });

  it('opens the file picker from the keyboard with Enter and with Space', () => {
    const { input } = setup();
    const click = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    const button = screen.getByRole('button', { name: 'Upload a first frame' });
    button.focus();
    expect(button).toHaveFocus();
    fireEvent.keyDown(button, { key: 'Enter' });
    fireEvent.keyDown(button, { key: ' ' });
    fireEvent.keyDown(button, { key: 'a' });
    expect(click).toHaveBeenCalledTimes(2);
  });

  it('takes a chosen file and refuses a wrong type or a too large file, saying why', () => {
    const { input, onFiles, onReject } = setup();
    fireEvent.change(input, { target: { files: [png()] } });
    expect(onFiles).toHaveBeenCalledWith([expect.objectContaining({ name: 'frame.png' })]);

    const text = new File(['x'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(input, { target: { files: [text] } });
    expect(onReject).toHaveBeenLastCalledWith('type', text);

    const large = png('large.png', 2048);
    fireEvent.change(input, { target: { files: [large] } });
    expect(onReject).toHaveBeenLastCalledWith('size', large);
    expect(onFiles).toHaveBeenCalledTimes(1);
  });

  it('takes dropped files and refuses several when only one is allowed', () => {
    const { onFiles, onReject } = setup();
    const zone = screen.getByTestId('drop');
    fireEvent.dragOver(zone, { dataTransfer: { files: [] } });
    expect(zone).toHaveAttribute('data-over', 'true');
    fireEvent.drop(zone, { dataTransfer: { files: [png('a.png'), png('b.png')] } });
    expect(onReject).toHaveBeenCalledWith('count', null);
    expect(zone).not.toHaveAttribute('data-over');
    fireEvent.drop(zone, { dataTransfer: { files: [png('a.png')] } });
    expect(onFiles).toHaveBeenCalledWith([expect.objectContaining({ name: 'a.png' })]);
  });

  it('opens nothing while disabled or busy', () => {
    const { input } = setup({ busy: true });
    const click = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    const button = screen.getByRole('button', { name: 'Upload a first frame' });
    expect(button).toHaveAttribute('aria-busy', 'true');
    fireEvent.keyDown(button, { key: 'Enter' });
    fireEvent.click(button);
    expect(click).not.toHaveBeenCalled();
  });
});
