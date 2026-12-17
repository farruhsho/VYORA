import { Module } from '@nestjs/common';
import { ANALYTICS_CONSENT, LEGAL_STATE, USER_DIRECTORY } from '../../kernel/ports/ports';
import { AnalyticsModule } from '../analytics/analytics.module';
import { AuthModule } from '../auth/auth.module';
import { REGISTRATION_POLICY } from '../auth/auth.types';
import { ConsentsService } from './consents.service';
import { DataRequestsService } from './data-requests.service';
import { DirectoryService } from './directory.service';
import { GuestMergeService } from './guest-merge.service';
import { LegalService } from './legal.service';
import { ProfilesService } from './profiles.service';
import { TestersService } from './testers.service';
import { UsersAdminController } from './users-admin.controller';
import { UsersController } from './users.controller';
import { AccountDataContributor } from './users.data';
import { DeleteDueHandler, EraseHandler, ExportHandler } from './users.jobs';
import { UsersMails } from './users.mails';
import { UsersService } from './users.service';
import { UserDataContributors } from './users.types';

/** Profile, preferences, consents, legal documents, data export and deletion (layer 2). */
@Module({
  imports: [AuthModule, AnalyticsModule],
  controllers: [UsersController, UsersAdminController],
  providers: [
    AccountDataContributor,
    ConsentsService,
    DataRequestsService,
    DeleteDueHandler,
    DirectoryService,
    EraseHandler,
    ExportHandler,
    GuestMergeService,
    LegalService,
    ProfilesService,
    TestersService,
    UserDataContributors,
    UsersMails,
    UsersService,
    { provide: LEGAL_STATE, useExisting: LegalService },
    { provide: REGISTRATION_POLICY, useExisting: LegalService },
    { provide: ANALYTICS_CONSENT, useExisting: ConsentsService },
    { provide: USER_DIRECTORY, useExisting: DirectoryService },
  ],
  exports: [ConsentsService, DirectoryService, TestersService, UserDataContributors, UsersService],
})
export class UsersModule {}
