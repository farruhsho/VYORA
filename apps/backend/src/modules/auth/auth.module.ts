import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ACCOUNT_STATE, ACTOR_RESOLVER } from '../../kernel/ports/ports';
import { AccessTokenService } from './access-token.service';
import { AppleNotificationsController } from './apple-notifications.controller';
import { AccountSecurityController } from './account-security.controller';
import { AccountSecurityService } from './account-security.service';
import { AccountsService } from './accounts.service';
import { SessionActorResolver } from './actor.resolver';
import { AuthController } from './auth.controller';
import { AuthMails } from './auth.mails';
import { AuthRetention } from './auth.retention';
import { AccountCreationSteps, GuestMergeContributors } from './auth.types';
import { DevicesService } from './devices.service';
import { EmailLinksService } from './email-links.service';
import { GuestsService } from './guests.service';
import { LoginThrottleService } from './login-throttle.service';
import { MfaService } from './mfa.service';
import { OidcVerifier, ProviderKeys } from './oidc.verifier';
import { PasswordService } from './password.service';
import { RegistrationService } from './registration.service';
import { RolesService } from './roles.service';
import { SessionResponder } from './session.responder';
import { SessionsService } from './sessions.service';
import { SignInService } from './sign-in.service';
import { SignInTickets } from './sign-in-tickets';

/** Accounts, sessions, guests, second factor, providers, devices and roles (layer 1). */
@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController, AccountSecurityController, AppleNotificationsController],
  providers: [
    AccessTokenService,
    AccountCreationSteps,
    AccountSecurityService,
    AccountsService,
    AuthMails,
    AuthRetention,
    DevicesService,
    EmailLinksService,
    GuestMergeContributors,
    GuestsService,
    LoginThrottleService,
    MfaService,
    OidcVerifier,
    PasswordService,
    ProviderKeys,
    RegistrationService,
    RolesService,
    SessionActorResolver,
    SessionResponder,
    SessionsService,
    SignInService,
    SignInTickets,
    { provide: ACTOR_RESOLVER, useExisting: SessionActorResolver },
    { provide: ACCOUNT_STATE, useExisting: SessionActorResolver },
  ],
  exports: [
    AccountCreationSteps,
    AccountSecurityService,
    AccountsService,
    DevicesService,
    GuestMergeContributors,
    GuestsService,
    MfaService,
    RolesService,
    SessionsService,
  ],
})
export class AuthModule {}
