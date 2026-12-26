'use client';

import { useState, useSyncExternalStore } from 'react';
import { readStorage, writeStorage } from '@/lib/utils/storage';

/** Names of the groups a person opened in the staff menu, on this computer. */
export const MENU_GROUPS_KEY = 'staff.menu.open';

const listeners = new Set<() => void>();
/** The last choice when the browser refuses to keep it: the menu works in this tab all the same. */
let unsaved: string | undefined;

const read = () => unsaved ?? readStorage(MENU_GROUPS_KEY) ?? '';
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
};
function save(names: readonly string[]) {
  const value = names.join(' ');
  writeStorage(MENU_GROUPS_KEY, value);
  unsaved = readStorage(MENU_GROUPS_KEY) === value ? undefined : value;
  for (const listener of listeners) listener();
}

/**
 * Which groups of the staff menu are open: those the person opened before, and always the group of the open page. That
 * one may be closed too, until the next page. The server knows nothing of the choice, so the first picture of the page
 * is the same on both sides and the remembered groups open right after it.
 */
export function useMenuGroups(active: string | undefined, path: string) {
  const stored = useSyncExternalStore(subscribe, read, () => '');
  const opened = stored.split(' ').filter(Boolean);
  const [closedOn, setClosedOn] = useState<string>();
  const isOpen = (name: string) => (name === active ? closedOn !== path : opened.includes(name));
  const toggle = (name: string, open: boolean) => {
    const others = opened.filter((entry) => entry !== name);
    save(open ? [...others, name] : others);
    if (name === active) setClosedOn(open ? undefined : path);
  };
  return { isOpen, toggle };
}
