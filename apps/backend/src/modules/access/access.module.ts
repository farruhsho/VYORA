import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DEVICE_LIMIT_POLICY, PREMIUM_STATE } from '../auth/auth.types';
import { CatalogModule } from '../catalog/catalog.module';
import { UsersModule } from '../users/users.module';
import { AccessConfigService } from './access-config.service';
import { AccessController } from './access.controller';
import { AccessData } from './access.data';
import { ExpireEntitlementsHandler } from './access.jobs';
import { AccessService } from './access.service';
import { AdOfferPolicy, CoinOfferPolicy, PlanOfferPolicy } from './access.types';
import { EntitlementsService } from './entitlements.service';
import { GrantsRepository } from './grants.repository';
import { PlanPorts } from './plan-ports.service';
import { UnlocksService } from './unlocks.service';

/** Who may watch what: resolver, access settings, unlocks, grants and plans (layer 4). */
@Module({
  imports: [AuthModule, UsersModule, CatalogModule],
  controllers: [AccessController],
  providers: [
    AccessConfigService,
    AccessData,
    AccessService,
    AdOfferPolicy,
    CoinOfferPolicy,
    EntitlementsService,
    ExpireEntitlementsHandler,
    GrantsRepository,
    PlanOfferPolicy,
    PlanPorts,
    UnlocksService,
    { provide: DEVICE_LIMIT_POLICY, useExisting: PlanPorts },
    { provide: PREMIUM_STATE, useExisting: PlanPorts },
  ],
  exports: [
    AccessConfigService,
    AccessService,
    AdOfferPolicy,
    CoinOfferPolicy,
    EntitlementsService,
    PlanOfferPolicy,
    UnlocksService,
  ],
})
export class AccessModule {}
