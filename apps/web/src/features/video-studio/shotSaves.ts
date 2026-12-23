/**
 * The saves of one shot, one after another. A paid take is made from the text that the server has, so a save that is still on
 * its way (the clip form was left, or it is the autosave) must not arrive after the one that the take is made from.
 */
import type { Shot } from '@platform/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { keys } from './api';

const running = new Map<string, Promise<unknown>>();

/** Ends when nothing is being saved for this shot any more. Never fails. */
export const savesOf = (shotId: string): Promise<unknown> => running.get(shotId) ?? Promise.resolve();

export function saveInTurn<T>(shotId: string, save: () => Promise<T>): Promise<T> {
  const before = running.get(shotId);
  const turn = before ? before.then(save) : save();
  const ended = turn
    .catch(() => undefined)
    .then(() => {
      if (running.get(shotId) === ended) running.delete(shotId);
    });
  running.set(shotId, ended);
  return turn;
}

/** The shot as the server has it now, on every screen that shows it: a form opened later must not start from old words. */
export function putShot(client: QueryClient, saved: Shot): void {
  client.setQueryData<Shot>(keys.shot(saved.id), saved);
  client.setQueriesData<{ items: Shot[] }>({ queryKey: keys.shotLists() }, (list) =>
    list?.items
      ? { ...list, items: list.items.map((shot) => (shot.id === saved.id ? saved : shot)) }
      : undefined,
  );
}
