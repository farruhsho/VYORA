'use client';

/**
 * «Детали» of the shot panel (spec 4): description, framing and duration (updateShot) and the G4 decision «Одобрить сцену» /
 * «Вернуть сцену» (studio.decideGate), which is always about the whole scene. A person decides; a model never approves. The reference list, the gate chips G1-G5 and the
 * job history stand behind «Подробнее».
 */
import type { GateStatus, Scene, Shot } from '@platform/contracts';
import { ApiError, newIdempotencyKey } from '@platform/contracts/dist/client';
import { useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { useId, useState, type ReactNode } from 'react';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { JobStatus } from '@/components/ui/JobStatus';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { api } from '@/features/video-studio/api';
import { cloudValuesOf } from '@/features/video-studio/cloud';
import { cardStateOf } from '@/features/video-studio/logic';
import { useTakeJobs } from '@/features/video-studio/TakesGrid';
import { describeError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { boardKeys } from './hooks';
import { useScreensI18n, type ScreensKey } from './messages';
import { SelfApprovalHelp } from './SelfApprovalHelp';

const STATE_VARIANT: Record<GateStatus['state'], BadgeVariant> = {
  NOT_REQUIRED: 'neutral',
  NOT_READY: 'neutral',
  READY: 'info',
  IN_REVIEW: 'info',
  CHANGES_REQUESTED: 'warning',
  REJECTED: 'danger',
  APPROVED: 'success',
  INVALIDATED: 'warning',
};

const FRAMINGS = ['CLOSE_UP', 'TALKING', 'MEDIUM', 'WIDE'] as const;

export interface GateChip {
  gate: 'G1_SCRIPT' | 'G2_CHARACTER' | 'G3_STORYBOARD' | 'G4_SCENE_OUTPUT' | 'G5_AUTOMATED_QC';
  stateKey: ScreensKey;
  variant: BadgeVariant;
  missing: string[];
}

/** G1 from the script, G2 from the cast, G4 from the scene. G3 and G5 are not built in this build and say so. */
export function gateChips(input: {
  g1: GateStatus | null;
  scene: Pick<Scene, 'gate' | 'characters'> | null;
}): GateChip[] {
  const chip = (gate: GateChip['gate'], status: GateStatus | null): GateChip =>
    status
      ? {
          gate,
          stateKey: `gate.state.${status.state}`,
          variant: STATE_VARIANT[status.state],
          missing: status.missing,
        }
      : { gate, stateKey: 'gate.state.NOT_READY', variant: 'neutral', missing: [] };
  const cast = input.scene?.characters ?? [];
  const unlocked = cast.filter((member) => member.identityVersionId === null);
  const g2: GateChip = {
    gate: 'G2_CHARACTER',
    stateKey:
      cast.length === 0
        ? 'gate.state.noCast'
        : unlocked.length > 0
          ? 'gate.state.unlocked'
          : 'gate.state.locked',
    variant: unlocked.length > 0 ? 'danger' : 'success',
    missing: unlocked.map((member) => `IDENTITY_NOT_LOCKED:${member.characterName}`),
  };
  return [
    chip('G1_SCRIPT', input.g1),
    g2,
    { gate: 'G3_STORYBOARD', stateKey: 'gate.state.notBuilt', variant: 'neutral', missing: [] },
    chip('G4_SCENE_OUTPUT', input.scene?.gate ?? null),
    { gate: 'G5_AUTOMATED_QC', stateKey: 'gate.state.notBuilt', variant: 'neutral', missing: [] },
  ];
}

/** Why the scene cannot be approved now, in one line. Null when it can. */
function useApproveReason(): (scene: Pick<Scene, 'gate'>) => string | null {
  const { x, story } = useScreensI18n();
  return ({ gate }) => {
    if (gate.state === 'READY' || gate.state === 'IN_REVIEW') return null;
    if (gate.state === 'APPROVED') return x('details.g4Done');
    // A take that nobody has chosen is the usual reason, and one line says it for every shot.
    const other = gate.missing.find((message) => !message.startsWith('NO_SELECTED_TAKE'));
    if (other) return story(other);
    return x(
      gate.missing.length === 0 && gate.state !== 'NOT_READY' ? 'details.g4WasReturned' : 'details.g4Choose',
    );
  };
}

function G4Decision({ scene }: { scene: Scene }) {
  const { x, t } = useScreensI18n();
  const reasonId = useId();
  const { can } = useSession();
  const toast = useToast();
  const client = useQueryClient();
  const [busy, setBusy] = useState<'approve' | 'return' | null>(null);
  const [returning, setReturning] = useState(false);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<ReactNode>(null);
  const mayDecide = can('studio.gate.decide');
  const reason = useApproveReason()(scene);

  const decide = async (decision: 'APPROVED' | 'CHANGES_REQUESTED') => {
    setBusy(decision === 'APPROVED' ? 'approve' : 'return');
    setError(null);
    try {
      await api.studio.decideGate({
        body: {
          gate: 'G4_SCENE_OUTPUT',
          artifactId: scene.id,
          artifactVersion: scene.version,
          decision,
          ...(decision === 'CHANGES_REQUESTED' ? { comment: comment.trim() } : {}),
        },
        idempotencyKey: newIdempotencyKey(),
      });
      toast.show({
        variant: 'success',
        message: x(decision === 'APPROVED' ? 'details.g4Approved' : 'details.g4Returned', {
          n: scene.sceneNumber,
        }),
      });
      setReturning(false);
      setComment('');
      void client.invalidateQueries({ queryKey: boardKeys.all });
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.code === 'SELF_APPROVAL_FORBIDDEN' ? (
          <>
            {x('details.g4Self')} <SelfApprovalHelp onAllowed={() => setError(null)} />
          </>
        ) : (
          describeError(t, caught).message
        ),
      );
    } finally {
      setBusy(null);
    }
  };

  if (!mayDecide) return <p className="text-caption text-fg-muted">{x('details.g4NoPermission')}</p>;
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="primary"
          label={x('details.g4Approve')}
          disabled={reason !== null}
          describedBy={reason === null ? undefined : reasonId}
          loading={busy === 'approve'}
          onClick={() => void decide('APPROVED')}
          testId="board-g4-approve"
        />
        <Button
          size="sm"
          variant="secondary"
          label={x('details.g4Return')}
          onClick={() => setReturning(true)}
          testId="board-g4-return"
        />
      </div>
      {reason && (
        <p id={reasonId} className="text-caption text-fg-muted">
          {reason}
        </p>
      )}
      {error && (
        <div role="alert" className="text-caption text-danger">
          {error}
        </div>
      )}
      <Dialog
        open={returning}
        onClose={() => setReturning(false)}
        title={x('details.g4ReturnTitle', { n: scene.sceneNumber })}
        description={x('details.g4ReturnBody')}
        secondaryAction={{ label: x('common.cancel'), onClick: () => setReturning(false) }}
        primaryAction={{
          label: x('details.g4Return'),
          variant: 'primary',
          disabled: comment.trim().length === 0,
          loading: busy === 'return',
          onClick: () => void decide('CHANGES_REQUESTED'),
        }}
      >
        <FormField label={x('details.g4Comment')} required>
          <Input multiline value={comment} onChange={setComment} maxLength={4000} />
        </FormField>
      </Dialog>
    </div>
  );
}

