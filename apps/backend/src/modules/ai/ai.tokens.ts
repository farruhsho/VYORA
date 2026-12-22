import type { FactoryProvider, InjectionToken } from '@nestjs/common';
import type { AiAdapter } from './adapters/adapter.types';

/**
 * The multi-provider token of the AI adapters. Nest has no `multi: true`, so every adapter registers its own provider
 * under `aiAdapterToken(key)` and `AiAdapterRegistry` collects every provider whose token starts with `AI_ADAPTERS:`.
 *
 * ```ts
 * export const ComfyUiAdapterProvider = provideAiAdapter('comfyui', {
 *   inject: [AppConfig],
 *   useFactory: (config: AppConfig) => new ComfyUiAdapter(config),
 * });
 * ```
 * A factory may return null: the adapter is then absent («нет адаптера»).
 */
export const AI_ADAPTERS = 'AI_ADAPTERS';

export const aiAdapterToken = (key: string): string => `${AI_ADAPTERS}:${key}`;

export const isAiAdapterToken = (token: InjectionToken): token is string =>
  typeof token === 'string' && token.startsWith(`${AI_ADAPTERS}:`);

export function provideAiAdapter(
  key: string,
  provider: Pick<FactoryProvider<AiAdapter | null>, 'useFactory' | 'inject'>,
): FactoryProvider<AiAdapter | null> {
  return { provide: aiAdapterToken(key), useFactory: provider.useFactory, inject: provider.inject ?? [] };
}
