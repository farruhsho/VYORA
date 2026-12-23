'use client';

/**
 * Puts the scenes and shots of the approved script on the board, one request after another. The dialog «Сцены и шоты из
 * сценария» and the card «Проверьте сценарий» share it. Nothing is generated and nothing costs money.
 */
import { ApiError } from '@platform/contracts/dist/client';
import type { ScriptShot } from '@platform/contracts/dist/script-text';
import { HAPPYWAN } from '@platform/contracts/dist/video-studio';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '@/features/video-studio/api';
import { CLOUD_DEFAULTS, cloudSecondsOf } from '@/features/video-studio/cloud';
import { describeError } from '@/lib/api/errors';
import { boardKeys } from './hooks';
import type { ScriptBoardStep } from './logic';
import { useScreensI18n } from './messages';

const REFRESH_MS = 5000;

/** HappyWan starts with its cheapest quality, its sound and the length of the shot. */
const cloudSettings = ({ durationMs }: ScriptShot) => ({
  aspectRatio: CLOUD_DEFAULTS.ratio,
  resolution: CLOUD_DEFAULTS.resolution,
  durationSec: cloudSecondsOf(durationMs),
  fps: HAPPYWAN.fps,
  nativeAudio: CLOUD_DEFAULTS.sound,
});

export interface ScriptRunResult {
  /** False: it broke off, and `error` says where. What was made stays. */
  ok: boolean;
  made: number;
  /** Numbers of the shots whose prompt breaks a rule of the platform. They are on the board, without a prompt. */
  refused: string[];
}

export interface ScriptRun {
  busy: boolean;
  /** Shots so far, and all of this run. */
  done: number;
  total: number;
  error: string | null;
  start: (steps: readonly ScriptBoardStep[]) => Promise<ScriptRunResult>;
  /** Takes the message about a broken run away. */
  clear: () => void;
}

export function useScriptRun(episodeId: string, cloud: boolean): ScriptRun {
  const { x, t } = useScreensI18n();
  const client = useQueryClient();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const start = async (steps: readonly ScriptBoardStep[]): Promise<ScriptRunResult> => {
    const result: ScriptRunResult = { ok: false, made: 0, refused: [] };
    if (running.current) return result;
    running.current = true;
    setBusy(true);
    setError(null);
    setDone(0);
    setTotal(steps.reduce((sum, step) => sum + step.shots.length, 0));
    let at = '';
    try {
      for (const { scene, existingId, shots } of steps) {
        at = x('scene.title', { n: scene.sceneNumber });
        const sceneId =
          existingId ??
          (
            await api.studio.createScene({
              params: { episodeId },
              body: {
                sceneNumber: scene.sceneNumber,
                heading: scene.heading,
                ...(scene.description ? { visualStyle: scene.description.slice(0, 1000).trim() } : {}),
                ...(scene.durationMs ? { durationTargetMs: scene.durationMs } : {}),
              },
            })
          ).id;
        for (const { shotNumber, shot, existingId: ownId, isBlank } of shots) {
          const number = `${scene.sceneNumber}.${shotNumber}`;
          at = x('panel.title', { n: number });
          const words = [[shot.label, shot.title].filter(Boolean).join(' · '), shot.description];
          const body = {
            durationMs: shot.durationMs,
            description: words.filter(Boolean).join('\n').slice(0, 2000).trim(),
            ...(shot.framing ? { framing: shot.framing } : {}),
          };
          const shotId =
            ownId ?? (await api.studio.createShot({ params: { sceneId }, body: { shotNumber, ...body } })).id;
          if (isBlank) await api.studio.updateShot({ params: { shotId }, body });
          if (shot.prompt) {
            try {
              await api.studio.setShotPrompt({
                params: { shotId },
                body: { prompt: shot.prompt, ...(cloud ? { settings: cloudSettings(shot) } : {}) },
              });
            } catch (caught) {
              // A refused text says nothing about the other shots. Pressing again would be refused again.
              if (!(caught instanceof ApiError && caught.code === 'PROMPT_BLOCKED')) throw caught;
              result.refused.push(number);
            }
          }
          result.made += 1;
          setDone(result.made);
        }
      }
      result.ok = true;
    } catch (caught) {
      setError(`${at}: ${describeError(t, caught).message}`);
    }
    // The next plan is counted from what is on the board, so the button waits for the fresh lists. Not for ever: without a
    // connection they do not come.
    const fresh = [boardKeys.scenes(episodeId), boardKeys.shots(episodeId)].map((queryKey) =>
      client.invalidateQueries({ queryKey }),
    );
    await Promise.race([Promise.all(fresh), new Promise((resolve) => setTimeout(resolve, REFRESH_MS))]);
    void client.invalidateQueries({ queryKey: boardKeys.all });
    running.current = false;
    setBusy(false);
    return result;
  };

  return { busy, done, total, error, start, clear: () => setError(null) };
}
