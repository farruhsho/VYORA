/**
 * The sandbox («Песочница») of the generator at /studio/generate is an ordinary ProductionProject with
 * `publishable = false`, one per person. The contract has no project kind and no slug, so the project is found by its
 * reserved title `sandbox-<userId>` (see README.md).
 */
export const SANDBOX_PREFIX = 'sandbox-';
const PREFIX = SANDBOX_PREFIX;
const RESERVED = /^sandbox-/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The reserved title of the sandbox of this person. */
export const sandboxTitle = (userId: string): string => `${PREFIX}${userId.toLowerCase()}`;

/** True for every title that uses the reserved prefix, whoever it names. */
export const isReservedTitle = (title: string): boolean => RESERVED.test(title.trim());

/** The person whose sandbox this title names, or null when it is not a valid sandbox title. */
export function sandboxOwnerOf(title: string): string | null {
  const trimmed = title.trim();
  if (!RESERVED.test(trimmed)) return null;
  const id = trimmed.slice(PREFIX.length);
  return UUID.test(id) ? id.toLowerCase() : null;
}

/** A sandbox project: the reserved title and never publishable. */
export const isSandbox = (project: { title: string; publishable: boolean; ownerId: string }): boolean =>
  !project.publishable && sandboxOwnerOf(project.title) === project.ownerId.toLowerCase();
