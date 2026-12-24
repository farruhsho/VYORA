'use client';

/**
 * What the studio remembers on this computer: which model a person used last, the quality of the last take of a series,
 * which film was opened, which parts of the form are open, and the last test of our own GPU. Never a word of a prompt, a price or a key.
 */
import {
  isHappyWanResolution,
  type HappyWanResolution,
  type StudioMode,
} from '@platform/contracts/dist/video-studio';
import { useSyncExternalStore } from 'react';
import { readStorage, writeStorage } from '@/lib/utils/storage';
import type { AiProviderTest } from './logic';

const OPEN = 'video-studio.open.';
const modelKey = (userId: string, mode: StudioMode) => `video-studio.model.${userId}.${mode}`;

const listeners = new Set<() => void>();
/** Choices that the browser refuses to keep (private mode): they hold until the page is closed. */
const unsaved = new Map<string, string>();

const read = (key: string): string | null => unsaved.get(key) ?? readStorage(key);
function save(key: string, value: string): void {
  writeStorage(key, value);
  if (readStorage(key) === value) unsaved.delete(key);
  else unsaved.set(key, value);
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/** Whether a part of the form is open. The server knows nothing of it, so the first picture of the page has it closed. */
export function useRememberedOpen(name: string): [open: boolean, setOpen: (open: boolean) => void] {
  const key = OPEN + name;
  const open = useSyncExternalStore(
    subscribe,
    () => read(key) === '1',
    () => false,
  );
  return [open, (next) => save(key, next ? '1' : '0')];
}

const MUTED = 'video-studio.muted';
/** Whether clips play without sound: only when he has switched it off himself. */
export function useRememberedMuted(): [muted: boolean, setMuted: (muted: boolean) => void] {
  const muted = useSyncExternalStore(
    subscribe,
    () => read(MUTED) === '1',
    () => false,
  );
  return [muted, (next) => save(MUTED, next ? '1' : '0')];
}

/** Per person, because two people can share a computer, and per mode: a video and a frame are made by different models. */
export const lastModelOf = (userId: string | undefined, mode: StudioMode): string | null =>
  userId ? read(modelKey(userId, mode)) : null;

export function rememberModel(userId: string | undefined, mode: StudioMode, modelId: string): void {
  if (userId) save(modelKey(userId, mode), modelId);
}

const qualityKey = (userId: string, projectId: string) => `video-studio.quality.${userId}.${projectId}`;

/** The quality of the last take that this person started in the series: its films need the same in every shot. */
export function lastQualityOf(userId: string | undefined, projectId: string): HappyWanResolution | null {
  const last = userId ? read(qualityKey(userId, projectId)) : null;
  return last !== null && isHappyWanResolution(last) ? last : null;
}

export function rememberQuality(
  userId: string | undefined,
  projectId: string,
  resolution: HappyWanResolution,
): void {
  if (userId) save(qualityKey(userId, projectId), resolution);
}

const filmKey = (userId: string, episodeId: string) => `video-studio.film.${userId}.${episodeId}`;

/** The film of the episode that this person opened last, by its file: the card then offers what comes after watching. */
export const useSeenFilm = (userId: string | undefined, episodeId: string): string | null =>
  useSyncExternalStore(
    subscribe,
    () => (userId ? read(filmKey(userId, episodeId)) : null),
    () => null,
  );

export function rememberSeenFilm(userId: string | undefined, episodeId: string, assetId: string): void {
  if (userId) save(filmKey(userId, episodeId), assetId);
}

const TEST = 'video-studio.connection-test';
/** An answer of the connection test, with the moment when it came. */
interface KeptTest {
  connection: string;
  at: number;
  test: AiProviderTest;
}

/** The last answer for exactly this address and these keys, also from another tab or from before a reload. */
export function lastTestOf(connection: string): KeptTest | null {
  try {
    const kept = JSON.parse(read(TEST) ?? 'null') as KeptTest | null;
    return kept?.connection === connection && kept.at <= Date.now() ? kept : null;
  } catch {
    return null;
  }
}

export const rememberTest = (connection: string, test: AiProviderTest): void =>
  save(TEST, JSON.stringify({ connection, at: Date.now(), test } satisfies KeptTest));
