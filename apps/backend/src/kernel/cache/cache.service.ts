import { Injectable } from '@nestjs/common';
import { Clock } from '../clock/clock';

/**
 * Short-lived copies of rows (ARCHITECTURE section 4.6). With the memory driver `invalidateTag` reaches only this
 * process, so the TTL is the real bound of staleness. Never cached: balances, unlocks, grants, entitlements, budgets,
 * approvals, and permissions on staff routes.
 */
export abstract class CacheService {
  abstract get<T>(key: string): Promise<T | undefined>;
  abstract set<T>(key: string, value: T, ttlSeconds: number, tags?: readonly string[]): Promise<void>;
  /** Single flight: parallel misses of one key run `load` once. */
  abstract wrap<T>(
    key: string,
    ttlSeconds: number,
    load: () => Promise<T>,
    tags?: readonly string[],
  ): Promise<T>;
  abstract delete(key: string): Promise<void>;
  abstract invalidateTag(tag: string): Promise<void>;
}

interface Entry {
  value: unknown;
  expiresAt: number;
  tags: readonly string[];
}

@Injectable()
export class MemoryCache extends CacheService {
  private static readonly MAX_ENTRIES = 50_000;
  private readonly entries = new Map<string, Entry>();
  private readonly keysByTag = new Map<string, Set<string>>();
  private readonly loading = new Map<string, { promise: Promise<unknown>; tags: readonly string[] }>();

  constructor(private readonly clock: Clock) {
    super();
  }

  async get<T>(key: string): Promise<T | undefined> {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.clock.now().getTime()) {
      this.remove(key);
      return undefined;
    }
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number, tags: readonly string[] = []): Promise<void> {
    this.remove(key);
    // Insertion order is the age of the entry: the oldest one goes first when the cache is full.
    if (this.entries.size >= MemoryCache.MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.remove(oldest);
    }
    this.entries.set(key, { value, expiresAt: this.clock.now().getTime() + ttlSeconds * 1000, tags });
    for (const tag of tags) {
      const keys = this.keysByTag.get(tag) ?? new Set();
      keys.add(key);
      this.keysByTag.set(tag, keys);
    }
  }

  async wrap<T>(
    key: string,
    ttlSeconds: number,
    load: () => Promise<T>,
    tags: readonly string[] = [],
  ): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== undefined) return cached;
    const running = this.loading.get(key);
    if (running) return running.promise as Promise<T>;
    const promise: Promise<T> = load()
      .then(async (value) => {
        // An invalidation while loading drops the flight, so an old value is not stored after it.
        if (this.loading.get(key)?.promise === promise) await this.set(key, value, ttlSeconds, tags);
        return value;
      })
      .finally(() => {
        if (this.loading.get(key)?.promise === promise) this.loading.delete(key);
      });
    this.loading.set(key, { promise, tags });
    return promise;
  }

  async delete(key: string): Promise<void> {
    this.loading.delete(key);
    this.remove(key);
  }

  async invalidateTag(tag: string): Promise<void> {
    for (const key of this.keysByTag.get(tag) ?? []) this.remove(key);
    for (const [key, { tags }] of this.loading) {
      if (tags.includes(tag)) this.loading.delete(key);
    }
  }

  private remove(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    for (const tag of entry.tags) {
      const keys = this.keysByTag.get(tag);
      keys?.delete(key);
      if (keys?.size === 0) this.keysByTag.delete(tag);
    }
  }
}
