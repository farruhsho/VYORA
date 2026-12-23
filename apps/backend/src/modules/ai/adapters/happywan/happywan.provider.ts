/** The two sellers of HappyWan as Nest providers (`AI_ADAPTERS:fal-ai`, `AI_ADAPTERS:alibaba`). */
import { SafeHttpClient } from '../../../../kernel/http-client/safe-http.client';
import { IntegrationVault } from '../../../../kernel/integrations/integration-vault';
import { MediaTools } from '../../../media/ffmpeg/media-tools';
import { provideAiAdapter } from '../../ai.tokens';
import { ALIBABA_ADAPTER_KEY, AlibabaAdapter } from './alibaba.adapter';
import { FAL_ADAPTER_KEY, FalAdapter } from './fal.adapter';

export const FalAdapterProvider = provideAiAdapter(FAL_ADAPTER_KEY, {
  inject: [IntegrationVault, SafeHttpClient, MediaTools],
  useFactory: (vault: IntegrationVault, http: SafeHttpClient, tools: MediaTools) =>
    new FalAdapter({ vault, http, tools }),
});

export const AlibabaAdapterProvider = provideAiAdapter(ALIBABA_ADAPTER_KEY, {
  inject: [IntegrationVault, SafeHttpClient, MediaTools],
  useFactory: (vault: IntegrationVault, http: SafeHttpClient, tools: MediaTools) =>
    new AlibabaAdapter({ vault, http, tools }),
});
