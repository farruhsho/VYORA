import { act } from '@testing-library/react';
import { vi } from 'vitest';

/** The browser loses or gets back its network, with the event the page listens to. Restored after each test. */
export function setOnline(online: boolean): void {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  act(() => {
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  });
}
