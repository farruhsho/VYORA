'use client';

import { useQuery } from '@tanstack/react-query';
import { Images, Sparkles } from 'lucide-react';
import { useId, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Dropzone } from '@/components/ui/Dropzone';
import { Spinner } from '@/components/ui/Spinner';
import { api } from '@/features/video-studio/api';
import { FrameThumb, PictureCheck } from '@/features/video-studio/FrameSlot';
import { useModelViews } from '@/features/video-studio/hooks';
import { isMock, isUnfinished, POLL_MS, type FrameRef } from '@/features/video-studio/logic';
import type { SlotUpload } from '@/features/video-studio/pictureUploads';
import { useJobDetails } from '@/features/video-studio/TakesGrid';
import { IMAGE_MAX_BYTES, IMAGE_TYPES } from '@/features/video-studio/upload';
import { useSession } from '@/lib/session/provider';
import { actorKeys } from './api';
import { useActorsI18n } from './messages';

/** Finished frames that are offered for an actor: the newest ones. */
const TAKES_SHOWN = 12;
/** Failed and running jobs stand between them. */
const JOBS_READ = 40;

/**
 * The finished frames of the series, read only when somebody asks for them, and the way to a new one. Frames of the sandbox
 * are not here: the server gives an actor only pictures of his own series, so a new frame is made inside the series too.
 */
function Takes({
  projectId,
  used,
  makeLabel,
  onMake,
  onPick,
}: {
  projectId: string;
  used: ReadonlySet<string>;
  makeLabel: string;
  onMake: () => void;
  onPick: (frame: FrameRef) => void;
}) {
  const { a } = useActorsI18n();
  const { can } = useSession();
  const models = useModelViews('IMAGE_GENERATION', projectId);
  const canMake = can('studio.generate') && models.views.some((view) => view.available && !isMock(view));
  const jobs = useQuery({
    queryKey: actorKeys.takes(projectId),
    queryFn: ({ signal }) =>
      api.ai.listJobs(
        {
          query: {
            projectId,
            taskType: ['IMAGE_GENERATION', 'CHARACTER_SHEET'],
            limit: JOBS_READ,
          },
        },
        { signal },
      ),
    refetchInterval: (query) =>
      query.state.data?.items.some(({ status }) => isUnfinished(status)) ? POLL_MS : false,
  });
  const all = jobs.data?.items ?? [];
  const details = useJobDetails(
    all
      .filter(({ status }) => status === 'SUCCEEDED')
      .slice(0, TAKES_SHOWN)
      .map(({ id }) => id),
  );
  if (jobs.isPending || models.loading || details.some(({ isPending }) => isPending))
    return <Spinner size={20} />;
  const frames = details.flatMap(({ data }) =>
    (data?.results ?? []).flatMap(({ asset }): FrameRef[] =>
      asset?.kind === 'IMAGE' && asset.status === 'READY' && !used.has(asset.id)
        ? [{ assetId: asset.id, thumbnailUrl: asset.thumbnailUrl, name: asset.originalFilename }]
        : [],
    ),
  );
  const isMaking = all.some(({ status }) => isUnfinished(status));
  return (
    <div className="grid justify-items-start gap-2">
      {frames.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {frames.map((frame, index) => (
            <button
              key={frame.assetId}
              type="button"
              className="rounded-frame focus-visible:outline-2 focus-visible:outline-focus"
              onClick={() => onPick(frame)}
            >
              <FrameThumb frame={frame} label={a('photos.pickTake', { n: index + 1 })} cropped={false} />
            </button>
          ))}
        </div>
      )}
      <p role="status" className="text-body-sm text-fg-muted empty:hidden">
        {isMaking
          ? a('photos.making')
          : frames.length === 0
            ? a(canMake ? 'photos.noTakes' : 'photos.noMaker')
            : ''}
      </p>
      {canMake && (
        <Button size="sm" variant="secondary" iconStart={Sparkles} label={makeLabel} onClick={onMake} />
      )}
    </div>
  );
}

/** The photos of one kind, «Лицо» or «В полный рост»: add, choose the main one, remove. Nothing is saved from here. */
export function PictureGroup({
  projectId,
  title,
  hint,
  pictures,
  main,
  used,
  upload,
  makeLabel,
  onMake,
  onAdd,
  onMain,
  onRemove,
  disabled,
  testId,
}: {
  projectId: string;
  title: string;
  hint: string;
  pictures: readonly FrameRef[];
  main: string | null;
  /** Pictures that this actor has already, in both groups. */
  used: ReadonlySet<string>;
  upload: SlotUpload;
  /** «Создать лицо»: opens the form that makes a new frame. */
  makeLabel: string;
  onMake: () => void;
  onAdd: (frame: FrameRef) => void;
  onMain: (assetId: string) => void;
  onRemove: (assetId: string) => void;
  disabled: boolean;
  testId: string;
}) {
  const { a } = useActorsI18n();
  const [picking, setPicking] = useState(false);
  const takesId = useId();
  const nameOf = (index: number) => a('photos.item', { group: title, n: index + 1 });
  return (
    <fieldset className="grid gap-3" disabled={disabled} data-testid={testId}>
      <legend className="mb-2 text-title-sm">{title}</legend>
      {(pictures.length > 0 || upload.checking.length > 0) && (
        <ul className="flex flex-wrap gap-3">
          {pictures.map((picture, index) => (
            <li key={picture.assetId} className="grid w-28 content-start justify-items-start gap-1">
              <FrameThumb frame={picture} label={nameOf(index)} cropped={false} />
              {pictures.length > 1 &&
                (picture.assetId === main ? (
                  <Badge variant="success" label={a('photos.main')} />
                ) : (
                  <Button
                    size="sm"
                    variant="link"
                    label={a('photos.makeMain')}
                    ariaLabel={a('photos.makeMainOf', { photo: nameOf(index) })}
                    onClick={() => onMain(picture.assetId)}
                  />
                ))}
              <Button
                size="sm"
                variant="link"
                label={a('photos.remove')}
                ariaLabel={a('photos.removeOf', { photo: nameOf(index) })}
                onClick={() => onRemove(picture.assetId)}
              />
            </li>
          ))}
          {upload.checking.map((picture) => (
            <li key={picture.id}>
              <PictureCheck picture={picture} />
            </li>
          ))}
        </ul>
      )}
      <Dropzone
        label={a('photos.add')}
        hint={hint}
        accept={IMAGE_TYPES}
        maxBytes={IMAGE_MAX_BYTES}
        multiple
        disabled={disabled}
        onFiles={upload.start}
        onReject={upload.refuse}
        testId={`${testId}-drop`}
      />
      {upload.error && (
        <p role="alert" className="text-body-sm text-danger">
          {upload.error}
        </p>
      )}
      <div>
        <button
          type="button"
          aria-expanded={picking}
          aria-controls={takesId}
          onClick={() => setPicking(!picking)}
          className="hit-area inline-flex items-center gap-1.5 rounded-control text-label-md text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-focus"
        >
          <Images size={16} strokeWidth={1.75} aria-hidden />
          {a('photos.fromTakes')}
        </button>
        <div id={takesId} hidden={!picking} className="mt-2">
          {picking && (
            <Takes
              projectId={projectId}
              used={used}
              makeLabel={makeLabel}
              onMake={onMake}
              onPick={(frame) => {
                onAdd(frame);
                setPicking(false);
              }}
            />
          )}
        </div>
      </div>
    </fieldset>
  );
}
