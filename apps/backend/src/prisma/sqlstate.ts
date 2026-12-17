import { Prisma } from '@prisma/client';

/** Error codes of PostgreSQL and of our triggers (DATABASE.md section 3.5). */
export const SQLSTATE = {
  IMMUTABLE_ROW: 'VY001',
  LEDGER_BROKEN: 'VY002',
  WALLET_MISMATCH: 'VY003',
  SEQUENCE_LOCKED: 'VY004',
  TRUNCATE_BLOCKED: 'VY005',
  FORBIDDEN_TRANSITION: 'VY006',
  UNIQUE: '23505',
  FOREIGN_KEY: '23503',
  CHECK: '23514',
  SERIALIZATION: '40001',
  DEADLOCK: '40P01',
  LOCK_NOT_AVAILABLE: '55P03',
  STATEMENT_TIMEOUT: '57014',
} as const;

const PRISMA_TO_SQLSTATE: Readonly<Record<string, string>> = {
  P2002: SQLSTATE.UNIQUE,
  P2003: SQLSTATE.FOREIGN_KEY,
  P2004: SQLSTATE.CHECK,
  P2034: SQLSTATE.SERIALIZATION,
};

/**
 * SQLSTATE behind a Prisma error, or null. Prisma reports known violations with its own codes, raw queries with the
 * database code in `meta`, and everything else (our VYxxx triggers) only inside the message of an unknown error.
 */
export function sqlStateOf(error: unknown): string | null {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const known = PRISMA_TO_SQLSTATE[error.code];
    if (known) return known;
    const meta = error.meta as { code?: unknown } | undefined;
    if (typeof meta?.code === 'string') return meta.code;
    return codeInMessage(error.message);
  }
  if (error instanceof Prisma.PrismaClientUnknownRequestError) return codeInMessage(error.message);
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) && !/^P\d{4}$/.test(code) ? code : null;
}

function codeInMessage(message: string): string | null {
  const match = /(?:code: "|Code: `|SQLSTATE[ :]+)([0-9A-Z]{5})/.exec(message);
  return match?.[1] ?? null;
}

export const isRetryable = (error: unknown): boolean => {
  const state = sqlStateOf(error);
  return state === SQLSTATE.SERIALIZATION || state === SQLSTATE.DEADLOCK;
};

/** True for a unique violation, optionally of one index or column set. */
export function isUniqueViolation(error: unknown, fragment?: string): boolean {
  if (sqlStateOf(error) !== SQLSTATE.UNIQUE) return false;
  if (fragment === undefined) return true;
  const target = (error as { meta?: { target?: unknown } }).meta?.target;
  const text = Array.isArray(target) ? target.join(',') : String(target ?? '');
  return text.includes(fragment) || String((error as Error).message).includes(fragment);
}
