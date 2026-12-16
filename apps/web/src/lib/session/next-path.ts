import { InternalPathSchema } from '@platform/contracts/dist/common';

/** A `next` parameter from the URL. Anything that could leave our origin becomes the fallback. */
export function safeNext(value: string | string[] | undefined | null, fallback: string): string {
  const parsed = InternalPathSchema.safeParse(value);
  return parsed.success ? parsed.data : fallback;
}
