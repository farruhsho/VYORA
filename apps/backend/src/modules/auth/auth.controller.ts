import {
  routes,
  type AuthConfig,
  type GuestSession,
  type RegisterResult,
  type SignInResult,
} from '@platform/contracts';
import { Controller, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { setTimeout as sleep } from 'node:timers/promises';
import { AppError } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import type { UserActor } from '../../kernel/context/actor';
import { ContextService, CurrentUser } from '../../kernel/context/request-context';
import { Input, Route, type RouteInput } from '../../kernel/http/route.decorator';
import { SettingsService } from '../../kernel/settings/settings.service';
import { isConsentRequired } from '../../kernel/util/regions';
import { iso } from '../../kernel/util/time';
import { AccountSecurityService } from './account-security.service';
import { GuestsService } from './guests.service';
import { MfaService } from './mfa.service';
import { OidcVerifier } from './oidc.verifier';
import { RegistrationService } from './registration.service';
import { SessionResponder } from './session.responder';
import { SessionsService } from './sessions.service';
import { SignInService } from './sign-in.service';

const api = routes.auth;
/** Same as NewPasswordSchema. */
const PASSWORD_POLICY = { minLength: 10, maxLength: 128 };
/** Answers about unknown addresses must not be faster than the others. */
const FORGOT_PASSWORD_MS = 300;

@Controller()
export class AuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ContextService,
    private readonly settings: SettingsService,
    private readonly guests: GuestsService,
    private readonly registration: RegistrationService,
    private readonly signIn: SignInService,
    private readonly sessions: SessionsService,
    private readonly account: AccountSecurityService,
    private readonly mfa: MfaService,
    private readonly oidc: OidcVerifier,
    private readonly responder: SessionResponder,
  ) {}

  @Route(api.config)
  async config(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<AuthConfig> {
    await this.responder.repairCsrf(req, res);
    const providers = (['google', 'apple'] as const).map(async (provider) => {
      // The first id belongs to the web client; the apps have their own ids built in.
      const [clientId = null] = await this.oidc.clientIds(provider);
      return {
        provider,
        clientId,
        status: clientId ? ('AVAILABLE' as const) : ('AWAITING_CONFIGURATION' as const),
      };
    });
    return {
      registrationOpen: await this.registration.isOpen(),
      password: PASSWORD_POLICY,
      providers: await Promise.all(providers),
      requiredDocuments: await this.registration.requiredDocuments(),
    };
  }

  // ---- guests ----

  @Route(api.createGuestSession)
  async createGuestSession(
    @Input() { body }: RouteInput<typeof api.createGuestSession>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<GuestSession> {
    const opened = await this.guests.open(this.guests.tokenOf(req), body);
    const { session } = opened;
    return {
      id: session.id,
      token: this.responder.guest(req, res, opened),
      expiresAt: iso(session.expiresAt),
      uiLocale: session.uiLocale as GuestSession['uiLocale'],
      contentLanguages: session.contentLanguages as GuestSession['contentLanguages'],
      countryCode: session.countryCode,
      maxRating: await this.settings.get('guest.max_rating'),
      cmpRequired: isConsentRequired(session.countryCode),
    };
  }

  @Route(api.deleteGuestSession)
  async deleteGuestSession(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const { actor } = this.context.get();
    const token = this.guests.tokenOf(req);
    const id =
      actor.kind === 'guest' ? actor.guestSessionId : token && (await this.guests.findActive(token))?.id;
    if (id) await this.guests.erase(id);
    this.responder.clearGuest(res);
  }

  // ---- registration and sign-in ----

  @Route(api.register)
  async register(
    @Input() { body }: RouteInput<typeof api.register>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RegisterResult> {
    const tokens = await this.registration.withPassword(body);
    if (tokens === null) return { status: 'CHECK_EMAIL' };
    return { status: 'AUTHENTICATED', session: this.responder.session(req, res, tokens) };
  }

  @Route(api.login)
  async login(
    @Input() { body }: RouteInput<typeof api.login>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SignInResult> {
    return this.responder.signIn(req, res, await this.signIn.withPassword(body));
  }

  @Route(api.oauthSignIn)
  async oauthSignIn(
    @Input() { params, body }: RouteInput<typeof api.oauthSignIn>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SignInResult> {
    return this.responder.signIn(req, res, await this.signIn.withProvider(params.provider, body));
  }

  @Route(api.completeOAuth)
  async completeOAuth(
    @Input() { body }: RouteInput<typeof api.completeOAuth>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SignInResult> {
    return this.responder.signIn(req, res, await this.registration.withProvider(body));
  }

  @Route(api.mfaChallenge)
  async mfaChallenge(
    @Input() { body }: RouteInput<typeof api.mfaChallenge>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SignInResult> {
    return this.responder.signIn(req, res, await this.signIn.withSecondFactor(body.ticket, body.factor));
  }

  @Route(api.resolveDeviceLimit)
  async resolveDeviceLimit(
    @Input() { body }: RouteInput<typeof api.resolveDeviceLimit>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SignInResult> {
    return this.responder.signIn(req, res, await this.signIn.afterSigningOut(body.ticket, body.sessionId));
  }

  // ---- session lifecycle ----

  @Route(api.refresh)
  async refresh(
    @Input() { body }: RouteInput<typeof api.refresh>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = this.responder.refreshTokenOf(req, body.refreshToken);
    try {
      if (token === null) throw new AppError('REFRESH_TOKEN_INVALID');
      return this.responder.session(req, res, await this.sessions.refresh(token));
    } catch (error) {
      // The browser must not keep cookies that will never work again.
      if (error instanceof AppError && body.refreshToken === undefined) await this.responder.clear(req, res);
      throw error;
    }
  }

  @Route(api.logout)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const sessionId = await this.responder.sessionIdOf(req);
    if (sessionId) await this.prisma.inTransaction((tx) => this.sessions.revoke(tx, sessionId, 'LOGOUT'));
    await this.responder.clear(req, res);
  }

  @Route(api.logoutAll)
  async logoutAll(
    @CurrentUser() actor: UserActor,
    @Input() { body }: RouteInput<typeof api.logoutAll>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.account.endAll(actor, body.keepCurrent);
    if (!body.keepCurrent) await this.responder.clear(req, res);
  }

  @Route(api.reauth)
  async reauth(@CurrentUser() actor: UserActor, @Input() { body }: RouteInput<typeof api.reauth>) {
    return { validUntil: iso(await this.signIn.confirm(actor, body)) };
  }

  // ---- email links and password recovery ----

  @Route(api.verifyEmail)
  async verifyEmail(@Input() { body }: RouteInput<typeof api.verifyEmail>): Promise<void> {
    await this.account.verifyEmail(body.token);
  }

  @Route(api.resendVerification)
  async resendVerification(@CurrentUser() actor: UserActor): Promise<void> {
    await this.account.resendVerification(actor);
  }

  @Route(api.forgotPassword)
  async forgotPassword(@Input() { body }: RouteInput<typeof api.forgotPassword>): Promise<void> {
    await Promise.all([this.account.requestPasswordReset(body.email), sleep(FORGOT_PASSWORD_MS)]);
  }

  @Route(api.resetPassword)
  async resetPassword(
    @Input() { body }: RouteInput<typeof api.resetPassword>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SignInResult> {
    return this.responder.signIn(req, res, await this.account.resetPassword(body.token, body.newPassword));
  }

  // ---- two-step sign-in ----

  @Route(api.enrollTotp)
  enrollTotp(@CurrentUser() actor: UserActor) {
    return this.mfa.enroll(actor);
  }

  @Route(api.verifyTotp)
  async verifyTotp(@CurrentUser() actor: UserActor, @Input() { body }: RouteInput<typeof api.verifyTotp>) {
    return { recoveryCodes: await this.mfa.activate(actor, body.code) };
  }

  @Route(api.replaceRecoveryCodes)
  async replaceRecoveryCodes(@CurrentUser() actor: UserActor) {
    return { recoveryCodes: await this.mfa.replaceCodes(actor) };
  }

  @Route(api.disableTotp)
  async disableTotp(@CurrentUser() actor: UserActor): Promise<void> {
    await this.mfa.disable(actor);
  }
}
