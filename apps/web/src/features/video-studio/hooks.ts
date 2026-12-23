'use client';

/** Data hooks of the video-studio kit. Every read goes through our API; ComfyUI is never called from the browser. */
import type { AiModel, AiTaskType } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useSession } from '@/lib/session/provider';
import { api, keys } from './api';
import { gpuStateOf, modelView, type AiProviderTest, type GpuState } from './logic';

/** The model options of a task: eligibility and reasons (`ai.listModelOptions`). Shared with the composer's cache. */
export function useModelOptions(taskType: AiTaskType, projectId?: string, enabled = true) {
  return useQuery({
    queryKey: keys.modelOptions(taskType, projectId),
    queryFn: ({ signal }) =>
      api.ai.listModelOptions({ query: { taskType, ...(projectId ? { projectId } : {}) } }, { signal }),
    enabled,
    staleTime: 30_000,
  });
}

/** Registry rows with prices and licence (`ai.listModels`), only for people who may read the registry. */
function useRegistry(taskType: AiTaskType, enabled: boolean) {
  return useQuery({
    queryKey: keys.models(taskType),
    queryFn: ({ signal }) => api.ai.listModels({ query: { taskType, limit: 100 } }, { signal }),
    enabled,
    staleTime: 60_000,
  });
}

export function useModelViews(taskType: AiTaskType, projectId?: string) {
  const { can } = useSession();
  const mayStart = can(['studio.generate', 'brand.production.manage', 'marketing.campaign.edit']);
  const mayReadRegistry = can('ai.registry.read');
  const options = useModelOptions(taskType, projectId, mayStart);
  const registry = useRegistry(taskType, mayReadRegistry);
  const views = useMemo(() => {
    const rows = new Map<string, AiModel>((registry.data?.items ?? []).map((model) => [model.id, model]));
    const fromOptions = (options.data?.items ?? []).map((option) =>
      modelView(option, rows.get(option.modelId) ?? null),
    );
    const seen = new Set(fromOptions.map((view) => view.modelId));
    const onlyRegistry = [...rows.values()]
      .filter((model) => !seen.has(model.id))
      .map((model) => modelView(null, model));
    return [...fromOptions, ...onlyRegistry];
  }, [options.data, registry.data]);
  const loading = (mayStart && options.isPending) || (mayReadRegistry && !mayStart && registry.isPending);
  const error = (mayStart ? options.error : null) ?? (mayStart ? null : registry.error);
  return {
    views,
    routingMode: options.data?.routingMode ?? null,
    loading,
    error,
    refetch: () => {
      void options.refetch();
      void registry.refetch();
    },
  };
}

/** The local provider (adapter `comfyui`), for people who may read the registry. */
export function useLocalProvider() {
  const { can } = useSession();
  const providers = useQuery({
    queryKey: keys.providers(),
    queryFn: ({ signal }) => api.ai.listProviders({ query: { limit: 100 } }, { signal }),
    enabled: can('ai.registry.read'),
    staleTime: 60_000,
  });
  const items = providers.data?.items ?? [];
  return {
    providers: items,
    local: items.find((provider) => provider.adapterKey === 'comfyui') ?? null,
    query: providers,
  };
}

/**
 * The free connection test of the local provider, cached 30 s (spec 5). Only people with `ai.registry.edit` may run it;
 * for everybody else the state comes from the model options: a local model that the runtime cannot serve means ComfyUI
 * is down.
 */
export function useGpuStatus(): {
  state: GpuState;
  test: AiProviderTest | null;
  checking: boolean;
  /** Runs the test now. Undefined when the person may not run it. */
  recheck: (() => void) | undefined;
} {
  const { can } = useSession();
  const { local } = useLocalProvider();
  const mayTest = can('ai.registry.edit') && local !== null;
  const test = useQuery({
    queryKey: keys.providerTest(local?.id ?? ''),
    queryFn: ({ signal }) =>
      api.ai.testProvider({ params: { providerId: local!.id }, body: {} }, { signal, timeoutMs: 300_000 }),
    enabled: mayTest,
    // Without an address on the server the answer stays the same until somebody sets one and presses the button.
    staleTime: ({ state }) => (gpuStateOf(state.data) === 'unconfigured' ? Infinity : 30_000),
    // Re-test while mounted, so the chip and the Generate button follow ComfyUI starting or stopping.
    refetchInterval: ({ state }) => (gpuStateOf(state.data) === 'unconfigured' ? false : 30_000),
    refetchOnWindowFocus: false,
    retry: false,
  });
  const options = useModelViews('VIDEO_GENERATION');
  if (mayTest) {
    return {
      state: test.isPending ? 'unknown' : gpuStateOf(test.data ?? null),
      test: test.data ?? null,
      checking: test.isFetching,
      recheck: () => void test.refetch(),
    };
  }
  const localViews = options.views.filter((view) => view.local);
  const state: GpuState =
    options.loading || localViews.length === 0
      ? 'unknown'
      : localViews.some((view) => view.available)
        ? 'ready'
        : localViews.some((view) => view.runtimeDown)
          ? 'down'
          : 'missingFiles';
  return { state, test: null, checking: options.loading, recheck: undefined };
}
