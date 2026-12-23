'use client';

/**
 * «Новый актёр» and the same form for an actor that exists: a name, a short look with the age, photos of the face and of the
 * full height. Everything is saved with the one button; closing the dialog changes nothing, and asks first when there is
 * something to lose.
 */
import type { CharacterReference, ReferenceKind } from '@platform/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { focusFirstError, FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useCloseQuestion } from '@/components/ui/useCloseQuestion';
import { Composer } from '@/features/video-studio/Composer';
import type { FrameRef } from '@/features/video-studio/logic';
import { usePictureUploads } from '@/features/video-studio/pictureUploads';
import { ApiError, describeError, isTransient } from '@/lib/api/errors';
import { actorKeys, actorsApi, readActors, readPictures, type Actor } from './api';
import { ageOf, MIN_AGE } from './look';
import { useActorsI18n, type ActorsKey, type ActorsText } from './messages';
import { PictureGroup } from './PictureGroup';
import { BODY_KINDS, FACE_KINDS } from './prompt';
import { savePictures, type PicturePlan } from './save';

const NAME_MAX = 120;
const LOOK_MAX = 1000;

interface Group {
  pictures: FrameRef[];
  main: string | null;
  mainChanged: boolean;
}
type GroupName = 'face' | 'body';

/** The group of an actor as the server has it. The main picture is the one that a prompt would send. */
function groupOf(references: readonly CharacterReference[], kinds: readonly ReferenceKind[]): Group {
  const own = references.filter(({ kind }) => kinds.includes(kind));
  const best = own.filter(({ kind }) => kind === kinds.find((one) => own.some((item) => item.kind === one)));
  return {
    pictures: own.map(({ asset }) => ({
      assetId: asset.id,
      thumbnailUrl: asset.thumbnailUrl,
      name: asset.originalFilename,
    })),
    main: (best.find(({ isPrimary }) => isPrimary) ?? best[0])?.asset.id ?? null,
    mainChanged: false,
  };
}

