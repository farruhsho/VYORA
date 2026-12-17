import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogModule } from '../catalog/catalog.module';
import { UsersModule } from '../users/users.module';
import { EngagementController } from './engagement.controller';
import { EngagementData } from './engagement.data';
import { EngagementService } from './engagement.service';

/** Likes, favorites and follows (layer 4). Reports and tickets belong to `moderation`. */
@Module({
  imports: [AuthModule, UsersModule, CatalogModule],
  controllers: [EngagementController],
  providers: [EngagementData, EngagementService],
  exports: [EngagementService],
})
export class EngagementModule {}
