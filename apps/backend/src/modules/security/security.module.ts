import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RiskService } from './risk.service';

/** Reward risk and its review flags (layer 3). The security center and the replays of wave 0 live in the kernel. */
@Module({
  imports: [AuthModule],
  providers: [RiskService],
  exports: [RiskService],
})
export class SecurityModule {}
