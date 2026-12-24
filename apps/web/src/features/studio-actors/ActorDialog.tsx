'use client';

/**
 * «Новый актёр» and the same form for an actor that exists: a name, a short look with the age, photos of the face and of the
 * full height, uploaded or drawn here. Everything is saved with the one button; closing the dialog changes nothing, and asks
 * first when there is something to lose. Only «Нарисовать 4 лица» saves a new actor by itself: the pictures belong to him.
 */
import type { CharacterReference, ReferenceKind } from '@platform/contracts';
import {
  actorBodyPrompt,
  actorFacePrompts,
  bareBodyIn,
  BODIES_PER_ROUND,
  BODY_SIZE,
  FACE_SIZE,
  FACES_PER_ROUND,
  likenessIn,
  LONG_LINE,
  readActorLook,
  unknownIn,
  type ActorSex,
} from '@platform/contracts/dist/casting-faces';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { focusFirstError, FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useCloseQuestion } from '@/components/ui/useCloseQuestion';
import type { FrameRef } from '@/features/video-studio/logic';
import { usePictureUploads } from '@/features/video-studio/pictureUploads';
import { AnswerLost } from '@/features/video-studio/spend';
import { ApiError, describeError, isTransient } from '@/lib/api/errors';
import { CALM } from '@/lib/utils/useMediaQuery';
import { actorKeys, actorsApi, readActors, readPictures, type Actor } from './api';
import {
  hasPictures,
  isDrawing,
  NotDrawn,
  useDrawing,
  type Choice,
  type DrawnKind,
  type PictureOrder,
} from './drawing';
import { DrawPanel } from './DrawPanel';
import { ageOf, MIN_AGE } from './look';
import { LookQuestions } from './LookQuestions';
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
type GroupName = DrawnKind;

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

const sameGroup = (now: Group, before: Group): boolean =>
  !now.mainChanged &&
  now.pictures.length === before.pictures.length &&
  now.pictures.every(({ assetId }, index) => assetId === before.pictures[index]!.assetId);

/** A full height that was set aside, because the actor has another face now. */
interface Aside {
  picture: FrameRef;
  /** The face it belongs to. Null: it was there before any face was. */
  face: string | null;
  wasMain: boolean;
}

/** When the last photo of a kind was saved. */
const lastSaved = (references: readonly CharacterReference[], kinds: readonly ReferenceKind[]): number =>
  Math.max(
    0,
    ...references.filter(({ kind }) => kinds.includes(kind)).map(({ createdAt }) => Date.parse(createdAt)),
  );

/** Unknown words that the form names, and how much of each. A list would be read as a mistake of his. */
const [UNKNOWN_SHOWN, UNKNOWN_LENGTH] = [3, 40];
const short = (words: string): string =>
  words.length > UNKNOWN_LENGTH ? `${words.slice(0, UNKNOWN_LENGTH).trimEnd()}…` : words;

interface Problem {
  field: 'name' | 'look' | 'form';
  text: string;
}

const BLOCKED: Readonly<Record<string, ActorsKey>> = {
  MINORS: 'error.minors',
  REAL_PERSON: 'error.realPerson',
  NUDITY: 'error.bare',
  LIKENESS: 'error.likeness',
};
/** What the server found in his words. */
const blockedText = (a: ActorsText, { rule = '', word = '' }: { rule?: string; word?: string } = {}) =>
  a(BLOCKED[rule] ?? 'error.blocked', { word, name: word });

/** A refusal of the name or the look in the words of this form. */
function problemOf(error: unknown, a: ActorsText, t: Parameters<typeof describeError>[0]): Problem {
  if (error instanceof ApiError) {
    if (error.code === 'UNIQUE_CONSTRAINT') return { field: 'name', text: a('error.nameTaken') };
    if (error.code === 'IDENTITY_LOCKED') return { field: 'look', text: a('error.locked') };
    if (error.code === 'PROMPT_BLOCKED')
      return { field: 'look', text: blockedText(a, error.details as Parameters<typeof blockedText>[1]) };
  }
  return { field: 'form', text: describeError(t, error).message };
}