/** «Создать лицо»: the form of a frame, with the look as its text. Nothing starts before its own button is pressed. */
function FrameMaker({
  projectId,
  look,
  title,
  onClose,
}: {
  projectId: string;
  look: string;
  title: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [apply] = useState({ nonce: 1, values: { mode: 'IMAGE' as const, prompt: look } });
  return (
    <Sheet open onClose={onClose} title={title} variant="side" dismissible={!busy} testId="actor-frame-maker">
      <Composer
        // In the series itself: its actors take only pictures of their own series.
        context={{ kind: 'sandbox', projectId }}
        apply={apply}
        onBusy={setBusy}
        onSubmitted={() => {
          void client.invalidateQueries({ queryKey: actorKeys.takes(projectId) });
          onClose();
        }}
      />
    </Sheet>
  );
}

const sameGroup = (now: Group, before: Group): boolean =>
  !now.mainChanged &&
  now.pictures.length === before.pictures.length &&
  now.pictures.every(({ assetId }, index) => assetId === before.pictures[index]!.assetId);

interface Problem {
  field: 'name' | 'look' | 'form';
  text: string;
}

const BLOCKED: Readonly<Record<string, ActorsKey>> = {
  MINORS: 'error.minors',
  REAL_PERSON: 'error.realPerson',
};

/** A refusal of the name or the look in the words of this form. */
function problemOf(error: unknown, a: ActorsText, t: Parameters<typeof describeError>[0]): Problem {
  if (error instanceof ApiError) {
    if (error.code === 'UNIQUE_CONSTRAINT') return { field: 'name', text: a('error.nameTaken') };
    if (error.code === 'IDENTITY_LOCKED') return { field: 'look', text: a('error.locked') };
    if (error.code === 'PROMPT_BLOCKED') {
      const { rule } = (error.details ?? {}) as { rule?: string };
      return { field: 'look', text: a(BLOCKED[rule ?? ''] ?? 'error.blocked') };
    }
  }
  return { field: 'form', text: describeError(t, error).message };
}

export interface ActorDialogProps {
  projectId: string;
  /** Null: a new actor. */
  actor: Actor | null;
  onClose: () => void;
}

export function ActorDialog({ projectId, actor, onClose }: ActorDialogProps) {
  const { a } = useActorsI18n();
  const references = useQuery({
    queryKey: actorKeys.pictures(actor?.id ?? ''),
    queryFn: ({ signal }) => readPictures(actor!.id, signal),
    enabled: actor !== null,
    // The form starts from what the server has now, not from an earlier visit.
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  if (actor && !references.data)
    return (
      <Dialog open onClose={onClose} title={actor.name} testId="actor-dialog">
        {references.error ? (
          <ErrorState error={references.error} onRetry={() => void references.refetch()} compact />
        ) : (
          <LoadingRegion className="grid gap-3">
            <Skeleton className="h-12" />
            <Skeleton className="h-24" />
          </LoadingRegion>
        )}
      </Dialog>
    );
  return (
    <ActorForm
      key={actor?.id ?? 'new'}
      projectId={projectId}
      actor={actor}
      references={references.data ?? []}
      onClose={onClose}
      title={actor ? actor.name : a('new')}
    />
  );
}

function ActorForm({
  projectId,
  actor,
  references,
  title,
  onClose,
}: ActorDialogProps & { references: readonly CharacterReference[]; title: string }) {
  const { a, t } = useActorsI18n();
  const toast = useToast();
  const client = useQueryClient();
  const uploads = usePictureUploads(projectId);
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [name, setName] = useState(actor?.name ?? '');
  const [look, setLook] = useState(actor?.description ?? '');
  const [start] = useState<Record<GroupName, Group>>(() => ({
    face: groupOf(references, FACE_KINDS),
    body: groupOf(references, BODY_KINDS),
  }));
  const [groups, setGroups] = useState(start);
  /** Pictures of the server that the person took away here. */
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  /** Set once the texts are saved: a second press must not make the actor twice. */
  const [savedId, setSavedId] = useState<string | null>(actor?.id ?? null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  /** The group that a new frame is being made for. */
  const [making, setMaking] = useState<GroupName | null>(null);
  /** A new actor whose «Создать» got no answer: he may be on the server all the same. */
  const unanswered = useRef<{ name: string; before: ReadonlySet<string> } | null>(null);
  const isChanged =
    name !== (actor?.name ?? '') ||
    look !== (actor?.description ?? '') ||
    uploads.busy ||
    !sameGroup(groups.face, start.face) ||
    !sameGroup(groups.body, start.body);
  const { close, question } = useCloseQuestion(isChanged, onClose);

  const used = new Set(
    Object.values(groups).flatMap(({ pictures }) => pictures.map(({ assetId }) => assetId)),
  );
  const add = (group: GroupName) => (frame: FrameRef) => {
    // Back in its old place: then nothing was taken away.
    if (start[group].pictures.some(({ assetId }) => assetId === frame.assetId))
      setRemoved((now) => new Set([...now].filter((assetId) => assetId !== frame.assetId)));
    setGroups((now) => {
      const known = Object.values(now).some(({ pictures }) =>
        pictures.some(({ assetId }) => assetId === frame.assetId),
      );
      if (known) return now;
      const { pictures, main, mainChanged } = now[group];
      return {
        ...now,
        [group]: { pictures: [...pictures, frame], main: main ?? frame.assetId, mainChanged },
      };
    });
  };
  const remove = (group: GroupName) => (assetId: string) => {
    setGroups((now) => {
      const { main, mainChanged } = now[group];
      const pictures = now[group].pictures.filter((picture) => picture.assetId !== assetId);
      const wasMain = main === assetId;
      return {
        ...now,
        [group]: {
          pictures,
          main: wasMain ? (pictures[0]?.assetId ?? null) : main,
          mainChanged: mainChanged || wasMain,
        },
      };
    });
    if (references.some(({ asset }) => asset.id === assetId)) setRemoved((now) => new Set(now).add(assetId));
  };
  const choose = (group: GroupName) => (assetId: string) =>
    setGroups((now) => ({ ...now, [group]: { ...now[group], main: assetId, mainChanged: true } }));

  const refresh = () => void client.invalidateQueries({ queryKey: actorKeys.all });

  /** The id of the new actor, also when an earlier press made him and only its answer was lost. */
  const createActor = async (body: Parameters<typeof actorsApi.createCharacter>[0]['body']) => {
    const known = client.getQueryData<readonly Actor[]>(actorKeys.list(projectId)) ?? [];
    try {
      return (await actorsApi.createCharacter({ params: { projectId }, body })).id;
    } catch (error) {
      if (isTransient(error)) {
        unanswered.current ??= { name: body.name, before: new Set(known.map(({ id }) => id)) };
        throw error;
      }
      const lost = unanswered.current;
      const isTaken = error instanceof ApiError && error.code === 'UNIQUE_CONSTRAINT';
      if (!isTaken || lost?.name !== body.name) throw error;
      const own = (await readActors(projectId)).find(
        ({ id, name: other }) => other === body.name && !lost.before.has(id),
      );
      if (!own) throw error;
      const { name, description, ageYears } = body;
      await actorsApi.updateCharacter({
        params: { characterId: own.id },
        body: { name, description, ageYears },
      });
      return own.id;
    }
  };

  const save = async () => {
    const texts = { name: name.trim(), description: look.trim() };
    const age = texts.description ? (ageOf(texts.description) ?? actor?.ageYears ?? null) : null;
    const wrong: Problem | null = !texts.name
      ? { field: 'name', text: a('error.name') }
      : age === null
        ? { field: 'look', text: a('error.noAge') }
        : age < MIN_AGE
          ? { field: 'look', text: a('error.tooYoung', { min: MIN_AGE }) }
          : null;
    setProblem(wrong);
    if (wrong || age === null) return focusFirstError(form.current);
    setBusy(true);
    let id = savedId;
    try {
      // A role is not asked: nothing on the screens depends on it yet.
      if (id === null) {
        id = await createActor({ ...texts, ageYears: age, role: 'LEAD' });
        setSavedId(id);
      } else {
        await actorsApi.updateCharacter({ params: { characterId: id }, body: { ...texts, ageYears: age } });
      }
    } catch (error) {
      setProblem(problemOf(error, a, t));
      setBusy(false);
      // Without an answer the actor may be there: the page behind the dialog shows him then.
      if (isTransient(error)) refresh();
      return focusFirstError(form.current);
    }
    try {
      const plan = (group: GroupName, kind: PicturePlan['kind']): PicturePlan => ({
        kind,
        assetIds: groups[group].pictures.map(({ assetId }) => assetId),
        main: groups[group].main,
        mainChanged: groups[group].mainChanged,
      });
      await savePictures(id, [plan('face', 'FACE_FRONT'), plan('body', 'FULL_BODY')], removed);
    } catch (error) {
      const locked = error instanceof ApiError && error.code === 'IDENTITY_LOCKED';
      setProblem({ field: 'form', text: a(locked ? 'error.locked' : 'form.picturesLeft') });
      setBusy(false);
      refresh();
      return;
    }
    refresh();
    toast.show({ variant: 'success', message: a('form.saved', { name: texts.name }) });
    onClose();
  };

  const erase = async () => {
    setBusy(true);
    try {
      await actorsApi.deleteCharacter({ params: { characterId: savedId! } });
    } catch (error) {
      const inScenes = error instanceof ApiError && error.code === 'INVALID_STATE';
      setProblem({ field: 'form', text: inScenes ? a('delete.inScenes') : describeError(t, error).message });
      setAsking(false);
      setBusy(false);
      return;
    }
    refresh();
    toast.show({ variant: 'success', message: a('delete.done', { name: title }) });
    onClose();
  };

  const errorOf = (field: Problem['field']) => (problem?.field === field ? problem.text : undefined);
  const group = (name: GroupName, label: string, hint: string) => (
    <PictureGroup
      projectId={projectId}
      title={label}
      hint={hint}
      pictures={groups[name].pictures}
      main={groups[name].main}
      used={used}
      // The two slots of the shared uploader stand for the two groups.
      upload={uploads.slot(name === 'face' ? 'first' : 'last', add(name))}
      makeLabel={a(name === 'face' ? 'photos.makeFace' : 'photos.makeBody')}
      onMake={() => setMaking(name)}
      onAdd={add(name)}
      onMain={choose(name)}
      onRemove={remove(name)}
      disabled={busy}
      testId={`actor-${name}`}
    />
  );

  return (
    <>
      <Dialog
        open
        onClose={close}
        dismissible={!busy}
        title={title}
        testId="actor-dialog"
        secondaryAction={{ label: t('common.cancel'), onClick: close, disabled: busy }}
        primaryAction={{
          label: a(savedId === null ? 'form.create' : 'form.save'),
          type: 'submit',
          form: formId,
          loading: busy,
          // A photo in the check has no place on the server yet: it would be lost.
          disabled: uploads.busy,
        }}
      >
        <form
          id={formId}
          ref={form}
          noValidate
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && !uploads.busy) void save();
          }}
        >
          <FormField label={a('form.name')} required="silent" error={errorOf('name')}>
            <Input
              value={name}
              onChange={setName}
              maxLength={NAME_MAX}
              placeholder={a('form.nameHint')}
              autoComplete="off"
              disabled={busy}
            />
          </FormField>
          <FormField
            label={a('form.look')}
            required="silent"
            helper={a('form.lookHint')}
            error={errorOf('look')}
          >
            <Input
              multiline
              value={look}
              onChange={setLook}
              maxLength={LOOK_MAX}
              placeholder={a('form.lookExample')}
              disabled={busy}
            />
          </FormField>
          {/* Protects real people, so it stays in sight (SIMPLE_UI, rule 4). */}
          <p className="text-body-sm text-fg-muted">{a('photos.rule')}</p>
          <div className="grid gap-5 sm:grid-cols-2">
            {group('face', a('photos.face'), a('photos.faceHint'))}
            {group('body', a('photos.body'), a('photos.bodyHint'))}
          </div>
          {problem?.field === 'form' && <Banner variant="danger" body={problem.text} />}
          {actor && (
            <div className="border-t border-line-subtle pt-3">
              <Button
                size="sm"
                variant="ghost"
                iconStart={Trash2}
                label={a('delete')}
                disabled={busy}
                onClick={() => setAsking(true)}
              />
            </div>
          )}
        </form>
      </Dialog>
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        onConfirm={() => void erase()}
        title={a('delete.title', { name: title })}
        body={a('delete.body')}
        confirmLabel={a('delete')}
        danger
        loading={busy}
      />
      {question}
      {/* Outside of the form: Enter in one of its fields must not save the actor. */}
      {making && (
        <FrameMaker
          projectId={projectId}
          look={look.trim()}
          title={a(making === 'face' ? 'photos.makeFace' : 'photos.makeBody')}
          onClose={() => setMaking(null)}
        />
      )}
    </>
  );
}
