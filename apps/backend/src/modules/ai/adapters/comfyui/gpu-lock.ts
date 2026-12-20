/**
 * The lab GPU lock (spec 9.6), in the format of production/dastovia_production/adapters/gpu_lock.py so the production
 * runner, the lab tools and this backend all respect each other:
 *
 *   GPU in use by: <name> pid=<pid> host=<host> lock=<uuid>, started YYYY-MM-DD HH:MM.
 *
 * Rules: the file is created exclusively (O_EXCL, flag 'wx'); a lock held by anyone else is never stolen, never deleted
 * and never rewritten; we delete only the file we created, and only while it still names us. A lock whose owner is our
 * name on this host with a dead pid is reported as stale, and is still left for a person to remove
 * (`python production/dp.py gpu-unlock --stale`).
 *
 * Only used when `COMFYUI_GPU_LOCK_PATH` is set and COMFYUI_URL points at this machine.
 */
import { randomUUID } from 'node:crypto';
import { open, readFile, unlink } from 'node:fs/promises';
import { hostname } from 'node:os';

export const GPU_LOCK_NAME = 'dastovia-backend';
/** Set by the production runner while it holds the lock; a lock with exactly this owner is inherited, never released. */
export const GPU_LOCK_OWNER_ENV = 'DASTOVIA_GPU_LOCK_OWNER';

const OWNER_RE = /GPU in use by:\s*(.+?)(?:,\s*started\b|\.?\s*$)/im;
const PID_RE = /\bpid=(\d+)\b/;
const HOST_RE = /\bhost=(\S+)/;

export class GpuBusyError extends Error {
  constructor(
    readonly owner: string,
    readonly stale: boolean,
  ) {
    super(
      stale
        ? `GPU lock held by ${owner} (its process is gone; not stealing it)`
        : `GPU lock held by ${owner}`,
    );
    this.name = 'GpuBusyError';
  }
}

export function parseOwner(text: string): string | null {
  const m = OWNER_RE.exec(text);
  if (m?.[1]) return m[1].trim();
  const first = text.trim().split(/\r?\n/)[0]?.trim();
  return first || (text.trim() ? 'unknown owner' : null);
}

export function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Our kind of owner string (`<name> pid=.. host=..`) on this host whose process is gone. */
export function isStaleOwner(owner: string, name = GPU_LOCK_NAME, host = hostname()): boolean {
  if (!owner.startsWith(`${name} `)) return false;
  const pid = PID_RE.exec(owner)?.[1];
  const h = HOST_RE.exec(owner)?.[1];
  if (!pid || h !== host) return false;
  return !isPidAlive(Number(pid));
}

export interface GpuLockOptions {
  path: string;
  name?: string;
  now?: () => Date;
  /** Owner of a lock held by the process that started us (env DASTOVIA_GPU_LOCK_OWNER). */
  inheritedOwner?: string | null;
}

export class GpuLock {
  readonly path: string;
  readonly owner: string;
  private created = false;
  private inherited = false;
  private readonly now: () => Date;
  private readonly inheritedOwner: string | null;

  constructor(opts: GpuLockOptions) {
    this.path = opts.path;
    this.owner = `${opts.name ?? GPU_LOCK_NAME} pid=${process.pid} host=${hostname()} lock=${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    this.now = opts.now ?? (() => new Date());
    this.inheritedOwner = opts.inheritedOwner ?? process.env[GPU_LOCK_OWNER_ENV] ?? null;
  }

  get held(): boolean {
    return this.created || this.inherited;
  }

  /** The owner named in the lock file, or null when there is no lock. */
  async heldBy(): Promise<string | null> {
    try {
      return parseOwner(await readFile(this.path, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  /** Takes the lock or throws GpuBusyError. Re-entrant: a second acquire while we hold it is a no-op. */
  async acquire(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      const owner = await this.heldBy();
      if (owner === null) {
        if (await this.tryCreate()) return;
        continue; // someone created it between the read and the create
      }
      if (owner === this.owner) {
        this.created = true;
        return;
      }
      if (this.inheritedOwner && owner === this.inheritedOwner) {
        this.inherited = true;
        return;
      }
      throw new GpuBusyError(owner, isStaleOwner(owner));
    }
    const owner = (await this.heldBy()) ?? 'unknown owner';
    throw new GpuBusyError(owner, false);
  }

  /** Deletes the file only if we created it and it still names us. An inherited lock is never released. */
  async release(): Promise<void> {
    const mine = this.created && (await this.heldBy()) === this.owner;
    this.created = false;
    this.inherited = false;
    if (!mine) return;
    try {
      await unlink(this.path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  private async tryCreate(): Promise<boolean> {
    let handle;
    try {
      handle = await open(this.path, 'wx');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw error;
    }
    try {
      const d = this.now();
      const pad = (n: number) => String(n).padStart(2, '0');
      const started = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
      await handle.writeFile(
        `GPU in use by: ${this.owner}, started ${started}.\n` +
          'ComfyUI is in use by the DASTOVIA backend while this file exists. ' +
          'Written by dastovia-backend; queue behind it or ask; do not stop ComfyUI.\n',
        'utf8',
      );
    } finally {
      await handle.close();
    }
    this.created = true;
    return true;
  }
}

/** The lock applies only to a ComfyUI on this machine. */
export function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}
