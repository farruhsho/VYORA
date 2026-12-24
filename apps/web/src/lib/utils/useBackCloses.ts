'use client';

import { useEffect, useRef } from 'react';

/**
 * The Back button of a phone closes what lies on top (a window, a side sheet, a pane that took the place of the page) and does
 * not leave the page. Every open layer is one step in the browser history, with the state of Next.js in it, so the router sees
 * the same page before and after. Closed in another way, a layer takes its step back.
 */
interface Layer {
  close: () => void;
}
/** Open layers, the last opened one at the end. */
const layers: Layer[] = [];
/** Steps of the history that are ours. */
let steps = 0;
/** Our own way back is on its way: the browser answers later. */
let isGoingBack = false;
let isListening = false;

const KEY = 'studioLayer';
const stepOf = (state: unknown): number => {
  const step = (state as Record<string, unknown> | null)?.[KEY];
  return typeof step === 'number' ? step : 0;
};
const stateWith = (step: number) => ({ ...(window.history.state as object | null), [KEY]: step });

function sync(): void {
  if (isGoingBack || steps === layers.length) return;
  const { history } = window;
  if (steps < layers.length) {
    // A reload keeps the state of the entry, but not what was open on it.
    if (stepOf(history.state) !== steps) history.replaceState(stateWith(steps), '');
    while (steps < layers.length) {
      steps += 1;
      history.pushState(stateWith(steps), '');
    }
    return;
  }
  const extra = steps - layers.length;
  // A link has led to another page: its entry stands behind ours, and going back would undo the press.
  const isHere = stepOf(history.state) === steps;
  steps = layers.length;
  if (!isHere) return;
  isGoingBack = true;
  history.go(-extra);
}

function onPopState({ state }: PopStateEvent): void {
  if (isGoingBack) {
    isGoingBack = false;
    sync();
    return;
  }
  steps = stepOf(state);
  while (layers.length > steps) layers.pop()!.close();
  // Forward, or back from another page: nothing is open any more for this step.
  sync();
}

export function useBackCloses(isOpen: boolean, close: () => void): void {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!isOpen) return;
    if (!isListening) {
      isListening = true;
      window.addEventListener('popstate', onPopState);
    }
    const layer: Layer = { close: () => latest.current() };
    layers.push(layer);
    // One window that takes the place of another changes nothing, so both are counted before the history is touched.
    queueMicrotask(sync);
    return () => {
      const at = layers.indexOf(layer);
      if (at >= 0) layers.splice(at, 1);
      queueMicrotask(sync);
    };
  }, [isOpen]);
}
