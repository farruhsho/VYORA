import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { GuestsAdminService } from './guests-admin.service';
import { LiftSuspensionsHandler } from './lift-suspensions.handler';
import { PeopleController } from './people.controller';
import { PeopleDirectoryService } from './people-directory.service';
import { SuspensionService } from './suspension.service';
import { UserDetailService } from './user-detail.service';

/**
 * Users and guests for staff (A02, A03, W3-3): search, profile, sessions and devices, suspend and restore, the reset link,
 * the test flag and the erasure of a guest. Reads go to the tables directly; every change goes through `auth`. A
 * suspension for 7 or 30 days ends by itself (cron `users.lift-suspensions`).
 */
@Module({
  imports: [AuthModule],
  controllers: [PeopleController],
  providers: [
    GuestsAdminService,
    LiftSuspensionsHandler,
    PeopleDirectoryService,
    SuspensionService,
    UserDetailService,
  ],
})
export class PeopleModule {}
