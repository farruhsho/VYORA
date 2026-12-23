'use client';

/**
 * Dialogs of the board: «+ Сцена» / «Изменить сцену», «Сцены и шоты из сценария», «Авто-шоты (2 на сцену)», «Снять сцену»
 * with its free estimate, and «Оставить» for a stale scene. Every start follows the two-step rule: the estimate first, then the same body with
 * the token and a NEW idempotency key. Above $0 nothing starts here (spec 1.1).
 */
import type { AiEstimate, SceneSummary, Shot } from '@platform/contracts';
import { newIdempotencyKey } from '@platform/contracts/dist/client';
import { HAPPYWAN } from '@platform/contracts/dist/video-studio';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { api } from '@/features/video-studio/api';
import { etaOf } from '@/features/video-studio/logic';
import { isFreeEstimate, type RunAnswer } from '@/features/video-studio/spend';
import { describeError } from '@/lib/api/errors';
import { boardKeys, useScene } from './hooks';
import {
  AUTO_SHOT_MS,
  AUTO_SHOTS_PER_SCENE,
  autoShotsPlan,
  etaKey,
  shotsToShoot,
  type ScriptBoardStep,
} from './logic';
import { useScreensI18n } from './messages';

const refresh = (client: ReturnType<typeof useQueryClient>) =>
  void client.invalidateQueries({ queryKey: boardKeys.all });

/** Title and location go into the scene heading («Крыша · ночь»), the description into its visual notes. */
export function headingOf(title: string, location: string): string | null {
  const parts = [title.trim(), location.trim()].filter(Boolean);
  return parts.length > 0 ? parts.join(' — ').slice(0, 300) : null;
}

