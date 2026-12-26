/** The API of the actors of a series: one domain, so the bundle does not pull the whole route table. */
import type { CharacterReference, CharacterSummary } from '@platform/contracts';
import { charactersRoutes } from '@platform/contracts/dist/routes/characters.routes';
import { apiFor } from '@/lib/api/client';

export const actorsApi = apiFor({ characters: charactersRoutes }).characters;

/** An actor with the main picture of each kind: enough for a card, the picker and a prompt. */
export type Actor = CharacterSummary;

/** Not under `video-studio`: a finished take must not load every portrait again. */
export const actorKeys = {
  all: ['studio-actors'] as const,
  list: (projectId: string) => ['studio-actors', 'list', projectId] as const,
  pictures: (actorId: string) => ['studio-actors', 'pictures', actorId] as const,
  takes: (projectId: string) => ['studio-actors', 'takes', projectId] as const,
  drawn: (actorId: string) => ['studio-actors', 'drawn', actorId] as const,
};

interface PageOf<T> {
  items: T[];
  nextCursor: string | null;
}

async function everyPage<T>(read: (cursor: string | undefined) => Promise<PageOf<T>>): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await read(cursor);
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return items;
}

/** In the order in which they were made: the main heroes come first. */
export const readActors = (projectId: string, signal?: AbortSignal): Promise<Actor[]> =>
  everyPage((cursor) =>
    actorsApi.listCharacters(
      { params: { projectId }, query: { sort: 'createdAt', limit: 100, ...(cursor ? { cursor } : {}) } },
      { signal },
    ),
  );

export const readPictures = (characterId: string, signal?: AbortSignal): Promise<CharacterReference[]> =>
  everyPage((cursor) =>
    actorsApi.listReferences(
      { params: { characterId }, query: { limit: 100, ...(cursor ? { cursor } : {}) } },
      { signal },
    ),
  );