/** Why a press of «Нарисовать» started nothing. */
function drawProblemOf(error: unknown, a: ActorsText, t: Parameters<typeof describeError>[0]): Problem {
  const lost = error instanceof AnswerLost || (error instanceof ApiError && error.is('IDEMPOTENCY_CONFLICT'));
  if (lost) return { field: 'form', text: a('draw.lost') };
  if (!(error instanceof NotDrawn)) return problemOf(error, a, t);
  const { blocker } = error;
  switch (blocker?.code) {
    case 'PROMPT_BLOCKED':
      return { field: 'look', text: blockedText(a, blocker.found) };
    case 'GENERATION_LIMIT_REACHED':
      return { field: 'form', text: a('draw.limit') };
    case 'INTEGRATION_AWAITING_CONFIGURATION':
      return { field: 'form', text: a('draw.off', { why: 'off' }) };
    case 'MODEL_NOT_ELIGIBLE':
      return { field: 'form', text: a('draw.off', { why: 'missing' }) };
    default:
      return { field: 'form', text: a('draw.notFree') };
  }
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
      <Dialog open onClose={onClose} title={actor.name} size="lg" testId="actor-dialog">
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
  /** The texts as the server has them. */
  const [saved, setSaved] = useState({ name: actor?.name ?? '', look: actor?.description ?? '' });
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  /** What was drawn before the last photo was saved has been decided. */
  const [decidedAt] = useState(() => ({
    face: lastSaved(references, FACE_KINDS),
    body: lastSaved(references, BODY_KINDS),
  }));
  const [bodyJobs] = useState(() =>
    references.flatMap(({ kind, generationJobId }) =>
      BODY_KINDS.includes(kind) && generationJobId ? [generationJobId] : [],
    ),
  );
  const drawing = useDrawing(projectId, savedId, decidedAt, bodyJobs);
  const drawButton = useRef<HTMLButtonElement>(null);
  const bodyButton = useRef<HTMLButtonElement>(null);
  /** He has just tapped a drawn face. */
  const wasTapped = useRef(false);
  const wasBodyNext = useRef(false);
  /** The group whose pictures are being ordered. The ref stops a second press before the next render. */
  const [ordering, setOrdering] = useState<GroupName | null>(null);
  const isOrdering = useRef(false);
  const [drawProblem, setDrawProblem] = useState<{ group: GroupName; text: string } | null>(null);
  /** Words of the look that the model may miss. */
  const [unknown, setUnknown] = useState<readonly string[]>([]);
  /** The drawn picture of the last tap in each group. */
  const [tried, setTried] = useState<Record<GroupName, string | null>>({ face: null, body: null });
  /** The last face of the actor: an uploaded full height belongs to it. */
  const [owner, setOwner] = useState(start.face.main);
  /** The main face that the full height was compared with. */
  const [compared, setCompared] = useState(start.face.main);
  const [aside, setAside] = useState<readonly Aside[]>([]);
  /** A new actor whose «Создать» got no answer: he may be on the server all the same. */
  const unanswered = useRef<{ name: string; before: ReadonlySet<string> } | null>(null);
  const isChanged =
    name !== saved.name ||
    look !== saved.look ||
    uploads.busy ||
    !sameGroup(groups.face, start.face) ||
    !sameGroup(groups.body, start.body);
  const { close, question } = useCloseQuestion(isChanged, onClose);

  const used = new Set(
    Object.values(groups).flatMap(({ pictures }) => pictures.map(({ assetId }) => assetId)),
  );
  const isSaved = (group: GroupName, picture: string | null) =>
    start[group].pictures.some(({ assetId }) => assetId === picture);
  /** Back in its old place: then nothing was taken away. */
  const keep = (group: GroupName, picture: string) => {
    if (isSaved(group, picture))
      setRemoved((now) => new Set([...now].filter((assetId) => assetId !== picture)));
  };
  const add = (group: GroupName) => (frame: FrameRef) => {
    keep(group, frame.assetId);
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
  /** Moves pictures of the full height out of the group and back into it. */
  const moveBodies = (gone: readonly Aside[], back: readonly Aside[]) => {
    const isGone = (assetId: string | null) => gone.some(({ picture }) => picture.assetId === assetId);
    const placeOf = ({ assetId }: FrameRef) => {
      const place = start.body.pictures.findIndex((picture) => picture.assetId === assetId);
      return place < 0 ? start.body.pictures.length : place;
    };
    setGroups((now) => {
      const pictures = [
        ...now.body.pictures.filter(({ assetId }) => !isGone(assetId)),
        ...back.map(({ picture }) => picture),
      ].sort((one, other) => placeOf(one) - placeOf(other));
      const main =
        back.find(({ wasMain }) => wasMain)?.picture.assetId ??
        (isGone(now.body.main) ? null : now.body.main) ??
        pictures[0]?.assetId ??
        null;
      return { ...now, body: { pictures, main, mainChanged: main !== start.body.main } };
    });
    setRemoved((now) => {
      const next = new Set(now);
      for (const { picture } of back) next.delete(picture.assetId);
      for (const { picture } of gone) if (isSaved('body', picture.assetId)) next.add(picture.assetId);
      return next;
    });
    const again = back.find(({ picture }) => !isSaved('body', picture.assetId));
    if (again) setTried((now) => ({ ...now, body: again.picture.assetId }));
  };
  /**
   * The actor gets another face. One person must not stand on the body of another, so the full height of the former face goes,
   * and comes back with that face. `isNew`: a drawn face is always somebody else, also than the person of a full height that
   * was there without a face; of an uploaded face nobody knows.
   */
  const follow = (face: string, isNew: boolean) => {
    const gone = groups.body.pictures.flatMap((picture): Aside[] => {
      const own = drawing.faceOf(picture.assetId) ?? (isNew ? owner : face);
      return own === face ? [] : [{ picture, face: own, wasMain: picture.assetId === groups.body.main }];
    });
    const back = aside.filter((one) => one.face === face);
    setOwner(face);
    setCompared(face);
    setAside([...aside.filter((one) => one.face !== face), ...gone]);
    if (gone.length + back.length > 0) moveBodies(gone, back);
  };
  const bringBack = () => {
    // They still belong to the former face, whatever stands there now.
    setOwner(aside.at(-1)!.face);
    setAside([]);
    moveBodies([], aside);
  };
  const remove = (group: GroupName) => (assetId: string) => {
    const heir = groups[group].pictures.find((picture) => picture.assetId !== assetId);
    if (group === 'face' && groups.face.main === assetId) {
      if (heir) follow(heir.assetId, false);
      // Without a face there is no other person any more.
      else if (aside.length > 0) bringBack();
    }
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
  const choose = (group: GroupName) => (assetId: string) => {
    if (group === 'face') follow(assetId, false);
    setGroups((now) => ({ ...now, [group]: { ...now[group], main: assetId, mainChanged: true } }));
  };
  /** A tap on a drawn picture. It takes the place of the last tap: trying faces must not collect them. */
  const take = (group: GroupName) => (frame: FrameRef) => {
    const other = group === 'face' ? 'body' : 'face';
    if (groups[other].pictures.some(({ assetId }) => assetId === frame.assetId)) remove(other)(frame.assetId);
    if (group === 'face' && frame.assetId !== groups.face.main) follow(frame.assetId, true);
    keep(group, frame.assetId);
    setGroups((now) => {
      const pictures = now[group].pictures.filter(
        ({ assetId }) => assetId !== frame.assetId && (assetId !== tried[group] || isSaved(group, assetId)),
      );
      return {
        ...now,
        [group]: { pictures: [...pictures, frame], main: frame.assetId, mainChanged: true },
      };
    });
    setTried((now) => ({ ...now, [group]: frame.assetId }));
    wasTapped.current = group === 'face';
  };

  // A photo that was added became the main one. An upload answers later, so this is seen here and not where it was started.
  if (groups.face.main !== null && groups.face.main !== compared) follow(groups.face.main, false);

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

  const texts = { name: name.trim(), description: look.trim() };
  const age = texts.description ? (ageOf(texts.description) ?? actor?.ageYears ?? null) : null;
  const wrongText = (): Problem | null =>
    !texts.name
      ? { field: 'name', text: a('error.name') }
      : age === null
        ? { field: 'look', text: a('error.noAge') }
        : age < MIN_AGE
          ? { field: 'look', text: a('error.tooYoung', { min: MIN_AGE }) }
          : null;

  const asRead = readActorLook(look, name);
  const wrongPicture = (): Problem | null => {
    const word = bareBodyIn(look);
    if (word) return { field: 'look', text: a('error.bare', { word }) };
    const somebody = likenessIn(look);
    if (somebody) return { field: 'look', text: a('error.likeness', { name: somebody }) };
    return asRead.sex === null ? { field: 'look', text: a('error.noSex') } : null;
  };
  const picturesOf = (group: GroupName, sex: ActorSex, years: number): PictureOrder[] => {
    const ask = { look: texts.description, sex, age: years, name: texts.name };
    // `text` is his own line: the rules of the server read it too, and the prompt is a translation.
    const input = (prompt: string, resolution: string, aspectRatio: '2:3' | '9:16'): PictureOrder => ({
      prompt,
      text: texts.description,
      settings: { resolution, aspectRatio, count: 1 },
    });
    if (group === 'face')
      return actorFacePrompts({ ...ask, round: drawing.nextRound }).map((prompt) =>
        input(prompt, FACE_SIZE, '2:3'),
      );
    return Array.from({ length: BODIES_PER_ROUND }, () => ({
      ...input(actorBodyPrompt(ask), BODY_SIZE, '9:16'),
      references: [{ assetId: groups.face.main!, kind: 'FACE_FRONT' as const }],
    }));
  };
  const draw = async (group: GroupName) => {
    if (isOrdering.current || busy) return;
    const wrong = wrongText() ?? wrongPicture();
    setProblem(wrong);
    setDrawProblem(null);
    if (wrong || age === null || asRead.sex === null) return focusFirstError(form.current);
    isOrdering.current = true;
    setOrdering(group);
    try {
      let id = savedId;
      if (id === null) {
        id = await createActor({ ...texts, ageYears: age, role: 'LEAD' });
        setSavedId(id);
        setSaved({ name, look });
        refresh();
      }
      await drawing.order(id, picturesOf(group, asRead.sex, age));
      setUnknown(unknownIn(asRead));
    } catch (error) {
      const found = drawProblemOf(error, a, t);
      if (found.field === 'form') setDrawProblem({ group, text: found.text });
      else {
        setProblem(found);
        focusFirstError(form.current);
      }
      if (error instanceof NotDrawn) drawing.recheck();
      if (savedId === null && isTransient(error)) refresh();
    } finally {
      isOrdering.current = false;
      setOrdering(null);
    }
  };

  const save = async () => {
    const wrong = wrongText();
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

  /** Pictures of the full height that were drawn from another face show another person. */
  const isHis = ({ id }: { id: string }) => {
    const from = drawing.drawnFrom(id);
    return from === null || from === groups.face.main;
  };
  const { round, earlier } = drawing.body;
  const choices: Record<GroupName, Choice> = {
    face: drawing.face,
    body: {
      round: round && (isDrawing(round) || round.jobs.every(isHis)) ? round : null,
      earlier: earlier.filter(isHis),
    },
  };
  const isDrawingNow = (group: GroupName) => {
    const own = choices[group].round;
    return own !== null && isDrawing(own);
  };
  const canDraw = drawing.state === 'ready';
  /** The next step is a face, not the button at the bottom. */
  const isFaceNext =
    groups.face.main === null && (canDraw || drawing.state === 'loading' || hasPictures(choices.face));
  const isBodyMissing = groups.face.main !== null && groups.body.pictures.length === 0;
  /** The full height went with the former face, and nothing stands in its place yet. */
  const isBodyGone = aside.length > 0 && isBodyMissing;
  /** After the face that he has chosen here comes the full height of the same person. */
  const isBodyNext =
    (isBodyGone || (isBodyMissing && tried.face !== null)) &&
    !isDrawingNow('face') &&
    (canDraw || hasPictures(choices.body));
  const face = groups.face.main;
  useEffect(() => {
    // The next step stands below the faces, out of sight. Only when it turns up: he may go on trying faces.
    if (isBodyNext && !wasBodyNext.current && wasTapped.current)
      bodyButton.current?.scrollIntoView?.({
        block: 'center',
        behavior: matchMedia(CALM).matches ? 'auto' : 'smooth',
      });
    wasBodyNext.current = isBodyNext;
    wasTapped.current = false;
  }, [isBodyNext, face]);
  // Also after «Остановить»: nothing was drawn, and the answers are still missing.
  const isAsking = canDraw && groups.face.main === null && !hasPictures(choices.face) && ordering === null;
  const missed = unknown.filter((words) => look.includes(words));
  const missedWords = missed.slice(0, UNKNOWN_SHOWN).map(short).join(', ');
  const missedMore = missed.length - UNKNOWN_SHOWN;
  const missedText =
    missed.length >= LONG_LINE
      ? a('draw.longLine')
      : missedMore > 0
        ? a('draw.unknownMore', { words: missedWords, n: missedMore })
        : a('draw.unknown', { words: missedWords });

  const errorOf = (field: Problem['field']) => (problem?.field === field ? problem.text : undefined);
  const panel = (group: GroupName) => {
    // One thing at a time: the full height needs a face, and the video card draws one round.
    const isHeld = isDrawingNow(group === 'face' ? 'body' : 'face');
    const isEmpty = !choices[group].round && choices[group].earlier.length === 0;
    if (group === 'body' && isEmpty && (!groups.face.main || isHeld)) return null;
    return (
      <DrawPanel
        kind={group}
        count={group === 'face' ? FACES_PER_ROUND : BODIES_PER_ROUND}
        drawing={drawing}
        choice={choices[group]}
        picked={groups[group].main}
        onPick={take(group)}
        onDraw={() => void draw(group)}
        isNext={group === 'face' ? isFaceNext : isBodyNext}
        isHeld={isHeld}
        isOrdering={ordering === group}
        problem={drawProblem?.group === group ? drawProblem.text : null}
        buttonRef={group === 'face' ? drawButton : bodyButton}
      />
    );
  };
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
      drawn={panel(name)}
      note={
        name === 'body' &&
        isBodyGone && (
          <p role="status" className="flex flex-wrap items-center gap-x-3 text-body-sm text-fg-muted">
            {a('photos.aside', { n: aside.length })}
            <Button variant="link" label={a('photos.bringBack')} onClick={bringBack} />
          </p>
        )
      }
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
        size="lg"
        testId="actor-dialog"
        secondaryAction={{ label: t('common.cancel'), onClick: close, disabled: busy }}
        primaryAction={{
          label: a(savedId === null ? 'form.create' : 'form.save'),
          type: 'submit',
          form: formId,
          variant: isFaceNext || isBodyNext ? 'secondary' : 'primary',
          loading: busy,
          // A photo in the check has no place on the server yet: it would be lost.
          disabled: uploads.busy || ordering !== null,
        }}
      >
        <form
          id={formId}
          ref={form}
          noValidate
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && !uploads.busy && !isOrdering.current) void save();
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
            helper={
              missed.length > 0
                ? missedText
                : // The questions and the example say it when faces are drawn here.
                  canDraw
                  ? undefined
                  : a('form.lookHint')
            }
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
          {isAsking && <LookQuestions line={look} look={asRead} onChange={setLook} next={drawButton} />}
          {/* Protects real people, so it stays in sight (SIMPLE_UI, rule 4). */}
          <p className="text-body-sm text-fg-muted">{a('photos.rule')}</p>
          <div className={clsx('grid gap-5', drawing.state === 'none' && 'sm:grid-cols-2')}>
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
    </>
  );
}
