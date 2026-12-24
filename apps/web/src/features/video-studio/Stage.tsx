'use client';

/**
 * The Stage (spec 3.2): the chosen take large, its metadata line and prompt, a 2-up synced compare, and the take action
 * bar. «Брак…» keeps its reason in this tab only («не сохраняется на сервере»), because `ai.rateResult` is not built yet.
 */
import type { Shot } from '@platform/contracts';
import { REJECT_TAGS, rejectTagToInstruction, type RejectTag } from '@platform/contracts/dist/video-studio';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Columns2, Star } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { withoutActorLines } from '@/features/studio-actors/prompt';
import { describeError } from '@/lib/api/errors';
import { api, keys } from './api';
import { cloudLabelOf, isCloudJob, moneyOf, moneyValues, sellerOf } from './cloud';
import { DownloadButton } from './DownloadButton';
import { clock, valuesFromJobInput, type ComposerValues } from './logic';
import { useStudioI18n } from './messages';
import { readReject, useRejectVersion, writeReject } from './rejects';
import { putShot, saveInTurn } from './shotSaves';
import { StudioPreview, SyncGroup } from './StudioPreview';
import type { Take } from './TakesGrid';

export type StageContext = { kind: 'sandbox' } | { kind: 'shot'; shot: Shot };

export interface StageProps {
  context: StageContext;
  take: Take | null;
  /** Other takes the compare can show. */
  takes?: readonly Take[];
  /** The model routing would take now, for «Модель изменилась после этого дубля». */
  currentModelKey?: string | null;
  /** «Повторить настройки», «Новый сид», «Тот же сид, новый промпт», «Переснять с учётом брака», «Сделать первым кадром». */
  onReuse?: (values: Partial<ComposerValues>) => void;
  /** Where the work goes on once the take of this shot is chosen. */
  next?: StageNext | null;
  /** The next step stands above, for example a script that waits: then nothing here is yellow and nothing leads on. */
  locked?: boolean;
}

export type StageNext = { label: string } & ({ href: string } | { onClick: () => void });

function RejectDialog({ resultId, onClose }: { resultId: string; onClose: () => void }) {
  const { s, sKey } = useStudioI18n();
  const existing = readReject(resultId);
  const [tags, setTags] = useState<ReadonlySet<RejectTag>>(new Set(existing?.tags ?? []));
  const [note, setNote] = useState(existing?.note ?? '');
  const toast = useToast();
  return (
    <Dialog
      open
      onClose={onClose}
      title={s('rejectDialog.title')}
      description={s('rejectDialog.body')}
      secondaryAction={{ label: s('rejectDialog.cancel'), onClick: onClose }}
      primaryAction={{
        label: s('rejectDialog.save'),
        variant: 'primary',
        disabled: tags.size === 0,
        onClick: () => {
          writeReject(resultId, { tags: [...tags], note: note.trim(), at: new Date().toISOString() });
          toast.show({ message: s('rejectDialog.saved') });
          onClose();
        },
      }}
      testId="studio-reject-dialog"
    >
      <div className="grid gap-3">
        <Badge variant="warning" label={s('rejectDialog.localOnly')} />
        <div role="group" aria-label={s('rejectDialog.tags')} className="flex flex-wrap gap-2">
          {REJECT_TAGS.map((tag) => (
            <Chip
              key={tag.id}
              label={sKey(tag.labelKey)}
              selected={tags.has(tag.id)}
              onClick={() =>
                setTags((now) => {
                  const next = new Set(now);
                  if (next.has(tag.id)) next.delete(tag.id);
                  else next.add(tag.id);
                  return next;
                })
              }
            />
          ))}
        </div>
        <FormField label={s('rejectDialog.note')}>
          <Input multiline value={note} onChange={setNote} maxLength={1000} />
        </FormField>
      </div>
    </Dialog>
  );
}

