'use client';

import { queryOptions, useQuery } from '@tanstack/react-query';
import { actorKeys, readActors, type Actor } from './api';

const NONE: readonly Actor[] = [];

/**
 * The actors of a series, in the order in which they were made. The signed links of their pictures live for an hour, so a
 * list older than five minutes is read again when somebody comes back to it.
 */
export const actorsQuery = (projectId: string) =>
  queryOptions({
    queryKey: actorKeys.list(projectId),
    queryFn: ({ signal }) => readActors(projectId, signal),
    staleTime: 5 * 60_000,
  });

export function useActors(projectId: string) {
  const { data, isPending, error, refetch } = useQuery({
    ...actorsQuery(projectId),
    enabled: Boolean(projectId),
  });
  return { actors: data ?? NONE, data, isPending, error, refetch };
}

/** The chosen actors in the order of the choice. An actor that was deleted meanwhile is left out. */
export const pickActors = (actors: readonly Actor[], selected: readonly string[]): Actor[] =>
  selected.flatMap((id) => actors.find((actor) => actor.id === id) ?? []);
