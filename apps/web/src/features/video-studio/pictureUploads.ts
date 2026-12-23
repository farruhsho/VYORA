'use client';

/**
 * Uploads of the composer's picture slots. A chosen file is shown at once from the browser itself; the form gets the picture
 * only after the server has checked it, because an unchecked one can be neither priced nor sent. The composer owns this state,
 * so an upload goes on while another part of the form is open, and Generate can wait for it (`busy`): a take must never
 * start without a picture that its owner sees on the screen.
 */
import { useEffect, useRef, useState } from 'react';
import type { FrameRef } from './logic';
import { useStudioI18n } from './messages';
import { IMAGE_MAX_BYTES, UploadRefused, uploadImage, type RefusedReason } from './upload';

export const IMAGE_MAX_MB = Math.round(IMAGE_MAX_BYTES / 1024 / 1024);

export type PictureSlot = 'first' | 'last' | 'pictures' | 'refs';

/** A file on its way to the server. `url` shows it from the memory of this tab. */
export interface PictureInCheck {
  id: number;
  name: string;
  url: string;
}

interface SlotState {
  checking: readonly PictureInCheck[];
  error: string | null;
}
const EMPTY: SlotState = { checking: [], error: null };

export interface SlotUpload extends SlotState {
  /** One after another, so the pictures keep the order in which they were chosen: the prompt names them by number. */
  start: (files: readonly File[]) => void;
  /** Says why a file was not even taken. */
  refuse: (reason: RefusedReason) => void;
}

export interface PictureUploads {
  busy: boolean;
  slot: (name: PictureSlot, onReady: (frame: FrameRef) => void) => SlotUpload;
}

export function usePictureUploads(projectId: string): PictureUploads {
  const { s } = useStudioI18n();
  const [slots, setSlots] = useState<Partial<Record<PictureSlot, SlotState>>>({});
  const lastId = useRef(0);
  const running = useRef(new Set<AbortController>());
  useEffect(() => {
    const all = running.current;
    return () => all.forEach((run) => run.abort());
  }, []);

  const update = (name: PictureSlot, change: (now: SlotState) => SlotState) =>
    setSlots((now) => ({ ...now, [name]: change(now[name] ?? EMPTY) }));

  const textOf = (reason: RefusedReason, name: string): string => {
    switch (reason) {
      case 'type':
        return s('frames.refusedType');
      case 'size':
        return s('frames.refusedSize', { mb: IMAGE_MAX_MB });
      case 'count':
        return s('frames.refusedCount');
      case 'broken':
        return s('frames.refusedBroken', { name });
      case 'slow':
        return s('frames.checkSlow', { name });
    }
  };

  const start = async (name: PictureSlot, files: readonly File[], onReady: (frame: FrameRef) => void) => {
    const run = new AbortController();
    running.current.add(run);
    const chosen = files.map((file) => ({
      file,
      picture: { id: ++lastId.current, name: file.name, url: URL.createObjectURL(file) },
    }));
    update(name, (now) => ({
      checking: [...now.checking, ...chosen.map(({ picture }) => picture)],
      error: null,
    }));
    for (const { file, picture } of chosen) {
      try {
        if (!run.signal.aborted) onReady(await uploadImage(file, projectId, run.signal));
      } catch (cause) {
        const text =
          cause instanceof UploadRefused ? textOf(cause.reason, file.name) : s('frames.uploadFailed');
        // The other files go on; the line names the one that has to be replaced.
        update(name, (now) => ({ ...now, error: now.error ? `${now.error} ${text}` : text }));
      } finally {
        URL.revokeObjectURL(picture.url);
        update(name, (now) => ({ ...now, checking: now.checking.filter(({ id }) => id !== picture.id) }));
      }
    }
    running.current.delete(run);
  };

  return {
    busy: Object.values(slots).some(({ checking }) => checking.length > 0),
    slot: (name, onReady) => ({
      ...(slots[name] ?? EMPTY),
      start: (files) => void start(name, files, onReady),
      refuse: (reason) => update(name, (now) => ({ ...now, error: textOf(reason, '') })),
    }),
  };
}