export function Stage({
  context,
  take,
  takes = [],
  currentModelKey,
  onReuse,
  next,
  locked = false,
}: StageProps) {
  const { s, t, format } = useStudioI18n();
  const toast = useToast();
  const client = useQueryClient();
  useRejectVersion();
  const [compare, setCompare] = useState(false);
  const [otherId, setOtherId] = useState('');
  const [confirmSelect, setConfirmSelect] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const sync = useMemo(() => new SyncGroup(), []);

  const job = useQuery({
    queryKey: keys.job(take?.job.id ?? ''),
    queryFn: ({ signal }) => api.ai.getJob({ params: { jobId: take!.job.id } }, { signal }),
    enabled: Boolean(take),
    staleTime: Infinity,
  });

  if (!take || !take.result) {
    return (
      <p
        className="grid min-h-40 place-items-center rounded-card border border-dashed border-line-subtle p-4 text-center text-body-md text-fg-muted"
        data-testid="studio-stage-empty"
      >
        {s('stage.empty')}
      </p>
    );
  }
  const { result } = take;
  const asset = result.asset;
  const isVideo = result.kind === 'VIDEO';
  const input = (job.data?.input ?? {}) as Record<string, unknown>;
  const prompt = typeof input.prompt === 'string' ? input.prompt : null;
  const frames = result.durationMs ? Math.round((result.durationMs / 1000) * 24) : null;
  const reject = readReject(result.id);
  const shot = context.kind === 'shot' ? context.shot : null;
  const otherTakes = takes.filter(
    (other) =>
      other.result && other.result.kind === 'VIDEO' && other.result.id !== result.id && other.result.asset,
  );
  const other = otherTakes.find((entry) => entry.result!.id === otherId) ?? otherTakes[0] ?? null;

  /** The form can be out of sight, so the answer to the press is said. */
  const fillForm = (values: Partial<ComposerValues>) => {
    onReuse?.(values);
    toast.show({ variant: 'success', message: s('actions.reused') });
  };
  const reuse = (change: Partial<ComposerValues>) => {
    const base = valuesFromJobInput(input, take.job.taskType, take.job.selectedModelId);
    fillForm({ ...base, ...change });
  };

  const select = async () => {
    if (!shot) return;
    setSelecting(true);
    try {
      await api.studio.selectTake({ params: { shotId: shot.id, resultId: result.id } });
      toast.show({ variant: 'success', message: s('actions.selectDone') });
      void client.invalidateQueries({ queryKey: keys.all });
      setConfirmSelect(false);
    } catch (error) {
      toast.show({ variant: 'error', message: describeError(t, error).message });
    } finally {
      setSelecting(false);
    }
  };

  const makeFirstFrame = async () => {
    if (!asset) return;
    const frame = { assetId: asset.id, thumbnailUrl: asset.thumbnailUrl, name: asset.originalFilename };
    if (shot) {
      try {
        // Behind the saves of the clip form, and from the words that they left: otherwise it brings old ones back.
        await saveInTurn(shot.id, async () => {
          const now = client.getQueryData<Shot>(keys.shot(shot.id)) ?? shot;
          const saved = await api.studio.setShotPrompt({
            params: { shotId: now.id },
            body: {
              // A video that starts with a frame takes no other pictures, so the lines about the actors go as well.
              prompt: withoutActorLines(now.prompt?.trim() || prompt || '') || '-',
              negativePrompt: now.negativePrompt,
              settings: now.settings,
              references: [
                ...now.references
                  .filter(({ kind }) => kind === 'LAST_FRAME' || kind === 'VOICE_SAMPLE')
                  .map((ref) => ({ assetId: ref.asset.id, kind: ref.kind })),
                { assetId: asset.id, kind: 'FIRST_FRAME' as const },
              ],
            },
          });
          putShot(client, saved);
        });
        void client.invalidateQueries({ queryKey: keys.all });
      } catch (error) {
        toast.show({ variant: 'error', message: describeError(t, error).message });
        return;
      }
    }
    toast.show({ variant: 'success', message: s('actions.firstFrameDone') });
    onReuse?.({ mode: 'VIDEO', firstFrame: frame });
  };

  // HappyWan has no seed and no frame count of ours, and nobody expects the local default to be the same model.
  const seller = sellerOf(take.job.modelKey);
  const money = seller ? moneyOf(take.job) : null;
  const metaValues = {
    model: cloudLabelOf(take.job.modelKey) ?? take.job.modelKey ?? '—',
    seed: result.seed ?? '—',
    size: result.width && result.height ? `${result.width}×${result.height}` : '—',
    duration: result.durationMs ? clock(result.durationMs / 1000) : '—',
  };
  const { seed: _seed, ...cloudMeta } = metaValues;
  const meta = seller
    ? s('stage.metaCloud', cloudMeta)
    : frames
      ? s('stage.meta', { ...metaValues, frames })
      : s('stage.metaNoFrames', metaValues);

  return (
    <section className="grid content-start gap-3" aria-label={s('stage.title')} data-testid="studio-stage">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="type-title-md">{s('takes.takeNo', { n: take.takeNo })}</h2>
        {result.isSelected && <Badge variant="success" icon={Star} label={s('takes.main')} />}
        {(take.job.isTest || asset?.isTest) && <Badge variant="danger" label={s('takes.test')} />}
        {!seller && currentModelKey && take.job.modelKey && currentModelKey !== take.job.modelKey && (
          <Badge variant="warning" label={s('stage.modelChanged')} />
        )}
        {reject && <Badge variant="warning" label={s('stage.rejectedLocal')} />}
        {/* The choice stands above the picture: below the player it would be under the edge of a laptop screen. */}
        {shot && isVideo && !result.isSelected && (
          <Button
            variant={locked ? 'secondary' : 'primary'}
            size="sm"
            iconStart={Star}
            label={s('actions.select')}
            loading={selecting && !confirmSelect}
            // The first choice of a shot changes nothing that is there, so it asks nothing.
            onClick={() => (shot.selectedTake === null ? void select() : setConfirmSelect(true))}
          />
        )}
        {shot && result.isSelected && next && !locked && (
          <Button variant="primary" iconEnd={ArrowRight} {...next} testId="studio-next" />
        )}
        {asset && <DownloadButton assetId={asset.id} />}
        {isVideo && (
          <Button
            size="sm"
            variant="ghost"
            iconStart={Columns2}
            label={s(compare ? 'stage.compareOff' : 'stage.compare')}
            onClick={() => setCompare((now) => !now)}
            disabled={otherTakes.length === 0}
          />
        )}
      </div>

      {isVideo && asset ? (
        compare && other?.result?.asset ? (
          <div className="grid gap-2">
            <Select
              ariaLabel={s('stage.compareWith')}
              value={other.result.id}
              onChange={setOtherId}
              options={otherTakes.map((entry) => ({
                value: entry.result!.id,
                label: s('takes.takeNo', { n: entry.takeNo }),
              }))}
            />
            <div className="grid grid-cols-2 gap-2" data-testid="studio-compare">
              <StudioPreview
                assetId={asset.id}
                label={s('takes.takeNo', { n: take.takeNo })}
                sync={sync}
                trim={!seller}
              />
              <StudioPreview
                assetId={other.result.asset.id}
                label={s('takes.takeNo', { n: other.takeNo })}
                sync={sync}
                trim={!isCloudJob(other.job)}
              />
            </div>
          </div>
        ) : (
          <StudioPreview assetId={asset.id} label={s('takes.takeNo', { n: take.takeNo })} trim={!seller} />
        )
      ) : asset?.thumbnailUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed media URL
        <img
          src={asset.thumbnailUrl}
          alt={s('takes.takeNo', { n: take.takeNo })}
          className="mx-auto aspect-[9/16] w-full max-w-sm rounded-frame object-cover"
        />
      ) : null}

      <p className="font-mono text-caption text-fg-muted" data-testid="studio-stage-meta">
        {meta}
        {money && ` · ${s(money.key, moneyValues(money, format.usd))}`}
      </p>
      {prompt && (
        <details className="text-caption">
          <summary className="cursor-pointer text-label-md">{s('stage.promptDisclosure')}</summary>
          <p className="mt-1 whitespace-pre-wrap text-fg-muted" dir="auto">
            {prompt}
          </p>
        </details>
      )}

      <div
        className="flex flex-wrap gap-2"
        role="toolbar"
        aria-label={s('actions.title')}
        data-testid="studio-take-actions"
      >
        <Button
          size="sm"
          label={s('actions.repeat')}
          onClick={() => reuse({})}
          disabled={!onReuse || !job.data}
        />
        {!seller && (
          <>
            <Button
              size="sm"
              label={s('actions.newSeed')}
              onClick={() => reuse({ seed: '' })}
              disabled={!onReuse || !job.data}
            />
            <Button
              size="sm"
              label={s('actions.sameSeed')}
              onClick={() => {
                const base = valuesFromJobInput(input, take.job.taskType, take.job.selectedModelId);
                const { prompt: _ignored, ...rest } = base;
                fillForm({ ...rest, seed: result.seed ?? '' });
              }}
              disabled={!onReuse || !job.data}
            />
          </>
        )}
        {!isVideo && asset && (
          <Button size="sm" label={s('actions.useAsFirstFrame')} onClick={() => void makeFirstFrame()} />
        )}
        <Button size="sm" variant="ghost" label={s('actions.reject')} onClick={() => setRejecting(true)} />
        {reject && reject.tags.some((tag) => tag !== 'other') && (
          <Button
            size="sm"
            label={s('actions.reshoot')}
            onClick={() => reuse({ instruction: rejectTagToInstruction(reject.tags) })}
            disabled={!onReuse || !job.data}
          />
        )}
      </div>

      <ConfirmDialog
        open={confirmSelect}
        onClose={() => setConfirmSelect(false)}
        onConfirm={() => void select()}
        title={s('actions.selectConfirmTitle')}
        body={s('actions.selectConfirmBody')}
        confirmLabel={s('actions.selectConfirm')}
        loading={selecting}
      />
      {rejecting && <RejectDialog resultId={result.id} onClose={() => setRejecting(false)} />}
    </section>
  );
}
