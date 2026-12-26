'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';

/** One value of the address, for example `?shot=`: a link opens something, and opening it puts it into the address. */
export function useUrlParam(name: string): [string | null, (value: string | null) => void] {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const fromUrl = params.get(name);
  const [value, setValue] = useState<string | null>(fromUrl);
  const [seenUrl, setSeenUrl] = useState(fromUrl);
  if (fromUrl !== seenUrl) {
    setSeenUrl(fromUrl);
    setValue(fromUrl);
  }
  const set = (next: string | null) => {
    setValue(next);
    const query = new URLSearchParams(params);
    if (next) query.set(name, next);
    else query.delete(name);
    const text = query.toString();
    router.replace(text ? `${pathname}?${text}` : pathname, { scroll: false });
  };
  return [value, set];
}
