/**
 * The Nest provider of the ComfyUI adapter, under `AI_ADAPTERS:comfyui` (ai.tokens.ts). The orchestrator adds
 * `ComfyUiAdapterProvider` to AiModule's providers.
 *
 * The adapter is always registered: without COMFYUI_URL its `configured()` answers «set COMFYUI_URL», so the registry
 * shows the local models as awaiting configuration instead of «нет адаптера». ComfyUI is never started from here.
 */
import { AppConfig } from '../../../../config/app-config.service';
import type { AiAdapter } from '../adapter.types';
import { provideAiAdapter } from '../../ai.tokens';
import { COMFYUI_ADAPTER_KEY, ComfyUiAdapter } from './comfyui.adapter';

/** Reads an optional string setting; COMFYUI_GPU_LOCK_PATH is not in the env schema yet, so it falls back to process.env. */
function optionalSetting(config: AppConfig, name: string): string | null {
  const read = config.get as unknown as (key: string) => unknown;
  const value = read.call(config, name) ?? process.env[name];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function createComfyUiAdapter(config: AppConfig): AiAdapter {
  return new ComfyUiAdapter({
    baseUrl: optionalSetting(config, 'COMFYUI_URL'),
    gpuLockPath: optionalSetting(config, 'COMFYUI_GPU_LOCK_PATH'),
  });
}

export const ComfyUiAdapterProvider = provideAiAdapter(COMFYUI_ADAPTER_KEY, {
  inject: [AppConfig],
  useFactory: (config: AppConfig) => createComfyUiAdapter(config),
});
