import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import type { AiTaskType } from '@prisma/client';
import { AppConfig } from '../../config/app-config.service';
import { Clock } from '../../kernel/clock/clock';
import type { AdapterConfigured, AiAdapter } from './adapters/adapter.types';
import { isAiAdapterToken } from './ai.tokens';

/** `configured()` may ask a local server, so its answer is kept for a short while. */
const CONFIGURED_TTL_MS = 30_000;

/**
 * The adapters of this build, collected from every provider registered under `AI_ADAPTERS:<key>`. An adapter that is
 * not here cannot be called, whatever the database says («нет адаптера»).
 */
@Injectable()
export class AiAdapterRegistry implements OnApplicationBootstrap {
  private readonly logger = new Logger('AiAdapters');
  private readonly adapters = new Map<string, AiAdapter>();
  private readonly configuredCache = new Map<string, { at: number; value: AdapterConfigured }>();

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
  ) {}

  onApplicationBootstrap(): void {
    for (const wrapper of this.discovery.getProviders()) {
      if (!isAiAdapterToken(wrapper.token)) continue;
      const adapter = wrapper.instance as AiAdapter | null | undefined;
      if (!adapter) continue;
      this.register(adapter);
    }
  }

  /** For tests that bring their own fake. */
  register(adapter: AiAdapter): void {
    if (adapter.key === 'dev-mock' && !this.config.devMocksEnabled) {
      this.logger.warn(
        'The dev-mock adapter is refused: ENABLE_DEV_MOCK_PROVIDERS is off or this is production',
      );
      return;
    }
    if (this.adapters.has(adapter.key) && this.adapters.get(adapter.key) !== adapter) {
      throw new Error(`AI adapter ${adapter.key} is registered twice`);
    }
    this.adapters.set(adapter.key, adapter);
    this.configuredCache.clear();
  }

  get(key: string): AiAdapter | null {
    return this.adapters.get(key) ?? null;
  }

  /** The adapter that can run this task for a provider, or null. With a model key: that can run this model. */
  forTask(key: string, taskType: AiTaskType, modelKey?: string): AiAdapter | null {
    const adapter = this.get(key);
    if (!adapter || !adapter.taskTypes.includes(taskType)) return null;
    if (modelKey !== undefined && adapter.runsModel && !adapter.runsModel(modelKey)) return null;
    return adapter;
  }

  list(): AiAdapter[] {
    return [...this.adapters.values()];
  }

  async configured(key: string, modelKey?: string): Promise<AdapterConfigured> {
    const adapter = this.get(key);
    if (!adapter) return { ok: false, reason: 'no adapter' };
    const now = this.clock.now().getTime();
    const cacheKey = `${key}|${modelKey ?? ''}`;
    const cached = this.configuredCache.get(cacheKey);
    if (cached && now - cached.at < CONFIGURED_TTL_MS) return cached.value;
    let value: AdapterConfigured;
    try {
      value = await adapter.configured(modelKey);
    } catch (error) {
      value = { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }
    this.configuredCache.set(cacheKey, { at: now, value });
    return value;
  }

  forget(): void {
    this.configuredCache.clear();
  }
}