export function SceneDialog({
  episodeId,
  scene,
  nextNumber,
  onClose,
}: {
  episodeId: string;
  /** Edit this scene; create a new one when absent. */
  scene?: SceneSummary;
  nextNumber: number;
  onClose: () => void;
}) {
  const { x, t } = useScreensI18n();
  const toast = useToast();
  const client = useQueryClient();
  const full = useScene(scene?.id);
  const [title, setTitle] = useState(scene?.heading ?? '');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The description lives on the full scene; copy it once it has arrived.
  if (full.data && !loaded) {
    setLoaded(true);
    setDescription(full.data.visualStyle ?? '');
  }

  const save = async () => {
    setBusy(true);
    setError(null);
    const heading = headingOf(title, location);
    try {
      if (scene) {
        await api.studio.updateScene({
          params: { sceneId: scene.id },
          body: { heading, visualStyle: description.trim() || null },
        });
        toast.show({ variant: 'success', message: x('scene.updated') });
      } else {
        const created = await api.studio.createScene({
          params: { episodeId },
          body: {
            sceneNumber: nextNumber,
            heading,
            ...(description.trim() ? { visualStyle: description.trim().slice(0, 1000) } : {}),
          },
        });
        toast.show({ variant: 'success', message: x('scene.created', { n: created.sceneNumber }) });
      }
      refresh(client);
      onClose();
    } catch (caught) {
      setError(describeError(t, caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={scene ? x('scene.editTitle', { n: scene.sceneNumber }) : x('scene.addTitle')}
      secondaryAction={{ label: x('common.cancel'), onClick: onClose }}
      primaryAction={{
        label: x('common.save'),
        variant: 'primary',
        loading: busy,
        disabled: title.trim() === '',
        onClick: () => void save(),
      }}
      testId="board-scene-dialog"
    >
      <div className="grid gap-3">
        <FormField label={x('scene.field.title')} required>
          <Input value={title} onChange={setTitle} maxLength={200} />
        </FormField>
        {!scene && (
          <FormField label={x('scene.field.location')} helper={x('scene.field.locationHint')}>
            <Input value={location} onChange={setLocation} maxLength={90} />
          </FormField>
        )}
        <FormField label={x('scene.field.description')}>
          <Input multiline value={description} onChange={setDescription} maxLength={1000} />
        </FormField>
        {error && <Banner variant="danger" body={error} />}
      </div>
    </Dialog>
  );
}

const { min: MIN_SECONDS, max: MAX_SECONDS } = HAPPYWAN.durationSec;

/**
 * «Сцены и шоты из сценария»: the board of the approved script in one press. Every scene of it is made, with the shots that
 * are written in it («ШОТ 07 · 5 с · крупный · …») and their prompts. Nothing is generated and nothing costs money.
 */
export function ScriptBoardDialog({
  episodeId,
  plan,
  cloud,
  onClose,
}: {
  episodeId: string;
  plan: readonly ScriptBoardStep[];
  /** HappyWan is offered: the shots start with its cheapest quality and their own length. */
  cloud: boolean;
  onClose: () => void;
}) {
  const { x, t } = useScreensI18n();
  const toast = useToast();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // The plan of the moment the dialog opened: the board behind it fills up while this runs.
  const [steps] = useState(plan);
  const shots = steps.reduce((sum, step) => sum + step.shots.length, 0);
  const scenes = steps.filter(({ existingId }) => existingId === null).length;

  const run = async () => {
    setBusy(true);
    setError(null);
    let made = 0;
    let at = '';
    try {
      for (const { scene, existingId, shots: missing } of steps) {
        at = x('scene.title', { n: scene.sceneNumber });
        const sceneId =
          existingId ??
          (
            await api.studio.createScene({
              params: { episodeId },
              body: {
                sceneNumber: scene.sceneNumber,
                heading: scene.heading,
                ...(scene.description ? { visualStyle: scene.description.slice(0, 1000) } : {}),
                ...(scene.durationMs ? { durationTargetMs: scene.durationMs } : {}),
              },
            })
          ).id;
        for (const { shotNumber, shot, existingId: ownId } of missing) {
          at = x('panel.title', { n: `${scene.sceneNumber}.${shotNumber}` });
          const words = [[shot.label, shot.title].filter(Boolean).join(' · '), shot.description];
          const shotId =
            ownId ??
            (
              await api.studio.createShot({
                params: { sceneId },
                body: {
                  shotNumber,
                  durationMs: shot.durationMs,
                  description: words.filter(Boolean).join('\n').slice(0, 2000),
                  ...(shot.framing ? { framing: shot.framing } : {}),
                },
              })
            ).id;
          if (shot.prompt) {
            const seconds = Math.round(shot.durationMs / 1000);
            await api.studio.setShotPrompt({
              params: { shotId },
              body: {
                prompt: shot.prompt,
                ...(cloud
                  ? {
                      settings: {
                        aspectRatio: HAPPYWAN.defaultAspectRatio,
                        resolution: HAPPYWAN.defaultResolution,
                        durationSec: Math.min(Math.max(seconds, MIN_SECONDS), MAX_SECONDS),
                      },
                    }
                  : {}),
              },
            });
          }
          made += 1;
          setDone(made);
        }
      }
      toast.show({ variant: 'success', message: x('scene.scriptDone', { n: made }) });
      onClose();
    } catch (caught) {
      setError(`${at}: ${describeError(t, caught).message}`);
    } finally {
      refresh(client);
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={x('scene.scriptTitle')}
      description={x('scene.scriptBody', { scenes, shots })}
      secondaryAction={{ label: x(error ? 'common.close' : 'common.cancel'), onClick: onClose }}
      // After an error the board has a part of the plan: closing and opening the dialog counts what is left.
      {...(error
        ? {}
        : {
            primaryAction: {
              label: x('scene.scriptConfirm'),
              variant: 'primary' as const,
              loading: busy,
              onClick: () => void run(),
              testId: 'board-script-confirm',
            },
          })}
      testId="board-script-dialog"
    >
      {busy && shots > 0 && (
        <p className="text-body-sm text-fg-muted" role="status">
          {x('scene.scriptProgress', { done, total: shots })}
        </p>
      )}
      {error && <Banner variant="danger" title={x('scene.scriptStopped')} body={error} />}
    </Dialog>
  );
}

/** «Авто-шоты (2 на сцену)»: 2 shots of 2.5 s for every scene without shots. The server gives each the 9:16 recipe. */
export function AutoShotsDialog({
  scenes,
  onClose,
}: {
  scenes: readonly SceneSummary[];
  onClose: () => void;
}) {
  const { x, t } = useScreensI18n();
  const toast = useToast();
  const client = useQueryClient();
  const plan = autoShotsPlan(scenes);
  const total = plan.length * AUTO_SHOTS_PER_SCENE;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    let created = 0;
    try {
      for (const { sceneId } of plan) {
        for (let i = 0; i < AUTO_SHOTS_PER_SCENE; i += 1) {
          await api.studio.createShot({ params: { sceneId }, body: { durationMs: AUTO_SHOT_MS } });
          created += 1;
        }
      }
      onClose();
    } catch (caught) {
      setError(describeError(t, caught).message);
    } finally {
      if (created > 0) toast.show({ variant: 'success', message: x('scene.autoDone', { n: created }) });
      refresh(client);
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={x('scene.autoTitle')}
      description={plan.length > 0 ? x('scene.autoBody', { scenes: plan.length }) : x('scene.autoNone')}
      secondaryAction={{ label: x('common.cancel'), onClick: onClose }}
      {...(plan.length > 0
        ? {
            primaryAction: {
              label: x('scene.autoConfirm', { n: total }),
              variant: 'primary' as const,
              loading: busy,
              onClick: () => void run(),
            },
          }
        : {})}
      testId="board-auto-shots"
    >
      {error && <Banner variant="danger" body={error} />}
    </Dialog>
  );
}

type ShootState =
  | { phase: 'estimating' }
  | { phase: 'ready'; estimate: AiEstimate }
  | { phase: 'blocked'; message: string }
  | { phase: 'paid'; estimate: AiEstimate };

/**
 * Sorts a scene estimate: blockers or no token → blocked; any cost above $0 → paid (never started from here);
 * otherwise ready. Used for the first estimate and for any re-estimate the start step answers with.
 */
export function classifyEstimate(estimate: AiEstimate, nothingMessage: string): ShootState {
  if (estimate.blockers.length > 0 || !estimate.estimateToken) {
    return {
      phase: 'blocked',
      message: estimate.blockers.map((blocker) => blocker.message).join('; ') || nothingMessage,
    };
  }
  if (!isFreeEstimate(estimate)) return { phase: 'paid', estimate };
  return { phase: 'ready', estimate };
}

/**
 * «Снять сцену»: step 1 prices the scene (nothing starts), the confirm reads «{n} шотов × 2 дубля · бесплатно · ≈ {eta}»,
 * and step 2 sends the token with a new key. A scene that would cost money is never started from here.
 */
export function ShootSceneDialog({
  scene,
  shots,
  onClose,
}: {
  scene: SceneSummary;
  shots: readonly Shot[];
  onClose: () => void;
}) {
  const { x, t } = useScreensI18n();
  const toast = useToast();
  const client = useQueryClient();
  const [state, setState] = useState<ShootState>({ phase: 'estimating' });
  const [busy, setBusy] = useState(false);
  const todo = shotsToShoot(shots);

  useEffect(() => {
    let live = true;
    const estimate = async () => {
      try {
        const answer = (await api.studio.generateScene({
          params: { sceneId: scene.id },
          body: {},
          idempotencyKey: newIdempotencyKey(),
        })) as RunAnswer;
        if (!live) return;
        if (answer.outcome !== 'ESTIMATE') {
          // The server started without a token: it never should, but the jobs exist, so say so.
          toast.show({ message: x('scene.shootStarted', { n: answer.jobs.length }) });
          refresh(client);
          onClose();
          return;
        }
        setState(classifyEstimate(answer.estimate, x('scene.shootNothing')));
      } catch (caught) {
        if (live) setState({ phase: 'blocked', message: describeError(t, caught).message });
      }
    };
    void estimate();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one estimate per opened dialog
  }, [scene.id]);

  const start = async () => {
    if (state.phase !== 'ready') return;
    setBusy(true);
    try {
      const token = state.estimate.estimateToken;
      if (!token || !isFreeEstimate(state.estimate)) return;
      const answer = (await api.studio.generateScene({
        params: { sceneId: scene.id },
        body: { estimateToken: token },
        idempotencyKey: newIdempotencyKey(),
      })) as RunAnswer;
      if (answer.outcome === 'ESTIMATE') {
        // A fresh estimate (the token expired, the price changed) goes through the same checks as the first one.
        setState(classifyEstimate(answer.estimate, x('scene.shootNothing')));
        return;
      }
      toast.show({ variant: 'success', message: x('scene.shootStarted', { n: answer.jobs.length }) });
      refresh(client);
      onClose();
    } catch (caught) {
      setState({ phase: 'blocked', message: describeError(t, caught).message });
    } finally {
      setBusy(false);
    }
  };

  const eta = state.phase === 'ready' ? etaKey(etaOf(state.estimate)) : null;
  const shotCount =
    state.phase === 'ready' && state.estimate.items.length > 0 ? state.estimate.items.length : todo.length;

  return (
    <Dialog
      open
      onClose={onClose}
      title={x('scene.shootTitle', { n: scene.sceneNumber })}
      description={
        state.phase === 'ready' && eta
          ? x('scene.shootBody', { shots: shotCount, eta: x(eta.key, eta.values) })
          : undefined
      }
      secondaryAction={{ label: x('common.cancel'), onClick: onClose }}
      {...(state.phase === 'ready'
        ? {
            primaryAction: {
              label: x('scene.shootConfirm'),
              variant: 'primary' as const,
              loading: busy,
              onClick: () => void start(),
              testId: 'board-shoot-confirm',
            },
          }
        : {})}
      testId="board-shoot-scene"
    >
      {state.phase === 'estimating' && <p className="text-body-sm text-fg-muted">{x('scene.estimating')}</p>}
      {state.phase === 'blocked' && <Banner variant="warning" body={state.message} />}
      {state.phase === 'paid' && <Banner variant="warning" body={x('scene.shootPaid')} />}
    </Dialog>
  );
}

/** «Оставить»: keep the takes of a stale scene, with a reason of at least 10 characters (audited; G4 again). */
export function KeepStaleDialog({ scene, onClose }: { scene: SceneSummary; onClose: () => void }) {
  const { x, t } = useScreensI18n();
  const toast = useToast();
  const client = useQueryClient();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = reason.trim().length >= 10;
  const keep = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.studio.keepStaleScene({ params: { sceneId: scene.id }, body: { reason: reason.trim() } });
      toast.show({ variant: 'success', message: x('scene.kept') });
      refresh(client);
      onClose();
    } catch (caught) {
      setError(describeError(t, caught).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={x('scene.keepTitle')}
      description={x('scene.keepBody')}
      secondaryAction={{ label: x('common.cancel'), onClick: onClose }}
      primaryAction={{
        label: x('scene.keep'),
        variant: 'primary',
        disabled: !valid,
        loading: busy,
        onClick: () => void keep(),
      }}
      testId="board-keep-stale"
    >
      <div className="grid gap-3">
        <FormField
          label={x('scene.keepReason')}
          required
          {...(reason.length > 0 && !valid ? { error: x('scene.keepReasonShort') } : {})}
        >
          <Input multiline value={reason} onChange={setReason} maxLength={1000} />
        </FormField>
        {error && <Banner variant="danger" body={error} />}
      </div>
    </Dialog>
  );
}
