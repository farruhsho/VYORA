/** Fixtures of the actors tests. No page imports this file. */
import type { Character, CharacterReference, ReferenceKind } from '@platform/contracts';
import { PROJECT_ID, picture } from '@/features/video-studio/testing';
import type { Actor } from './api';

const NOW = '2026-12-23T10:00:00.000Z';
export const LENA_ID = '0192f0c1-0000-7000-8000-000000000b01';
export const AREN_ID = '0192f0c1-0000-7000-8000-000000000b02';
export const uuid = (n: number) => `0192f0c1-0000-7000-8000-${String(n).padStart(12, '0')}`;

export const reference = (
  n: number,
  kind: ReferenceKind,
  change: Partial<CharacterReference> = {},
): CharacterReference =>
  ({
    id: uuid(7000 + n),
    characterId: LENA_ID,
    identityVersionId: null,
    outfitId: null,
    kind,
    label: null,
    sortOrder: n,
    isPrimary: true,
    source: 'UPLOADED',
    generationJobId: null,
    rejectedAt: null,
    asset: { ...picture('READY'), id: uuid(8000 + n), thumbnailUrl: `https://media.example.test/${n}.webp` },
    createdAt: NOW,
    ...change,
  }) as CharacterReference;

export const actor = (change: Partial<Actor> = {}): Actor => {
  const mainReferences = change.mainReferences ?? [reference(1, 'FACE_FRONT'), reference(2, 'FULL_BODY')];
  return {
    id: LENA_ID,
    projectId: PROJECT_ID,
    name: 'Лена',
    slug: 'lena-000001',
    role: 'LEAD',
    status: 'DRAFT',
    version: 1,
    description: '28 лет, тонкое лицо, длинные тёмные волосы',
    portrait: mainReferences[0]?.asset ?? null,
    ageYears: 28,
    lockedIdentity: null,
    approvedVoiceLanguages: [],
    neededVoiceLanguages: ['ru'],
    episodeCount: 0,
    openConsistencyIssues: 0,
    updatedAt: NOW,
    ...change,
    mainReferences,
  };
};

/** The answer of the routes that give one actor. */
export const fullActor = (change: Partial<Actor> = {}): Character => ({
  ...actor(change),
  personality: null,
  history: null,
  isRealPerson: false,
  likenessReleaseId: null,
  outfits: [],
  voices: [],
  relationships: [],
  createdAt: NOW,
});
