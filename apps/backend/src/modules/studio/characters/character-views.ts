import type { Character, CharacterReference, CharacterSummary } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { iso } from '../../../kernel/util/time';
import { PrismaService } from '../../../prisma/prisma.service';
import { StoryViews } from '../story/story-views';
import { mainPictures } from './character-rules';

export const REFERENCE_INCLUDE = {
  asset: true,
  generationResult: { select: { jobId: true } },
} satisfies Prisma.CharacterReferenceInclude;

type ReferenceRow = Prisma.CharacterReferenceGetPayload<{ include: typeof REFERENCE_INCLUDE }>;

export const CHARACTER_INCLUDE = {
  references: { include: REFERENCE_INCLUDE },
  identityVersions: {
    select: { id: true, version: true, state: true, ageYears: true },
    orderBy: { version: 'desc' },
  },
  scenes: { select: { scene: { select: { episodeId: true } } } },
  project: { select: { originalLanguageCode: true } },
} satisfies Prisma.CharacterInclude;

export type CharacterRow = Prisma.CharacterGetPayload<{ include: typeof CHARACTER_INCLUDE }>;

/** Turns rows of the character tables into contract shapes, with signed small pictures. */
@Injectable()
export class CharacterViews {
  constructor(
    private readonly prisma: PrismaService,
    private readonly story: StoryViews,
  ) {}

  async reference(row: ReferenceRow): Promise<CharacterReference> {
    return {
      id: row.id,
      characterId: row.characterId,
      identityVersionId: row.identityVersionId,
      outfitId: row.outfitId,
      kind: row.kind,
      label: row.label,
      sortOrder: row.sortOrder,
      isPrimary: row.isPrimary,
      source: row.generationResultId === null ? 'UPLOADED' : 'GENERATED',
      generationJobId: row.generationResult?.jobId ?? null,
      rejectedAt: row.rejectedAt ? iso(row.rejectedAt) : null,
      asset: await this.story.asset(row.asset),
      createdAt: iso(row.createdAt),
    };
  }

  async summary(row: CharacterRow): Promise<CharacterSummary> {
    const locked = row.identityVersions.find(({ state }) => state === 'LOCKED') ?? null;
    // A file that was deleted or put aside later can be neither shown nor sent to a model.
    const ready = row.references.filter(({ asset }) => asset.status === 'READY');
    const main = await Promise.all(
      mainPictures(ready, locked?.id ?? null).map((picture) => this.reference(picture)),
    );
    return {
      id: row.id,
      projectId: row.projectId,
      name: row.name,
      slug: row.slug,
      role: row.role,
      status: row.status,
      version: row.version,
      description: row.description,
      portrait: main[0]?.asset ?? null,
      mainReferences: main,
      ageYears: (locked ?? row.identityVersions[0])?.ageYears ?? null,
      lockedIdentity: locked && { versionId: locked.id, version: locked.version },
      // No controller of this build writes voices or consistency checks, so there is nothing to count.
      approvedVoiceLanguages: [],
      neededVoiceLanguages: [row.project.originalLanguageCode],
      episodeCount: new Set(row.scenes.map(({ scene }) => scene.episodeId)).size,
      openConsistencyIssues: 0,
      updatedAt: iso(row.updatedAt),
    };
  }

  async character(characterId: string): Promise<Character> {
    const row = await this.prisma.character.findUniqueOrThrow({
      where: { id: characterId },
      include: CHARACTER_INCLUDE,
    });
    return {
      ...(await this.summary(row)),
      personality: row.personality,
      history: row.history,
      isRealPerson: row.isRealPerson,
      likenessReleaseId: row.likenessReleaseId,
      // No controller of this build writes these three.
      outfits: [],
      voices: [],
      relationships: [],
      createdAt: iso(row.createdAt),
    };
  }
}
