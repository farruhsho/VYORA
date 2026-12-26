'use client';

/** The run of an episode: what the server says about it, the start with one price for the whole list, and the stop. */
import type { AiEstimate, ShootBoard, StartShootRequest } from '@platform/contracts';
import { ApiError } from '@platform/contracts/dist/client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, keys } from '@/features/video-studio/api';
import { runTwoStep, type PendingStart, type RunAnswer } from '@/features/video-studio/spend';
import { spendErrorText } from '@/features/video-studio/spendError';
import { readStorage, writeStorage } from '@/lib/utils/storage';
import { NO_CHOICES, isMoving, type Choices } from './list';
import { useShootI18n } from './messages';

const ASK_MS = 3000;
export const shootKey = (episodeId: string) => ['video-studio', 'screens', 'shoot', episodeId] as const;

export function useShootBoard(episodeId: string) {
  const client = useQueryClient();
  const board = useQuery({
    queryKey: shootKey(episodeId),
    queryFn: ({ signal }) => api.studio.getShoot({ params: { episodeId } }, { signal }),
    refetchInterval: ({ state: { data } }) => (isMoving(data) ? ASK_MS : false),
  });
  // Another take is there: the board, the film and the money that is left are other ones now.
  const takes = board.data?.scenes.map(({ take }) => take?.resultId ?? '-').join();
  const seen = useRef(takes);
  useEffect(() => {
    if (seen.current !== undefined && takes !== undefined && seen.current !== takes)
      void client.invalidateQueries({
        queryKey: keys.all,
        predicate: ({ queryKey }) => queryKey[2] !== 'shoot',
      });
    seen.current = takes;
  }, [client, takes]);
  return board;
}

export function useShootActions(
  episodeId: string,
  /** The run as the page shows it. A message about a press is over as soon as the run is another one. */
  run: ShootBoard['run'],
  ask: (estimate: AiEstimate) => Promise<boolean>,
): {
  busy: 'start' | 'stop' | null;
  /** The answer of the server when the list cannot be started. */
  blocked: AiEstimate | null;
  failure: string | null;
  /** `prepare` reads what the list needs at this moment. Null: it is another list now, and the person has to look first. */
  start: (prepare: () => Promise<StartShootRequest | null>) => Promise<boolean>;
  stop: () => Promise<void>;
  /** The list or the quality is another one: what was said about the old one is over. */
  forget: () => void;
} {
  const client = useQueryClient();
  const { h, s, t } = useShootI18n();
  const pending = useRef<PendingStart | null>(null);
  const [busy, setBusy] = useState<'start' | 'stop' | null>(null);
  const [blocked, setBlocked] = useState<AiEstimate | null>(null);
  const [failure, setFailure] = useState<{ text: string; at: string } | null>(null);
  const at = `${run?.id}:${run?.state}`;
  const show = (board: ShootBoard) => client.setQueryData(shootKey(episodeId), board);
  const forget = () => {
    setBlocked(null);
    setFailure(null);
  };
  const attempt = async (what: 'start' | 'stop', act: () => Promise<boolean>): Promise<boolean> => {
    setBusy(what);
    forget();
    try {
      return await act();
    } catch (error) {
      const isOther = error instanceof ApiError && (error.is('INVALID_STATE') || error.is('NOT_FOUND'));
      // Stopped a moment too late: it is over, and that is what the page shows next.
      if (!isOther || what === 'start')
        setFailure({ text: isOther ? h('changed') : spendErrorText({ s, t }, error), at });
      await client.invalidateQueries({ queryKey: shootKey(episodeId) });
      return false;
    } finally {
      setBusy(null);
    }
  };
  return {
    busy,
    blocked,
    failure: failure?.at === at ? failure.text : null,
    forget,
    start: (prepare) =>
      attempt('start', async () => {
        const body = await prepare();
        if (body === null) {
          setFailure({ text: h('changed'), at });
          return false;
        }
        let board: ShootBoard | null = null;
        const result = await runTwoStep(
          async ({ estimateToken, idempotencyKey }): Promise<RunAnswer> => {
            const answer = await api.studio.startShoot({
              params: { episodeId },
              body: { ...body, ...(estimateToken ? { estimateToken } : {}) },
              idempotencyKey,
            });
            if (answer.outcome === 'STARTED') board = answer.result as ShootBoard;
            return answer as RunAnswer;
          },
          { pending, confirm: ask },
        );
        if (result.kind === 'blocked') setBlocked(result.estimate);
        if (board) show(board);
        return result.kind === 'started';
      }),
    stop: async () => {
      await attempt('stop', async () => {
        show(await api.studio.stopShoot({ params: { episodeId } }));
        return true;
      });
    },
  };
}

const choicesKey = (episodeId: string) => `video-studio.shoot.${episodeId}`;

/** How a scene begins is kept on this computer. What is ticked is not: a tick is money, and it belongs to one start. */
function readChoices(episodeId: string): Choices {
  try {
    const kept = JSON.parse(readStorage(choicesKey(episodeId)) ?? '{}') as Partial<Choices>;
    const continues = Object.entries(kept.continues ?? {}).filter(([, value]) => typeof value === 'boolean');
    return { picked: {}, continues: Object.fromEntries(continues), carriesOver: kept.carriesOver === true };
  } catch {
    return NO_CHOICES;
  }
}

/** For a part of the page that stands only after the scenes came: the server render has no storage to read. */
export function useChoices(episodeId: string) {
  const [choices, setChoices] = useState<Choices>(() => readChoices(episodeId));
  const change = (next: Choices) => {
    setChoices(next);
    const { continues, carriesOver } = next;
    writeStorage(choicesKey(episodeId), JSON.stringify({ continues, carriesOver }));
  };
  return {
    choices,
    pick: (shotId: string, isPicked: boolean) =>
      change({ ...choices, picked: { ...choices.picked, [shotId]: isPicked } }),
    carry: (shotId: string, continues: boolean) =>
      change({ ...choices, continues: { ...choices.continues, [shotId]: continues } }),
    /** One switch for all, so what was set on single scenes gives way to it. */
    carryOver: (carriesOver: boolean) => change({ ...choices, continues: {}, carriesOver }),
    /** The list was bought: nothing that was ticked is bought once more. What was left out stays out. */
    clearPicks: () => {
      const leftOut = Object.entries(choices.picked).filter(([, isPicked]) => !isPicked);
      change({ ...choices, picked: Object.fromEntries(leftOut) });
    },
  };
}
