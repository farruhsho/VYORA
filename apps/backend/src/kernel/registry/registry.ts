import type { OnApplicationBootstrap } from '@nestjs/common';

/**
 * In-memory list that a lower module declares and higher modules fill in `onModuleInit` (ARCHITECTURE section 4.10).
 * It is sealed when the application has started, so behaviour cannot change at runtime.
 */
export class Registry<T> implements OnApplicationBootstrap {
  private readonly items = new Map<string, T>();
  private sealed = false;

  constructor(private readonly name: string) {}

  register(key: string, item: T): void {
    if (this.sealed) throw new Error(`${this.name} is sealed: register "${key}" in onModuleInit`);
    if (this.items.has(key)) throw new Error(`${this.name} already has "${key}"`);
    this.items.set(key, item);
  }

  get(key: string): T | undefined {
    return this.items.get(key);
  }

  keys(): string[] {
    return [...this.items.keys()];
  }

  values(): T[] {
    return [...this.items.values()];
  }

  onApplicationBootstrap(): void {
    this.sealed = true;
  }
}
