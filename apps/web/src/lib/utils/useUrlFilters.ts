'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useTransition } from 'react';

/**
 * Filters of a list live in the address, so a filtered view can be shared and survives a reload. An empty value removes
 * the parameter.
 */
export function useUrlFilters<Name extends string>(
  names: readonly Name[],
): {
  values: Record<Name, string>;
  set: (changes: Partial<Record<Name, string>>) => void;
  /** The list for the new filters is on its way. */
  pending: boolean;
} {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const values = Object.fromEntries(names.map((name) => [name, params.get(name) ?? ''])) as Record<
    Name,
    string
  >;
  const set = useCallback(
    (changes: Partial<Record<Name, string>>) => {
      const next = new URLSearchParams(params);
      for (const [name, value] of Object.entries<string | undefined>(changes)) {
        if (value) next.set(name, value);
        else next.delete(name);
      }
      const query = next.toString();
      startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }));
    },
    [params, pathname, router],
  );
  return { values, set, pending };
}
