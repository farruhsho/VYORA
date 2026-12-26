import { routes } from '@platform/contracts';
import { Controller, Logger, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AppError } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { CacheService } from '../../kernel/cache/cache.service';
import { Route } from '../../kernel/http/route.decorator';
import { OidcVerifier } from './oidc.verifier';
import { SessionsService } from './sessions.service';

const api = routes.webhooks;
/** Apple retries for a day at most; a repeat inside that time changes nothing. */
const SEEN_SECONDS = 2 * 86_400;

/**
 * Sign in with Apple server-to-server notifications (`POST /webhooks/apple-sign-in`). The owner enters this address as
 * the "Server-to-Server Notification Endpoint" of the Services ID in the Apple Developer account. Until an Apple client
 * id is configured it answers INTEGRATION_AWAITING_CONFIGURATION.
 *
 * consent-revoked, account-delete: the sessions of the account end and the Apple sign-in is unlinked. The account
 * itself stays: it may have a password, another provider, coins and purchases (BR-1430 decides deletion, not Apple).
 * When Apple is the only way into the account (no password, no other provider) the link is kept, as the normal unlink
 * refuses LAST_SIGN_IN_METHOD: otherwise the next Apple sign-in with the same `sub` would land in OAUTH_LINK_REQUIRED
 * and the account, its coins and purchases could not be reached any more. Apple asks for consent again at that sign-in.
 * email-disabled, email-enabled: Apple stopped or resumed forwarding to the private relay address; only recorded.
 */
@Controller()
export class AppleNotificationsController {
  private readonly logger = new Logger(AppleNotificationsController.name);

  constructor(
    private readonly oidc: OidcVerifier,
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
    private readonly cache: CacheService,
  ) {}

  @Route(api.receiveAppleSignIn)
  async receiveAppleSignIn(@Req() req: Request) {
    const event = await this.oidc.appleNotification(payloadOf(req.body));
    const seen = `apple-s2s:${event.tokenId}`;
    if (await this.cache.get<boolean>(seen)) return { received: true };
    await this.prisma.inTransaction(async (tx) => {
      const link = await tx.oAuthAccount.findUnique({
        where: { provider_providerSubject: { provider: 'APPLE', providerSubject: event.subject } },
      });
      if (!link) return;
      let unlinked = false;
      if (event.type === 'consent-revoked' || event.type === 'account-delete') {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${link.userId}::uuid FOR UPDATE`;
        const user = await tx.user.findUniqueOrThrow({
          where: { id: link.userId },
          select: { passwordHash: true, oauthAccounts: { select: { id: true } } },
        });
        const hasAnother = user.passwordHash !== null || user.oauthAccounts.some((account) => account.id !== link.id);
        if (hasAnother) {
          await tx.oAuthAccount.delete({ where: { id: link.id } });
          unlinked = true;
        }
        await this.sessions.revokeAll(tx, link.userId, 'LOGOUT_ALL');
      }
      this.audit.record(tx, {
        action: `auth.apple.${event.type}`,
        entityType: 'user',
        entityId: link.userId,
        before: { appleLinked: true },
        after: { appleLinked: !unlinked, ...(event.type === 'consent-revoked' || event.type === 'account-delete' ? { keptAsLastSignInMethod: !unlinked } : {}) },
      });
    });
    await this.cache.set(seen, true, SEEN_SECONDS);
    this.logger.log(`Apple sign-in notification ${event.type}`);
    return { received: true };
  }
}

function payloadOf(body: unknown): string {
  try {
    const text = Buffer.isBuffer(body) ? body.toString('utf8') : '';
    // Apple posts JSON `{"payload":"<jwt>"}`; a form field of the same name is accepted too.
    const value = text.trim().startsWith('{')
      ? (JSON.parse(text) as { payload?: unknown }).payload
      : new URLSearchParams(text).get('payload');
    if (typeof value === 'string' && value.length > 0 && value.length < 16_384) return value;
  } catch {
    // below
  }
  throw new AppError('WEBHOOK_SIGNATURE_INVALID');
}
