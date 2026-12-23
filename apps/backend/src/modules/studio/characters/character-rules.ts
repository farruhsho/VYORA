import { ReferenceKind } from '@prisma/client';
import { contentHash } from '../../../kernel/util/canonical-json';

/** Every character is an adult (BR-1332, brief 4). A rule of the platform, not a setting. */
export const ADULT_AGE = 18;

export interface PictureFacts {
  id: string;
  kind: ReferenceKind;
  isPrimary: boolean;
  sortOrder: number;
  createdAt: Date;
  rejectedAt: Date | null;
  identityVersionId: string | null;
}

/** Order of the kinds in the contract: faces first, then the body, then the rest. */
const KINDS = Object.values(ReferenceKind);

const inOrder = (a: PictureFacts, b: PictureFacts): number =>
  a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1);

/**
 * Which flags change so that each kind has exactly one main picture while it has a picture at all. `wanted` becomes the
 * main one of its kind; `unwanted` gives the place to another one, and keeps it when it is the only picture.
 */
export function settleMain(
  pictures: readonly PictureFacts[],
  { wanted, unwanted }: { wanted?: string; unwanted?: string } = {},
): { on: string[]; off: string[] } {
  const on: string[] = [];
  const off: string[] = [];
  for (const kind of new Set(pictures.map((picture) => picture.kind))) {
    const own = pictures.filter((picture) => picture.kind === kind);
    const live = own.filter(({ rejectedAt }) => rejectedAt === null).sort(inOrder);
    const main =
      live.find(({ id }) => id === wanted) ??
      live.find(({ id, isPrimary }) => isPrimary && id !== unwanted) ??
      live.find(({ id }) => id !== unwanted) ??
      live[0];
    if (main && !main.isPrimary) on.push(main.id);
    off.push(...own.filter(({ id, isPrimary }) => isPrimary && id !== main?.id).map(({ id }) => id));
  }
  return { on, off };
}

/**
 * The main picture of each kind, faces first. A locked look shows its own frozen set (UR-03); everything else shows the
 * pictures of the character.
 */
export function mainPictures<T extends PictureFacts>(
  pictures: readonly T[],
  lockedVersionId: string | null,
): T[] {
  const live = pictures.filter(({ rejectedAt }) => rejectedAt === null);
  const frozen = live.filter(
    ({ identityVersionId }) => identityVersionId !== null && identityVersionId === lockedVersionId,
  );
  const used = frozen.length > 0 ? frozen : live;
  return KINDS.filter((kind) => kind !== 'VOICE_SAMPLE')
    .map((kind) => {
      const own = used.filter((picture) => picture.kind === kind).sort(inOrder);
      return own.find(({ isPrimary }) => isPrimary) ?? own[0];
    })
    .filter((picture) => picture !== undefined);
}

export interface CharacterTexts {
  name: string;
  role: string;
  description: string | null;
  personality: string | null;
  history: string | null;
}

/** What an approval of the character (gate G2) binds to: another word gives another hash (BR-1003). */
export const characterHash = ({ name, role, description, personality, history }: CharacterTexts): string =>
  contentHash({ name, role, description, personality, history });
