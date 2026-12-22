import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PortsService, USER_DIRECTORY, type UserDirectoryPort } from '../../kernel/ports/ports';

export interface PersonRef {
  id: string;
  displayName: string;
}

/**
 * A short label of a network for the security center. The stored address hash never leaves the server: the label is
 * equal for the same source and says nothing outside the center (contract `*Ref`).
 */
export const networkRefOf = (ipHash: string | null): string | null =>
  ipHash === null ? null : `N-${createHash('sha256').update(`network:${ipHash}`).digest('hex').slice(0, 8)}`;

/** Keys that could carry contact data, addresses or secrets. Signals should never hold them; this is the second guard. */
const PRIVATE_KEY = /email|phone|address|token|secret|password|hash|cookie|authorization|^ip$|^ip[A-Z_]/;
const isPrivate = (key: string): boolean => PRIVATE_KEY.test(key) || PRIVATE_KEY.test(key.toLowerCase());

/** The signals of an event or flag without anything that names a person or a secret. */
export function cleanSignals(value: Prisma.JsonValue | null): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !isPrivate(key)),
  ) as Record<string, unknown>;
}

const DAY_MS = 86_400_000;
const utcDay = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

/** `from` and `to` of a query as UTC days: `to` includes its whole day. */
export function dayRange(
  column: string,
  from: string | undefined,
  to: string | undefined,
): Record<string, { gte?: Date; lt?: Date }> {
  if (!from && !to) return {};
  return {
    [column]: {
      ...(from ? { gte: utcDay(from) } : {}),
      ...(to ? { lt: new Date(utcDay(to).getTime() + DAY_MS) } : {}),
    },
  };
}

/** Display names of the people a page names, in one call to `users`. */
@Injectable()
export class SecurityPeople {
  constructor(private readonly ports: PortsService) {}

  async of(ids: readonly (string | null | undefined)[]): Promise<(id: string | null) => PersonRef | null> {
    const unique = [...new Set(ids.filter((id): id is string => typeof id === 'string'))];
    const refs =
      unique.length > 0
        ? await this.ports.require<UserDirectoryPort>(USER_DIRECTORY).refs(unique)
        : new Map<string, { displayName: string }>();
    return (id) => {
      if (id === null) return null;
      const ref = refs.get(id);
      // A person who was erased keeps the id in the evidence; the name is gone.
      return { id, displayName: ref?.displayName ?? '—' };
    };
  }
}