export function ShotDetails({ shot, scene, g1 }: { shot: Shot; scene: Scene | null; g1: GateStatus | null }) {
  const { x, s, story, t, format } = useScreensI18n();
  const toast = useToast();
  const client = useQueryClient();
  const [description, setDescription] = useState(shot.description ?? '');
  const [framing, setFraming] = useState(shot.framing ?? '');
  const [duration, setDuration] = useState(String(shot.durationMs / 1000));
  const [saving, setSaving] = useState(false);
  const jobs = useTakeJobs({
    kind: 'shot',
    shotId: shot.id,
    label: `${shot.sceneNumber}.${shot.shotNumber}`,
  });
  const durationMs = Math.round(Number(duration.replace(',', '.')) * 1000);
  const durationValid = Number.isFinite(durationMs) && durationMs >= 500 && durationMs <= 600_000;

  const save = async () => {
    if (!durationValid) return;
    setSaving(true);
    try {
      await api.studio.updateShot({
        params: { shotId: shot.id },
        body: {
          description: description.trim() || null,
          framing: framing || null,
          durationMs,
        },
      });
      toast.show({ variant: 'success', message: x('details.saved') });
      void client.invalidateQueries({ queryKey: boardKeys.all });
    } catch (error) {
      toast.show({ variant: 'error', message: describeError(t, error).message });
    } finally {
      setSaving(false);
    }
  };

  const chips = gateChips({ g1, scene });

  return (
    <div className="grid gap-6" data-testid="board-shot-details">
      <section className="grid gap-3">
        <FormField label={x('details.description')}>
          <Input multiline value={description} onChange={setDescription} maxLength={2000} />
        </FormField>
        <FormField label={x('details.framing')}>
          <Select
            value={framing}
            onChange={setFraming}
            options={[
              { value: '', label: x('details.framing.none') },
              ...FRAMINGS.map((value) => ({ value, label: x(`details.framing.${value}`) })),
            ]}
          />
        </FormField>
        <FormField
          label={x('details.duration')}
          // The edges of a take of the local model are not usable; a take of HappyWan is used as a whole.
          {...(cloudValuesOf(shot.settings) === null ? { helper: x('details.durationHint') } : {})}
          {...(durationValid ? {} : { error: x('details.durationError') })}
        >
          <Input value={duration} onChange={setDuration} type="text" />
        </FormField>
        <div>
          <Button
            size="sm"
            label={x('details.save')}
            loading={saving}
            disabled={!durationValid}
            onClick={() => void save()}
          />
        </div>
      </section>

      {scene && (
        <section className="grid gap-2" aria-labelledby={`decision-${shot.id}`}>
          <h3 id={`decision-${shot.id}`} className="type-title-sm">
            {s('shot.sceneReady')}
          </h3>
          <G4Decision scene={scene} />
        </section>
      )}

      {/* Codes and history are for the rare question, not for every shot. */}
      <details className="border-t border-line-subtle" data-testid="board-shot-more">
        <summary className="flex min-h-11 cursor-pointer items-center text-label-lg">
          {s('shot.more')}
        </summary>
        <div className="grid gap-6 pt-2">
          <section className="grid gap-2" aria-labelledby={`refs-${shot.id}`}>
            <h3 id={`refs-${shot.id}`} className="type-title-sm">
              {x('details.references')}
            </h3>
            {shot.references.length === 0 ? (
              <p className="text-caption text-fg-muted">{x('details.referencesEmpty')}</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {shot.references.map((ref) => (
                  <li
                    key={`${ref.kind}-${ref.asset.id}`}
                    className="grid w-20 gap-1 text-caption text-fg-muted"
                  >
                    <span className="block aspect-[9/16] overflow-hidden rounded-frame bg-surface-2">
                      {ref.asset.thumbnailUrl && (
                        // eslint-disable-next-line @next/next/no-img-element -- signed media thumbnail
                        <img src={ref.asset.thumbnailUrl} alt="" className="size-full object-cover" />
                      )}
                    </span>
                    <span>
                      {ref.kind === 'FIRST_FRAME'
                        ? s('frames.first')
                        : ref.kind === 'LAST_FRAME'
                          ? s('frames.last')
                          : ref.kind}
                    </span>
                    {ref.asset.isTest && <Badge variant="danger" label={x('common.test')} />}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="grid gap-2" aria-labelledby={`gates-${shot.id}`}>
            <h3 id={`gates-${shot.id}`} className="type-title-sm">
              {x('details.gates')}
            </h3>
            <ul className="grid gap-1.5" data-testid="board-gate-chips">
              {chips.map((chip) => (
                <li key={chip.gate} className="flex flex-wrap items-center gap-2" data-gate={chip.gate}>
                  <Badge variant={chip.variant} label={`${x(`gate.${chip.gate}`)} · ${x(chip.stateKey)}`} />
                  {chip.missing.map((message) => (
                    <span key={message} className="text-caption text-fg-muted">
                      {story(message)}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          </section>

          <section className="grid gap-2" aria-labelledby={`history-${shot.id}`}>
            <h3 id={`history-${shot.id}`} className="type-title-sm">
              {x('details.history')}
            </h3>
            {(jobs.data?.items ?? []).length === 0 ? (
              <p className="text-caption text-fg-muted">{x('details.historyEmpty')}</p>
            ) : (
              <ul className="grid gap-1.5">
                {(jobs.data?.items ?? []).map((job) => {
                  const state = cardStateOf(job);
                  return (
                    <li
                      key={job.id}
                      className={clsx('flex flex-wrap items-center gap-2 text-caption text-fg-muted')}
                    >
                      <JobStatus
                        state={
                          job.status === 'SUCCEEDED'
                            ? 'succeeded'
                            : job.status === 'CANCELLED'
                              ? 'cancelled'
                              : job.status === 'UNKNOWN_NEEDS_RECONCILE'
                                ? 'unknown_needs_reconcile'
                                : job.status === 'FAILED_NEEDS_REVIEW' || job.status === 'REJECTED_SAFETY'
                                  ? 'failed'
                                  : job.status === 'PENDING_APPROVAL' || job.status === 'BLOCKED_BUDGET'
                                    ? 'waiting_budget'
                                    : job.status === 'QUEUED'
                                      ? 'queued'
                                      : 'running'
                        }
                        label={s(state.key, state.values)}
                      />
                      <span>{job.modelKey ?? '—'}</span>
                      <span>{format.date(job.queuedAt, 'dateTime')}</span>
                      {job.isTest && <Badge variant="danger" label={x('common.test')} />}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </details>
    </div>
  );
}
