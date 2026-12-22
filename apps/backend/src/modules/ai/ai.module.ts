import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { MediaModule } from '../media/media.module';
import { ComfyUiAdapterProvider } from './adapters/comfyui/comfyui.provider';
import { DevMockAdapterProvider } from './adapters/dev-mock/dev-mock.provider';
import { AlibabaAdapterProvider, FalAdapterProvider } from './adapters/happywan/happywan.provider';
import { AiAdapterRegistry } from './ai-adapter.registry';
import { AiAdminService } from './ai-admin.service';
import { AiBudgetsService } from './ai-budgets.service';
import { AiGatewayService } from './ai-gateway.service';
import { AiQueriesService } from './ai-queries.service';
import { AiRegistryService } from './ai-registry.service';
import { AiSpendLimitsService } from './ai-spend-limits.service';
import { AiAdminController, AiController } from './ai.controller';
import { EstimateTokens } from './estimate-token';
import { AiAttemptsService } from './handlers/ai-attempts.service';
import { AiDispatchHandler } from './handlers/dispatch.handler';
import { AiImportHandler } from './handlers/import.handler';
import { AiPollHandler } from './handlers/poll.handler';
import { AiReconcileHandler } from './handlers/reconcile.handler';
import { AiSweepHandler } from './handlers/sweep.handler';
import { PromptSafetyService } from './prompt-safety.service';

/**
 * The AI gateway (layer 3, spec 9): the only way to start a generation. Adapters register under `AI_ADAPTERS:<key>`;
 * dev-mock only when ENABLE_DEV_MOCK_PROVIDERS is on outside production. fal-ai and alibaba take money: only the owner
 * starts them (D-045). The studio uses AiGatewayService and AiRegistryService; the admin tests the keys of the sellers
 * through AiAdapterRegistry.
 */
@Module({
  imports: [DiscoveryModule, MediaModule],
  controllers: [AiController, AiAdminController],
  providers: [
    AiAdapterRegistry,
    AiAdminService,
    AiAttemptsService,
    AiBudgetsService,
    AiGatewayService,
    AiQueriesService,
    AiRegistryService,
    AiSpendLimitsService,
    EstimateTokens,
    PromptSafetyService,
    // Adapters
    AlibabaAdapterProvider,
    ComfyUiAdapterProvider,
    DevMockAdapterProvider,
    FalAdapterProvider,
    // Jobs
    AiDispatchHandler,
    AiImportHandler,
    AiPollHandler,
    AiReconcileHandler,
    AiSweepHandler,
  ],
  exports: [AiAdapterRegistry, AiGatewayService, AiRegistryService],
})
export class AiModule {}
