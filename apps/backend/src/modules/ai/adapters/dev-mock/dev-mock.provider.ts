import { AppConfig } from '../../../../config/app-config.service';
import { MediaTools } from '../../../media/ffmpeg/media-tools';
import { provideAiAdapter } from '../../ai.tokens';
import { DevMockAdapter } from './dev-mock.adapter';

/** Registered under AI_ADAPTERS only when ENABLE_DEV_MOCK_PROVIDERS is on and this is not production. */
export const DevMockAdapterProvider = provideAiAdapter('dev-mock', {
  inject: [AppConfig, MediaTools],
  useFactory: (config: AppConfig, tools: MediaTools) =>
    config.devMocksEnabled ? new DevMockAdapter(tools) : null,
});
